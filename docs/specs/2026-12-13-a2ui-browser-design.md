# A2UI Browser Viewer — дизайн расширения Chrome

Дата: 2026-12-13. Статус: утверждён. Источник требований: `tz.md` в корне репозитория.

Документ фиксирует решения, которые реализация обязана соблюдать. Всё, что в `tz.md`
расходится с проверенными фактами из раздела 2, решается в пользу этого документа.

## 1. Цель и границы

Расширение Chrome (Manifest V3) открывает страницу A2A/A2UI-агента, обнаруживает его,
монтирует на этой же странице (URL и F5 сохраняются) интерфейс-рендерер A2UI и ведёт
диалог с агентом по протоколу A2A или AG-UI.

В границах v1:

- автодетект агента по agent card и по прямому JSON-документу;
- ручной запуск по клику на иконку (по умолчанию AG-UI);
- монтирование в Shadow DOM с заменой `document.body`;
- транспорт A2A (JSON-RPC + SSE) и AG-UI (SSE);
- официальный A2UI basic catalog (v0.9) целиком, включая 14 функций;
- авторизация None / Bearer / API Key с запросом при 401/403;
- оболочка приложения (шапка, канвас, панель ввода, модалка авторизации);
- фоллбэк для компонентов из неизвестного каталога.

Вне границ v1 (см. §13): `DataTable`, `Chart`, `CodeBlock` и собственный расширенный
каталог; шифрование токенов; мультиагентные вкладки; возобновление стрима после
перезагрузки; локализация интерфейса.

## 2. Проверенные факты и версии

Проверено 2026-12-13 по npm registry, исходникам пакетов и официальному репозиторию
`a2ui-project/a2ui`.

| Пакет | Версия | Роль |
|---|---|---|
| `@a2ui/react` | `0.17.1` | `A2uiSurface`, `createComponentImplementation`, `MarkdownContext` |
| `@a2ui/web_core` | `0.18.0` | `basicCatalog` (v0.9), `MessageProcessor`, `SurfaceGroupModel`, тема |
| `@a2ui/markdown-it` | `0.2.6` | Markdown-рендерер для `Text` |
| `react` / `react-dom` | `^18.3.1` | UI (peer допускает 17/18/19) |
| `zod` | `^3.25.76` | peer-зависимость `@a2ui/react` |
| `tailwindcss`, `@tailwindcss/vite` | `^4.3.5` | стили |
| `vite` | `^8.4.2` | сборка (Node >= 20.19) |
| `@types/chrome` | `^0.3.10` | типы API Chrome |
| `@playwright/test` | `^1.66.0` | e2e |

Ключевые факты протокола:

- **Agent card (A2A, текущая спека)**: `GET {origin}/.well-known/agent-card.json`;
  legacy-путь `{origin}/.well-known/agent.json` пробуется вторым.
- **A2A-расширение A2UI**: URI `https://a2ui.org/a2a-extension/a2ui/v0.9`,
  заголовок `X-A2A-Extensions`, идентификатор каталога
  `https://a2ui.org/specification/v0_9/basic_catalog.json`.
- **A2A: действия клиента** передаются как `DataPart`:
  `{kind:"data", data:[{version:"v0.9", action:{...}}], metadata:{mimeType:"application/a2ui+json"}}`.
- **AG-UI: поверхности** приходят событием `ACTIVITY_SNAPSHOT` с
  `activityType: "a2ui-surface"` и `content.a2ui_operations` (массив операций).
  Действия — `forwardedProps.a2uiAction.userAction`.
  Устаревшее событие `CUSTOM` с `name: "a2ui"` (из `tz.md`) поддерживается как
  обратная совместимость, но не является основным путём.
- **A2UI-операции v0.9**: `createSurface`, `updateComponents`, `updateDataModel`,
  `deleteSurface`. `MessageProcessor` из web_core дополнительно принимает v0.8,
  v0.9.1 и v1.0 (автоопределение по payload).
