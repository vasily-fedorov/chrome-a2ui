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
- монтирование с заменой `document.body` (iframe документа расширения, см. §3.4);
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

Сборка даёт три бандла: `assets/app-*.js` + `assets/app-*.css` (iframe-приложение),
`content.js` (детектор и монтирование, ~7 КБ) и `background.js` (service worker).

Ключевые факты протокола:

- **Agent card (A2A, текущая спека)**: `GET {origin}/.well-known/agent-card.json`;
  legacy-путь `{origin}/.well-known/agent.json` пробуется вторым.
- **A2A-расширение A2UI**: URI `https://a2ui.org/a2a-extension/a2ui/v0.9` и
  `https://a2ui.org/a2a-extension/a2ui/v1.0`; клиент шлёт оба в `X-A2A-Extensions`
  через запятую, чтобы агент выбрал новейшее поддерживаемое (v1.0), а старые —
  v0.9. Идентификатор каталога v0.9 —
  `https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json`
  (проверено: это `basicCatalog.id` из `@a2ui/web_core@0.18.0`; форма
  `.../v0_9/basic_catalog.json` из вводных материалов неверна).
- **A2A: действия клиента** передаются `DataPart.data` **объектом**:
  `{kind:"data", data:{version:"<версия поверхности>", action:{...}}, metadata:{mimeType:"application/a2ui+json"}}`.
  `version` — `1.0` для v1.0 и `v0.9`/`v0.9.1` для legacy; `protocolVersion`
  поверхности в `action` не утекает. Почему объект, а не массив: A2A SDK типизирует
  `DataPart.data` как `dict`, официальный `a2ui-e2e-agent` читает `data.action`;
  массив отклоняется с JSON-RPC `-32602`.
- **AG-UI: поверхности** приходят событием `ACTIVITY_SNAPSHOT` с
  `activityType: "a2ui-surface"`, `messageId` и `content.a2ui_operations` (строго
  массив операций). `replace:true` заменяет содержимое activity и применяется
  повторно; `replace:false` с уже виденным `messageId` игнорируется. Инкрементальные
  изменения — `ACTIVITY_DELTA` с JSON Patch (add/remove/replace/move/copy/test) по
  сохранённому `content`; в сессию отдаются только новые операции, правка уже
  применённых — ошибка протокола. Действия — `forwardedProps.a2uiAction.userAction`
  (и плоские поля верхнего уровня для живого агента). Устаревшее событие `CUSTOM`
  с `name: "a2ui"` (из `tz.md`) поддерживается только для обратной совместимости;
  мок его не отправляет.
- **A2UI-операции v0.9**: `createSurface`, `updateComponents`, `updateDataModel`,
  `deleteSurface`. `MessageProcessor` определяет версию по payload, но **не**
  подменяет каталог: сообщение принимается только тем каталогом, чья
  `protocolVersion` совпадает с версией сообщения. Проверено: `v0.9.1` обслуживается
  каталогом v0.9, а `v1.0` с каталогом v0.9 падает с
  `catalog specification version (0.9) does not match message protocol version (1.0)`.
  Поэтому регистрируются три каталога: v0.9, v0.8 (legacy) и v1.0
  (`@a2ui/web_core/catalogs/basic/v1`); в одном процессоре они сосуществуют без ошибок.
- **Wire-формат компонента v0.9 — плоский**: `{id, component: "Text", text: "..."}`.
  Вложенная форма `{id, component: {Text: {...}}}` отвергается с
  `Cannot create component root without a type`. У `Button` текст задаётся через
  `child` (ссылка на `Text`), а действие — `action: {event: {name, context}}`;
  свойства `label` и `action.name` невалидны.
- **`basicCatalog`** имеет свойство `id` (не `catalogId`); Markdown-рендерер —
  `renderMarkdown` из `@a2ui/markdown-it`.
- **Content script и сеть**: content script подчиняется same-origin policy; cross-origin
  запрос остаётся cross-origin даже при `host_permissions`. В изолированном мире
  действует CSP расширения, CSP страницы — только для `world: "MAIN"`
  (проверено по developer.chrome.com).
