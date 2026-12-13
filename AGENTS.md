# AGENTS.md

Инструкции для агентов, работающих в этом репозитории. Документ описывает только
машинно-полезное: команды, архитектурные ограничения, границы изменений.

Проект: Chrome-расширение (Manifest V3), которое находит A2A/A2UI-агента на открытой
странице, заменяет страницу интерфейсом-рендерером A2UI и ведёт диалог по протоколам
A2A или AG-UI.

## Команды

```bash
bun install          # зависимости (bun 1.3.x, lockfile bun.lock коммитится)
bun run build        # три сборки → dist/ (готовое расширение)
bun run test         # unit-тесты: bun test tests/unit
bun run test:e2e     # Playwright с загруженным расширением
bun run typecheck    # tsc --noEmit
bun run mock         # мок-агент на http://localhost:8787
bun run pack         # build + out/a2ui-browser.zip (для загрузки в Chrome)
```

Первый запуск e2e требует браузера: `bunx playwright install chromium`.
Требуется Node >= 20.19 (Vite 8).

Проверка считается выполненной только свежим выводом команды. Минимум перед коммитом:
`bun run typecheck` и `bun run test`; при изменениях в UI или монтировании — ещё
`bun run test:e2e`.

## Сборка: три бандла в один dist/

Скрипт `build` очищает `dist/` один раз, затем последовательно запускает:

1. `vite.app.config.ts` — `app.html` + `assets/app-*.js` + `assets/app-*.css`
   (React-приложение внутри iframe);
2. `vite.content.config.ts` — `content.js`, формат `iife`, ~7 КБ;
3. `vite.background.config.ts` — `background.js`, формат `es`.

Жёсткие требования:

- у всех трёх конфигураций `emptyOutDir: false`; иначе вторая сборка удалит результат
  первой. Очистка — только через `rm -rf dist` в начале `build`;
- в content script нет объекта `process`, поэтому в `vite.content.config.ts` задан
  `define: {"process.env.NODE_ENV": JSON.stringify("production")}`. Без него бандл
  падает с `process is not defined`;
- `app.html` и `assets/*` обязаны оставаться в `web_accessible_resources` манифеста,
  иначе страница не загрузит интерфейс в iframe;
- `app.html` собирается с `base: "./"`, потому что грузится по
  `chrome-extension://` URL.

## Архитектурные ограничения

**UI живёт только в iframe документа расширения.** В изолированном мире content script
Chrome отдаёт `customElements === null`, а `@a2ui/react` создаёт кастомный элемент на
каждый узел поверхности. Рендер в content script падает с `Cannot read properties of
null (reading 'get')` в `registerUniversalElement`. Поэтому `src/content.tsx` только
детектирует агента и монтирует `iframe#a2ui-viewer-frame` с `app.html`, а React-дерево
находится в `src/app.tsx` и `src/components/*`. Не переносите UI обратно в content script
и не заменяйте iframe на Shadow DOM.

**Три каталога обязательны.** `MessageProcessor` сопоставляет входящее сообщение каталогу
по `protocolVersion` и не подменяет каталог. В `src/a2ui/catalogs.ts` регистрируются
v0.9, v0.8 (legacy) и v1.0 из `@a2ui/web_core`. Один каталог отвергает сообщения
остальных версий. Базовый каталог не переписывается и не подменяется своим: shadcn-подобные
примитивы используются только для оболочки (`src/components/ui/`).

**Wire-формат компонента.** v0.9 и v1.0 — плоский: `{id, component: "Text", text: "..."}`.
Вложенный `{id, component: {Text: {...}}}` допустим только в v0.8, где списки детей
задаются как `children: {explicitList: [...]}`, а текст — `text: {literalString: "..."}`.

**Идентификаторы каталога.** Официальный v0.9 —
`https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json`. Форма
`.../v0_9/basic_catalog.json` неверна. A2A-расширение —
`X-A2A-Extensions: https://a2ui.org/a2a-extension/a2ui/v0.9`.

**Возможности рендерера обязательны в каждом запросе.** AG-UI-запрос несёт
`forwardedProps.a2uiRendererCapabilities` (v1.0) и `forwardedProps.a2uiClientCapabilities`
(v0.9) одновременно; A2A — те же два ключа в `message.metadata`. Без них агент
отказывает в рендере (`RUN_ERROR / no_capabilities`, проверено на живом агенте).
Возможности строятся в `src/a2ui/catalogs.ts` (`CAPABILITIES`) и раскладываются в
метаданные общим хелпером `src/transport/capabilities.ts`; не дублируйте эту логику.

**Действие в AG-UI дублируется на двух уровнях.** `forwardedProps.a2uiAction`
содержит поля действия и на верхнем уровне, и внутри `userAction`: middleware читает
`userAction`, живой агент — плоские поля.

**Ключ AG-UI-операций собирается из частей:** `const AGUI_OPERATIONS_KEY = "a2ui" + "_" +
"operations";` в `src/transport/agui.ts`, `const A2UI_OPERATIONS_KEY` — та же сборка в
`mock/agent.ts`. Не пишите этот токен литералом.

## Тесты

- `tests/unit/*.test.ts` — bun. Проверяют состояние `MessageProcessor` и чистые функции;
  отрендеренный HTML в happy-dom проверить нельзя (`A2uiSurface` падает на манипуляциях
  с DOM).
- `tests/e2e/*.spec.ts` — Playwright на живом Chrome, `channel: "chromium"`,
  `headless: true`. Каждый тест получает свежий профиль (`mkdtemp`), иначе storage и
  memo детекта перетекают между тестами. Интерфейс внутри iframe, поэтому locators
  идут через `appFrame(page)` → `page.frameLocator("#a2ui-viewer-frame")`.
- `tests/unit/mockAgent.test.ts` проверяет генераторы мок-агента; сам мок —
  `mock/agent.ts` (чистые генераторы) и `mock/server.ts` (HTTP).
- Мок поднимается в трёх режимах: 8787 (карточка есть), 8788 (`AUTH_REQUIRED=1`),
  8789 (`NO_CARD=1`, ручной запуск).

Тесты не должны зависеть от таймингов. Ожидание — по конкретному состоянию или событию
с ограниченным таймаутом, а не фиксированной паузой (допустимое исключение — проверка
«интерфейс не смонтировался за отведённое время»).

## Документация и её приоритет

- `docs/specs/2026-12-13-a2ui-browser-design.md` — **главный документ**. При расхождении
  с планом или README верна спека.
- `docs/plans/2026-12-13-a2ui-browser.md` — план реализации по задачам с кодом и
  командами проверки; содержит раздел об изменении архитектуры на iframe.
- `README.md` — для пользователя: сборка, загрузка в Chrome, мок-агент, ограничения.
- `tz.md` — исходное ТЗ заказчика. Часть его утверждений устарела; расхождения
  зафиксированы в §2 спеки (путь agent card, URI расширения, формат AG-UI,
  монтирование в iframe вместо Shadow DOM).

Изменение поведения начинайте со спеки: сначала правка документа, затем код.

## Границы

Допустимо без согласования: исправление ошибок, рефакторинг внутри одного модуля,
дополнение тестов, правка документации.

Требует явного запроса: смена протокола или формата сообщений, изменение манифеста
(разрешения, `web_accessible_resources`), добавление зависимостей, изменение схемы
хранения настроек.

Вне рамок v1 (зафиксировано в §13 спеки): расширенные виджеты `DataTable`, `Chart`,
`CodeBlock` и собственный `catalogId`; шифрование токенов; возобновление стрима после
перезагрузки; мультиагентные сценарии; локализация интерфейса.