- **Content script и сеть**: content script подчиняется same-origin policy; cross-origin
  запрос остаётся cross-origin даже при `host_permissions`. В изолированном мире
  действует CSP расширения, CSP страницы — только для `world: "MAIN"`.
  Поэтому same-origin трафик идёт из content script, cross-origin — через SW.

## 3. Архитектура

### 3.1 Manifest и состав

`manifest.json` (Manifest V3):

- `permissions: ["storage", "activeTab"]`
- `host_permissions: ["<all_urls>"]`
- `background: {service_worker: "background.js", type: "module"}`
- `content_scripts: [{matches: ["http://*/*", "https://*/*"], run_at: "document_end", js: ["content.js"]}]`
- `action: {default_icon: {...}}` без popup — клик обрабатывается в SW
- `icons` 16/32/48/128

### 3.2 Поток данных

```
страница агента
  └─ content.tsx
       ├─ detector ──────────────► chrome.storage (session: memo, local: настройки)
       ├─ mount (Shadow DOM, замена body)
       └─ <App/>
            ├─ Transport (a2a | ag-ui) ──► fetch/SSE (same-origin) | SW-прокси (cross-origin)
            ├─ A2uiSession: MessageProcessor + SurfaceGroupModel + basicCatalog
            └─ <A2uiSurface/> на каждую поверхность
```

### 3.3 Детектор

Выполняется при `document_end`, только для `http:`/`https:`, ровно один раз на документ.

1. Прочитать `chrome.storage.local` по ключу `a2ui.origin.<origin>`.
   Если есть сохранённая конфигурация — монтировать с её протоколом сразу.
2. Прочитать memo из `chrome.storage.session` по ключу `a2ui.probe.<origin>`.
   Свежая запись (TTL 5 минут) определяет исход без сетевого запроса.
3. `GET {origin}/.well-known/agent-card.json`, при 404 — `{origin}/.well-known/agent.json`:
   - `200` + валидная карточка (`name: string` и (`url: string` или `capabilities: object`))
     → монтировать в режиме **A2A**, карточка передаётся в сессию;
   - `401`/`403` → монтировать **A2A** и открыть `AuthModal`;
   - иначе — следующий шаг.
   Запрос: `credentials: "omit"`, `Accept: application/json`, таймаут 3 с,
   сохранённые заголовки авторизации (если есть конфигурация origin).
4. Если `document.contentType` содержит `application/json` — перечитать
   `location.href` (`GET`, без заголовков авторизации) и проверить корневые ключи:
   A2UI (`surfaceUpdate`, `beginRendering`, `dataModelUpdate`, `createSurface`,
   `updateComponents`, `updateDataModel`, `deleteSurface`) → монтировать **AG-UI**;
   структура Agent Card → монтировать **A2A**.
5. Иначе — ничего не делать.

Результат шагов 3–4 записывается в memo (`a2a` | `auth` | `none` | `json-a2ui` |
`json-card`) с временем. Отрицательный результат тоже мемоизируется.

Причина мемоизации: иначе каждый просмотр любой страницы порождает запрос к
`/.well-known/agent-card.json` на этом origin. Это осознанное отклонение от `tz.md` §2.1.2;
TTL 5 минут означает, что агент, развёрнутый позже, обнаружится в пределах 5 минут.

### 3.4 Монтирование

- Хост: `document.createElement("div")`, `id = "a2ui-viewer-root"`.
- `document.body.replaceChildren(host)` (замена страницы, как в `tz.md` §2.3).
- `host.attachShadow({mode: "open"})`; внутрь добавляется `<style>` с собранным CSS
  (Tailwind + тема basic catalog) и корень React (`createRoot`).
- Повторное монтирование запрещено: если хост уже существует, вызов игнорируется
  (кроме явного reset из UI).
- Стили basic catalog: `injectBasicCatalogStyles(shadowRoot)` (сигнатура принимает
  `Document | ShadowRoot`).
- `document.title` не меняется; история браузера не затрагивается.

### 3.5 Service worker

Обязанности ровно две:

1. `chrome.action.onClicked` → `chrome.tabs.sendMessage(tabId, {type: "FORCE_MOUNT"})`.
   Если content script не отвечает (страница загружена до установки расширения),
   повтор через `chrome.scripting` не используется — вкладку нужно перезагрузить
   (сообщение об этом показывается бейджем).
2. `chrome.runtime.onMessage` с `{type: "PROXY_FETCH", requestId, url, init}` —
   cross-origin запрос для `agentCard.url`, если он отличается от origin страницы.
   SW ведёт в памяти allowlist: `tabId -> Set<origin>`, куда попадают origin'ы карточек,
   полученных этим tab. Прокси отказывает, если запрошенный origin не в allowlist,
   а также для не-http(s) схем. Стриминг прокси не поддерживает: SSE всегда идёт
   из content script (то есть агент обязан быть same-origin для потокового режима;
   cross-origin агент обслуживается только нестримовым `message/send`).

## 4. Транспорт

### 4.1 Интерфейс

```ts
export type Protocol = "a2a" | "ag-ui";

export type OutgoingInput =
  | { kind: "text"; text: string }
  | { kind: "action"; action: ActionPayload };

export type InboundEvent =
  | { kind: "messages"; messages: unknown[] }
  | { kind: "status"; text: string }
  | { kind: "agent"; card: AgentCard }
  | { kind: "error"; error: AppError };

export interface Transport {
  readonly protocol: Protocol;
  send(input: OutgoingInput): AsyncGenerator<InboundEvent>;
  abort(): void;
}
```

`messages` — это A2UI JSON-сообщения любой поддерживаемой версии; их без изменений
(кроме препроцессора фоллбэка, §5.2) получает `MessageProcessor`.

### 4.2 A2A

Эндпоинт: `agentCard.url`, иначе текущий URL страницы.

Запрос `message/stream`:

```json
{
  "jsonrpc": "2.0",
  "id": "<uuid>",
  "method": "message/stream",
  "params": {
    "message": {
      "kind": "message",
      "messageId": "<uuid>",
      "role": "user",
      "parts": [{ "kind": "text", "text": "..." }],
      "metadata": {
        "a2uiClientCapabilities": {
          "supportedCatalogIds": ["https://a2ui.org/specification/v0_9/basic_catalog.json"]
        }
      }
    }
  }
}
```

- Заголовки: `Content-Type: application/json`,
  `Accept: text/event-stream, application/json`,
  `X-A2A-Extensions: https://a2ui.org/a2a-extension/a2ui/v0.9`, плюс auth.
- Действие вместо текста: `parts: [{kind:"data", data:[{version:"v0.9", action}], metadata:{mimeType:"application/a2ui+json"}}]`.
  `data` — массив (как в спеке расширения); объект вместо массива принимается
  агентом, но мы всегда отправляем массив.
- Фоллбэк: если ответ не `text/event-stream` либо JSON-RPC вернул ошибку метода
  (`-32601`, `-32600`), повторить запрос с `method: "message/send"` и разобрать
  одиночный JSON. Фоллбэк выполняется один раз на запрос, не рекурсивно.
- Извлечение A2UI-сообщений из ответа:
  - `result.kind === "task"` → `result.status.message.parts`, затем `result.artifacts[].parts`;
  - `result.kind === "message"` → `result.parts`;
  - `result.kind === "status-update"` → `result.status.message?.parts`;
  - `result.kind === "artifact-update"` → `result.artifact.parts`;
  - из каждого `part`: `kind === "data"` → `part.data` (объект или массив; массив
    разворачивается поэлементно), `kind === "text"` → статус, `kind === "error"` → ошибка;
  - элемент считается A2UI-сообщением, если это объект с любым из ключей операций
    (см. §3.3 шаг 4).

### 4.3 AG-UI

Эндпоинт: текущий URL страницы (или сохранённый endpoint).

Запрос текста:

```json
{
  "threadId": "<uuid, стабильный на сессию>",
  "runId": "<uuid>",
  "messages": [{ "id": "<uuid>", "role": "user", "content": "..." }],
  "tools": [],
  "context": [{ "description": "a2ui_supported", "value": "true" }],
  "state": {},
  "forwardedProps": {}
}
```