- **`customElements` в изолированном мире — `null`** (проверено на живом Chrome).
  Следствие: `@a2ui/react` и универсальный (Lit) каталог внутри content script
  не рендерятся; интерфейс выносится в iframe страницы расширения, где
  `customElements` доступен, а сеть — без CORS-ограничений (`host_permissions`).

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
       ├─ mount (iframe app.html, замена body)
       └─ <App/>
            ├─ Transport (a2a | ag-ui) ──► fetch/SSE (same-origin) | SW-прокси (cross-origin)
            ├─ A2uiSession: MessageProcessor + SurfaceGroupModel + basicCatalog
            └─ <A2uiSurface/> на каждую поверхность (внутри iframe)
```

### 3.3 Детектор

Выполняется при `document_end`, только для `http:`/`https:`, ровно один раз на документ.

1. Прочитать `chrome.storage.local` по ключу `a2ui.origin.<origin>`.
   Если есть сохранённая конфигурация — монтировать с её протоколом сразу.
2. Прочитать memo из `chrome.storage.session` по ключу `a2ui.probe.<origin>`.
   Свежая запись (TTL 5 минут) определяет исход без сетевого запроса.
   `storage.session` по умолчанию недоступен из content script, поэтому service worker
   при старте вызывает `chrome.storage.session.setAccessLevel({accessLevel:
   "TRUSTED_AND_UNTRUSTED_CONTEXTS"})`; если вызов не удался, детектор работает без
   memo и просто делает сетевой запрос (деградация, не отказ).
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

> **Изменение против `tz.md` §2.3 (2026-12-13).** В изолированном мире content script
> Chrome отдаёт `customElements === null`, а `@a2ui/react` создаёт кастомный элемент
> на каждый узел поверхности (`registerUniversalElement` → `customElements.get`).
> Проверено на живом Chrome: рендер падает с `Cannot read properties of null
> (reading 'get')`. Поэтому интерфейс живёт не в Shadow DOM, а в iframe страницы
> расширения. Замена `document.body`, сохранение URL, F5 и закладок — как требует ТЗ.

- Content script заменяет `document.body` на полноэкранный `iframe#a2ui-viewer-frame`
  (`position: fixed; inset: 0; width/height: 100%; border: 0; z-index: 2147483647`),
  `documentElement` получает `overflow: hidden`.
- `src` фрейма: `chrome.runtime.getURL("app.html?origin=…&href=…&endpoint=…&protocol=…")`.
  `app.html` объявлен в `web_accessible_resources`.
- Внутри iframe — обычный документ расширения: `customElements` доступен, официальный
  `basicCatalog` из `@a2ui/web_core` рендерится без ограничений, `chrome.storage`
  и `fetch` работают напрямую (включая cross-origin агентов за счёт `host_permissions`).
- Стили изолированы документом iframe, CSS страницы на интерфейс не влияет.
- Повторное монтирование запрещено: если фрейм уже есть, вызов игнорируется.
- `document.title` не меняется; история браузера не затрагивается.

### 3.5 Service worker

Обязанности:

1. `chrome.action.onClicked` → `chrome.tabs.sendMessage(tabId, {type: "FORCE_MOUNT"})`.
   Если content script не отвечает (страница загружена до установки расширения),
   повтор через `chrome.scripting` не используется — вкладку нужно перезагрузить
   (сообщение показывается бейджем).
2. `chrome.storage.session.setAccessLevel({accessLevel:
   "TRUSTED_AND_UNTRUSTED_CONTEXTS"})` при старте/установке, чтобы content script
   читал memo детекта.

Сетевого прокси в SW нет: iframe страницы расширения обращается к агенту сам
(`host_permissions`), поэтому CORS и SSE для cross-origin агентов решаются без прокси.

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
          "supportedCatalogIds": ["https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json"]
        }
      }
    }
  }
}
```

- Заголовки: `Content-Type: application/json`,
  `Accept: text/event-stream, application/json`,
  `X-A2A-Extensions: https://a2ui.org/a2a-extension/a2ui/v1.0, https://a2ui.org/a2a-extension/a2ui/v0.9`, плюс auth.
- Действие вместо текста: `parts: [{kind:"data", data:{version:"v0.9", action}, metadata:{mimeType:"application/a2ui+json"}}]`.
  `data` — объект (не массив): A2A SDK `DataPart.data` — словарь, официальный агент
  ожидает `data.action`. `version` берётся из версии поверхности: `1.0` для v1.0,
  `v0.9.1`/`v0.9` для legacy.
- Ответ HTTP 200 с JSON-RPC `error` (например `-32602`) не проглатывается: ошибка
  `PROTOCOL` с `code` и `message` уходит в UI.
