# A2UI Browser Viewer

Chrome-расширение (Manifest V3), которое открывает страницы A2A/A2UI-агентов в
интерфейсе-рендерере A2UI, не меняя URL страницы.

## Что умеет

- автоматически находит агента по `/.well-known/agent-card.json` (и legacy `agent.json`);
- распознаёт страницы, отдающие A2UI JSON напрямую;
- заменяет содержимое страницы интерфейсом рендерера (iframe документа расширения),
  сохраняя адрес агента, F5 и закладки;
- работает по протоколам A2A (JSON-RPC + SSE) и AG-UI (SSE), переключатель в шапке;
- авторизация None / Bearer / API Key, автоматический запрос при 401/403;
- рендерит официальный A2UI basic catalog (18 компонентов, 14 функций) для версий
  v0.8, v0.9, v0.9.1 и v1.0;
- показывает аккуратную карточку-заглушку для компонентов из неизвестного каталога;
- отдаёт агенту capabilities для v1.0, v0.9.1 и v0.9, понимает `ACTIVITY_SNAPSHOT`/`ACTIVITY_DELTA` и действия A2A v1.0-расширения;
- позволяет задать эндпоинт агента вручную в настройках, если он не совпадает с URL
  страницы: сохранённый по origin → `url` из agent card → URL страницы;
- помнит `threadId` и историю реплик AG-UI-диалога по origin: AG-UI держит
  диалог на клиенте, поэтому каждый запрос несёт весь `messages` (до 40 реплик),
  а перезагрузка страницы продолжает ту же сессию; «Сброс сессии» и смена
  эндпоинта начинают новый диалог;
- показывает индикатор загрузки, пока агент стримит ответ, и отправляет
  заполненную форму агенту: нажатие кнопки поверхности уходит как A2UI-действие
  с подставленными из data model значениями полей.

## Требования

- Node >= 20.19 (Vite 8), bun 1.3+;
- Chrome с поддержкой Manifest V3.

## Установка и сборка

```bash
bun install
bun run build
```

`dist/` — готовое распакованное расширение.

## Готовый архив из CI

GitHub Actions собирает расширение автоматически (`.github/workflows/build.yml`)
на каждый push в `master`, на pull request и по кнопке `Run workflow`.

Скачать готовое расширение:

- **последняя сборка из master** — в разделе
  [Releases](https://github.com/vasily-fedorov/chrome-a2ui/releases): тег `latest-build`,
  файл `a2ui-browser.zip` (прямая ссылка
  `https://github.com/vasily-fedorov/chrome-a2ui/releases/download/latest-build/a2ui-browser.zip`);
- **релиз по версии** — при пуше тега `v*` создаётся обычный релиз с архивами
  `a2ui-browser-<версия>.zip` и `a2ui-browser.zip`;
- **каждый отдельный прогон** — вкладка Actions → нужный run → блок `Artifacts`,
  артефакт `a2ui-browser-extension` (хранится 30 дней).

Архив содержит `manifest.json` в корне, поэтому после распаковки папку можно
сразу загрузить в `chrome://extensions` без пересборки.

Собрать такой же архив локально:

```bash
bun run pack      # build + out/a2ui-browser.zip
```

## Загрузка в Chrome

1. `chrome://extensions` → включить «Режим разработчика».
2. «Загрузить распакованное расширение» → выбрать `dist/`.

## Проверка на мок-агенте

```bash
bun run mock            # http://localhost:8787 — агент с карточкой
```

| Адрес | Что проверять |
|---|---|
| `http://localhost:8787/page` | автодетект A2A, поверхность после отправки сообщения |
| `http://localhost:8787/json` | автодетект прямого A2UI JSON |
| `http://localhost:8787/state` | счётчики вызовов и последнее полученное действие |
| `http://localhost:8789/plain` | `PORT=8789 NO_CARD=1 bun run mock/server.ts` — ручной запуск по иконке (AG-UI) |
| `http://localhost:8789/plain` | нажать иконку, в настройках задать эндпоинт `http://localhost:8787/agui`, отправить сообщение — интерфейс отрисуется от другого origin |
| `http://localhost:8788/page` | `PORT=8788 AUTH_REQUIRED=1 bun run mock/server.ts` — 401 и форма авторизации |

## Тесты

```bash
bun run test         # 149 unit-тестов
bun run test:e2e     # 17 сценариев Playwright с загруженным расширением
bun run typecheck
```

Первый запуск e2e требует браузера Playwright: `bunx playwright install chromium`.

## Архитектура

- `src/content.tsx` — детектор и монтирование iframe; бандл ~7 КБ, React в него не попадает;
- `src/app.tsx` + `src/components/*` — React-приложение внутри `app.html`
  (шапка, канвас поверхностей, панель ввода, модалка авторизации);
- `src/transport/*` — A2A и AG-UI поверх собственного SSE-декодера;
- `src/a2ui/*` — `MessageProcessor` из `@a2ui/web_core` с каталогами v0.9/v0.8/v1.0
  и препроцессор фоллбэка для неизвестных компонентов;
- `src/background.ts` — клик по иконке и доступ content script к `storage.session`.

Интерфейс исполняется в документе расширения (`app.html`) внутри iframe: в изолированном
мире content script Chrome отдаёт `customElements === null`, поэтому `@a2ui/react`
там не рендерится. Iframe также снимает CORS-ограничения для cross-origin агентов.

Дизайн: `docs/specs/2026-12-13-a2ui-browser-design.md`.
План реализации: `docs/plans/2026-12-13-a2ui-browser.md`.

## Известные ограничения

- токены хранятся в `chrome.storage.local` без шифрования;
- кастомные (inline) каталоги не поддерживаются: рендерер объявляет только официальные basic-каталоги, v0.8 принимается как legacy-сообщения без объявления в capabilities;
- расширенные виджеты (`DataTable`, `Chart`, `CodeBlock`) — в v2;
- результат автодетекта кешируется на 5 минут на origin;
- интерфейс занимает всю страницу: содержимое исходного сайта скрывается.