Запрос действия:

```json
{
  "threadId": "<тот же>",
  "runId": "<uuid>",
  "messages": [],
  "forwardedProps": {
    "a2uiAction": {
      "userAction": { "name": "...", "surfaceId": "...", "sourceComponentId": "...", "timestamp": "...", "context": {} }
    }
  }
}
```

Заголовки: `Content-Type: application/json`, `Accept: text/event-stream`, плюс auth.

Разбор SSE-событий по `type`:

| type | обработка |
|---|---|
| `RUN_STARTED` | сохранить `threadId` из события |
| `ACTIVITY_SNAPSHOT` + `activityType === "a2ui-surface"` | `content.a2ui_operations` → `messages` |
| `CUSTOM` + `name === "a2ui"` | `value` → `messages` (legacy из `tz.md`) |
| `TEXT_MESSAGE_CONTENT` | `delta` → `status` |
| `RUN_ERROR` | `message` → `error` |
| `RUN_FINISHED` | завершить генератор |

### 4.4 SSE-парсер

Собственный модуль `src/transport/sse.ts`:

- читает `ReadableStream<Uint8Array>` через `TextDecoder` (`stream: true`);
- буфер разбивается по `\n\n` и `\r\n\r\n`; строки `data:` склеиваются через `\n`;
- игнорируются строки-комментарии `:` и поля `event:`/`id:`/`retry:`;
- каждое `data:`-событие отдаётся как строка; `[DONE]` игнорируется;
- некорректный JSON в отдельном событии не рвёт поток: событие пропускается,
  в UI уходит предупреждение;
- `AbortController` прерывает чтение; таймаут на установку соединения 15 с,
  на тишину в стриме — 120 с (настраивается константой).

### 4.5 Ошибки

`AppError`:

| code | источник | поведение UI |
|---|---|---|
| `AUTH_REQUIRED` | HTTP 401/403 | открыть `AuthModal`; после сохранения повторить один раз тот запрос, который его вызвал (пробу карточки или последнюю отправку) |
| `NETWORK` | fetch/сеть/таймаут | баннер с «Повторить» |
| `PROTOCOL` | JSON-RPC error, невалидный SSE | баннер, лог в консоль |
| `RENDER` | `MessageProcessor` вернул ошибки | баннер поверх канваса, поверхность остаётся |
| `UNKNOWN` | всё остальное | баннер |

Токен не попадает в `console.log`. Заголовки авторизации не логируются.

## 5. Рендерер

### 5.1 Сессия

`src/a2ui/session.ts` — класс `A2uiSession`:

```ts
new MessageProcessor<ReactCatalogComponent>(
  [basicCatalog],
  (action) => this.onAction(action),          // → transport.send({kind:"action", action})
  { reportErrorsOnly: true, errorHandler: (e) => this.emitError(e) }
);
```

- `processor.processMessages(payload)` для каждого `messages` из транспорта;
- поверхности берутся из `processor.getSurfaces()` / `processor.onSurfaceCreated` /
  `processor.onSurfaceDeleted`; каждая рендерится отдельным
  `<A2uiSurface surface={surface} key={surface.id}/>`;
- `reset()` создаёт новый `MessageProcessor` (старый `model.dispose()`), очищает
  поверхности и `threadId` AG-UI;
- объявляемая версия — v0.9; входящие payload'ы v0.8/v0.9/v0.9.1/v1.0 принимаются
  `MessageProcessor` без дополнительного кода.

### 5.2 Каталог и фоллбэк

- Регистрируется `basicCatalog` из `@a2ui/web_core/v0_9/basic_catalog`
  (18 компонентов, 14 функций). Свой каталог не создаётся.
- Фоллбэк: препроцессор `src/a2ui/fallback.ts` до передачи в процессор проходит по
  `updateComponents.components[]` (v0.9) и заменяет компонент с типом, отсутствующим
  в `basicCatalog.components`, на:

```json
{ "id": "<исходный id>", "component": { "UnknownComponent": { "originalType": "<тип>", "raw": { ... } } } }
```