- Диалог продолжается через `contextId`: транспорт запоминает `result.contextId`
  (или `status.message.contextId`) из ответа и шлёт `message.contextId` в следующем
  запросе. Проверено на официальном `a2ui-e2e-agent`: без возврата `contextId`
  действие открывает новый контекст и не находит сценарий («No scenario opens with
  …»), с `contextId` — приходит подтверждение входа.
- Сообщения с `role: "user"` в `status.message` (эхо запроса) не извлекаются;
  одинаковые A2UI-сообщения, пришедшие в `status-update` и `artifact-update` одного
  хода (официальный агент дублирует их), дедуплицируются по каноническому JSON.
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
  - элемент data считается A2UI-сообщением, если это объект с любым из ключей
    операций (см. §3.3 шаг 4); элемент без A2UI-ключей даёт ошибку `PROTOCOL`;
    data-часть с `metadata.mimeType`, отличным от `application/a2ui+json`,
    игнорируется (чужая часть).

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
  "forwardedProps": {
    "a2uiRendererCapabilities": {
      "1.0": { "supportedCatalogIds": ["https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json"] }
    },
    "a2uiClientCapabilities": {
      "v0.9.1": { "supportedCatalogIds": ["https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json"] },
      "v0.9": { "supportedCatalogIds": ["https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json"] }
    }
  }
}
```

**Возможности обязательны в каждом ходе.** Проверено на живом агенте
(`a2ui-demo.tun.memonik.ru`): без них приходит `RUN_ERROR` с кодом
`no_capabilities` — «нет a2uiRendererCapabilities (v1.0) и a2uiClientCapabilities
(v0.9)». Отправляются оба ключа, потому что агенты читают тот, который знают:
v1.0-агент — `a2uiRendererCapabilities`, v0.9-агент — `a2uiClientCapabilities`.
Спека v1.0 делает возможности областью одного сообщения, поэтому они повторяются
и в ходе с действием: иначе агент считает, что рендерер не предлагает A2UI.

Запрос действия:

```json
{
  "threadId": "<тот же>",
  "runId": "<uuid>",
  "messages": [],
  "forwardedProps": {
    "a2uiRendererCapabilities": { "1.0": { "supportedCatalogIds": ["..."] } },
    "a2uiClientCapabilities": { "v0.9.1": { "supportedCatalogIds": ["..."] }, "v0.9": { "supportedCatalogIds": ["..."] } },
    "a2uiAction": {
      "name": "...",
      "surfaceId": "...",
      "sourceComponentId": "...",
      "timestamp": "...",
      "context": {},
      "userAction": { "name": "...", "surfaceId": "...", "sourceComponentId": "...", "timestamp": "...", "context": {} }
    }
  }
}
```

Поля действия дублируются в `a2uiAction` на двух уровнях намеренно: middleware
`@ag-ui/a2ui-middleware` читает `a2uiAction.userAction`, а живой A2UI-агент —
поля верхнего уровня. Проверено: агент `a2ui-demo.tun.memonik.ru` отвечает
«Заказ принят» только на плоскую форму.

Заголовки: `Content-Type: application/json`, `Accept: text/event-stream`, плюс auth.

Разбор SSE-событий по `type`:

| type | обработка |
|---|---|
| `RUN_STARTED` | сохранить `threadId` из события |
| `ACTIVITY_SNAPSHOT` + `activityType === "a2ui-surface"` | требуются `messageId` и массив `content.a2ui_operations`; `replace:true` применяется повторно, `replace:false` с виденным `messageId` игнорируется |
| `ACTIVITY_DELTA` + `activityType === "a2ui-surface"` | применить JSON Patch к сохранённому `content`, отдать только новые операции; правка/удаление уже применённых — ошибка `PROTOCOL` |
| `CUSTOM` + `name === "a2ui"` | `value` → `messages` (legacy-совместимость; новым агентам не требуется) |
| `TEXT_MESSAGE_CONTENT` | `delta` → `status` |
| `RUN_ERROR` | `message` + `code` → `error` (`PROTOCOL`, текст вида `message (code)`) |
| `RUN_FINISHED` | завершить генератор; соединение может оставаться открытым |

### 4.4 SSE-парсер

Собственный модуль `src/transport/sse.ts`:

- читает `ReadableStream<Uint8Array>` через `TextDecoder` (`stream: true`);
- буфер разбивается по `\n\n` и `\r\n\r\n`; строки `data:` склеиваются через `\n`;
- игнорируются строки-комментарии `:` и поля `event:`/`id:`/`retry:`;
- каждое `data:`-событие отдаётся как строка; `[DONE]` игнорируется;
- некорректный JSON в отдельном событии не рвёт поток: событие пропускается,
  в UI уходит предупреждение;
- `AbortController` прерывает чтение; таймаут на установку соединения 15 с,
  на тишину в стриме — 120 с. Таймауты реализованы: соединение —
  `connectGuard` (15 000 мс), ожидание чанка — `idleTimeoutMs` в `parseSseStream`
  (120 000 мс, сбрасывается на каждом чанке); при таймауте/обрыве ридер
  отменяется, ошибка `NETWORK` уходит в интерфейс. В тестах значения задаются
  короче через `timeouts` у транспорта.

### 4.5 Ошибки

`AppError`:

| code | источник | поведение UI |
|---|---|---|
| `AUTH_REQUIRED` | HTTP 401/403 | открыть `AuthModal`; после сохранения повторить один раз тот запрос, который его вызвал (пробу карточки или последнюю отправку) |
| `NETWORK` | fetch/сеть/таймаут | баннер с «Повторить» |
| `PROTOCOL` | JSON-RPC error, невалидный SSE | баннер, лог в консоль |
| `RENDER` | `MessageProcessor` вернул структурированные ошибки (`{version, error:{code,message}}`) | баннер поверх канваса «`code: message`», поверхность остаётся |
| `UNKNOWN` | всё остальное | баннер; объекты сериализуются в JSON, а не `[object Object]` |

Токен не попадает в `console.log`. Заголовки авторизации не логируются.

## 5. Рендерер

### 5.1 Сессия

`src/a2ui/session.ts` — класс `A2uiSession`:

```ts
new MessageProcessor<ReactCatalogComponent>(
  [basicCatalogV09, basicCatalogV08, basicCatalogV10],
  (action) => this.onAction(action),          // → transport.send({kind:"action", action})
  { reportErrorsOnly: true, errorHandler: (e) => this.emitError(e) }
);
```

- Три каталога обязательны: `MessageProcessor` сопоставляет сообщение каталогу по
  `protocolVersion` и не подменяет его. Источники: `@a2ui/web_core/v0_9/basic_catalog`,
  `@a2ui/web_core/v0_8/basic_catalog`, `@a2ui/web_core/catalogs/basic/v1`.
  Проверено: все три сосуществуют в одном процессоре, ошибок нет.
- `processor.processMessages(payload)` для каждого `messages` из транспорта;
- поверхности берутся из `processor.getSurfaces()` / `processor.onSurfaceCreated` /
  `processor.onSurfaceDeleted`; каждая рендерится отдельным
  `<A2uiSurface surface={surface} key={surface.id}/>`;
- `reset()` создаёт новый `MessageProcessor` (старый `model.dispose()`), очищает
  поверхности и `threadId` AG-UI;
- объявляемые capabilities — `"1.0"`, `"v0.9.1"` и `"v0.9"` (у v0.9/v0.9.1 один и
  тот же `catalogId`); входящие payload'ы v0.8/v0.9/v0.9.1/v1.0 принимаются
  зарегистрированными каталогами (v0.8 — legacy, в capabilities не объявляется);
- при `dispatchAction` к `ActionPayload` добавляется `protocolVersion` поверхности,
  чтобы A2A-транспорт отправил действие с версией wire-формата (`1.0` или `v0.9`);
  в исходящий `action` это поле не попадает;
- `inlineCatalogs` не отправляется: собственных каталогов у рендерера нет; агент
  может объявить `acceptsInlineCatalogs`, но мы его не используем.

### 5.2 Каталог и фоллбэк

- Регистрируется `basicCatalog` из `@a2ui/web_core/v0_9/basic_catalog`
  (18 компонентов, 14 функций) и его аналоги для v0.8/v1.0 (см. §5.1).
  Собственный каталог не создаётся, `catalogId` остаётся стандартным.
- **Фоллбэк строится из базовых компонентов** `Card` + `Column` + `Text`:
  препроцессор заменяет каждый компонент с неизвестным типом на поддерево
  из зарегистрированных типов. Проверено: такое поддерево проходит `MessageProcessor`
  без ошибок и рендерится штатным путём, не требуя собственной React-реализации
  и собственного `createComponentImplementation`.

  Для компонента `{id: "x", component: "DataTable", rows: [1,2]}` генерируется:

  ```
  {id:"x",            component:"Card",   child:"x__inner"}
  {id:"x__inner",     component:"Column", children:["x__title","x__json"]}
  {id:"x__title",     component:"Text",   text:"**Неизвестный компонент:** `DataTable`"}
  {id:"x__json",      component:"Text",   text:"```json\n{\"component\":\"DataTable\",\"rows\":[1,2]}\n```"}
  ```

  Имя типа и сырой JSON выводятся как Markdown в `Text`, поэтому отдельный виджет
  «показать JSON» не нужен — работает штатный Markdown-рендерер, а код показывается
  в блоке кода. Сами компоненты-заглушки помечаются суффиксом `__`, чтобы не
  конфликтовать с id агента; при совпадении id суффикс наращивается (`__2`).
- Препроцессор `src/a2ui/fallback.ts` работает с плоским форматом (v0.9/1.0):
  `{id, component: "<Тип>", ...props}`. Для legacy v0.8
  (`{id, component: {Тип: {...props}}}`) тип извлекается из единственного ключа
  вложенного объекта, а сгенерированное поддерево пишется в v0.8-форме:
  `{id, component: {Card: {child: "<id>__inner"}}}`. Проверено: в v0.8 списки детей
  задаются объектом `children: {explicitList: [...]}` (массив отвергается), а текст —
  `text: {literalString: "..."}`; в v1.0 — плоские `children: [...]` и `text: "..."`.
- Препроцессор применяется к `updateComponents.components[]` и к `createSurface.components`
  (v1.0 присылает компоненты прямо в `createSurface`).
- Каждая поверхность обёрнута в React ErrorBoundary: ошибка рендера одной поверхности
  не ломает остальные.

### 5.3 Markdown и тема

- Markdown: `MarkdownContext.Provider` с функцией `renderMarkdown` из
  `@a2ui/markdown-it` (проверено: `renderMarkdown` экспортируется, `MarkdownContext` —
  React-контекст; `A2uiSurface` читает его при рендере `Text`).
- Тема: интерфейс живёт в обычном документе (`app.html`), поэтому дефолтный
  stylesheet basic catalog, адресующий переменные через `:where(:root)`, применяется
  штатно: `injectBasicCatalogStyles()` вызывается один раз при старте приложения.
  Переменные `--a2ui-*` (38 штук: цвета `--a2ui-color-*`, отступы `--a2ui-spacing-*`,
  шрифты `--a2ui-font-*`, `--a2ui-border*`, `--a2ui-grid-base`) переопределяются в
  `src/styles.css` на `:root` под палитру shadcn.
- Тёмная тема: `:root` объявляет `color-scheme: light dark`, значения задаются через
  `light-dark()`, как в самой библиотеке. Отдельной настройки в UI v1 нет.

## 6. UI-оболочка

Один React-корень в документе `app.html` (внутри iframe):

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

Примитивы оболочки лежат в `src/components/ui/` (Button, Input, Textarea, Dialog,
Badge) и повторяют стиль shadcn/ui на Tailwind: карточки A2UI приходят из
официального каталога, поэтому переписывать его компоненты не требуется.
Tailwind-классы и CSS-переменные живут в документе iframe и не конфликтуют со страницей.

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

- `vite.app.config.ts`: вход `app.html`, `base: "./"`, выход `dist/app.html` +
  `dist/assets/app-*.js` и `app-*.css` (Tailwind). Это документ, который грузится в iframe.
- `vite.content.config.ts`: один вход `src/content.tsx`, `format: "iife"`,
  выход `dist/content.js`. Бандл крошечный (~7 КБ): React и A2UI в него не попадают.
- `vite.background.config.ts`: вход `src/background.ts`, `format: "es"`,
  выход `dist/background.js`.
- В content script нет объекта `process`, поэтому в конфиге задано
  `define: {"process.env.NODE_ENV": "\"production\""}`. Без этого бандл падает
  с `process is not defined` (проверено).
- `public/manifest.json` и `public/icons/*.png` копируются в `dist/` (Vite `publicDir`).
  `app.html` и `assets/*` объявлены в `web_accessible_resources`, иначе страница
  не может загрузить их в iframe.
- Все три конфигурации собирают в один и тот же `dist/`, поэтому у каждой
  `emptyOutDir: false`; очистка выполняется один раз до первой сборки
  (`rm -rf dist` в скрипте `build`).
- Скрипты: `build` — три сборки последовательно; `test` — `bun test tests/unit`;
  `test:e2e` — `playwright test`; `mock` — `bun run mock/server.ts`;
  `typecheck` — `tsc --noEmit`.
- Пакетный менеджер — bun (1.3.x), lockfile `bun.lock` коммитится.

## 9. Тестирование

### 9.1 Unit (`bun test`)

Unit-тесты проверяют **состояние процессора и чистые функции**, а не отрендеренный HTML:
`A2uiSurface` требует клиентского React-рендера и в happy-dom падает на манипуляциях
с DOM (`removeChild`, custom elements) — проверено пробным прогоном. HTML-проверки
вынесены в e2e, где работает настоящий Chrome. Всего 139 unit-тестов в 14 файлах.

1. `sse.test.ts`: разрывы чанков внутри строки, CRLF, многострочный `data:`,
   комментарии, `[DONE]`, битый JSON, abort, idle-таймаут.
2. `a2a.test.ts`: извлечение из `task`/`message`/`status-update`/`artifact-update`,
   `data`-part массивом и объектом, `text`/`error` части, JSON-RPC error,
   `DataPart.data` объектом (не массивом), `X-A2A-Extensions` с v1.0 и v0.9,
   HTTP 200 + JSON-RPC error, фоллбэк `message/stream` → `message/send`, таймауты.
3. `agui.test.ts`: `ACTIVITY_SNAPSHOT` + `a2ui-surface` (`messageId`, `replace`,
   строгий массив), `ACTIVITY_DELTA` JSON Patch, legacy `CUSTOM`, `RUN_ERROR` с
   `code`, `RUN_STARTED` (threadId), `RUN_FINISHED` (терминал), `TEXT_MESSAGE_CONTENT`,
   таймауты.
4. `detect.test.ts`: 200 + валидная карточка, 401, 403, HTML вместо JSON, legacy-путь,
   сохранённая конфигурация, JSON-документ, TTL memo (fake `chrome.storage.session`).
5. `storage.test.ts`: roundtrip настроек по origin, построение auth-заголовков.
6. `session.test.ts`, проверки на `MessageProcessor` без DOM:
   - v0.9 `createSurface` + `updateComponents` → `getSurfaces()` содержит surface,
     `componentsModel.componentsMap` содержит ожидаемые id;
   - v0.8 `beginRendering` + `surfaceUpdate` → surface существует;
   - v1.0 `createSurface` + `updateComponents` → surface существует;
   - `dispatchAction` → обработчик получил `{name, surfaceId, sourceComponentId, context}`;
   - `deleteSurface` → surface исчез;
   - неизвестный `catalogId` → ошибка `A2uiCatalogError`, процессор жив.
 7. `fallback.test.ts`: неизвестный тип заменяется поддеревом `Card`/`Column`/`Text`
   с сохранением исходного id, известный тип не меняется, исходные свойства
   попадают в Markdown-JSON, суффикс `__` наращивается при конфликте id,
   legacy v0.8-форма обрабатывается и остаётся в v0.8-форме.
8. Тела запросов A2A (`DataPart`) и AG-UI (`forwardedProps`) для действия
   проверяются в `a2a.test.ts` и `agui.test.ts`.

### 9.2 Мок-агент (`mock/server.ts`, Node http, без зависимостей)

Порт 8787 (переопределяется `PORT`):

| маршрут | поведение |
|---|---|
Три экземпляра: 8787 (карточка есть), 8788 (`AUTH_REQUIRED=1`, карточка за 401),
8789 (`NO_CARD=1`, обычная страница для ручного запуска).

| маршрут | поведение |
|---|---|
| `GET /page`, `GET /plain` | HTML-страница-заглушка |
| `GET /.well-known/agent-card.json` | карточка с `url: http://localhost:<port>/a2a` и расширением v0.9; при `AUTH_REQUIRED` без `Authorization` → 401; при `NO_CARD` → 404 |
| `POST /a2a` | JSON-RPC: `message/stream` → SSE `status-update` с DataPart; `message/send` → одиночный JSON; без токена при `AUTH_REQUIRED` → 401 |
| `POST /agui` | SSE: `RUN_STARTED`, `ACTIVITY_SNAPSHOT` (`a2ui-surface`), `TEXT_MESSAGE_CONTENT`, `RUN_FINISHED`; форма v1.0 отдаётся тем же `ACTIVITY_SNAPSHOT` (без `CUSTOM`); на `forwardedProps.a2uiAction` — текст несколькими дельтами; при `NO_CARD` тот же обработчик висит на `POST /plain` |
| `POST /plain` (только `NO_CARD`) | AG-UI-эндпоинт для ручного запуска; текст со словом «таблиц» отдаёт неизвестный компонент |
| `GET /json` | статический A2UI JSON (для детекта JSON-документа) |
| `GET /state` | счётчики полученных действий и последнее действие (для e2e) |

### 9.3 E2E (`@playwright/test`)

Запуск: persistent context с `--disable-extensions-except=dist --load-extension=dist`,
`channel: "chromium"`, `headless: true` (новый headless-режим поддерживает расширения;
требуется `bunx playwright install chromium`). Каждый тест получает свежий профиль
(`mkdtemp`), иначе storage и memo детекта перетекают между тестами. Интерфейс внутри
iframe, поэтому locators идут через `page.frameLocator("#a2ui-viewer-frame")`; для
ручного запуска есть хелпер `forceMount(page)`, дергающий `FORCE_MOUNT` через
service worker.

Сценарии (13 тестов, все проходят):

1. `GET /page` → карточка найдена → iframe смонтирован, шапка показывает имя агента,
   после отправки сообщения видна поверхность `main` с текстом агента.
2. URL и F5: адрес остаётся `http://localhost:8787/page`, после перезагрузки
   интерфейс монтируется снова.
3. `GET /json` → автодетект JSON-документа → интерфейс смонтирован.
4. `GET /plain` (8789, без карточки) → автодетект не монтирует, страница цела.
5. 401 (8788) → `AuthModal` открыт → Bearer + токен → сохранение → интерфейс
   перезапускается с авторизацией и показывает имя агента.
6. После повтора сценария 5 и перезагрузки модалка не появляется, диалог работает.
7. `FORCE_MOUNT` на странице без карточки → UI в режиме AG-UI (кнопка `ag-ui`
   `aria-pressed="true"`).
8. AG-UI: отправка сообщения → поверхность с ответом агента; v1.0 форма
   приходит `ACTIVITY_SNAPSHOT`, а не `CUSTOM`.
9. Клик по `Button` в поверхности → мок зафиксировал действие `submit` в `/state`,
   UI показал подтверждение.
10. Неизвестный компонент (`DataTable`) → карточка-заглушка с именем типа и JSON
    в блоке кода (фоллбэк из базовых компонентов, §5.2).

### 9.4 Приёмочные критерии

- `bun run build` даёт загружаемый `dist` (расширение грузится без ошибок).
- Все unit-тесты проходят одним прогоном `bun run test` (139 тестов).
- Все e2e-сценарии §9.3 проходят на мок-агенте.
- Автодетект, 401-флоу, мемоизация детекта, ручной запуск, оба протокола,
  действия, фоллбэк — подтверждены e2e (13 тестов).

## 10. Безопасность

- Content script никогда не доверяет содержимому страницы: сообщения от страницы
  не обрабатываются (только `chrome.runtime` от SW и собственные события).
- Интерфейс исполняется в документе расширения (`app.html`), а не в мире страницы:
  скрипты страницы не могут дотянуться до React-дерева и сессии, CSP страницы
  на интерфейс не влияет.
- `app.html` доступен для встраивания только с http(s)-страниц (`web_accessible_resources`);
  сетевого прокси в service worker нет, поэтому content script не может запросить
  произвольный URL через расширение.
- Заголовки авторизации добавляются только к запросам к origin агента
  (эндпоинт карточки или текущий URL), не к сторонним ресурсам.
- `eval` и динамическое исполнение строк не используются (нулевой CSP-риск).
- Токены — открытым текстом в `storage.local` (см. §7); в логах и ошибках не фигурируют.
- `openUrl` реализован внутри web_core (`createOpenUrlImplementation` → `window.open`),
  поэтому перехватить его расширением нельзя. Проверено: библиотека сама ограничивает
  схемы `https:`, `http:`, `mailto:`, `tel:` и передаёт `noopener,noreferrer`,
  остальные схемы бросают `A2uiExpressionError`. Открытие происходит в новой вкладке
  без `opener`; дополнительных мер v1 не требует. Если агент пришлёт `javascript:`
  или `data:`, сработает встроенная проверка библиотеки.

## 11. Риски и проверки первого шага

Пункты, помеченные «проверено», подтверждены пробными прогонами и e2e 2026-12-13
(`@a2ui/web_core@0.18.0` + `@a2ui/react@0.17.1`, bun 1.3.14, Chrome 160).

| Риск | Статус |
|---|---|
| `customElements === null` в изолированном мире content script | **проверено**: рендер `@a2ui/react` падает; решение — iframe документа расширения (§3.4) |
| Узлы неизвестного типа не рендерятся | **проверено**: без препроцессора вывод пуст; поддерево из базовых компонентов рендерится штатно |
| `MessageProcessor` не принимает чужие версии | **проверено**: версия обязана совпадать с каталогом; зарегистрированы v0.9, v0.8 и v1.0 |
| Формат компонента v0.9 | **проверено**: плоский (`{id, component:"Text", text}`); вложенный отвергается |
| `A2uiSurface` нельзя тестировать в happy-dom | **проверено**: падает на `removeChild`/custom elements; unit-тесты только на состоянии процессора |
| Tailwind v4 внутри iframe расширения | **проверено**: стили собираются в `assets/app-*.css`, применяются к документу iframe |
| `process` отсутствует в content script | **проверено**: без `define` бандл падает с `process is not defined` |
| Playwright + расширение в headless | **проверено**: работает с `channel: "chromium"`, `headless: true` после `playwright install chromium` |
| `message/stream` не поддержан сервером | покрыто mock-режимом и unit-тестом фоллбэка |
| Cross-origin агент | **решено**: iframe расширения обращается к агенту напрямую (host permissions), прокси не нужен |

## 12. Структура файлов

```
a2ui-browser/
├── app.html                       # точка входа iframe-приложения
├── public/
│   ├── manifest.json
│   └── icons/{16,32,48,128}.png
├── package.json
├── bun.lock
├── tsconfig.json
├── vite.app.config.ts             # сборка app.html + assets
├── vite.content.config.ts         # сборка content.js (IIFE)
├── vite.background.config.ts      # сборка background.js (ESM)
├── playwright.config.ts
├── .gitignore                     # dist/, node_modules/, test-results/
├── src/
│   ├── app.tsx                    # загрузка параметров, конфигурации и карточки
│   ├── background.ts
│   ├── backgroundCore.ts
│   ├── content.tsx                # детект + монтирование iframe
│   ├── detect.ts
│   ├── storage.ts
│   ├── errors.ts
│   ├── transport/
│   │   ├── index.ts               # Transport, factory
│   │   ├── abort.ts               # connectGuard и таймауты
│   │   ├── capabilities.ts        # capabilityMetadata (v1.0 + v0.9.1/v0.9)
│   │   ├── sse.ts
│   │   ├── a2a.ts
│   │   ├── agui.ts
│   │   └── extract.ts             # общие правила извлечения A2UI
│   ├── a2ui/
│   │   ├── catalogs.ts
│   │   ├── session.ts
│   │   └── fallback.ts
│   ├── components/
│   │   ├── App.tsx
│   │   ├── appState.ts
│   │   ├── Header.tsx
│   │   ├── Canvas.tsx
│   │   ├── Footer.tsx
│   │   ├── AuthModal.tsx
│   │   ├── SurfaceErrorBoundary.tsx
│   │   └── ui/                    # shadcn-подобные примитивы
│   └── styles.css
├── mock/
│   ├── agent.ts
│   └── server.ts
├── tests/
│   ├── unit/*.test.ts
│   └── e2e/*.spec.ts
├── docs/specs/2026-12-13-a2ui-browser-design.md
├── docs/plans/2026-12-13-a2ui-browser.md
└── README.md
```

## 13. Отложено (v2)

- Расширенный каталог: `DataTable` (`@tanstack/react-table`), `Chart` (`recharts`),
  `CodeBlock` — вместе с собственным `catalogId` и мок-агентом, который их отдаёт.
- Шифрование токенов / `storage.session`.
- Возобновление стрима и восстановление состояния поверхности после F5.
- Мультиагентные сценарии (несколько поверхностей из разных агентов на одной странице).
- Локализация UI.
- Поддержка `inlineCatalogs` и собственных/кастомных каталогов: рендерер объявляет
  только официальные basic-каталоги (`1.0`, `v0.9.1`, `v0.9`), `inlineCatalogs`
  не отправляет.