- `UnknownComponent` реализуется через `createComponentImplementation` и рендерит
  карточку: имя типа, кнопка «Показать JSON» с раскрываемым `<pre>`.
- Каждая поверхность обёрнута в React ErrorBoundary: ошибка рендера одной поверхности
  не ломает остальные.
- Для неизвестного типа во входных сообщениях v1.0 (если препроцессор v0.9 неприменим)
  поведение `unknown-type` узлов проверяется на первом шаге реализации; если
  `A2uiSurface` не рендерит их вовсе, препроцессор расширяется на v1.0.

### 5.3 Markdown и тема

- Markdown: `MarkdownComponentContext` с компонентом на базе `@a2ui/markdown-it`
  (или `MarkdownContext` с функцией `renderMarkdown`); выбирается тот вариант,
  который совместим с `A2uiSurface` в `@a2ui/react@0.17.1` (проверяется на шаге 1).
- Тема: `injectBasicCatalogStyles(shadowRoot)`; CSS-переменные basic catalog
  переопределяются под палитру shadcn в `styles.css` (секция `:host`).
- Тёмная тема: `prefers-color-scheme` внутри Shadow DOM, без настройки в UI v1.

## 6. UI-оболочка

Один React-корень внутри Shadow DOM:

- **Header**: имя агента (из карточки), URL эндпоинта, переключатель `A2A | AG-UI`,
  кнопка «Auth» с индикатором (задан/не задан), кнопка «Сброс», индикатор стрима.
- **Canvas**: список поверхностей, автоскролл к последней, баннер ошибок,
  пустое состояние с подсказкой.
- **Footer**: `<textarea>`, отправка по `Enter` (без Shift) и кнопке «Отправить»,
  блокировка на время стрима.
- **AuthModal**: тип (None / Bearer / API Key), поле токена, «Сохранить»/«Отмена»;
  открывается вручную и автоматически по `AUTH_REQUIRED`; после сохранения —
  повтор последнего запроса.
- Переключение протокола пересоздаёт транспорт и сессию, сохраняет выбор в настройки origin.

Компоненты shadcn/ui копируются в `src/components/ui/` (Button, Input, Textarea,
Dialog, Select, Card, Badge, Switch). Tailwind-классы и CSS-переменные — внутри Shadow Root.

## 7. Хранилище и авторизация

`chrome.storage.local`, ключ `a2ui.origin.<origin>`:

```ts
interface OriginConfig {
  protocol: "a2a" | "ag-ui";
  auth: { type: "none" | "bearer" | "apiKey"; token?: string };
  force: boolean;             // монтирование по клику на иконку
  agentCardUrl?: string;      // фактический URL карточки
  updatedAt: number;
}
```

`chrome.storage.session`, ключ `a2ui.probe.<origin>`: `{ result: string; at: number }`.

Заголовки авторизации: `none` — без заголовка; `bearer` — `Authorization: Bearer <token>`;
`apiKey` — `X-API-Key: <token>`.

Известное ограничение: токены хранятся в `storage.local` открытым текстом (как в `tz.md` §2.5).
Шифрование и `storage.session` для токенов — кандидаты в v2.

## 8. Сборка и упаковка

- `vite.content.config.ts`: один вход `src/content.tsx`, `format: "iife"`,
  `inlineDynamicImports: true`, `cssCodeSplit: false`, выход `dist/content.js`.
  CSS импортируется как строка: `import css from "./styles.css?inline"`.
- `vite.background.config.ts`: вход `src/background.ts`, `format: "es"`,
  выход `dist/background.js`.
- `public/manifest.json` и `public/icons/*.png` копируются в `dist/` (Vite `publicDir`).
- Обе конфигурации собирают в один и тот же `dist/`, поэтому обе обязаны иметь
  `emptyOutDir: false`; очистка каталога выполняется один раз до первой сборки
  (`rm -rf dist` в скрипте `build`). Иначе вторая сборка удалит `content.js`.
- `styles.css`: `@import "tailwindcss"`, `@theme inline` для токенов shadcn,
  переменные объявлены на `:host`, `:root`-селекторы Tailwind-пресета переопределяются
  на `:host` (проверяется на шаге 1).
- Скрипты: `build` — обе сборки последовательно; `dev` — обе в watch; `test` — `bun test`;
  `test:e2e` — `playwright test`; `mock` — `bun run mock/server.ts`.
- Пакетный менеджер — bun (1.3.x), lockfile `bun.lock` коммитится.

## 9. Тестирование

### 9.1 Unit (`bun test`)

1. `sse.test.ts`: разрывы чанков внутри строки, CRLF, многострочный `data:`,
   комментарии, `[DONE]`, битый JSON, abort.
2. `a2a.test.ts`: извлечение из `task`/`message`/`status-update`/`artifact-update`,
   `data`-part массивом и объектом, `text`/`error` части, JSON-RPC error,
   фоллбэк `message/stream` → `message/send`.
3. `agui.test.ts`: `ACTIVITY_SNAPSHOT` + `a2ui-surface`, legacy `CUSTOM`, `RUN_ERROR`,
   `RUN_STARTED` (threadId), `TEXT_MESSAGE_CONTENT`.
4. `detect.test.ts`: 200 + валидная карточка, 401, 403, HTML вместо JSON, legacy-путь,
   сохранённая конфигурация, JSON-документ, TTL memo (fake `chrome.storage.session`).
5. `storage.test.ts`: roundtrip настроек по origin, построение auth-заголовков.
6. `session.test.ts`: v0.9 `createSurface`+`updateComponents` через `MessageProcessor`
   с `basicCatalog` → поверхность и узлы существуют; v0.8 `surfaceUpdate`+`beginRendering`
   → поверхность существует (доказательство mux версий).
7. `fallback.test.ts`: неизвестный тип заменяется на `UnknownComponent`,
   известный не меняется.
8. `serialize.test.ts`: тело A2A (`DataPart`) и AG-UI (`forwardedProps`) для действия.

### 9.2 Мок-агент (`mock/server.ts`, Node http, без зависимостей)

Порт 8787 (переопределяется `PORT`):

| маршрут | поведение |
|---|---|
| `GET /page` | HTML-страница-заглушка |
| `GET /.well-known/agent-card.json` | карточка с `url: http://localhost:8787/a2a`, расширением v0.9 |
| `POST /a2a` | JSON-RPC: `message/stream` → SSE `status-update` с DataPart (createSurface, updateComponents с Text/Button), затем `updateDataModel`; `message/send` → одиночный JSON; `?auth=1` без `Authorization` → 401 |
| `POST /agui` | SSE: `RUN_STARTED`, `ACTIVITY_SNAPSHOT` (`a2ui-surface`), `TEXT_MESSAGE_CONTENT`, `RUN_FINISHED`; на `forwardedProps.a2uiAction` — новый `ACTIVITY_SNAPSHOT` |
| `GET /json` | статический A2UI JSON (для детекта JSON-документа) |
| `GET /plain` | страница без карточки (для ручного запуска) |
| `GET /state` | счётчики полученных действий и последнее действие (для e2e) |

### 9.3 E2E (`@playwright/test`)

Запуск: persistent context с `--disable-extensions-except=dist --load-extension=dist`,
`channel: "chromium"` (или `executablePath` `/usr/bin/google-chrome`).
На headless-станции — через `xvfb-run`; при поддержке новых headless-режимов
Chrome допустим `headless: true` (проверяется на шаге 1).

Сценарии:

1. `GET /page` → карточка найдена → Shadow Root смонтирован, виден агентский `Text`,
   шапка показывает имя агента и режим A2A.
2. `?auth=1` → 401 → `AuthModal` открыт → ввод Bearer → сохранение → повтор →
   контент отрендерен; после reload страница монтируется без модалки.
3. `GET /json` → автодетект JSON-документа → UI смонтирован.
4. `GET /plain` → SW-сообщение `FORCE_MOUNT` (эмуляция клика через
   `context.serviceWorkers()[0].evaluate`) → UI в режиме AG-UI.
5. Клик по `Button` в поверхности → мок зафиксировал действие (`/state`), UI обновился.
6. Неизвестный компонент в ответе агента → карточка-фоллбэк с раскрываемым JSON.

### 9.4 Приёмочные критерии

- `bun run build` даёт загружаемый `dist` (расширение грузится без ошибок).
- Все unit-тесты проходят одним прогоном `bun test`.
- Все e2e-сценарии §9.3 проходят на мок-агенте.
- Автодетект, 401-флоу, мемоизация детекта, ручной запуск, оба протокола,
  действия, фоллбэк — подтверждены e2e.

## 10. Безопасность

- Content script никогда не доверяет содержимому страницы: сообщения от страницы
  не обрабатываются (только `chrome.runtime` от SW и собственные события).
- SW-прокси ограничен allowlist'ом origin'ов карточек, полученных этим же tab;
  произвольный URL от content script не принимается.
- Заголовки авторизации добавляются только к запросам к origin агента
  (эндпоинт карточки или текущий URL), не к сторонним ресурсам.
- `eval` и динамическое исполнение строк не используются (нулевой CSP-риск).
- Токены — открытым текстом в `storage.local` (см. §7); в логах и ошибках не фигурируют.
- Внешние ссылки из `openUrl` открываются через `chrome.tabs.create`, а не `window.open`.

## 11. Риски и проверки первого шага

| Риск | Проверка на шаге 1 |
|---|---|
| `A2uiSurface` не рендерит узлы `unknown-type` (v1.0) | прогнать v1.0 payload с неизвестным типом, при необходимости расширить препроцессор |
| Tailwind v4 `?inline` + `:host`-переменные в Shadow DOM | собрать минимальную страницу, проверить, что утилиты применяются внутри shadow root |
| Playwright + расширение в headless | прогнать smoke-загрузку `dist`; при неудаче — `xvfb-run` |
| `message/stream` не поддержан сервером | покрыто mock-режимом и unit-тестом фоллбэка |
| cross-origin агент без SSE через прокси | ограничение зафиксировано в §3.5; в UI показывается предупреждение |

## 12. Структура файлов

```
a2ui-browser/
├── public/
│   ├── manifest.json
│   └── icons/{16,32,48,128}.png
├── package.json
├── bun.lock
├── tsconfig.json
├── vite.content.config.ts
├── vite.background.config.ts
├── playwright.config.ts
├── .gitignore                     # dist/, node_modules/, test-results/
├── src/
│   ├── background.ts
│   ├── content.tsx
│   ├── mount.tsx
│   ├── detect.ts
│   ├── storage.ts
│   ├── errors.ts
│   ├── transport/
│   │   ├── index.ts               # Transport, factory
│   │   ├── sse.ts
│   │   ├── a2a.ts
│   │   ├── agui.ts
│   │   └── extract.ts             # общие правила извлечения A2UI
│   ├── a2ui/
│   │   ├── session.ts
│   │   ├── fallback.ts
│   │   └── types.ts
│   ├── components/
│   │   ├── App.tsx
│   │   ├── Header.tsx
│   │   ├── Canvas.tsx
│   │   ├── Footer.tsx
│   │   ├── AuthModal.tsx
│   │   ├── FallbackSurface.tsx
│   │   ├── UnknownComponent.tsx
│   │   └── ui/                    # shadcn-компоненты
│   └── styles.css
├── mock/
│   └── server.ts
├── tests/
│   ├── unit/*.test.ts
│   └── e2e/*.spec.ts
├── docs/specs/2026-12-13-a2ui-browser-design.md
└── README.md
```

## 13. Отложено (v2)

- Расширенный каталог: `DataTable` (`@tanstack/react-table`), `Chart` (`recharts`),
  `CodeBlock` — вместе с собственным `catalogId` и мок-агентом, который их отдаёт.
- Шифрование токенов / `storage.session`.
- Возобновление стрима и восстановление состояния поверхности после F5.
- Мультиагентные сценарии (несколько поверхностей из разных агентов на одной странице).
- Локализация UI.
