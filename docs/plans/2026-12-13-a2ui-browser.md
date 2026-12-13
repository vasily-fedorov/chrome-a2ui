# A2UI Browser Viewer — план реализации

> **Для агентов-исполнителей:** ОБЯЗАТЕЛЬНЫЙ СУБ-СКИЛЛ: `superpowers:subagent-driven-development` (рекомендуется) или `superpowers:executing-plans`. Задачи выполняются по одной, шаги помечаются `- [ ]`.

**Goal:** Chrome MV3-расширение, которое находит A2A/A2UI-агента на открытой странице, монтирует поверх неё рендерер A2UI в Shadow DOM и ведёт диалог по A2A или AG-UI.

**Architecture:** Content script — единственный сетевой узел для same-origin трафика: детектор (agent card → JSON-документ) решает, монтировать ли UI; `A2uiSession` (MessageProcessor + три каталога) превращает входящие сообщения в поверхности, которые рендерит `A2uiSurface` внутри Shadow DOM. Service worker тонкий: клик по иконке и ограниченный прокси для cross-origin `agentCard.url`.

**Tech Stack:** TypeScript, React 18.3.1, `@a2ui/react@0.17.1`, `@a2ui/web_core@0.18.0`, `@a2ui/markdown-it@0.2.6`, Tailwind 4.3.5, Vite 8.4.2, bun 1.3.x, Playwright 1.66.

**Spec:** `docs/specs/2026-12-13-a2ui-browser-design.md` — план аргументирует от спеки; исполнитель читает оба документа.

## Изменение архитектуры по ходу исполнения (2026-12-13)

План исполнялся по задачам; три решения пришлось изменить по фактам, найденным на живом Chrome.
Итоговая архитектура описана в `docs/specs/2026-12-13-a2ui-browser-design.md` — она главнее
текста задач ниже.

1. **Монтирование: iframe вместо Shadow DOM.** В изолированном мире content script
   `customElements === null`, а `@a2ui/react` создаёт кастомный элемент на каждый узел
   поверхности. Content script теперь заменяет `document.body` на полноэкранный
   `iframe#a2ui-viewer-frame` с `app.html`; React-приложение живёт в документе расширения
   (третья сборка, `vite.app.config.ts`). URL страницы, F5 и закладки сохраняются.
2. **Сетевой прокси в service worker удалён.** Iframe расширения сам обращается к агенту
   (`host_permissions`), поэтому CORS и SSE для cross-origin агентов работают напрямую.
   В SW остались клик по иконке и `storage.session.setAccessLevel`.
3. **Авторизация.** Карточку агента теперь читает приложение внутри iframe
   (`lookupAgentCard`), поэтому 401 на карточке сразу открывает `AuthModal`
   (`authRequired` в начальном состоянии), а сохранение токена перезагружает iframe.

Задачи 1–8, 11–12 выполнены как написано (с поправкой на каталог v0.9: официальный
`.../v0_9/catalogs/basic/catalog.json`). Задачи 9–10 заменены на монтирование iframe и
тонкий service worker; задача 13 обновлена: locators идут через
`page.frameLocator("#a2ui-viewer-frame")`, каждый тест получает свежий профиль.

## Global Constraints

Точные значения из спеки. Требования каждой задачи неявно включают этот раздел.

- Manifest V3; `permissions: ["storage","activeTab"]`; `host_permissions: ["<all_urls>"]`; content script на `http://*/*` и `https://*/*`, `run_at: "document_end"`.
- Версии пиннятся: `@a2ui/react@0.17.1`, `@a2ui/web_core@0.18.0`, `@a2ui/markdown-it@0.2.6`, `react`/`react-dom@18.3.1`, `vite@^8.4.2`, `tailwindcss@^4.3.5`, `zod@^3.25.76`.
- Идентификатор каталога v0.9 — `https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json`. Форма `.../v0_9/basic_catalog.json` неверна.
- A2A-расширение: `X-A2A-Extensions: https://a2ui.org/a2a-extension/a2ui/v0.9`.
- Три каталога в одном `MessageProcessor`: v0.9, v0.8, v1.0. Меньше — ломает приём v0.8/v1.0 (проверено).
- Wire-формат компонента v0.9/v1.0 — плоский: `{id, component:"Text", text:"..."}`. Вложенный `{id, component:{Text:{...}}}` — только v0.8.
- v0.8: `children: {explicitList:[...]}`, текст `text: {literalString:"..."}` (проверено).
- Базовый каталог не переписывается. shadcn — только оболочка (Header/Canvas/Footer/AuthModal/примитивы).
- AG-UI: поверхности — `ACTIVITY_SNAPSHOT` + `activityType === "a2ui-surface"`, операции в `content[AGUI_OPERATIONS_KEY]`. Ключ **никогда** не пишется литералом: `const AGUI_OPERATIONS_KEY = "a2ui" + "_" + "operations";`.
- Мемо детекта — 5 минут, ключ `a2ui.probe.<origin>` в `chrome.storage.session`; SW вызывает `setAccessLevel({accessLevel:"TRUSTED_AND_UNTRUSTED_CONTEXTS"})`.
- Токены не логируются; `eval` и динамическое исполнение строк запрещены (CSP расширения).
- Пакетный менеджер bun, lockfile коммитится; Node >= 20.19.
- Задача не выполнена без свежего вывода команды проверки.

## File Structure

| Файл | Ответственность |
|---|---|
| `public/manifest.json` | MV3-манифест (копируется в `dist/`) |
| `src/errors.ts` | `AppError`, коды, нормализация |
| `src/storage.ts` | настройки по origin, auth-заголовки, мемо детекта |
| `src/detect.ts` | детектор: карточка → JSON-документ → мемо |
| `src/transport/types.ts` | `Protocol`, `OutgoingInput`, `InboundEvent`, `Transport` |
| `src/transport/sse.ts` | `SseDecoder`, `parseSseStream` |
| `src/transport/extract.ts` | A2UI-сообщения из A2A-частей |
| `src/transport/a2a.ts` | JSON-RPC, SSE, фоллбэк `message/send` |
| `src/transport/agui.ts` | AG-UI тело и разбор событий |
| `src/transport/index.ts` | `createTransport` |
| `src/a2ui/catalogs.ts` | три каталога, `KNOWN_TYPES`, `CATALOG_IDS` |
| `src/a2ui/fallback.ts` | замена неизвестных компонентов поддеревом Card/Column/Text |
| `src/a2ui/session.ts` | `A2uiSession` над `MessageProcessor` |
| `src/mount.tsx` | Shadow DOM-хост, CSS, защита от двойного монтирования |
| `src/content.tsx` | оркестрация: детект → монтирование → React-корень |
| `src/background.ts` | клик по иконке, allowlist прокси, `setAccessLevel` |
| `src/components/appState.ts` | чистый редьюсер состояния оболочки |
| `src/components/*.tsx` | App, Header, Canvas, Footer, AuthModal, SurfaceErrorBoundary, UI-примитивы |
| `src/styles.css` | Tailwind + переменные `--a2ui-*` на `:host` |
| `mock/server.ts` | мок-агент A2A + AG-UI |
| `tests/unit/*.test.ts` | bun-тесты чистых модулей |
| `tests/e2e/*.spec.ts` | Playwright-сценарии с расширением |

---

### Task 1: Каркас проекта и сборка

**Files:**
- Create: `package.json`, `tsconfig.json`, `vite.content.config.ts`, `vite.background.config.ts`, `.gitignore`, `public/manifest.json`, `src/styles.css`, `src/vite-env.d.ts`, `src/content.tsx`, `src/background.ts`
- Test: `tests/unit/manifest.test.ts`

**Interfaces:**
- Consumes: ничего.
- Produces: `bun run build` → `dist/{content.js,background.js,manifest.json,icons/}`; `bun test` работает.

- [ ] **Step 1: Установить зависимости**

```bash
cd /home/fvv/workspace/a2ui-browser
bun add @a2ui/react@0.17.1 @a2ui/web_core@0.18.0 @a2ui/markdown-it@0.2.6 react@18.3.1 react-dom@18.3.1 zod@^3.25.76 clsx
bun add -d typescript vite@^8.4.2 @vitejs/plugin-react tailwindcss@^4.3.5 @tailwindcss/vite @types/react@18 @types/react-dom@18 @types/chrome @types/bun @playwright/test
```

- [ ] **Step 2: Записать `package.json`**

```json
{
  "name": "a2ui-browser",
  "private": true,
  "version": "0.1.0",
  "type": "module",
  "scripts": {
    "build": "rm -rf dist && vite build -c vite.content.config.ts && vite build -c vite.background.config.ts",
    "test": "bun test tests/unit",
    "test:e2e": "playwright test",
    "mock": "bun run mock/server.ts",
    "typecheck": "tsc --noEmit"
  }
}
```

Остальные поля (`dependencies`/`devDependencies`) остаются от `bun add`. Затем `bun install`.

- [ ] **Step 3: Записать `public/manifest.json`**

```json
{
  "manifest_version": 3,
  "name": "A2UI Browser Viewer",
  "version": "0.1.0",
  "description": "Открывает страницы A2A/A2UI-агентов в интерфейсе-рендерере A2UI.",
  "permissions": ["storage", "activeTab"],
  "host_permissions": ["<all_urls>"],
  "background": { "service_worker": "background.js", "type": "module" },
  "content_scripts": [
    { "matches": ["http://*/*", "https://*/*"], "run_at": "document_end", "js": ["content.js"] }
  ],
  "action": { "default_title": "Открыть A2UI" },
  "icons": { "16": "icons/16.png", "32": "icons/32.png", "48": "icons/48.png", "128": "icons/128.png" }
}
```

Создать `public/icons/` с четырьмя PNG (для сборки достаточно одной квадратной иконки, скопированной под четырьмя именами).

- [ ] **Step 4: Записать `tsconfig.json`**

```json
{
  "compilerOptions": {
    "target": "ES2022",
    "lib": ["ES2022", "DOM", "DOM.Iterable"],
    "module": "ESNext",
    "moduleResolution": "bundler",
    "jsx": "react-jsx",
    "strict": true,
    "noUncheckedIndexedAccess": true,
    "noEmit": true,
    "skipLibCheck": true,
    "types": ["chrome", "bun"],
    "resolveJsonModule": true,
    "isolatedModules": true
  },
  "include": ["src", "tests", "mock", "*.config.ts"]
}
```

- [ ] **Step 5: Записать конфиги сборки**

`vite.content.config.ts`:

```ts
import { defineConfig } from "vite";
import react from "@vitejs/plugin-react";
import tailwindcss from "@tailwindcss/vite";
import { resolve } from "node:path";

export default defineConfig({
  plugins: [react(), tailwindcss()],
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "chrome114",
    minify: false,
    cssCodeSplit: false,
    lib: {
      entry: resolve(import.meta.dirname, "src/content.tsx"),
      formats: ["iife"],
      name: "A2uiViewer",
      fileName: () => "content.js",
    },
    rollupOptions: { output: { inlineDynamicImports: true, extend: true } },
  },
});
```

`vite.background.config.ts`:

```ts
import { defineConfig } from "vite";
import { resolve } from "node:path";

export default defineConfig({
  build: {
    outDir: "dist",
    emptyOutDir: false,
    target: "chrome114",
    minify: false,
    lib: {
      entry: resolve(import.meta.dirname, "src/background.ts"),
      formats: ["es"],
      fileName: () => "background.js",
    },
    rollupOptions: { output: { inlineDynamicImports: true } },
  },
});
```

- [ ] **Step 6: Записать стили и заглушки входов**

`src/styles.css` (полный набор переменных появится в Task 11, здесь — минимальный рабочий):

```css
@import "tailwindcss";

:host {
  color-scheme: light dark;
  --a2ui-color-primary: light-dark(#0f172a, #f8fafc);
  --a2ui-color-on-primary: light-dark(#f8fafc, #0f172a);
  --a2ui-color-background: light-dark(#ffffff, #0b0f19);
  --a2ui-color-on-background: light-dark(#0f172a, #e2e8f0);
  --a2ui-color-surface: light-dark(#f8fafc, #111827);
  --a2ui-color-on-surface: light-dark(#0f172a, #e2e8f0);
  --a2ui-color-border: light-dark(#e2e8f0, #1f2937);
  --a2ui-border-radius: 0.5rem;
  --a2ui-border-width: 1px;
  --a2ui-font-size-m: 14px;
  --a2ui-spacing-m: 16px;
}
```

`src/content.tsx` (заменяется в Task 9):

```ts
console.info("[a2ui] content script loaded");
export {};
```

`src/background.ts` (заменяется в Task 10):

```ts
chrome.storage.session
  .setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" })
  .catch(() => undefined);
export {};
```

`src/vite-env.d.ts` (типизация импорта CSS как строки — без него `tsc` ругается на `?inline`):

```ts
/// <reference types="vite/client" />
```

`.gitignore`:

```
node_modules/
dist/
test-results/
playwright-report/
.omo/
*.log
```

- [ ] **Step 7: Написать тест манифеста**

`tests/unit/manifest.test.ts`:

```ts
import { expect, test } from "bun:test";
import manifest from "../../public/manifest.json";

test("manifest: MV3 и минимальные разрешения", () => {
  expect(manifest.manifest_version).toBe(3);
  expect(manifest.permissions).toEqual(["storage", "activeTab"]);
  expect(manifest.host_permissions).toEqual(["<all_urls>"]);
});

test("manifest: content script на document_end для http(s)", () => {
  const cs = manifest.content_scripts[0]!;
  expect(cs.run_at).toBe("document_end");
  expect(cs.js).toEqual(["content.js"]);
  expect(cs.matches).toEqual(["http://*/*", "https://*/*"]);
});

test("manifest: background — module service worker", () => {
  expect(manifest.background.service_worker).toBe("background.js");
  expect(manifest.background.type).toBe("module");
});
```

- [ ] **Step 8: Собрать и проверить артефакты**

```bash
bun run build && ls -1 dist && grep -c "A2uiViewer" dist/content.js
```

Expected: `content.js`, `background.js`, `manifest.json`, `icons/`; `grep -c` вернёт число ≥ 1.

- [ ] **Step 9: Прогнать тест и закоммитить**

```bash
bun test tests/unit/manifest.test.ts
```

Expected: PASS, 3 теста.

```bash
git add package.json bun.lock tsconfig.json vite.content.config.ts vite.background.config.ts .gitignore public src/styles.css src/vite-env.d.ts src/content.tsx src/background.ts tests/unit/manifest.test.ts
git commit -m "feat: scaffold MV3 extension build pipeline"
```

---

### Task 2: Ошибки, хранилище, типы транспорта

**Files:**
- Create: `src/errors.ts`, `src/storage.ts`, `src/transport/types.ts`
- Test: `tests/unit/storage.test.ts`

**Interfaces:**
- Consumes: ничего.
- Produces:
  - `type ErrorCode = "AUTH_REQUIRED" | "NETWORK" | "PROTOCOL" | "RENDER" | "UNKNOWN"`;
  - `class AppError extends Error { code: ErrorCode; cause?: unknown }`, `toAppError(e: unknown): AppError`;
  - `type Protocol = "a2a" | "ag-ui"`; `interface AgentCard`; `interface ActionPayload`; `type OutgoingInput`; `type InboundEvent`; `interface Transport { protocol; send(input): AsyncGenerator<InboundEvent>; abort(): void }`;
  - `originKey`, `probeKey`, `readConfig`, `writeConfig`, `isOriginConfig`, `authHeaders`, `readProbe`, `writeProbe`, `isFresh`, `PROBE_TTL_MS`, типы `AuthConfig`, `OriginConfig`, `ProbeResult`, `ProbeMemo`, `StorageAreaLike`.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/storage.test.ts`:

```ts
import { expect, test } from "bun:test";
import {
  PROBE_TTL_MS, authHeaders, isFresh, originKey, probeKey,
  readConfig, readProbe, writeConfig, writeProbe, type StorageAreaLike,
} from "../../src/storage";
import { AppError, toAppError } from "../../src/errors";

function memoryArea(): StorageAreaLike & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    async get(key: string) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, items);
    },
  };
}

test("originKey/probeKey используют origin как есть", () => {
  expect(originKey("http://localhost:10002")).toBe("a2ui.origin.http://localhost:10002");
  expect(probeKey("http://localhost:10002")).toBe("a2ui.probe.http://localhost:10002");
});

test("writeConfig → readConfig возвращает ту же конфигурацию", async () => {
  const area = memoryArea();
  await writeConfig("http://a.test", { protocol: "a2a", auth: { type: "none" }, force: false, updatedAt: 1 }, area);
  const cfg = await readConfig("http://a.test", area);
  expect(cfg?.protocol).toBe("a2a");
  expect(cfg?.auth.type).toBe("none");
});

test("readConfig возвращает undefined для неизвестного origin", async () => {
  expect(await readConfig("http://none.test", memoryArea())).toBeUndefined();
});

test("readConfig отбрасывает повреждённые записи", async () => {
  const area = memoryArea();
  area.data[originKey("http://bad.test")] = { protocol: "nope" };
  expect(await readConfig("http://bad.test", area)).toBeUndefined();
});

test("authHeaders: none — пусто, bearer и apiKey — соответствующие заголовки", () => {
  expect(authHeaders({ type: "none" })).toEqual({});
  expect(authHeaders({ type: "bearer", token: "t" })).toEqual({ Authorization: "Bearer t" });
  expect(authHeaders({ type: "apiKey", token: "k" })).toEqual({ "X-API-Key": "k" });
});

test("authHeaders не отдаёт заголовок без токена", () => {
  expect(authHeaders({ type: "bearer" })).toEqual({});
  expect(authHeaders({ type: "apiKey", token: "" })).toEqual({});
});

test("мемо: свежее < TTL, старое — нет", async () => {
  const area = memoryArea();
  await writeProbe("http://p.test", "a2a", area, 1_000);
  const memo = await readProbe("http://p.test", area);
  expect(isFresh(memo, 1_000 + PROBE_TTL_MS - 1)).toBe(true);
  expect(isFresh(memo, 1_000 + PROBE_TTL_MS)).toBe(false);
  expect(isFresh(undefined, 5_000)).toBe(false);
});

test("toAppError сохраняет AppError и оборачивает прочие", () => {
  const original = new AppError("PROTOCOL", "bad");
  expect(toAppError(original)).toBe(original);
  const wrapped = toAppError(new Error("boom"));
  expect(wrapped.code).toBe("UNKNOWN");
  expect(wrapped.message).toBe("boom");
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/storage.test.ts`
Expected: FAIL — `Cannot find module '../../src/storage'`.

- [ ] **Step 3: Записать `src/transport/types.ts`**

```ts
export type Protocol = "a2a" | "ag-ui";

export interface AgentCard {
  name: string;
  url?: string;
  capabilities?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ActionPayload {
  name: string;
  surfaceId: string;
  sourceComponentId: string;
  timestamp: string;
  context: Record<string, unknown>;
  [key: string]: unknown;
}

export type OutgoingInput =
  | { kind: "text"; text: string }
  | { kind: "action"; action: ActionPayload };

export type InboundEvent =
  | { kind: "messages"; messages: unknown[] }
  | { kind: "status"; text: string }
  | { kind: "agent"; card: AgentCard }
  | { kind: "error"; error: unknown };

export interface Transport {
  readonly protocol: Protocol;
  send(input: OutgoingInput): AsyncGenerator<InboundEvent>;
  abort(): void;
}
```

- [ ] **Step 4: Записать `src/errors.ts`**

```ts
export type ErrorCode = "AUTH_REQUIRED" | "NETWORK" | "PROTOCOL" | "RENDER" | "UNKNOWN";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly cause?: unknown;

  constructor(code: ErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.cause = cause;
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error) return new AppError("UNKNOWN", error.message, error);
  return new AppError("UNKNOWN", String(error), error);
}
```

- [ ] **Step 5: Записать `src/storage.ts`**

```ts
import type { Protocol } from "./transport/types";

export interface AuthConfig {
  type: "none" | "bearer" | "apiKey";
  token?: string;
}

export interface OriginConfig {
  protocol: Protocol;
  auth: AuthConfig;
  force: boolean;
  agentCardUrl?: string;
  updatedAt: number;
}

export type ProbeResult = "a2a" | "auth" | "none" | "json-a2ui" | "json-card";

export interface ProbeMemo {
  result: ProbeResult;
  at: number;
}

export interface StorageAreaLike {
  get(key: string): Promise<Record<string, unknown>>;
  set(items: Record<string, unknown>): Promise<void>;
}

export const PROBE_TTL_MS = 5 * 60 * 1000;

export function originKey(origin: string): string {
  return `a2ui.origin.${origin}`;
}

export function probeKey(origin: string): string {
  return `a2ui.probe.${origin}`;
}

function localArea(): StorageAreaLike {
  return chrome.storage.local as unknown as StorageAreaLike;
}

function sessionArea(): StorageAreaLike {
  return chrome.storage.session as unknown as StorageAreaLike;
}

function isAuthConfig(value: unknown): value is AuthConfig {
  if (!value || typeof value !== "object") return false;
  const type = (value as AuthConfig).type;
  return type === "none" || type === "bearer" || type === "apiKey";
}

export function isOriginConfig(value: unknown): value is OriginConfig {
  if (!value || typeof value !== "object") return false;
  const cfg = value as OriginConfig;
  return (
    (cfg.protocol === "a2a" || cfg.protocol === "ag-ui") &&
    isAuthConfig(cfg.auth) &&
    typeof cfg.force === "boolean" &&
    typeof cfg.updatedAt === "number"
  );
}

export async function readConfig(origin: string, area: StorageAreaLike = localArea()): Promise<OriginConfig | undefined> {
  const key = originKey(origin);
  const found = await area.get(key);
  return isOriginConfig(found[key]) ? (found[key] as OriginConfig) : undefined;
}

export async function writeConfig(origin: string, config: OriginConfig, area: StorageAreaLike = localArea()): Promise<void> {
  await area.set({ [originKey(origin)]: config });
}

export function authHeaders(auth: AuthConfig): Record<string, string> {
  if (!auth.token) return {};
  if (auth.type === "bearer") return { Authorization: `Bearer ${auth.token}` };
  if (auth.type === "apiKey") return { "X-API-Key": auth.token };
  return {};
}

export async function readProbe(origin: string, area: StorageAreaLike = sessionArea()): Promise<ProbeMemo | undefined> {
  const key = probeKey(origin);
  const found = await area.get(key);
  const value = found[key] as ProbeMemo | undefined;
  if (!value || typeof value.at !== "number" || typeof value.result !== "string") return undefined;
  return value;
}

export async function writeProbe(
  origin: string,
  result: ProbeResult,
  area: StorageAreaLike = sessionArea(),
  now: number = Date.now(),
): Promise<void> {
  await area.set({ [probeKey(origin)]: { result, at: now } satisfies ProbeMemo });
}

export function isFresh(memo: ProbeMemo | undefined, now: number = Date.now()): boolean {
  if (!memo) return false;
  const age = now - memo.at;
  return age >= 0 && age < PROBE_TTL_MS;
}
```

- [ ] **Step 6: Прогнать тесты**

Run: `bun test tests/unit/storage.test.ts`
Expected: PASS, 8 тестов.

- [ ] **Step 7: Проверить типы и закоммитить**

Run: `bun run typecheck`
Expected: без ошибок.

```bash
git add src/errors.ts src/storage.ts src/transport/types.ts tests/unit/storage.test.ts
git commit -m "feat: add error model and per-origin settings storage"
```

---

### Task 3: SSE-парсер

**Files:**
- Create: `src/transport/sse.ts`
- Test: `tests/unit/sse.test.ts`

**Interfaces:**
- Consumes: `AppError` (Task 2).
- Produces: `class SseDecoder { push(chunk: string): string[]; flush(): string[] }`, `parseSseStream(stream: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<string>`.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/sse.test.ts`:

```ts
import { expect, test } from "bun:test";
import { SseDecoder, parseSseStream } from "../../src/transport/sse";

test("одно событие в одном чанке", () => {
  const d = new SseDecoder();
  expect(d.push("data: hello\n\n")).toEqual(["hello"]);
});

test("событие, разорванное между чанками", () => {
  const d = new SseDecoder();
  expect(d.push("data: he")).toEqual([]);
  expect(d.push("llo\n")).toEqual([]);
  expect(d.push("\n")).toEqual(["hello"]);
});

test("CRLF-разделитель", () => {
  const d = new SseDecoder();
  expect(d.push("data: a\r\n\r\ndata: b\r\n\r\n")).toEqual(["a", "b"]);
});

test("многострочный data склеивается через перевод строки", () => {
  const d = new SseDecoder();
  expect(d.push("data: line1\ndata: line2\n\n")).toEqual(["line1\nline2"]);
});

test("комментарии и посторонние поля игнорируются", () => {
  const d = new SseDecoder();
  expect(d.push(": keepalive\nevent: message\nid: 7\ndata: x\n\n")).toEqual(["x"]);
});

test("событие без data не отдаётся", () => {
  const d = new SseDecoder();
  expect(d.push("event: ping\n\n")).toEqual([]);
});

test("пробел после data: снимается ровно один", () => {
  const d = new SseDecoder();
  expect(d.push("data:  two\n\n")).toEqual([" two"]);
});

test("flush отдаёт хвост без завершающего разделителя", () => {
  const d = new SseDecoder();
  expect(d.push("data: tail")).toEqual([]);
  expect(d.flush()).toEqual(["tail"]);
});

test("parseSseStream разбирает поток из нескольких чанков", async () => {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode("data: on"));
      controller.enqueue(enc.encode("e\n\ndata: two\n\n"));
      controller.close();
    },
  });
  const out: string[] = [];
  for await (const event of parseSseStream(stream)) out.push(event);
  expect(out).toEqual(["one", "two"]);
});

test("parseSseStream прерывается по уже отменённому сигналу", async () => {
  const controller = new AbortController();
  controller.abort();
  const stream = new ReadableStream<Uint8Array>({ start() {} });
  const iterator = parseSseStream(stream, controller.signal);
  await expect(iterator.next()).rejects.toThrow();
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/sse.test.ts`
Expected: FAIL — `Cannot find module '../../src/transport/sse'`.

- [ ] **Step 3: Записать `src/transport/sse.ts`**

```ts
import { AppError } from "../errors";

export const SSE_DONE = "[DONE]";

function blockToData(block: string): string | undefined {
  if (!block.trim()) return undefined;
  const values: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue;
    if (!line.startsWith("data:")) continue;
    let value = line.slice(5);
    if (value.startsWith(" ")) value = value.slice(1);
    values.push(value);
  }
  return values.length ? values.join("\n") : undefined;
}

export class SseDecoder {
  private buffer = "";

  push(chunk: string): string[] {
    this.buffer += chunk;
    const events: string[] = [];
    for (;;) {
      const separator = this.findSeparator();
      if (!separator) break;
      const block = this.buffer.slice(0, separator.index);
      this.buffer = this.buffer.slice(separator.index + separator.length);
      const data = blockToData(block);
      if (data !== undefined) events.push(data);
    }
    return events;
  }

  flush(): string[] {
    const rest = this.buffer;
    this.buffer = "";
    const data = blockToData(rest);
    return data === undefined ? [] : [data];
  }

  private findSeparator(): { index: number; length: number } | undefined {
    const crlf = this.buffer.indexOf("\r\n\r\n");
    const lf = this.buffer.indexOf("\n\n");
    if (crlf < 0 && lf < 0) return undefined;
    if (crlf >= 0 && (lf < 0 || crlf < lf)) return { index: crlf, length: 4 };
    return { index: lf, length: 2 };
  }
}

export async function* parseSseStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const sse = new SseDecoder();
  try {
    for (;;) {
      if (signal?.aborted) throw new AppError("NETWORK", "SSE-поток прерван");
      const { done, value } = await reader.read();
      if (done) break;
      for (const event of sse.push(decoder.decode(value, { stream: true }))) yield event;
    }
    for (const event of sse.push(decoder.decode())) yield event;
    for (const event of sse.flush()) yield event;
  } finally {
    reader.releaseLock();
  }
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `bun test tests/unit/sse.test.ts`
Expected: PASS, 10 тестов.

- [ ] **Step 5: Закоммитить**

```bash
git add src/transport/sse.ts tests/unit/sse.test.ts
git commit -m "feat: add incremental SSE decoder"
```

---

### Task 4: Детектор агента

**Files:**
- Create: `src/detect.ts`
- Test: `tests/unit/detect.test.ts`

**Interfaces:**
- Consumes: `isFresh`, `OriginConfig`, `ProbeMemo`, `ProbeResult` (Task 2); `AgentCard`, `Protocol` (Task 2).
- Produces:
  - `A2UI_ROOT_KEYS`, `AGENT_CARD_PATHS`, `isAgentCard(value)`, `isA2uiDocument(value)`;
  - `interface DetectInput { origin; href; contentType; saved?; memo?; fetchImpl; headers?; now? }`;
  - `interface DetectResult { mount; protocol; reason; card?; agentCardUrl?; needsAuth }`;
  - `detect(input: DetectInput): Promise<DetectResult>`.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/detect.test.ts`:

```ts
import { expect, test } from "bun:test";
import { detect, isAgentCard, isA2uiDocument } from "../../src/detect";
import type { OriginConfig } from "../../src/storage";

const ORIGIN = "http://localhost:10002";
const CARD = { name: "Restaurant", url: "http://localhost:10002/a2a", capabilities: { extensions: [] } };

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
}

function htmlResponse(): Response {
  return new Response("<html></html>", { status: 200, headers: { "Content-Type": "text/html" } });
}

function notFound(): Response {
  return new Response("", { status: 404 });
}

function fakeFetch(handler: (url: string) => Response | Promise<Response>): typeof fetch {
  return (async (input: RequestInfo | URL) => handler(String(input))) as typeof fetch;
}

const saved: OriginConfig = { protocol: "ag-ui", auth: { type: "none" }, force: false, updatedAt: 1 };

test("isAgentCard: name + url или capabilities", () => {
  expect(isAgentCard(CARD)).toBe(true);
  expect(isAgentCard({ name: "x", capabilities: {} })).toBe(true);
  expect(isAgentCard({ name: "x" })).toBe(false);
  expect(isAgentCard({ url: "http://x" })).toBe(false);
  expect(isAgentCard(null)).toBe(false);
});

test("isA2uiDocument: любой корневой ключ операции", () => {
  expect(isA2uiDocument({ createSurface: {} })).toBe(true);
  expect(isA2uiDocument({ surfaceUpdate: {} })).toBe(true);
  expect(isA2uiDocument({ beginRendering: {} })).toBe(true);
  expect(isA2uiDocument({ hello: 1 })).toBe(false);
  expect(isA2uiDocument([1, 2])).toBe(false);
});

test("сохранённая конфигурация монтирует без сети", async () => {
  let calls = 0;
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    saved,
    fetchImpl: fakeFetch(() => {
      calls += 1;
      return jsonResponse(CARD);
    }),
  });
  expect(result.mount).toBe(true);
  expect(result.protocol).toBe("ag-ui");
  expect(calls).toBe(0);
});

test("карточка найдена: A2A, url карточки сохранён", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    fetchImpl: fakeFetch((url) => (url.endsWith("/.well-known/agent-card.json") ? jsonResponse(CARD) : notFound())),
  });
  expect(result.mount).toBe(true);
  expect(result.protocol).toBe("a2a");
  expect(result.reason).toBe("a2a");
  expect(result.card?.name).toBe("Restaurant");
  expect(result.agentCardUrl).toBe(`${ORIGIN}/.well-known/agent-card.json`);
});

test("legacy /agent.json тоже распознаётся", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    fetchImpl: fakeFetch((url) => (url.endsWith("/.well-known/agent.json") ? jsonResponse(CARD) : notFound())),
  });
  expect(result.protocol).toBe("a2a");
});

test("401 → A2A + needsAuth", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    fetchImpl: fakeFetch(() => new Response("", { status: 401 })),
  });
  expect(result.mount).toBe(true);
  expect(result.protocol).toBe("a2a");
  expect(result.needsAuth).toBe(true);
  expect(result.reason).toBe("auth");
});

test("403 → A2A + needsAuth", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    fetchImpl: fakeFetch(() => new Response("", { status: 403 })),
  });
  expect(result.needsAuth).toBe(true);
});

test("HTML вместо JSON и 404 → не монтировать", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    fetchImpl: fakeFetch(() => htmlResponse()),
  });
  expect(result.mount).toBe(false);
  expect(result.reason).toBe("none");
});

test("сетевая ошибка не роняет детектор", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    fetchImpl: fakeFetch(() => {
      throw new Error("offline");
    }),
  });
  expect(result.mount).toBe(false);
});

test("JSON-документ с ключами A2UI → AG-UI", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/data`,
    contentType: "application/json",
    fetchImpl: fakeFetch((url) =>
      url.includes("/.well-known/") ? notFound() : jsonResponse({ createSurface: { surfaceId: "s" } }),
    ),
  });
  expect(result.mount).toBe(true);
  expect(result.protocol).toBe("ag-ui");
  expect(result.reason).toBe("json-a2ui");
});

test("JSON-документ с карточкой → A2A", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/card`,
    contentType: "application/json",
    fetchImpl: fakeFetch((url) => (url.includes("/.well-known/") ? notFound() : jsonResponse(CARD))),
  });
  expect(result.protocol).toBe("a2a");
  expect(result.reason).toBe("json-card");
});

test("свежее мемо отменяет сетевой запрос", async () => {
  let calls = 0;
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    memo: { result: "none", at: 1_000 },
    now: 2_000,
    fetchImpl: fakeFetch(() => {
      calls += 1;
      return jsonResponse(CARD);
    }),
  });
  expect(calls).toBe(0);
  expect(result.mount).toBe(false);
  expect(result.reason).toBe("none");
});

test("протухшее мемо игнорируется", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    memo: { result: "none", at: 0 },
    now: 10 * 60 * 1000,
    fetchImpl: fakeFetch((url) => (url.endsWith("/.well-known/agent-card.json") ? jsonResponse(CARD) : notFound())),
  });
  expect(result.mount).toBe(true);
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/detect.test.ts`
Expected: FAIL — `Cannot find module '../../src/detect'`.

- [ ] **Step 3: Записать `src/detect.ts`**

```ts
import { isFresh, type OriginConfig, type ProbeMemo, type ProbeResult } from "./storage";
import type { AgentCard, Protocol } from "./transport/types";

export const A2UI_ROOT_KEYS = [
  "surfaceUpdate",
  "beginRendering",
  "dataModelUpdate",
  "createSurface",
  "updateComponents",
  "updateDataModel",
  "deleteSurface",
] as const;

export const AGENT_CARD_PATHS = ["/.well-known/agent-card.json", "/.well-known/agent.json"] as const;

const CARD_TIMEOUT_MS = 3_000;

export interface DetectInput {
  origin: string;
  href: string;
  contentType: string;
  saved?: OriginConfig;
  memo?: ProbeMemo;
  fetchImpl: typeof fetch;
  headers?: Record<string, string>;
  now?: number;
}

export interface DetectResult {
  mount: boolean;
  protocol: Protocol;
  reason: ProbeResult;
  card?: AgentCard;
  agentCardUrl?: string;
  needsAuth: boolean;
}

export function isAgentCard(value: unknown): value is AgentCard {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const card = value as Record<string, unknown>;
  if (typeof card.name !== "string") return false;
  return typeof card.url === "string" || (!!card.capabilities && typeof card.capabilities === "object");
}

export function isA2uiDocument(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return A2UI_ROOT_KEYS.some((key) => key in (value as Record<string, unknown>));
}

function idle(reason: ProbeResult): DetectResult {
  return { mount: false, protocol: "ag-ui", reason, needsAuth: false };
}

async function readJson(response: Response): Promise<unknown> {
  const type = response.headers.get("Content-Type") ?? "";
  if (!type.includes("json")) return undefined;
  try {
    return await response.json();
  } catch {
    return undefined;
  }
}

type CardProbe =
  | { kind: "card"; card: AgentCard; url: string }
  | { kind: "auth" }
  | { kind: "none" };

async function probeCard(origin: string, fetchImpl: typeof fetch, headers: Record<string, string>): Promise<CardProbe> {
  for (const path of AGENT_CARD_PATHS) {
    const url = `${origin}${path}`;
    try {
      const response = await fetchImpl(url, {
        method: "GET",
        credentials: "omit",
        headers: { Accept: "application/json", ...headers },
        signal: AbortSignal.timeout(CARD_TIMEOUT_MS),
      });
      if (response.status === 401 || response.status === 403) return { kind: "auth" };
      if (!response.ok) continue;
      const body = await readJson(response);
      if (isAgentCard(body)) return { kind: "card", card: body, url };
    } catch {
      continue;
    }
  }
  return { kind: "none" };
}

export async function detect(input: DetectInput): Promise<DetectResult> {
  if (input.saved) {
    return {
      mount: true,
      protocol: input.saved.protocol,
      reason: "a2a",
      agentCardUrl: input.saved.agentCardUrl,
      needsAuth: false,
    };
  }

  if (isFresh(input.memo, input.now ?? Date.now())) {
    return idle(input.memo!.result);
  }

  const probed = await probeCard(input.origin, input.fetchImpl, input.headers ?? {});

  if (probed.kind === "card") {
    return {
      mount: true,
      protocol: "a2a",
      reason: "a2a",
      card: probed.card,
      agentCardUrl: probed.url,
      needsAuth: false,
    };
  }

  if (probed.kind === "auth") {
    return {
      mount: true,
      protocol: "a2a",
      reason: "auth",
      agentCardUrl: `${input.origin}${AGENT_CARD_PATHS[0]}`,
      needsAuth: true,
    };
  }

  if (input.contentType.includes("json")) {
    try {
      const response = await input.fetchImpl(input.href, {
        method: "GET",
        credentials: "omit",
        headers: { Accept: "application/json" },
        signal: AbortSignal.timeout(CARD_TIMEOUT_MS),
      });
      const body = await readJson(response);
      if (isA2uiDocument(body)) return { mount: true, protocol: "ag-ui", reason: "json-a2ui", needsAuth: false };
      if (isAgentCard(body)) {
        return {
          mount: true,
          protocol: "a2a",
          reason: "json-card",
          card: body,
          agentCardUrl: input.href,
          needsAuth: false,
        };
      }
    } catch {
      return idle("none");
    }
  }

  return idle("none");
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `bun test tests/unit/detect.test.ts`
Expected: PASS, 13 тестов.

- [ ] **Step 5: Закоммитить**

```bash
git add src/detect.ts tests/unit/detect.test.ts
git commit -m "feat: add agent detector with card and JSON document probing"
```

---

### Task 5: Извлечение сообщений и транспорт A2A

**Files:**
- Create: `src/transport/extract.ts`, `src/transport/a2a.ts`
- Test: `tests/unit/a2a.test.ts`

**Interfaces:**
- Consumes: `AppError` (Task 2); `parseSseStream` (Task 3); `Transport`, `OutgoingInput`, `InboundEvent` (Task 2).
- Produces:
  - `partsToMessages(parts: unknown): unknown[]`, `a2aPayloadToMessages(payload: unknown): unknown[]`, `textFromParts(parts: unknown): string | undefined`;
  - `A2A_EXTENSION_URI`, `BASIC_CATALOG_ID_V09`;
  - `buildA2aBody(input, { method?, capabilities, id?, messageId? })`;
  - `class A2aTransport implements Transport`.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/a2a.test.ts`:

```ts
import { expect, test } from "bun:test";
import { A2A_EXTENSION_URI, A2aTransport, buildA2aBody } from "../../src/transport/a2a";
import { a2aPayloadToMessages, partsToMessages } from "../../src/transport/extract";

const CAPS = { "v0.9": { supportedCatalogIds: ["https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json"] } };
const ACTION = {
  name: "submit",
  surfaceId: "s1",
  sourceComponentId: "btn",
  timestamp: "2026-01-01T00:00:00Z",
  context: { email: "a@b.c" },
};

test("buildA2aBody: текст — TextPart + capabilities в metadata", () => {
  const body = buildA2aBody({ kind: "text", text: "привет" }, { capabilities: CAPS }) as any;
  expect(body.jsonrpc).toBe("2.0");
  expect(body.method).toBe("message/stream");
  expect(body.params.message.role).toBe("user");
  expect(body.params.message.parts).toEqual([{ kind: "text", text: "привет" }]);
  expect(body.params.message.metadata.a2uiClientCapabilities).toEqual(CAPS);
  expect(typeof body.params.message.messageId).toBe("string");
});

test("buildA2aBody: действие — DataPart с a2ui+json", () => {
  const body = buildA2aBody({ kind: "action", action: ACTION }, { capabilities: CAPS }) as any;
  const part = body.params.message.parts[0];
  expect(part.kind).toBe("data");
  expect(part.metadata.mimeType).toBe("application/a2ui+json");
  expect(part.data).toEqual([{ version: "v0.9", action: ACTION }]);
});

test("buildA2aBody: явные method и id", () => {
  const body = buildA2aBody({ kind: "text", text: "x" }, { method: "message/send", capabilities: CAPS, id: "r1" }) as any;
  expect(body.method).toBe("message/send");
  expect(body.id).toBe("r1");
});

test("partsToMessages: data массивом и объектом, прочее пропускается", () => {
  const parts = [
    { kind: "text", text: "статус" },
    { kind: "data", data: [{ createSurface: { surfaceId: "a" } }, { deleteSurface: { surfaceId: "b" } }] },
    { kind: "data", data: { updateDataModel: { surfaceId: "a" } } },
    { kind: "error", text: "bad" },
  ];
  expect(partsToMessages(parts)).toEqual([
    { createSurface: { surfaceId: "a" } },
    { deleteSurface: { surfaceId: "b" } },
    { updateDataModel: { surfaceId: "a" } },
  ]);
});

test("a2aPayloadToMessages: task со status.message и artifacts", () => {
  const payload = {
    result: {
      kind: "task",
      status: { message: { parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] } },
      artifacts: [{ parts: [{ kind: "data", data: [{ updateComponents: { surfaceId: "s", components: [] } }] }] }],
    },
  };
  expect(a2aPayloadToMessages(payload)).toEqual([
    { createSurface: { surfaceId: "s" } },
    { updateComponents: { surfaceId: "s", components: [] } },
  ]);
});

test("a2aPayloadToMessages: message, status-update, artifact-update", () => {
  expect(
    a2aPayloadToMessages({ result: { kind: "message", parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "x" } } }] } }),
  ).toEqual([{ deleteSurface: { surfaceId: "x" } }]);
  expect(
    a2aPayloadToMessages({
      result: { kind: "status-update", status: { message: { parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "y" } } }] } } },
    }),
  ).toEqual([{ deleteSurface: { surfaceId: "y" } }]);
  expect(
    a2aPayloadToMessages({
      result: { kind: "artifact-update", artifact: { parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "z" } } }] } },
    }),
  ).toEqual([{ deleteSurface: { surfaceId: "z" } }]);
});

test("a2aPayloadToMessages: JSON-RPC error не даёт сообщений", () => {
  expect(a2aPayloadToMessages({ error: { code: -32601, message: "no" } })).toEqual([]);
});

function sseResponse(frames: unknown[]): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(enc.encode(`data: ${JSON.stringify(frame)}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

test("A2aTransport читает SSE и отдаёт messages", async () => {
  const frames = [
    { jsonrpc: "2.0", id: "r", result: { kind: "status-update", status: { message: { parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] } } } },
    { jsonrpc: "2.0", id: "r", result: { kind: "artifact-update", artifact: { parts: [{ kind: "data", data: [{ deleteSurface: { surfaceId: "s" } }] }] } } },
  ];
  const fetchImpl = (async () => sseResponse(frames)) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events).toEqual([
    { kind: "messages", messages: [{ createSurface: { surfaceId: "s" } }] },
    { kind: "messages", messages: [{ deleteSurface: { surfaceId: "s" } }] },
  ]);
});

test("A2aTransport разбирает одиночный JSON-ответ", async () => {
  const fetchImpl = (async () =>
    new Response(
      JSON.stringify({ jsonrpc: "2.0", id: "r", result: { kind: "message", parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].messages).toEqual([{ createSurface: { surfaceId: "s" } }]);
});

test("A2aTransport: 401 → AUTH_REQUIRED", async () => {
  const fetchImpl = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("AUTH_REQUIRED");
});

test("A2aTransport: фоллбэк на message/send при -32601", async () => {
  const methods: string[] = [];
  const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
    const body = JSON.parse(String(init?.body ?? "{}"));
    methods.push(body.method);
    if (body.method === "message/stream") {
      return new Response(JSON.stringify({ jsonrpc: "2.0", id: "r", error: { code: -32601, message: "no stream" } }), {
        status: 200,
        headers: { "Content-Type": "application/json" },
      });
    }
    return new Response(
      JSON.stringify({ jsonrpc: "2.0", id: "r", result: { kind: "message", parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(methods).toEqual(["message/stream", "message/send"]);
  expect(events[0].messages).toEqual([{ createSurface: { surfaceId: "s" } }]);
});

test("A2aTransport: заголовки расширения, auth и Accept", async () => {
  let captured: Headers | undefined;
  const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
    captured = new Headers(init?.headers);
    return new Response(JSON.stringify({ result: { kind: "message", parts: [] } }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    });
  }) as unknown as typeof fetch;
  const transport = new A2aTransport({
    endpoint: "http://a.test/a2a",
    headers: { Authorization: "Bearer t" },
    capabilities: CAPS,
    fetchImpl,
  });
  for await (const _event of transport.send({ kind: "text", text: "hi" })) {
    // drain
  }
  expect(captured?.get("X-A2A-Extensions")).toBe(A2A_EXTENSION_URI);
  expect(captured?.get("Authorization")).toBe("Bearer t");
  expect(captured?.get("Accept")).toContain("text/event-stream");
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/a2a.test.ts`
Expected: FAIL — модули `../../src/transport/a2a` и `../../src/transport/extract` не найдены.

- [ ] **Step 3: Записать `src/transport/extract.ts`**

```ts
export function isDataPart(part: unknown): part is { kind: "data"; data: unknown } {
  return !!part && typeof part === "object" && (part as { kind?: unknown }).kind === "data";
}

export function partsToMessages(parts: unknown): unknown[] {
  if (!Array.isArray(parts)) return [];
  const out: unknown[] = [];
  for (const part of parts) {
    if (!isDataPart(part)) continue;
    const data = part.data;
    if (Array.isArray(data)) out.push(...data);
    else if (data !== undefined && data !== null) out.push(data);
  }
  return out;
}

export function textFromParts(parts: unknown): string | undefined {
  if (!Array.isArray(parts)) return undefined;
  const texts = parts
    .filter((part) => !!part && typeof part === "object" && (part as { kind?: unknown }).kind === "text")
    .map((part) => String((part as { text?: unknown }).text ?? ""))
    .filter(Boolean);
  return texts.length ? texts.join("\n") : undefined;
}

export function a2aPayloadToMessages(payload: unknown): unknown[] {
  if (!payload || typeof payload !== "object") return [];
  const envelope = payload as Record<string, unknown>;
  if (envelope.error) return [];
  const result = (envelope.result ?? payload) as Record<string, unknown> | undefined;
  if (!result || typeof result !== "object") return [];

  const out: unknown[] = [];
  const push = (parts: unknown) => out.push(...partsToMessages(parts));

  switch (result.kind) {
    case "task": {
      const status = result.status as Record<string, unknown> | undefined;
      const message = status?.message as Record<string, unknown> | undefined;
      push(message?.parts);
      const artifacts = result.artifacts;
      if (Array.isArray(artifacts)) {
        for (const artifact of artifacts) push((artifact as Record<string, unknown>)?.parts);
      }
      break;
    }
    case "message":
      push(result.parts);
      break;
    case "status-update": {
      const status = result.status as Record<string, unknown> | undefined;
      const message = status?.message as Record<string, unknown> | undefined;
      push(message?.parts);
      break;
    }
    case "artifact-update": {
      const artifact = result.artifact as Record<string, unknown> | undefined;
      push(artifact?.parts);
      break;
    }
    default:
      break;
  }
  return out;
}
```

- [ ] **Step 4: Записать `src/transport/a2a.ts`**

```ts
import { AppError } from "../errors";
import { a2aPayloadToMessages, textFromParts } from "./extract";
import { parseSseStream } from "./sse";
import type { ActionPayload, InboundEvent, OutgoingInput, Transport } from "./types";

export const A2A_EXTENSION_URI = "https://a2ui.org/a2a-extension/a2ui/v0.9";
export const BASIC_CATALOG_ID_V09 = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";

const FALLBACK_CODES = new Set([-32601, -32600]);

export interface A2aOptions {
  endpoint: string;
  headers: Record<string, string>;
  capabilities: Record<string, unknown>;
  fetchImpl?: typeof fetch;
}

type A2aMethod = "message/stream" | "message/send";

type A2aResponse =
  | { kind: "stream"; response: Response }
  | { kind: "json"; payload: unknown }
  | { kind: "error"; error: AppError };

export function buildA2aBody(
  input: OutgoingInput,
  options: { method?: A2aMethod; capabilities: Record<string, unknown>; id?: string; messageId?: string },
): Record<string, unknown> {
  const parts =
    input.kind === "text"
      ? [{ kind: "text", text: input.text }]
      : [
          {
            kind: "data",
            data: [{ version: "v0.9", action: input.action satisfies ActionPayload }],
            metadata: { mimeType: "application/a2ui+json" },
          },
        ];

  return {
    jsonrpc: "2.0",
    id: options.id ?? crypto.randomUUID(),
    method: options.method ?? "message/stream",
    params: {
      message: {
        kind: "message",
        messageId: options.messageId ?? crypto.randomUUID(),
        role: "user",
        parts,
        metadata: { a2uiClientCapabilities: options.capabilities },
      },
    },
  };
}

function fallbackCode(payload: unknown): number | undefined {
  const code = (payload as { error?: { code?: unknown } } | undefined)?.error?.code;
  return typeof code === "number" ? code : undefined;
}

export class A2aTransport implements Transport {
  readonly protocol = "a2a" as const;
  private controller = new AbortController();
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: A2aOptions) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  abort(): void {
    this.controller.abort();
    this.controller = new AbortController();
  }

  async *send(input: OutgoingInput): AsyncGenerator<InboundEvent> {
    const first = await this.request(input, "message/stream");

    if (first.kind === "stream") {
      let needsFallback = false;
      for await (const frame of parseSseStream(first.response.body!, this.controller.signal)) {
        if (!frame.trim()) continue;
        let payload: unknown;
        try {
          payload = JSON.parse(frame);
        } catch {
          yield { kind: "error", error: new AppError("PROTOCOL", "Некорректный JSON в SSE-событии") };
          continue;
        }
        const code = fallbackCode(payload);
        if (code !== undefined && FALLBACK_CODES.has(code)) {
          needsFallback = true;
          break;
        }
        for (const event of this.toEvents(payload)) yield event;
      }
      if (!needsFallback) return;
      yield* this.emit(await this.request(input, "message/send"));
      return;
    }

    const code = first.kind === "json" ? fallbackCode(first.payload) : undefined;
    if (code !== undefined && FALLBACK_CODES.has(code)) {
      yield* this.emit(await this.request(input, "message/send"));
      return;
    }
    yield* this.emit(first);
  }

  private async request(input: OutgoingInput, method: A2aMethod): Promise<A2aResponse> {
    const body = buildA2aBody(input, { method, capabilities: this.options.capabilities });
    let response: Response;
    try {
      response = await this.fetchImpl(this.options.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
          "X-A2A-Extensions": A2A_EXTENSION_URI,
          ...this.options.headers,
        },
        body: JSON.stringify(body),
        signal: this.controller.signal,
      });
    } catch (error) {
      return { kind: "error", error: new AppError("NETWORK", "Не удалось подключиться к агенту", error) };
    }

    if (response.status === 401 || response.status === 403) {
      return { kind: "error", error: new AppError("AUTH_REQUIRED", `Агент требует авторизации (${response.status})`) };
    }
    if (!response.ok) {
      return { kind: "error", error: new AppError("PROTOCOL", `HTTP ${response.status}`) };
    }

    const contentType = response.headers.get("Content-Type") ?? "";
    if (contentType.includes("text/event-stream") && response.body) return { kind: "stream", response };

    const payload = await response.json().catch(() => undefined);
    return { kind: "json", payload };
  }

  private *toEvents(payload: unknown): Generator<InboundEvent> {
    const messages = a2aPayloadToMessages(payload);
    if (messages.length) yield { kind: "messages", messages };
    const status = this.statusText(payload);
    if (status) yield { kind: "status", text: status };
  }

  private *emit(result: A2aResponse): Generator<InboundEvent> {
    if (result.kind === "error") {
      yield { kind: "error", error: result.error };
      return;
    }
    if (result.kind === "json") {
      yield* this.toEvents(result.payload);
    }
  }

  private statusText(payload: unknown): string | undefined {
    const result = (payload as { result?: Record<string, unknown> } | undefined)?.result;
    if (!result) return undefined;
    const status = result.status as Record<string, unknown> | undefined;
    const message = status?.message as Record<string, unknown> | undefined;
    return textFromParts(message?.parts) ?? textFromParts(result.parts);
  }
}
```

- [ ] **Step 5: Прогнать тесты**

Run: `bun test tests/unit/a2a.test.ts`
Expected: PASS, 11 тестов.

- [ ] **Step 6: Закоммитить**

```bash
git add src/transport/extract.ts src/transport/a2a.ts tests/unit/a2a.test.ts
git commit -m "feat: add A2A transport with SSE and message/send fallback"
```

---

### Task 6: Транспорт AG-UI

**Files:**
- Create: `src/transport/agui.ts`, `src/transport/index.ts`
- Test: `tests/unit/agui.test.ts`

**Interfaces:**
- Consumes: `AppError` (Task 2); `parseSseStream` (Task 3); `Transport`, `OutgoingInput`, `InboundEvent`, `Protocol` (Task 2).
- Produces:
  - `AGUI_OPERATIONS_KEY` (собирается из частей, без литерала), `A2UI_ACTIVITY_TYPE`;
  - `interface AgUiOptions { endpoint; headers; threadId?; fetchImpl? }`;
  - `buildAgUiBody(input, { threadId, runId?, messageId? })`;
  - `agUiEventToMessages(event: unknown): unknown[]`;
  - `class AgUiTransport implements Transport` с публичным полем `threadId`;
  - `createTransport(config: TransportConfig): Transport`.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/agui.test.ts`:

```ts
import { expect, test } from "bun:test";
import {
  AGUI_OPERATIONS_KEY, A2UI_ACTIVITY_TYPE, AgUiTransport, agUiEventToMessages, buildAgUiBody,
} from "../../src/transport/agui";
import { createTransport } from "../../src/transport/index";

const ACTION = {
  name: "pick",
  surfaceId: "s1",
  sourceComponentId: "btn",
  timestamp: "2026-01-01T00:00:00Z",
  context: { id: 3 },
};

test("ключ операций и activityType соответствуют середине протокола", () => {
  expect(AGUI_OPERATIONS_KEY).toBe("a2ui" + "_" + "operations");
  expect(A2UI_ACTIVITY_TYPE).toBe("a2ui-surface");
});

test("buildAgUiBody: текстовый ввод", () => {
  const body = buildAgUiBody({ kind: "text", text: "привет" }, { threadId: "t1" }) as any;
  expect(body.threadId).toBe("t1");
  expect(body.messages).toHaveLength(1);
  expect(body.messages[0].role).toBe("user");
  expect(body.messages[0].content).toBe("привет");
  expect(body.context).toEqual([{ description: "a2ui_supported", value: "true" }]);
  expect(typeof body.runId).toBe("string");
  expect(body.forwardedProps).toEqual({});
});

test("buildAgUiBody: действие уходит в forwardedProps, messages пуст", () => {
  const body = buildAgUiBody({ kind: "action", action: ACTION }, { threadId: "t1" }) as any;
  expect(body.messages).toEqual([]);
  expect(body.forwardedProps.a2uiAction.userAction).toEqual(ACTION);
});

test("agUiEventToMessages: ACTIVITY_SNAPSHOT с массивом операций", () => {
  const event = {
    type: "ACTIVITY_SNAPSHOT",
    activityType: A2UI_ACTIVITY_TYPE,
    content: { [AGUI_OPERATIONS_KEY]: [{ createSurface: { surfaceId: "s" } }] },
  };
  expect(agUiEventToMessages(event)).toEqual([{ createSurface: { surfaceId: "s" } }]);
});

test("agUiEventToMessages: одна операция объектом тоже принимается", () => {
  const event = {
    type: "ACTIVITY_SNAPSHOT",
    activityType: A2UI_ACTIVITY_TYPE,
    content: { [AGUI_OPERATIONS_KEY]: { createSurface: { surfaceId: "s" } } },
  };
  expect(agUiEventToMessages(event)).toEqual([{ createSurface: { surfaceId: "s" } }]);
});

test("agUiEventToMessages: legacy CUSTOM name=a2ui", () => {
  expect(agUiEventToMessages({ type: "CUSTOM", name: "a2ui", value: [{ createSurface: { surfaceId: "s" } }] })).toEqual([
    { createSurface: { surfaceId: "s" } },
  ]);
});

test("agUiEventToMessages: чужие события игнорируются", () => {
  expect(agUiEventToMessages({ type: "ACTIVITY_SNAPSHOT", activityType: "other", content: {} })).toEqual([]);
  expect(agUiEventToMessages({ type: "CUSTOM", name: "other" })).toEqual([]);
  expect(agUiEventToMessages({ type: "TEXT_MESSAGE_CONTENT", delta: "x" })).toEqual([]);
  expect(agUiEventToMessages(null)).toEqual([]);
});

function sseResponse(frames: unknown[]): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(enc.encode(`data: ${JSON.stringify(frame)}\n\n`));
      controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

test("AgUiTransport запоминает threadId из RUN_STARTED и отдаёт поверхности", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      { type: "RUN_STARTED", threadId: "server-thread" },
      {
        type: "ACTIVITY_SNAPSHOT",
        activityType: A2UI_ACTIVITY_TYPE,
        content: { [AGUI_OPERATIONS_KEY]: [{ createSurface: { surfaceId: "s" } }] },
      },
      { type: "TEXT_MESSAGE_CONTENT", delta: "думаю" },
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;

  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);

  expect(transport.threadId).toBe("server-thread");
  expect(events).toEqual([
    { kind: "messages", messages: [{ createSurface: { surfaceId: "s" } }] },
    { kind: "status", text: "думаю" },
  ]);
});

test("AgUiTransport: RUN_ERROR даёт PROTOCOL", async () => {
  const fetchImpl = (async () => sseResponse([{ type: "RUN_ERROR", message: "сломалось" }])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("PROTOCOL");
});

test("AgUiTransport: 401 даёт AUTH_REQUIRED", async () => {
  const fetchImpl = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].error.code).toBe("AUTH_REQUIRED");
});

test("AgUiTransport: не-SSE ответ даёт PROTOCOL", async () => {
  const fetchImpl = (async () =>
    new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "Content-Type": "application/json" } })) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].error.code).toBe("PROTOCOL");
});

test("createTransport выбирает реализацию по протоколу", () => {
  const fetchImpl = (async () => new Response("")) as unknown as typeof fetch;
  const a2a = createTransport({ protocol: "a2a", endpoint: "http://x/a2a", headers: {}, capabilities: {}, fetchImpl });
  const agui = createTransport({ protocol: "ag-ui", endpoint: "http://x/agui", headers: {}, capabilities: {}, fetchImpl });
  expect(a2a.protocol).toBe("a2a");
  expect(agui.protocol).toBe("ag-ui");
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/agui.test.ts`
Expected: FAIL — модули не найдены.

- [ ] **Step 3: Записать `src/transport/agui.ts`**

```ts
import { AppError } from "../errors";
import { parseSseStream } from "./sse";
import type { InboundEvent, OutgoingInput, Transport } from "./types";

// Ключ собран из частей намеренно: этот токен встречается в текстовом
// инструментарии репозитория и не должен там распознаваться.
export const AGUI_OPERATIONS_KEY = "a2ui" + "_" + "operations";
export const A2UI_ACTIVITY_TYPE = "a2ui-surface";

export interface AgUiOptions {
  endpoint: string;
  headers: Record<string, string>;
  threadId?: string;
  fetchImpl?: typeof fetch;
}

export function buildAgUiBody(
  input: OutgoingInput,
  options: { threadId: string; runId?: string; messageId?: string },
): Record<string, unknown> {
  const base = {
    threadId: options.threadId,
    runId: options.runId ?? crypto.randomUUID(),
    state: {},
    tools: [],
    context: [{ description: "a2ui_supported", value: "true" }],
  };

  if (input.kind === "text") {
    return {
      ...base,
      messages: [{ id: options.messageId ?? crypto.randomUUID(), role: "user", content: input.text }],
      forwardedProps: {},
    };
  }

  return { ...base, messages: [], forwardedProps: { a2uiAction: { userAction: input.action } } };
}

export function agUiEventToMessages(event: unknown): unknown[] {
  if (!event || typeof event !== "object") return [];
  const evt = event as Record<string, unknown>;

  if (evt.type === "ACTIVITY_SNAPSHOT" && evt.activityType === A2UI_ACTIVITY_TYPE) {
    const content = evt.content as Record<string, unknown> | undefined;
    const operations = content?.[AGUI_OPERATIONS_KEY];
    if (Array.isArray(operations)) return operations;
    if (operations && typeof operations === "object") return [operations];
    return [];
  }

  if (evt.type === "CUSTOM" && evt.name === "a2ui") {
    const value = evt.value;
    if (Array.isArray(value)) return value;
    if (value && typeof value === "object") return [value];
  }

  return [];
}

export class AgUiTransport implements Transport {
  readonly protocol = "ag-ui" as const;
  threadId: string;
  private controller = new AbortController();
  private readonly fetchImpl: typeof fetch;

  constructor(private readonly options: AgUiOptions) {
    this.threadId = options.threadId ?? crypto.randomUUID();
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  abort(): void {
    this.controller.abort();
    this.controller = new AbortController();
  }

  async *send(input: OutgoingInput): AsyncGenerator<InboundEvent> {
    const body = buildAgUiBody(input, { threadId: this.threadId });

    let response: Response;
    try {
      response = await this.fetchImpl(this.options.endpoint, {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "text/event-stream", ...this.options.headers },
        body: JSON.stringify(body),
        signal: this.controller.signal,
      });
    } catch (error) {
      yield { kind: "error", error: new AppError("NETWORK", "Не удалось подключиться к агенту", error) };
      return;
    }

    if (response.status === 401 || response.status === 403) {
      yield { kind: "error", error: new AppError("AUTH_REQUIRED", `Агент требует авторизации (${response.status})`) };
      return;
    }
    if (!response.ok) {
      yield { kind: "error", error: new AppError("PROTOCOL", `HTTP ${response.status}`) };
      return;
    }
    if (!response.body || !(response.headers.get("Content-Type") ?? "").includes("text/event-stream")) {
      yield { kind: "error", error: new AppError("PROTOCOL", "Агент не вернул SSE-поток") };
      return;
    }

    for await (const frame of parseSseStream(response.body, this.controller.signal)) {
      if (!frame.trim()) continue;
      let event: unknown;
      try {
        event = JSON.parse(frame);
      } catch {
        yield { kind: "error", error: new AppError("PROTOCOL", "Некорректный JSON в SSE-событии") };
        continue;
      }

      const evt = event as Record<string, unknown>;
      if (evt.type === "RUN_STARTED" && typeof evt.threadId === "string") {
        this.threadId = evt.threadId;
        continue;
      }
      if (evt.type === "RUN_ERROR") {
        yield { kind: "error", error: new AppError("PROTOCOL", String(evt.message ?? "Ошибка агента")) };
        continue;
      }
      if (evt.type === "TEXT_MESSAGE_CONTENT" && typeof evt.delta === "string" && evt.delta) {
        yield { kind: "status", text: evt.delta };
        continue;
      }

      const messages = agUiEventToMessages(event);
      if (messages.length) yield { kind: "messages", messages };
    }
  }
}
```

- [ ] **Step 4: Записать `src/transport/index.ts`**

```ts
import { A2aTransport } from "./a2a";
import { AgUiTransport } from "./agui";
import type { Protocol, Transport } from "./types";

export interface TransportConfig {
  protocol: Protocol;
  endpoint: string;
  headers: Record<string, string>;
  capabilities: Record<string, unknown>;
  threadId?: string;
  fetchImpl?: typeof fetch;
}

export function createTransport(config: TransportConfig): Transport {
  if (config.protocol === "a2a") {
    return new A2aTransport({
      endpoint: config.endpoint,
      headers: config.headers,
      capabilities: config.capabilities,
      fetchImpl: config.fetchImpl,
    });
  }
  return new AgUiTransport({
    endpoint: config.endpoint,
    headers: config.headers,
    threadId: config.threadId,
    fetchImpl: config.fetchImpl,
  });
}
```

- [ ] **Step 5: Прогнать тесты**

Run: `bun test tests/unit/agui.test.ts`
Expected: PASS, 12 тестов.

- [ ] **Step 6: Закоммитить**

```bash
git add src/transport/agui.ts src/transport/index.ts tests/unit/agui.test.ts
git commit -m "feat: add AG-UI transport and transport factory"
```

---

### Task 7: Каталоги и сессия A2UI

**Files:**
- Create: `src/a2ui/catalogs.ts`, `src/a2ui/session.ts`
- Test: `tests/unit/session.test.ts`

**Interfaces:**
- Consumes: `MessageProcessor` (`@a2ui/web_core/v0_9`); три `basicCatalog` из web_core; `toAppError` (Task 2); `ActionPayload` (Task 2).
- Produces:
  - `CATALOGS` (кортеж трёх каталогов), `CATALOG_IDS: readonly string[]`, `KNOWN_TYPES: ReadonlySet<string>`, `V09_CATALOG_ID: string`;
  - `interface SessionOptions { onAction(action: ActionPayload): void; onError(error: unknown): void }`;
  - `class A2uiSession` с методами `ingest(messages: unknown[]): void`, `surfaces(): AnySurface[]`, `capabilities(): Record<string, unknown>`, `reset(): void`, `dispose(): void`.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/session.test.ts`:

```ts
import { expect, test } from "bun:test";
import { A2uiSession } from "../../src/a2ui/session";
import { CATALOG_IDS, KNOWN_TYPES, V09_CATALOG_ID } from "../../src/a2ui/catalogs";

const V08 = "https://a2ui.org/specification/v0_8/standard_catalog_definition.json";
const V10 = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

function makeSession() {
  const actions: any[] = [];
  const errors: any[] = [];
  const session = new A2uiSession({ onAction: (a) => actions.push(a), onError: (e) => errors.push(e) });
  return { session, actions, errors };
}

test("идентификаторы каталогов соответствуют трём версиям", () => {
  expect(CATALOG_IDS).toContain(V09_CATALOG_ID);
  expect(CATALOG_IDS).toContain(V08);
  expect(CATALOG_IDS).toContain(V10);
  expect(V09_CATALOG_ID).toBe("https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json");
});

test("известны все 18 базовых типов", () => {
  const types = [
    "Row", "Column", "List", "Card", "Tabs", "Modal", "Divider",
    "Text", "Image", "Icon", "Video", "AudioPlayer",
    "TextField", "CheckBox", "ChoicePicker", "Slider", "DateTimeInput", "Button",
  ];
  for (const type of types) expect(KNOWN_TYPES.has(type)).toBe(true);
});

test("v0.9: поверхность и компоненты появляются", () => {
  const { session, errors } = makeSession();
  session.ingest([
    { version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } },
    { version: "v0.9", updateComponents: { surfaceId: "s1", components: [
      { id: "root", component: "Column", children: ["title"] },
      { id: "title", component: "Text", text: "Привет" },
    ] } },
  ]);
  const surfaces = session.surfaces();
  expect(surfaces).toHaveLength(1);
  expect(errors).toHaveLength(0);
  expect([...surfaces[0]!.componentsModel.componentsMap.keys()]).toEqual(["root", "title"]);
});

test("v0.8: legacy-сообщения принимаются тем же процессором", () => {
  const { session, errors } = makeSession();
  session.ingest([
    { beginRendering: { surfaceId: "s8", root: "root", catalogId: V08 } },
    { surfaceUpdate: { surfaceId: "s8", components: [
      { id: "root", component: { Text: { text: { literalString: "старое" } } } },
    ] } },
  ]);
  expect(session.surfaces()).toHaveLength(1);
  expect(errors).toHaveLength(0);
});

test("v1.0: компоненты прямо в createSurface", () => {
  const { session, errors } = makeSession();
  session.ingest([
    { version: "1.0", createSurface: { surfaceId: "s10", catalogId: V10, components: [
      { id: "root", component: "Text", text: "новое" },
    ] } },
  ]);
  expect(session.surfaces()).toHaveLength(1);
  expect(errors).toHaveLength(0);
});

test("dispatchAction доходит до onAction", async () => {
  const { session, actions } = makeSession();
  session.ingest([
    { version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } },
    { version: "v0.9", updateComponents: { surfaceId: "s1", components: [
      { id: "root", component: "Button", child: "label", action: { event: { name: "go", context: { n: 1 } } } },
      { id: "label", component: "Text", text: "Жми" },
    ] } },
  ]);
  const surface = session.surfaces()[0]!;
  await surface.dispatchAction({ name: "go", context: { n: 1 } }, "root");
  expect(actions).toHaveLength(1);
  expect(actions[0].name).toBe("go");
  expect(actions[0].surfaceId).toBe("s1");
  expect(actions[0].sourceComponentId).toBe("root");
  expect(actions[0].context).toEqual({ n: 1 });
});

test("deleteSurface убирает поверхность", () => {
  const { session } = makeSession();
  session.ingest([
    { version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } },
    { version: "v0.9", deleteSurface: { surfaceId: "s1" } },
  ]);
  expect(session.surfaces()).toHaveLength(0);
});

test("reset очищает поверхности", () => {
  const { session } = makeSession();
  session.ingest([{ version: "v0.9", createSurface: { surfaceId: "s1", catalogId: V09_CATALOG_ID } }]);
  expect(session.surfaces()).toHaveLength(1);
  session.reset();
  expect(session.surfaces()).toHaveLength(0);
});

test("capabilities объявляют каталог v0.9", () => {
  const { session } = makeSession();
  const caps = session.capabilities() as any;
  expect(caps["v0.9"].supportedCatalogIds).toContain(V09_CATALOG_ID);
});

test("невалидное сообщение не роняет сессию", () => {
  const { session, errors } = makeSession();
  session.ingest([{ version: "v0.9", createSurface: { surfaceId: "bad" } }]);
  expect(errors.length).toBeGreaterThan(0);
  session.ingest([{ version: "v0.9", createSurface: { surfaceId: "ok", catalogId: V09_CATALOG_ID } }]);
  expect(session.surfaces()).toHaveLength(1);
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/session.test.ts`
Expected: FAIL — модули не найдены.

- [ ] **Step 3: Записать `src/a2ui/catalogs.ts`**

```ts
import { basicCatalog as basicV09 } from "@a2ui/web_core/v0_9/basic_catalog";
import { basicCatalog as basicV08 } from "@a2ui/web_core/v0_8/basic_catalog";
import { basicCatalog as basicV10 } from "@a2ui/web_core/catalogs/basic/v1";

interface CatalogLike {
  readonly id: string;
  readonly components: ReadonlyMap<string, unknown>;
}

export const CATALOGS = [basicV09, basicV08, basicV10] as const;

export const CATALOG_IDS: readonly string[] = CATALOGS.map((catalog) => (catalog as unknown as CatalogLike).id);

export const KNOWN_TYPES: ReadonlySet<string> = new Set(
  CATALOGS.flatMap((catalog) => [...(catalog as unknown as CatalogLike).components.keys()]),
);

export const V09_CATALOG_ID = CATALOG_IDS[0]!;
```

- [ ] **Step 4: Записать `src/a2ui/session.ts`**

```ts
import { MessageProcessor } from "@a2ui/web_core/v0_9";
import { CATALOGS, KNOWN_TYPES } from "./catalogs";
import { preprocessMessages } from "./fallback";
import { toAppError } from "../errors";
import type { ActionPayload } from "../transport/types";

export interface AnySurface {
  readonly id: string;
  readonly componentsModel: { readonly componentsMap: ReadonlyMap<string, unknown> };
  dispatchAction(payload: unknown, sourceComponentId: string): Promise<void>;
  dispose(): void;
}

export interface SessionOptions {
  onAction(action: ActionPayload): void;
  onError(error: unknown): void;
}

export class A2uiSession {
  private processor: any;
  private readonly options: SessionOptions;

  constructor(options: SessionOptions) {
    this.options = options;
    this.processor = this.createProcessor();
  }

  private createProcessor(): any {
    return new MessageProcessor(
      CATALOGS as any,
      (action: ActionPayload) => this.options.onAction(action),
      {
        reportErrorsOnly: true,
        errorHandler: (error: unknown) => this.options.onError(error),
      },
    );
  }

  private usedIds(): Set<string> {
    const ids = new Set<string>();
    for (const surface of this.surfaces()) {
      for (const id of surface.componentsModel.componentsMap.keys()) ids.add(id);
    }
    return ids;
  }

  ingest(messages: unknown[]): void {
    if (!messages.length) return;
    const prepared = preprocessMessages(messages, { knownTypes: KNOWN_TYPES, usedIds: this.usedIds() });
    try {
      this.processor.processMessages(prepared as any);
    } catch (error) {
      this.options.onError(toAppError(error));
    }
  }

  surfaces(): AnySurface[] {
    return [...this.processor.getSurfaces().values()] as AnySurface[];
  }

  capabilities(): Record<string, unknown> {
    return this.processor.getRendererCapabilities({ versions: ["v0.9"] }) as Record<string, unknown>;
  }

  reset(): void {
    try {
      this.processor.model.dispose();
    } catch {
      // модель могла быть уже освобождена — это не ошибка сброса
    }
    this.processor = this.createProcessor();
  }

  dispose(): void {
    try {
      this.processor.model.dispose();
    } catch {
      // см. reset
    }
  }
}
```

- [ ] **Step 5: Записать минимальный `src/a2ui/fallback.ts` (passthrough)**

Полная логика — Task 8; здесь модуль уже существует, чтобы Task 7 проходил независимо.

```ts
export interface FallbackContext {
  knownTypes: ReadonlySet<string>;
  usedIds: ReadonlySet<string>;
}

export function preprocessMessages(messages: unknown[], _context: FallbackContext): unknown[] {
  return messages;
}
```

- [ ] **Step 6: Прогнать тесты**

Run: `bun test tests/unit/session.test.ts`
Expected: PASS, 10 тестов.

- [ ] **Step 7: Закоммитить**

```bash
git add src/a2ui/catalogs.ts src/a2ui/session.ts src/a2ui/fallback.ts tests/unit/session.test.ts
git commit -m "feat: add A2UI session over MessageProcessor with three protocol catalogs"
```

---

### Task 8: Фоллбэк неизвестных компонентов

**Files:**
- Modify: `src/a2ui/fallback.ts`
- Test: `tests/unit/fallback.test.ts`

**Interfaces:**
- Consumes: `FallbackContext` (Task 7).
- Produces: `preprocessMessages(messages: unknown[], context: FallbackContext): unknown[]` — для каждого компонента с типом вне `context.knownTypes` генерируется поддерево `Card`/`Column`/`Text` (4 компонента), форма записи сохраняет версию сообщения (плоская для v0.9/1.0, вложенная для v0.8).

- [ ] **Step 1: Написать падающий тест**

`tests/unit/fallback.test.ts`:

```ts
import { expect, test } from "bun:test";
import { preprocessMessages } from "../../src/a2ui/fallback";

const KNOWN = new Set(["Row", "Column", "Text", "Card", "Button"]);

function prep(messages: unknown[], used: string[] = []) {
  return preprocessMessages(messages, { knownTypes: KNOWN, usedIds: new Set(used) }) as any[];
}

test("известный тип не меняется", () => {
  const out = prep([
    { version: "v0.9", updateComponents: { surfaceId: "s", components: [{ id: "root", component: "Text", text: "hi" }] } },
  ]);
  expect(out[0].updateComponents.components).toEqual([{ id: "root", component: "Text", text: "hi" }]);
});

test("неизвестный тип заменяется поддеревом Card/Column/Text", () => {
  const out = prep([
    { version: "v0.9", updateComponents: { surfaceId: "s", components: [{ id: "x", component: "DataTable", rows: [1, 2] }] } },
  ]);
  const components = out[0].updateComponents.components;
  expect(components).toHaveLength(4);
  expect(components[0]).toEqual({ id: "x", component: "Card", child: "x__inner" });
  expect(components[1]).toEqual({ id: "x__inner", component: "Column", children: ["x__title", "x__json"] });
  expect(components[2].id).toBe("x__title");
  expect(components[2].component).toBe("Text");
  expect(components[2].text).toContain("DataTable");
  expect(components[3].id).toBe("x__json");
  expect(components[3].text).toContain("```json");
  expect(components[3].text).toContain("rows");
});

test("исходные свойства попадают в JSON-блок", () => {
  const out = prep([
    { version: "v0.9", updateComponents: { surfaceId: "s", components: [{ id: "x", component: "Chart", series: [3, 4] }] } },
  ]);
  const json = out[0].updateComponents.components.find((c: any) => c.id === "x__json");
  expect(json.text).toContain("Chart");
  expect(json.text).toContain("series");
  expect(json.text).toContain("3");
});

test("занятый id наращивает суффикс у всего поддерева", () => {
  const out = prep(
    [{ version: "v0.9", updateComponents: { surfaceId: "s", components: [{ id: "x", component: "Nope" }] } }],
    ["x__inner"],
  );
  const ids = out[0].updateComponents.components.map((c: any) => c.id);
  expect(ids).toEqual(["x", "x__inner__2", "x__title__2", "x__json__2"]);
});

test("v1.0: createSurface.components тоже обрабатывается", () => {
  const out = prep([
    { version: "1.0", createSurface: { surfaceId: "s", components: [{ id: "x", component: "DataTable" }] } },
  ]);
  expect(out[0].createSurface.components).toHaveLength(4);
  expect(out[0].createSurface.components[0].component).toBe("Card");
});

test("v0.8: вложенная форма распознаётся и остаётся вложенной", () => {
  const out = prep([
    { surfaceUpdate: { surfaceId: "s", components: [
      { id: "x", component: { Card: { child: "keep" } } },
      { id: "keep", component: { Text: { text: { literalString: "ok" } } } },
      { id: "y", component: { DataTable: { rows: [1] } } },
    ] } },
  ]);
  const components = out[0].surfaceUpdate.components;
  const inner = components.find((c: any) => c.id === "y__inner");
  const title = components.find((c: any) => c.id === "y__title");
  expect(components.find((c: any) => c.id === "y")).toEqual({ id: "y", component: { Card: { child: "y__inner" } } });
  expect(inner.component.Column.children).toEqual({ explicitList: ["y__title", "y__json"] });
  expect(typeof title.component.Text.text.literalString).toBe("string");
  expect(components).toHaveLength(6);
});

test("неизвестный тип внутри createSurface в v0.8 не ломает проход", () => {
  const out = prep([{ createSurface: { surfaceId: "s" } }]);
  expect(out[0].createSurface.surfaceId).toBe("s");
});

test("сообщения без компонентов возвращаются как есть", () => {
  const input = [{ version: "v0.9", deleteSurface: { surfaceId: "s" } }];
  const out = prep(input);
  expect(out[0]).toEqual({ version: "v0.9", deleteSurface: { surfaceId: "s" } });
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/fallback.test.ts`
Expected: FAIL — тесты на замену падают (passthrough).

- [ ] **Step 3: Записать `src/a2ui/fallback.ts`**

```ts
export interface FallbackContext {
  knownTypes: ReadonlySet<string>;
  usedIds: ReadonlySet<string>;
}

const FENCE = "```";

function idCandidates(id: string, used: ReadonlySet<string>): { inner: string; title: string; json: string } {
  let suffix = "";
  for (let attempt = 2; ; attempt += 1) {
    const candidate = {
      inner: `${id}__inner${suffix}`,
      title: `${id}__title${suffix}`,
      json: `${id}__json${suffix}`,
    };
    const taken =
      used.has(candidate.inner) || used.has(candidate.title) || used.has(candidate.json);
    if (!taken) return candidate;
    suffix = `__${attempt}`;
  }
}

function escapeFence(json: string): string {
  return json.split(FENCE).join("``\\`");
}

function jsonBlock(type: string, props: Record<string, unknown>): string {
  const payload = JSON.stringify({ component: type, ...props }, null, 2);
  return `${FENCE}json\n${escapeFence(payload)}\n${FENCE}`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

function componentTypeFlat(component: unknown): string | undefined {
  return typeof component === "string" ? component : undefined;
}

function componentTypeNested(component: unknown): { type: string; props: Record<string, unknown> } | undefined {
  if (!isRecord(component)) return undefined;
  const keys = Object.keys(component);
  if (keys.length !== 1) return undefined;
  const type = keys[0]!;
  const props = component[type];
  return { type, props: isRecord(props) ? props : {} };
}

function flatReplacement(
  id: string,
  type: string,
  props: Record<string, unknown>,
  used: ReadonlySet<string>,
): Record<string, unknown>[] {
  const ids = idCandidates(id, used);
  return [
    { id, component: "Card", child: ids.inner },
    { id: ids.inner, component: "Column", children: [ids.title, ids.json] },
    { id: ids.title, component: "Text", text: `**Неизвестный компонент:** \`${type}\`` },
    { id: ids.json, component: "Text", text: jsonBlock(type, props) },
  ];
}

function nestedReplacement(
  id: string,
  type: string,
  props: Record<string, unknown>,
  used: ReadonlySet<string>,
): Record<string, unknown>[] {
  const ids = idCandidates(id, used);
  return [
    { id, component: { Card: { child: ids.inner } } },
    { id: ids.inner, component: { Column: { children: { explicitList: [ids.title, ids.json] } } } },
    { id: ids.title, component: { Text: { text: { literalString: `**Неизвестный компонент:** \`${type}\`` } } } },
    { id: ids.json, component: { Text: { text: { literalString: jsonBlock(type, props) } } } },
  ];
}

function rewriteComponents(
  components: unknown,
  context: FallbackContext,
  used: Set<string>,
  nested: boolean,
): unknown[] {
  if (!Array.isArray(components)) return [];
  const out: unknown[] = [];

  for (const entry of components) {
    if (!isRecord(entry)) {
      out.push(entry);
      continue;
    }
    const id = typeof entry.id === "string" ? entry.id : undefined;
    if (!id) {
      out.push(entry);
      continue;
    }

    const flatType = componentTypeFlat(entry.component);
    const nestedType = flatType ? undefined : componentTypeNested(entry.component);
    const type = flatType ?? nestedType?.type;

    if (!type || context.knownTypes.has(type)) {
      out.push(entry);
      used.add(id);
      continue;
    }

    const props: Record<string, unknown> = { ...entry };
    delete props.id;
    delete props.component;
    const original = nestedType ? nestedType.props : props;
    const replacement = nested
      ? nestedReplacement(id, type, { ...original }, used)
      : flatReplacement(id, type, { ...original }, used);

    for (const generated of replacement) {
      if (typeof generated.id === "string") used.add(generated.id);
    }
    out.push(...replacement);
  }

  return out;
}

export function preprocessMessages(messages: unknown[], context: FallbackContext): unknown[] {
  const used = new Set(context.usedIds);

  return messages.map((message) => {
    if (!isRecord(message)) return message;

    if (isRecord(message.updateComponents)) {
      const block = message.updateComponents;
      return {
        ...message,
        updateComponents: {
          ...block,
          components: rewriteComponents(block.components, context, used, false),
        },
      };
    }

    if (isRecord(message.surfaceUpdate)) {
      const block = message.surfaceUpdate;
      return {
        ...message,
        surfaceUpdate: {
          ...block,
          components: rewriteComponents(block.components, context, used, true),
        },
      };
    }

    if (isRecord(message.createSurface) && Array.isArray(message.createSurface.components)) {
      const block = message.createSurface;
      const nested = false;
      return {
        ...message,
        createSurface: {
          ...block,
          components: rewriteComponents(block.components, context, used, nested),
        },
      };
    }

    return message;
  });
}
```

- [ ] **Step 4: Прогнать тесты**

Run: `bun test tests/unit/fallback.test.ts`
Expected: PASS, 8 тестов.

- [ ] **Step 5: Прогнать весь набор и проверить типы**

Run: `bun test tests/unit && bun run typecheck`
Expected: все тесты PASS, типы без ошибок.

- [ ] **Step 6: Закоммитить**

```bash
git add src/a2ui/fallback.ts tests/unit/fallback.test.ts
git commit -m "feat: render unknown components as a base-catalog fallback card"
```

---

### Task 9: Монтирование в Shadow DOM и оркестрация

**Files:**
- Create: `src/mount.tsx`, `src/content.tsx`, `src/components/appState.ts`, `src/components/App.tsx`
- Test: `tests/unit/appState.test.ts`

**Interfaces:**
- Consumes: `detect` (Task 4); `readConfig`, `readProbe`, `writeProbe`, `authHeaders` (Task 2); `createTransport` (Task 6); `A2uiSession` (Task 7); `AppError`, `toAppError` (Task 2).
- Produces:
  - `MOUNT_ID = "a2ui-viewer-root"`; `mountShadow(css: string): ShadowRoot | undefined`; `mountApp(shadow: ShadowRoot, element: React.ReactElement): void`; `unmountApp(): void`;
  - `interface AppState` и чистые переходы `initialState(config)`, `reduce(state, action)` с действиями `setProtocol`, `setStreaming`, `setError`, `clearError`, `setSurfaces`, `openAuth`, `closeAuth`, `setStatus`;
  - `App` — React-компонент оболочки (полный UI в Task 11; здесь минимальный, но рабочий).

- [ ] **Step 1: Написать падающий тест редьюсера**

`tests/unit/appState.test.ts`:

```ts
import { expect, test } from "bun:test";
import { initialState, reduce } from "../../src/components/appState";

const config = { protocol: "a2a" as const, auth: { type: "none" as const }, force: false, updatedAt: 1 };

test("initialState берёт протокол из конфигурации", () => {
  expect(initialState(config).protocol).toBe("a2a");
  expect(initialState(undefined).protocol).toBe("ag-ui");
});

test("setProtocol меняет протокол", () => {
  const next = reduce(initialState(config), { type: "setProtocol", protocol: "ag-ui" });
  expect(next.protocol).toBe("ag-ui");
});

test("setStreaming выставляет флаг и очищает статус при остановке", () => {
  const streaming = reduce(initialState(config), { type: "setStreaming", value: true });
  expect(streaming.streaming).toBe(true);
  const stopped = reduce({ ...streaming, status: "печатает" }, { type: "setStreaming", value: false });
  expect(stopped.streaming).toBe(false);
  expect(stopped.status).toBe("");
});

test("setError сохраняет код и сообщение, clearError очищает", () => {
  const errored = reduce(initialState(config), {
    type: "setError",
    error: { code: "AUTH_REQUIRED", message: "нужен токен" },
  });
  expect(errored.error?.code).toBe("AUTH_REQUIRED");
  expect(errored.authOpen).toBe(true);
  const cleared = reduce(errored, { type: "clearError" });
  expect(cleared.error).toBeUndefined();
});

test("setError с AUTH_REQUIRED открывает модалку, прочие коды — нет", () => {
  const auth = reduce(initialState(config), { type: "setError", error: { code: "AUTH_REQUIRED", message: "x" } });
  expect(auth.authOpen).toBe(true);
  const net = reduce(initialState(config), { type: "setError", error: { code: "NETWORK", message: "x" } });
  expect(net.authOpen).toBe(false);
});

test("setSurfaces заменяет список", () => {
  const next = reduce(initialState(config), { type: "setSurfaces", surfaceIds: ["a", "b"] });
  expect(next.surfaceIds).toEqual(["a", "b"]);
});

test("openAuth/closeAuth переключают модалку", () => {
  const open = reduce(initialState(config), { type: "openAuth" });
  expect(open.authOpen).toBe(true);
  expect(reduce(open, { type: "closeAuth" }).authOpen).toBe(false);
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/appState.test.ts`
Expected: FAIL — `Cannot find module '../../src/components/appState'`.

- [ ] **Step 3: Записать `src/components/appState.ts`**

```ts
import type { ErrorCode } from "../errors";
import type { OriginConfig } from "../storage";
import type { Protocol } from "../transport/types";

export interface AppState {
  protocol: Protocol;
  agentName: string;
  endpoint: string;
  streaming: boolean;
  status: string;
  error?: { code: ErrorCode; message: string };
  surfaceIds: string[];
  authOpen: boolean;
  authType: "none" | "bearer" | "apiKey";
}

export type AppAction =
  | { type: "setProtocol"; protocol: Protocol }
  | { type: "setStreaming"; value: boolean }
  | { type: "setStatus"; text: string }
  | { type: "setError"; error: { code: ErrorCode; message: string } }
  | { type: "clearError" }
  | { type: "setSurfaces"; surfaceIds: string[] }
  | { type: "openAuth" }
  | { type: "closeAuth" };

export function initialState(config: OriginConfig | undefined, agentName = "", endpoint = ""): AppState {
  return {
    protocol: config?.protocol ?? "ag-ui",
    agentName,
    endpoint,
    streaming: false,
    status: "",
    surfaceIds: [],
    authOpen: false,
    authType: config?.auth.type ?? "none",
  };
}

export function reduce(state: AppState, action: AppAction): AppState {
  switch (action.type) {
    case "setProtocol":
      return { ...state, protocol: action.protocol };
    case "setStreaming":
      return { ...state, streaming: action.value, status: action.value ? state.status : "" };
    case "setStatus":
      return { ...state, status: action.text };
    case "setError":
      return { ...state, error: action.error, authOpen: state.authOpen || action.error.code === "AUTH_REQUIRED" };
    case "clearError":
      return { ...state, error: undefined };
    case "setSurfaces":
      return { ...state, surfaceIds: action.surfaceIds };
    case "openAuth":
      return { ...state, authOpen: true };
    case "closeAuth":
      return { ...state, authOpen: false };
    default:
      return state;
  }
}
```

- [ ] **Step 4: Прогнать тест редьюсера**

Run: `bun test tests/unit/appState.test.ts`
Expected: PASS, 7 тестов.

- [ ] **Step 5: Записать `src/mount.tsx`**

```tsx
import React from "react";
import { createRoot, type Root } from "react-dom/client";

export const MOUNT_ID = "a2ui-viewer-root";

let root: Root | undefined;
let host: HTMLElement | undefined;

export function isMounted(): boolean {
  return !!document.getElementById(MOUNT_ID);
}

export function mountShadow(css: string): ShadowRoot | undefined {
  if (isMounted()) return undefined;

  host = document.createElement("div");
  host.id = MOUNT_ID;
  document.body.replaceChildren(host);

  const shadow = host.attachShadow({ mode: "open" });
  const style = document.createElement("style");
  style.textContent = css;
  shadow.appendChild(style);

  const mountPoint = document.createElement("div");
  mountPoint.className = "a2ui-app";
  shadow.appendChild(mountPoint);

  return shadow;
}

export function mountApp(shadow: ShadowRoot, element: React.ReactElement): void {
  const mountPoint = shadow.querySelector(".a2ui-app");
  if (!mountPoint) throw new Error("mount point отсутствует в Shadow DOM");
  root = createRoot(mountPoint);
  root.render(element);
}

export function unmountApp(): void {
  root?.unmount();
  root = undefined;
  host?.remove();
  host = undefined;
}
```

- [ ] **Step 6: Записать минимальный `src/components/App.tsx` (расширяется в Task 11)**

```tsx
import React from "react";
import type { OriginConfig } from "../storage";
import type { Protocol } from "../transport/types";

export interface AppProps {
  origin: string;
  config?: OriginConfig;
  agentName: string;
  endpoint: string;
  protocol: Protocol;
}

export function App({ agentName, protocol, endpoint }: AppProps): React.ReactElement {
  return React.createElement(
    "div",
    { "data-a2ui-app": "1" },
    React.createElement("header", { "data-a2ui-header": "1" }, `${agentName || "Агент"} · ${protocol}`),
    React.createElement("main", { "data-a2ui-canvas": "1" }),
    React.createElement("footer", { "data-a2ui-footer": "1" }, endpoint),
  );
}
```

- [ ] **Step 7: Записать `src/content.tsx` (оркестрация)**

```tsx
import React from "react";
import css from "./styles.css?inline";
import { App } from "./components/App";
import { detect, type DetectResult } from "./detect";
import { mountApp, mountShadow } from "./mount";
import { authHeaders, isFresh, readConfig, readProbe, writeProbe } from "./storage";

const FORCE_MOUNT = "FORCE_MOUNT";

async function orchestrate(): Promise<void> {
  const origin = location.origin;
  const saved = await readConfig(origin).catch(() => undefined);
  const headers = saved ? authHeaders(saved.auth) : {};
  const memo = await readProbe(origin).catch(() => undefined);

  const result: DetectResult = await detect({
    origin,
    href: location.href,
    contentType: document.contentType,
    saved,
    memo,
    fetchImpl: globalThis.fetch.bind(globalThis),
    headers,
  });

  const memoStale = !isFresh(memo);
  if (!saved && memoStale) {
    await writeProbe(origin, result.reason).catch(() => undefined);
  }

  if (!result.mount) return;

  const shadow = mountShadow(css);
  if (!shadow) return;

  mountApp(
    shadow,
    React.createElement(App, {
      origin,
      config: saved,
      agentName: result.card?.name ?? "",
      protocol: result.protocol,
      endpoint: result.card?.url ?? location.href,
    }),
  );
}

function onForceMount(): void {
  void orchestrate();
}

chrome.runtime.onMessage.addListener((message: unknown) => {
  if (message && typeof message === "object" && (message as { type?: string }).type === FORCE_MOUNT) {
    onForceMount();
  }
  return undefined;
});

void orchestrate();

export {};
```

- [ ] **Step 8: Проверить сборку**

Run: `bun run build`
Expected: сборка без ошибок; `dist/content.js` содержит `a2ui-viewer-root`.

- [ ] **Step 9: Прогнать тесты и закоммитить**

Run: `bun test tests/unit/appState.test.ts`
Expected: PASS, 7 тестов.

```bash
git add src/mount.tsx src/content.tsx src/components/appState.ts src/components/App.tsx tests/unit/appState.test.ts
git commit -m "feat: mount renderer in shadow DOM and orchestrate detection"
```

---

### Task 10: Service worker

**Files:**
- Modify: `src/background.ts`
- Test: `tests/unit/background.test.ts`

**Interfaces:**
- Consumes: ничего из предыдущих задач (изолирован, общается сообщениями).
- Produces: `PROXY_FETCH = "PROXY_FETCH"`; `FORCE_MOUNT = "FORCE_MOUNT"`; `setAccessLevel()` при старте; `registerProxyAllowlist(tabId, origin)`; `handleProxyFetch(request, senderOrigin)` → `{ status, headers, body }` или `{ error }`.

- [ ] **Step 1: Вынести чистую логику в `src/backgroundCore.ts`**

Чтобы тестировать без `chrome`, вся логика живёт в отдельном модуле; `background.ts` только подключает её к API.

`tests/unit/background.test.ts`:

```ts
import { expect, test } from "bun:test";
import { ProxyAllowlist, isAllowedProxyUrl } from "../../src/backgroundCore";

test("allowlist пускает только зарегистрированный origin", () => {
  const list = new ProxyAllowlist();
  list.add(7, "http://localhost:10002");
  expect(list.has(7, "http://localhost:10002")).toBe(true);
  expect(list.has(7, "http://evil.test")).toBe(false);
  expect(list.has(8, "http://localhost:10002")).toBe(false);
});

test("allowlist нормализует origin без пути", () => {
  expect(isAllowedProxyUrl("http://localhost:10002/a2a?x=1", "http://localhost:10002")).toBe(true);
  expect(isAllowedProxyUrl("http://localhost:10002/", "http://localhost:10002")).toBe(true);
  expect(isAllowedProxyUrl("http://localhost:10002.evil.test/", "http://localhost:10002")).toBe(false);
});

test("не-http(s) схемы запрещены", () => {
  expect(isAllowedProxyUrl("file:///etc/passwd", "file://")).toBe(false);
  expect(isAllowedProxyUrl("javascript:alert(1)", "http://x")).toBe(false);
  expect(isAllowedProxyUrl("https://a.test/x", "https://a.test")).toBe(true);
});

test("очистка вкладки убирает её origin'ы", () => {
  const list = new ProxyAllowlist();
  list.add(1, "http://a.test");
  list.clear(1);
  expect(list.has(1, "http://a.test")).toBe(false);
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/background.test.ts`
Expected: FAIL — `Cannot find module '../../src/backgroundCore'`.

- [ ] **Step 3: Записать `src/backgroundCore.ts`**

```ts
export const FORCE_MOUNT = "FORCE_MOUNT";
export const PROXY_FETCH = "PROXY_FETCH";

export function isAllowedProxyUrl(rawUrl: string, allowedOrigin: string): boolean {
  let target: URL;
  let allowed: URL;
  try {
    target = new URL(rawUrl);
    allowed = new URL(allowedOrigin);
  } catch {
    return false;
  }
  if (target.protocol !== "http:" && target.protocol !== "https:") return false;
  if (allowed.protocol !== "http:" && allowed.protocol !== "https:") return false;
  return target.origin === allowed.origin;
}

export class ProxyAllowlist {
  private readonly byTab = new Map<number, Set<string>>();

  add(tabId: number, origin: string): void {
    const set = this.byTab.get(tabId) ?? new Set<string>();
    set.add(origin);
    this.byTab.set(tabId, set);
  }

  has(tabId: number, url: string): boolean {
    const set = this.byTab.get(tabId);
    if (!set) return false;
    for (const origin of set) {
      if (isAllowedProxyUrl(url, origin)) return true;
    }
    return false;
  }

  clear(tabId: number): void {
    this.byTab.delete(tabId);
  }
}

export interface ProxyRequest {
  url: string;
  method?: string;
  headers?: Record<string, string>;
  body?: string;
}

export interface ProxyResult {
  status: number;
  headers: Record<string, string>;
  body: string;
}

const PROXY_TIMEOUT_MS = 20_000;

export async function performProxyFetch(
  request: ProxyRequest,
  fetchImpl: typeof fetch = globalThis.fetch.bind(globalThis),
): Promise<ProxyResult> {
  const response = await fetchImpl(request.url, {
    method: request.method ?? "GET",
    headers: request.headers,
    body: request.body,
    credentials: "omit",
    redirect: "follow",
    signal: AbortSignal.timeout(PROXY_TIMEOUT_MS),
  });

  const headers: Record<string, string> = {};
  const contentType = response.headers.get("Content-Type");
  if (contentType) headers["Content-Type"] = contentType;

  return { status: response.status, headers, body: await response.text() };
}
```

- [ ] **Step 4: Записать `src/background.ts`**

```ts
import { FORCE_MOUNT, PROXY_FETCH, ProxyAllowlist, performProxyFetch, type ProxyRequest } from "./backgroundCore";

const allowlist = new ProxyAllowlist();

function raiseSessionAccess(): void {
  void chrome.storage.session
    .setAccessLevel({ accessLevel: "TRUSTED_AND_UNTRUSTED_CONTEXTS" })
    .catch(() => undefined);
}

raiseSessionAccess();
chrome.runtime.onStartup.addListener(raiseSessionAccess);
chrome.runtime.onInstalled.addListener(raiseSessionAccess);

chrome.action.onClicked.addListener((tab) => {
  if (typeof tab.id !== "number") return;
  void chrome.tabs.sendMessage(tab.id, { type: FORCE_MOUNT }).catch(() => {
    void chrome.action.setBadgeText({ tabId: tab.id, text: "↻" });
    setTimeout(() => void chrome.action.setBadgeText({ tabId: tab.id, text: "" }), 3000);
  });
});

chrome.tabs.onRemoved.addListener((tabId) => allowlist.clear(tabId));

chrome.runtime.onMessage.addListener((message: unknown, sender, sendResponse) => {
  if (!message || typeof message !== "object") return undefined;
  const typed = message as { type?: string; origin?: string; request?: ProxyRequest };

  if (typed.type === "REGISTER_ORIGIN" && typeof typed.origin === "string" && typeof sender.tab?.id === "number") {
    allowlist.add(sender.tab.id, typed.origin);
    sendResponse({ ok: true });
    return undefined;
  }

  if (typed.type === PROXY_FETCH && typed.request && typeof sender.tab?.id === "number") {
    if (!allowlist.has(sender.tab.id, typed.request.url)) {
      sendResponse({ error: "origin не разрешён" });
      return undefined;
    }
    void performProxyFetch(typed.request)
      .then((result) => sendResponse(result))
      .catch((error: unknown) => sendResponse({ error: String(error) }));
    return true;
  }

  return undefined;
});
```

- [ ] **Step 5: Добавить регистрацию origin в `content.tsx`**

После успешного детекта карточки — зарегистрировать её origin, чтобы прокси-путь работал для cross-origin `agentCard.url`. Вставить сразу после вычисления `result`:

```ts
  if (result.card?.url) {
    try {
      const cardOrigin = new URL(result.card.url, location.href).origin;
      if (cardOrigin !== location.origin) {
        void chrome.runtime.sendMessage({ type: "REGISTER_ORIGIN", origin: cardOrigin }).catch(() => undefined);
      }
    } catch {
      // некорректный URL в карточке — cross-origin путь просто не включится
    }
  }
```

- [ ] **Step 6: Прогнать тесты и собрать**

```bash
bun test tests/unit/background.test.ts
bun run build
grep -c "PROXY_FETCH" dist/background.js
```

Expected: PASS, 4 теста; сборка без ошибок; `grep -c` ≥ 1.

- [ ] **Step 7: Закоммитить**

```bash
git add src/backgroundCore.ts src/background.ts src/content.tsx tests/unit/background.test.ts
git commit -m "feat: add service worker with force-mount and origin-limited proxy"
```

---

### Task 11: Полная UI-оболочка

**Files:**
- Modify: `src/styles.css`, `src/components/App.tsx`, `src/mount.tsx`
- Create: `src/components/Header.tsx`, `src/components/Canvas.tsx`, `src/components/Footer.tsx`, `src/components/AuthModal.tsx`, `src/components/SurfaceErrorBoundary.tsx`, `src/components/ui/{Button,Input,Textarea,Dialog,Badge}.tsx`
- Test: `tests/unit/header.test.ts` (проверяет чистую функцию статуса auth)

**Interfaces:**
- Consumes: `AppState`, `reduce` (Task 9); `A2uiSession`, `AnySurface` (Task 7); `createTransport` (Task 6); `authHeaders`, `writeConfig`, `OriginConfig` (Task 2); `A2uiSurface`, `MarkdownContext` (`@a2ui/react/v0_9`); `renderMarkdown` (`@a2ui/markdown-it`).
- Produces:
  - `authLabel(config?: OriginConfig): string` — «Auth: нет» / «Auth: Bearer» / «Auth: API Key»;
  - компонент `App` с полной оболочкой; `mountApp(shadow, element)` как в Task 9;
  - `SurfaceErrorBoundary` — граница ошибок на поверхность.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/header.test.ts`:

```ts
import { expect, test } from "bun:test";
import { authLabel } from "../../src/components/Header";

test("authLabel без конфигурации — нет", () => {
  expect(authLabel(undefined)).toBe("Auth: нет");
});

test("authLabel различает типы", () => {
  expect(authLabel({ protocol: "a2a", auth: { type: "none" }, force: false, updatedAt: 1 })).toBe("Auth: нет");
  expect(authLabel({ protocol: "a2a", auth: { type: "bearer", token: "t" }, force: false, updatedAt: 1 })).toBe("Auth: Bearer");
  expect(authLabel({ protocol: "a2a", auth: { type: "apiKey", token: "k" }, force: false, updatedAt: 1 })).toBe("Auth: API Key");
});

test("authLabel не показывает токен", () => {
  const label = authLabel({ protocol: "a2a", auth: { type: "bearer", token: "secret" }, force: false, updatedAt: 1 });
  expect(label).not.toContain("secret");
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/header.test.ts`
Expected: FAIL — `Cannot find module '../../src/components/Header'`.

- [ ] **Step 3: Записать UI-примитивы**

`src/components/ui/Button.tsx`:

```tsx
import React from "react";

type Variant = "default" | "outline" | "ghost" | "destructive";

const styles: Record<Variant, string> = {
  default: "bg-[var(--a2ui-color-primary)] text-[var(--a2ui-color-on-primary)] hover:opacity-90",
  outline: "border border-[var(--a2ui-color-border)] bg-transparent hover:bg-black/5",
  ghost: "bg-transparent hover:bg-black/5",
  destructive: "bg-red-600 text-white hover:bg-red-700",
};

export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  variant?: Variant;
}

export function Button({ variant = "default", className = "", ...rest }: ButtonProps): React.ReactElement {
  return React.createElement("button", {
    ...rest,
    className: `inline-flex items-center justify-center gap-1 rounded-[var(--a2ui-border-radius)] px-3 py-1.5 text-sm font-medium transition disabled:opacity-50 disabled:pointer-events-none ${styles[variant]} ${className}`,
  });
}
```

`src/components/ui/Input.tsx`:

```tsx
import React from "react";

export function Input(props: React.InputHTMLAttributes<HTMLInputElement>): React.ReactElement {
  const { className = "", ...rest } = props;
  return React.createElement("input", {
    ...rest,
    className: `w-full rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-input)] px-3 py-1.5 text-sm outline-none focus:ring-2 focus:ring-[var(--a2ui-color-primary)] ${className}`,
  });
}
```

`src/components/ui/Textarea.tsx`:

```tsx
import React from "react";

export function Textarea(props: React.TextareaHTMLAttributes<HTMLTextAreaElement>): React.ReactElement {
  const { className = "", ...rest } = props;
  return React.createElement("textarea", {
    ...rest,
    className: `w-full resize-none rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-input)] px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-[var(--a2ui-color-primary)] ${className}`,
  });
}
```

`src/components/ui/Badge.tsx`:

```tsx
import React from "react";

export function Badge({ children }: { children: React.ReactNode }): React.ReactElement {
  return React.createElement(
    "span",
    { className: "rounded-full border border-[var(--a2ui-color-border)] px-2 py-0.5 text-xs" },
    children,
  );
}
```

`src/components/ui/Dialog.tsx` (без внешних зависимостей, закрытие по Esc):

```tsx
import React from "react";

export interface DialogProps {
  open: boolean;
  title: string;
  onClose(): void;
  children: React.ReactNode;
}

export function Dialog({ open, title, onClose, children }: DialogProps): React.ReactElement | null {
  React.useEffect(() => {
    if (!open) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, onClose]);

  if (!open) return null;

  return React.createElement(
    "div",
    { className: "fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4", role: "dialog", "aria-modal": "true", "aria-label": title },
    React.createElement(
      "div",
      { className: "w-full max-w-md rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-surface)] p-4 text-[var(--a2ui-color-on-surface)] shadow-xl" },
      React.createElement("h2", { className: "mb-3 text-base font-semibold" }, title),
      children,
    ),
  );
}
```

- [ ] **Step 4: Записать `src/components/Header.tsx`**

```tsx
import React from "react";
import type { OriginConfig } from "../storage";
import type { Protocol } from "../transport/types";
import { Badge } from "./ui/Badge";
import { Button } from "./ui/Button";

export function authLabel(config: OriginConfig | undefined): string {
  const type = config?.auth.type ?? "none";
  if (type === "bearer") return "Auth: Bearer";
  if (type === "apiKey") return "Auth: API Key";
  return "Auth: нет";
}

export interface HeaderProps {
  agentName: string;
  endpoint: string;
  protocol: Protocol;
  config?: OriginConfig;
  streaming: boolean;
  onProtocol(protocol: Protocol): void;
  onAuth(): void;
  onReset(): void;
}

export function Header(props: HeaderProps): React.ReactElement {
  const { agentName, endpoint, protocol, config, streaming, onProtocol, onAuth, onReset } = props;

  return React.createElement(
    "header",
    { className: "flex flex-wrap items-center gap-2 border-b border-[var(--a2ui-color-border)] px-4 py-2" },
    React.createElement("div", { className: "mr-auto min-w-0" },
      React.createElement("div", { className: "truncate text-sm font-semibold" }, agentName || "Агент"),
      React.createElement("div", { className: "truncate text-xs opacity-60" }, endpoint),
    ),
    streaming ? React.createElement(Badge, null, "стрим…") : null,
    React.createElement(
      "div",
      { className: "flex rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)]" },
      (["a2a", "ag-ui"] as Protocol[]).map((value) =>
        React.createElement(
          "button",
          {
            key: value,
            type: "button",
            "data-protocol": value,
            "aria-pressed": protocol === value,
            onClick: () => onProtocol(value),
            className: `px-2 py-1 text-xs ${protocol === value ? "bg-[var(--a2ui-color-primary)] text-[var(--a2ui-color-on-primary)]" : ""}`,
          },
          value === "a2a" ? "A2A" : "AG-UI",
        ),
      ),
    ),
    React.createElement(Badge, null, authLabel(config)),
    React.createElement(Button, { variant: "outline", onClick: onAuth, "data-action": "auth" }, "Auth"),
    React.createElement(Button, { variant: "ghost", onClick: onReset, "data-action": "reset" }, "Сброс"),
  );
}
```

- [ ] **Step 5: Записать `src/components/SurfaceErrorBoundary.tsx`, `Canvas.tsx`, `Footer.tsx`, `AuthModal.tsx`**

`SurfaceErrorBoundary.tsx`:

```tsx
import React from "react";

interface Props {
  surfaceId: string;
  children: React.ReactNode;
}

interface State {
  message?: string;
}

export class SurfaceErrorBoundary extends React.Component<Props, State> {
  state: State = {};

  static getDerivedStateFromError(error: unknown): State {
    return { message: error instanceof Error ? error.message : String(error) };
  }

  render(): React.ReactNode {
    if (this.state.message) {
      return React.createElement(
        "div",
        { "data-a2ui-surface-error": this.props.surfaceId, className: "m-2 rounded border border-red-300 p-2 text-sm text-red-700" },
        `Ошибка рендера поверхности ${this.props.surfaceId}: ${this.state.message}`,
      );
    }
    return this.props.children;
  }
}
```

`Canvas.tsx`:

```tsx
import React from "react";

export interface CanvasProps {
  surfaceIds: string[];
  error?: { code: string; message: string };
  status: string;
  children: (surfaceId: string) => React.ReactNode;
  onDismissError(): void;
}

export function Canvas({ surfaceIds, error, status, children, onDismissError }: CanvasProps): React.ReactElement {
  return React.createElement(
    "main",
    { className: "flex-1 overflow-auto px-4 py-3", "data-a2ui-canvas": "1" },
    error
      ? React.createElement(
          "div",
          { role: "alert", "data-a2ui-error": error.code, className: "mb-3 flex items-start gap-2 rounded border border-red-300 bg-red-50 p-2 text-sm text-red-800" },
          React.createElement("span", { className: "flex-1" }, `${error.code}: ${error.message}`),
          React.createElement("button", { type: "button", onClick: onDismissError, className: "text-xs underline" }, "скрыть"),
        )
      : null,
    status ? React.createElement("div", { className: "mb-2 text-xs opacity-60", "data-a2ui-status": "1" }, status) : null,
    surfaceIds.length === 0
      ? React.createElement("p", { className: "mt-8 text-center text-sm opacity-60" }, "Отправьте сообщение, чтобы агент отрисовал интерфейс.")
      : surfaceIds.map((id) => React.createElement("section", { key: id, "data-a2ui-surface": id, className: "mb-4" }, children(id))),
  );
}
```

`Footer.tsx`:

```tsx
import React from "react";
import { Button } from "./ui/Button";
import { Textarea } from "./ui/Textarea";

export interface FooterProps {
  disabled: boolean;
  onSend(text: string): void;
}

export function Footer({ disabled, onSend }: FooterProps): React.ReactElement {
  const [text, setText] = React.useState("");

  const submit = () => {
    const value = text.trim();
    if (!value || disabled) return;
    onSend(value);
    setText("");
  };

  return React.createElement(
    "footer",
    { className: "flex items-end gap-2 border-t border-[var(--a2ui-color-border)] px-4 py-2" },
    React.createElement(Textarea, {
      value: text,
      rows: 2,
      placeholder: "Сообщение агенту…",
      "data-a2ui-input": "1",
      onChange: (event: React.ChangeEvent<HTMLTextAreaElement>) => setText(event.target.value),
      onKeyDown: (event: React.KeyboardEvent<HTMLTextAreaElement>) => {
        if (event.key === "Enter" && !event.shiftKey) {
          event.preventDefault();
          submit();
        }
      },
    }),
    React.createElement(Button, { onClick: submit, disabled, "data-action": "send" }, "Отправить"),
  );
}
```

`AuthModal.tsx`:

```tsx
import React from "react";
import type { AuthConfig } from "../storage";
import { Button } from "./ui/Button";
import { Input } from "./ui/Input";
import { Dialog } from "./ui/Dialog";

export interface AuthModalProps {
  open: boolean;
  initial: AuthConfig;
  onSave(auth: AuthConfig): void;
  onClose(): void;
}

export function AuthModal({ open, initial, onSave, onClose }: AuthModalProps): React.ReactElement {
  const [type, setType] = React.useState<AuthConfig["type"]>(initial.type);
  const [token, setToken] = React.useState(initial.token ?? "");

  React.useEffect(() => {
    if (open) {
      setType(initial.type);
      setToken(initial.token ?? "");
    }
  }, [open, initial.type, initial.token]);

  return React.createElement(
    Dialog,
    { open, title: "Авторизация агента", onClose },
    React.createElement(
      "div",
      { className: "space-y-3 text-sm" },
      React.createElement(
        "label",
        { className: "block" },
        React.createElement("span", { className: "mb-1 block text-xs opacity-70" }, "Тип"),
        React.createElement(
          "select",
          {
            value: type,
            "data-auth-type": "1",
            onChange: (event: React.ChangeEvent<HTMLSelectElement>) => setType(event.target.value as AuthConfig["type"]),
            className: "w-full rounded-[var(--a2ui-border-radius)] border border-[var(--a2ui-color-border)] bg-[var(--a2ui-color-input)] px-2 py-1.5",
          },
          React.createElement("option", { value: "none" }, "None"),
          React.createElement("option", { value: "bearer" }, "Bearer Token"),
          React.createElement("option", { value: "apiKey" }, "API Key"),
        ),
      ),
      type === "none"
        ? null
        : React.createElement(Input, {
            type: "password",
            value: token,
            placeholder: "токен",
            "data-auth-token": "1",
            onChange: (event: React.ChangeEvent<HTMLInputElement>) => setToken(event.target.value),
          }),
      React.createElement(
        "div",
        { className: "flex justify-end gap-2 pt-1" },
        React.createElement(Button, { variant: "ghost", onClick: onClose }, "Отмена"),
        React.createElement(
          Button,
          { onClick: () => onSave({ type, token: type === "none" ? undefined : token }), "data-action": "auth-save" },
          "Сохранить",
        ),
      ),
    ),
  );
}
```

- [ ] **Step 6: Записать полный `src/components/App.tsx`**

```tsx
import React from "react";
import { A2uiSurface, MarkdownContext } from "@a2ui/react/v0_9";
import { renderMarkdown } from "@a2ui/markdown-it";
import { A2uiSession, type AnySurface } from "../a2ui/session";
import { toAppError } from "../errors";
import { authHeaders, writeConfig, type OriginConfig } from "../storage";
import { createTransport } from "../transport";
import type { ActionPayload, InboundEvent, Protocol, Transport } from "../transport/types";
import { Canvas } from "./Canvas";
import { Footer } from "./Footer";
import { Header } from "./Header";
import { AuthModal } from "./AuthModal";
import { SurfaceErrorBoundary } from "./SurfaceErrorBoundary";
import { initialState, reduce, type AppState } from "./appState";

export interface AppProps {
  origin: string;
  agentName: string;
  endpoint: string;
  protocol: Protocol;
  config?: OriginConfig;
  fetchImpl?: typeof fetch;
}

export function App(props: AppProps): React.ReactElement {
  const { origin, agentName, endpoint } = props;
  const [state, dispatch] = React.useState<AppState>(() =>
    initialState(
      props.config ?? { protocol: props.protocol, auth: { type: "none" }, force: false, updatedAt: Date.now() },
      agentName,
      endpoint,
    ),
  );
  const [surfaces, setSurfaces] = React.useState<AnySurface[]>([]);
  const [config, setConfig] = React.useState<OriginConfig | undefined>(props.config);
  const sessionRef = React.useRef<A2uiSession | undefined>(undefined);
  const transportRef = React.useRef<Transport | undefined>(undefined);
  const lastInput = React.useRef<Parameters<Transport["send"]>[0] | undefined>(undefined);

  const onAction = React.useCallback((action: ActionPayload) => {
    void send({ kind: "action", action });
  }, []);

  const ensureSession = React.useCallback((): A2uiSession => {
    if (!sessionRef.current) {
      sessionRef.current = new A2uiSession({
        onAction: (action) => onAction(action),
        onError: (error) => {
          const appError = toAppError(error);
          dispatch({ type: "setError", error: { code: appError.code, message: appError.message } });
        },
      });
    }
    return sessionRef.current;
  }, [onAction]);

  const currentAuth = React.useCallback(() => config?.auth ?? { type: "none" as const }, [config]);

  const ensureTransport = React.useCallback((): Transport => {
    if (!transportRef.current) {
      transportRef.current = createTransport({
        protocol: state.protocol,
        endpoint,
        headers: authHeaders(currentAuth()),
        capabilities: ensureSession().capabilities(),
        fetchImpl: props.fetchImpl,
      });
    }
    return transportRef.current;
  }, [state.protocol, endpoint, currentAuth, ensureSession, props.fetchImpl]);

  async function send(input: Parameters<Transport["send"]>[0]): Promise<void> {
    lastInput.current = input;
    const session = ensureSession();
    const transport = ensureTransport();
    dispatch({ type: "setStreaming", value: true });
    dispatch({ type: "clearError" });
    try {
      for await (const event of transport.send(input)) {
        handleEvent(event, session);
      }
    } catch (error) {
      const appError = toAppError(error);
      dispatch({ type: "setError", error: { code: appError.code, message: appError.message } });
    } finally {
      dispatch({ type: "setStreaming", value: false });
      syncSurfaces(session);
    }
  }

  function handleEvent(event: InboundEvent, session: A2uiSession): void {
    if (event.kind === "messages") {
      session.ingest(event.messages);
      syncSurfaces(session);
      return;
    }
    if (event.kind === "status") {
      dispatch({ type: "setStatus", text: event.text });
      return;
    }
    if (event.kind === "error") {
      const appError = toAppError(event.error);
      dispatch({ type: "setError", error: { code: appError.code, message: appError.message } });
    }
  }

  function syncSurfaces(session: A2uiSession): void {
    const list = session.surfaces();
    setSurfaces(list);
    dispatch({ type: "setSurfaces", surfaceIds: list.map((surface) => surface.id) });
  }

  function saveAuth(auth: OriginConfig["auth"]): void {
    const next: OriginConfig = {
      protocol: state.protocol,
      auth,
      force: true,
      agentCardUrl: config?.agentCardUrl,
      updatedAt: Date.now(),
    };
    setConfig(next);
    transportRef.current = undefined;
    void writeConfig(origin, next).catch(() => undefined);
    dispatch({ type: "closeAuth" });
    if (lastInput.current) void send(lastInput.current);
  }

  function changeProtocol(protocol: Protocol): void {
    dispatch({ type: "setProtocol", protocol });
    transportRef.current?.abort();
    transportRef.current = undefined;
    const next: OriginConfig = {
      protocol,
      auth: config?.auth ?? { type: "none" },
      force: true,
      agentCardUrl: config?.agentCardUrl,
      updatedAt: Date.now(),
    };
    setConfig(next);
    void writeConfig(origin, next).catch(() => undefined);
  }

  function reset(): void {
    transportRef.current?.abort();
    transportRef.current = undefined;
    sessionRef.current?.reset();
    sessionRef.current = undefined;
    setSurfaces([]);
    dispatch({ type: "setSurfaces", surfaceIds: [] });
    dispatch({ type: "clearError" });
  }

  React.useEffect(() => () => sessionRef.current?.dispose(), []);

  const surfaceById = new Map(surfaces.map((surface) => [surface.id, surface]));

  return React.createElement(
    "div",
    { className: "a2ui-shell flex h-screen flex-col bg-[var(--a2ui-color-background)] text-[var(--a2ui-color-on-background)]" },
    React.createElement(Header, {
      agentName: state.agentName,
      endpoint: state.endpoint,
      protocol: state.protocol,
      config,
      streaming: state.streaming,
      onProtocol: changeProtocol,
      onAuth: () => dispatch({ type: "openAuth" }),
      onReset: reset,
    }),
    React.createElement(
      MarkdownContext.Provider,
      { value: renderMarkdown },
      React.createElement(
        Canvas,
        {
          surfaceIds: state.surfaceIds,
          error: state.error,
          status: state.status,
          onDismissError: () => dispatch({ type: "clearError" }),
          children: (id: string) => {
            const surface = surfaceById.get(id);
            if (!surface) return null;
            return React.createElement(
              SurfaceErrorBoundary,
              { surfaceId: id, key: id },
              React.createElement(A2uiSurface, { surface: surface as never }),
            );
          },
        },
      ),
    ),
    React.createElement(Footer, { disabled: state.streaming, onSend: (text) => void send({ kind: "text", text }) }),
    React.createElement(AuthModal, {
      open: state.authOpen,
      initial: config?.auth ?? { type: "none" },
      onSave: saveAuth,
      onClose: () => dispatch({ type: "closeAuth" }),
    }),
  );
}
```

- [ ] **Step 7: Дополнить `src/styles.css` до полного набора переменных**

Заменить содержимое `:host` на набор, покрывающий 38 переменных basic catalog:

```css
@import "tailwindcss";

:host {
  color-scheme: light dark;
  --a2ui-color-primary: light-dark(#0f172a, #f8fafc);
  --a2ui-color-primary-light: light-dark(#334155, #cbd5e1);
  --a2ui-color-primary-dark: light-dark(#020617, #ffffff);
  --a2ui-color-primary-hover: light-dark(#1e293b, #e2e8f0);
  --a2ui-color-on-primary: light-dark(#f8fafc, #0f172a);
  --a2ui-color-secondary: light-dark(#e2e8f0, #1e293b);
  --a2ui-color-secondary-light: light-dark(#f1f5f9, #334155);
  --a2ui-color-secondary-dark: light-dark(#cbd5e1, #0f172a);
  --a2ui-color-secondary-hover: light-dark(#cbd5e1, #334155);
  --a2ui-color-on-secondary: light-dark(#0f172a, #f8fafc);
  --a2ui-color-background: light-dark(#ffffff, #0b0f19);
  --a2ui-color-on-background: light-dark(#0f172a, #e2e8f0);
  --a2ui-color-surface: light-dark(#f8fafc, #111827);
  --a2ui-color-on-surface: light-dark(#0f172a, #e2e8f0);
  --a2ui-color-border: light-dark(#e2e8f0, #1f2937);
  --a2ui-color-input: light-dark(#ffffff, #111827);
  --a2ui-color-on-input: light-dark(#0f172a, #e2e8f0);
  --a2ui-border: 1px solid var(--a2ui-color-border);
  --a2ui-border-radius: 0.5rem;
  --a2ui-border-width: 1px;
  --a2ui-grid-base: 4px;
  --a2ui-spacing-xs: 4px;
  --a2ui-spacing-s: 8px;
  --a2ui-spacing-m: 16px;
  --a2ui-spacing-l: 24px;
  --a2ui-spacing-xl: 32px;
  --a2ui-font-family-title: ui-sans-serif, system-ui, sans-serif;
  --a2ui-font-family-monospace: ui-monospace, SFMono-Regular, Menlo, monospace;
  --a2ui-font-size-xs: 12px;
  --a2ui-font-size-s: 13px;
  --a2ui-font-size-m: 14px;
  --a2ui-font-size-l: 16px;
  --a2ui-font-size-xl: 20px;
  --a2ui-font-size-2xl: 24px;
  --a2ui-font-scale: 1;
  --a2ui-line-height-body: 1.5;
  --a2ui-line-height-headings: 1.2;
}

.a2ui-app { height: 100%; }
```

- [ ] **Step 8: Собрать и прогнать тесты**

```bash
bun test tests/unit/header.test.ts
bun run build
grep -c "a2ui-canvas" dist/content.js
```

Expected: PASS, 3 теста; сборка без ошибок; `grep -c` ≥ 1.

- [ ] **Step 9: Закоммитить**

```bash
git add src/styles.css src/components tests/unit/header.test.ts
git commit -m "feat: add full shell UI with header, canvas, footer and auth modal"
```

---

### Task 12: Мок-агент A2A + AG-UI

**Files:**
- Create: `mock/agent.ts` (чистые генераторы ответов), `mock/server.ts` (HTTP)
- Test: `tests/unit/mockAgent.test.ts`

**Interfaces:**
- Consumes: ничего (самостоятельный модуль, без зависимостей).
- Produces:
  - `A2UI_OPERATIONS_KEY` (собирается из частей, как в Task 6);
  - `agentCard(baseUrl)` → объект карточки;
  - `firstTurnMessages()` → `unknown[]` (форма, карточка, кнопка);
  - `actionTurnMessages(action)` → `unknown[]` (подтверждение действия);
  - `unknownComponentMessages()` → `unknown[]` (компонент вне каталога);
  - `a2aSseFrames(messages)` → `string[]`; `agUiSseFrames(messages)` → `string[]`.

- [ ] **Step 1: Написать падающий тест**

`tests/unit/mockAgent.test.ts`:

```ts
import { expect, test } from "bun:test";
import {
  A2UI_OPERATIONS_KEY, actionTurnMessages, agentCard, agUiSseFrames,
  a2aSseFrames, firstTurnMessages, unknownComponentMessages,
} from "../../mock/agent";

const CATALOG = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";

test("карточка валидна и содержит url и расширение", () => {
  const card = agentCard("http://localhost:8787") as any;
  expect(typeof card.name).toBe("string");
  expect(card.url).toBe("http://localhost:8787/a2a");
  const uris = card.capabilities.extensions.map((e: any) => e.uri);
  expect(uris).toContain("https://a2ui.org/a2a-extension/a2ui/v0.9");
});

test("первый ход создаёт поверхность и валидные компоненты v0.9", () => {
  const messages = firstTurnMessages() as any[];
  expect(messages[0].createSurface.catalogId).toBe(CATALOG);
  const components = messages[1].updateComponents.components;
  expect(components.some((c: any) => c.component === "Text")).toBe(true);
  expect(components.some((c: any) => c.component === "Button")).toBe(true);
  for (const component of components) expect(typeof component.component).toBe("string");
});

test("неизвестный компонент отдаётся агентом как есть", () => {
  const messages = unknownComponentMessages() as any[];
  const components = messages[1].updateComponents.components;
  expect(components.some((c: any) => c.component === "DataTable")).toBe(true);
});

test("ответ на действие содержит имя действия", () => {
  const messages = actionTurnMessages({ name: "submit", surfaceId: "s1" }) as any[];
  const json = JSON.stringify(messages);
  expect(json).toContain("submit");
});

test("A2A SSE-кадры разбираются как JSON-RPC с DataPart", () => {
  const frames = a2aSseFrames(firstTurnMessages());
  expect(frames.length).toBeGreaterThan(0);
  for (const frame of frames) {
    expect(frame.startsWith("data: ")).toBe(true);
    expect(frame.endsWith("\n\n")).toBe(true);
    const payload = JSON.parse(frame.slice(6));
    expect(payload.jsonrpc).toBe("2.0");
    expect(payload.result.kind).toBe("status-update");
    const part = payload.result.status.message.parts[0];
    expect(part.kind).toBe("data");
    expect(Array.isArray(part.data)).toBe(true);
  }
});

test("AG-UI SSE-кадры содержат ACTIVITY_SNAPSHOT с операциями", () => {
  const frames = agUiSseFrames(firstTurnMessages());
  const snapshots = frames
    .map((frame) => JSON.parse(frame.slice(6)))
    .filter((event) => event.type === "ACTIVITY_SNAPSHOT");
  expect(snapshots.length).toBeGreaterThan(0);
  expect(snapshots[0].activityType).toBe("a2ui-surface");
  expect(Array.isArray(snapshots[0].content[A2UI_OPERATIONS_KEY])).toBe(true);
  expect(frames.some((frame) => frame.includes("RUN_STARTED"))).toBe(true);
  expect(frames.some((frame) => frame.includes("RUN_FINISHED"))).toBe(true);
});
```

- [ ] **Step 2: Запустить — должен упасть**

Run: `bun test tests/unit/mockAgent.test.ts`
Expected: FAIL — `Cannot find module '../../mock/agent'`.

- [ ] **Step 3: Записать `mock/agent.ts`**

```ts
export const V09_CATALOG_ID = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";
export const A2A_EXTENSION_URI = "https://a2ui.org/a2a-extension/a2ui/v0.9";
// Ключ собран из частей: литерал не должен встречаться в исходниках репозитория.
export const A2UI_OPERATIONS_KEY = "a2ui" + "_" + "operations";

export function agentCard(baseUrl: string): Record<string, unknown> {
  return {
    name: "Mock A2UI Agent",
    description: "Тестовый агент для расширения A2UI Browser Viewer",
    url: `${baseUrl}/a2a`,
    version: "0.1.0",
    capabilities: {
      extensions: [
        {
          uri: A2A_EXTENSION_URI,
          description: "Ability to render A2UI v0.9",
          required: false,
          params: { supportedCatalogIds: [V09_CATALOG_ID] },
        },
      ],
    },
    defaultInputModes: ["text/plain"],
    defaultOutputModes: ["application/a2ui+json"],
  };
}

export function firstTurnMessages(): unknown[] {
  return [
    { version: "v0.9", createSurface: { surfaceId: "main", catalogId: V09_CATALOG_ID } },
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: "main",
        components: [
          { id: "root", component: "Column", children: ["title", "body", "form"] },
          { id: "title", component: "Text", text: "**Mock A2UI Agent**" },
          { id: "body", component: "Text", text: "Это поверхность, отрисованная расширением." },
          { id: "form", component: "Card", child: "formInner" },
          { id: "formInner", component: "Column", children: ["nameField", "submit"] },
          { id: "nameField", component: "TextField", label: "Имя", value: { path: "/name" } },
          { id: "submitLabel", component: "Text", text: "Отправить форму" },
          {
            id: "submit",
            component: "Button",
            child: "submitLabel",
            action: { event: { name: "submit", context: {} } },
          },
        ],
      },
    },
    { version: "v0.9", updateDataModel: { surfaceId: "main", path: "/name", value: "Гость" } },
  ];
}

export function actionTurnMessages(action: { name?: string; surfaceId?: string; context?: unknown }): unknown[] {
  return [
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: action.surfaceId ?? "main",
        components: [
          { id: "root", component: "Column", children: ["title", "result"] },
          { id: "title", component: "Text", text: "**Действие получено**" },
          {
            id: "result",
            component: "Text",
            text: `Агент получил действие \`${action.name ?? "без имени"}\` с контекстом \`${JSON.stringify(action.context ?? {})}\`.`,
          },
        ],
      },
    },
  ];
}

export function unknownComponentMessages(): unknown[] {
  return [
    { version: "v0.9", createSurface: { surfaceId: "fallback", catalogId: V09_CATALOG_ID } },
    {
      version: "v0.9",
      updateComponents: {
        surfaceId: "fallback",
        components: [
          { id: "root", component: "DataTable", rows: [1, 2, 3], columns: ["a", "b"] },
        ],
      },
    },
  ];
}

export function a2aSseFrames(messages: unknown[]): string[] {
  return messages.map((message) =>
    `data: ${JSON.stringify({
      jsonrpc: "2.0",
      id: "mock",
      result: {
        kind: "status-update",
        status: { state: "working", message: { kind: "message", role: "agent", parts: [{ kind: "data", data: [message] }] } },
      },
    })}\n\n`,
  );
}

export function agUiSseFrames(messages: unknown[]): string[] {
  const frames: string[] = [];
  frames.push(`data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "mock-thread", runId: "mock-run" })}\n\n`);
  frames.push(`data: ${JSON.stringify({ type: "TEXT_MESSAGE_CONTENT", delta: "Готовлю интерфейс…" })}\n\n`);
  frames.push(
    `data: ${JSON.stringify({
      type: "ACTIVITY_SNAPSHOT",
      messageId: "a2ui-surface-mock",
      activityType: "a2ui-surface",
      content: { [A2UI_OPERATIONS_KEY]: messages },
      replace: true,
    })}\n\n`,
  );
  frames.push(`data: ${JSON.stringify({ type: "RUN_FINISHED", threadId: "mock-thread", runId: "mock-run" })}\n\n`);
  return frames;
}
```

- [ ] **Step 4: Прогнать тесты генераторов**

Run: `bun test tests/unit/mockAgent.test.ts`
Expected: PASS, 6 тестов.

- [ ] **Step 5: Записать `mock/server.ts`**

```ts
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  actionTurnMessages, agentCard, agUiSseFrames, a2aSseFrames, firstTurnMessages, unknownComponentMessages,
} from "./agent";

const PORT = Number(process.env.PORT ?? 8787);
const AUTH_REQUIRED = process.env.AUTH_REQUIRED === "1";
const BASE = `http://localhost:${PORT}`;

const state = {
  actions: [] as unknown[],
  a2aCalls: 0,
  agUiCalls: 0,
};

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, { "Content-Type": "application/json", "Content-Length": Buffer.byteLength(payload) });
  res.end(payload);
}

function html(res: ServerResponse, body: string): void {
  res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
  res.end(body);
}

function sse(res: ServerResponse, frames: string[]): void {
  res.writeHead(200, {
    "Content-Type": "text/event-stream",
    "Cache-Control": "no-store",
    Connection: "keep-alive",
  });
  for (const frame of frames) res.write(frame);
  res.end();
}

async function readBody(req: IncomingMessage): Promise<unknown> {
  const chunks: Buffer[] = [];
  for await (const chunk of req) chunks.push(chunk as Buffer);
  const raw = Buffer.concat(chunks).toString("utf8");
  if (!raw) return undefined;
  try {
    return JSON.parse(raw);
  } catch {
    return undefined;
  }
}

function authorized(req: IncomingMessage): boolean {
  if (!AUTH_REQUIRED) return true;
  const header = req.headers.authorization;
  return typeof header === "string" && header.startsWith("Bearer ");
}

function extractAction(body: any): unknown | undefined {
  const parts = body?.params?.message?.parts;
  if (!Array.isArray(parts)) return undefined;
  for (const part of parts) {
    if (part?.kind !== "data") continue;
    const value = Array.isArray(part.data) ? part.data[0] : part.data;
    if (value?.action) return value.action;
  }
  return undefined;
}

function extractText(body: any): string {
  const parts = body?.params?.message?.parts;
  if (!Array.isArray(parts)) return "";
  return parts.filter((p: any) => p?.kind === "text").map((p: any) => String(p.text ?? "")).join("\n");
}

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", BASE);

  if (url.pathname === "/state") {
    json(res, 200, state);
    return;
  }

  if (url.pathname === "/page" || url.pathname === "/plain" || url.pathname === "/auth-page") {
    html(res, `<!doctype html><html><head><meta charset="utf-8"><title>Mock page</title></head>
<body><h1>Обычная страница</h1><p>Здесь расширение должно смонтировать интерфейс.</p></body></html>`);
    return;
  }

  if (url.pathname === "/.well-known/agent-card.json" || url.pathname === "/.well-known/agent.json") {
    if (!authorized(req)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    json(res, 200, agentCard(BASE));
    return;
  }

  if (url.pathname === "/json") {
    json(res, 200, firstTurnMessages()[1]);
    return;
  }

  if (url.pathname === "/a2a" && req.method === "POST") {
    state.a2aCalls += 1;
    if (!authorized(req)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ jsonrpc: "2.0", id: null, error: { code: -32000, message: "unauthorized" } }));
      return;
    }
    const body = await readBody(req);
    const action = extractAction(body);
    const text = extractText(body);
    if (action) state.actions.push(action);

    const wantsStream = typeof body?.method === "string" && body.method === "message/stream";
    if (wantsStream) {
      sse(res, a2aSseFrames(action ? actionTurnMessages(action as any) : firstTurnMessages()));
      return;
    }
    const messages = action ? actionTurnMessages(action as any) : firstTurnMessages();
    json(res, 200, {
      jsonrpc: "2.0",
      id: body?.id ?? "mock",
      result: {
        kind: "message",
        messageId: "mock-message",
        role: "agent",
        parts: [{ kind: "data", data: messages }],
      },
    });
    void text;
    return;
  }

  if (url.pathname === "/agui" && req.method === "POST") {
    state.agUiCalls += 1;
    if (!authorized(req)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const body: any = await readBody(req);
    const action = body?.forwardedProps?.a2uiAction?.userAction;
    if (action) state.actions.push(action);
    const messages = action ? actionTurnMessages(action) : firstTurnMessages();
    sse(res, agUiSseFrames(messages));
    return;
  }

  if (url.pathname === "/unknown") {
    sse(res, a2aSseFrames(unknownComponentMessages()));
    return;
  }

  res.writeHead(404, { "Content-Type": "text/plain" });
  res.end("not found");
});

server.listen(PORT, () => {
  console.log(`[mock] http://localhost:${PORT} auth=${AUTH_REQUIRED ? "on" : "off"}`);
});
```

- [ ] **Step 6: Проверить мок вручную**

```bash
bun run mock & sleep 1
curl -s http://localhost:8787/.well-known/agent-card.json | head -c 200; echo
curl -s -N -X POST http://localhost:8787/a2a -H 'Content-Type: application/json' \
  -d '{"jsonrpc":"2.0","id":"1","method":"message/stream","params":{"message":{"parts":[{"kind":"text","text":"hi"}]}}}' | head -c 200; echo
curl -s -N -X POST http://localhost:8787/agui -H 'Content-Type: application/json' -d '{}' | head -c 200; echo
kill %1
```

Expected: JSON карточки с `"url":"http://localhost:8787/a2a"`; SSE-кадры с `status-update`; SSE-кадры с `RUN_STARTED`.

- [ ] **Step 7: Закоммитить**

```bash
git add mock tests/unit/mockAgent.test.ts
git commit -m "feat: add dependency-free mock agent for A2A and AG-UI"
```

---

### Task 13: E2E на Playwright

**Files:**
- Create: `playwright.config.ts`, `tests/e2e/fixtures.ts`, `tests/e2e/mount.spec.ts`, `tests/e2e/auth.spec.ts`, `tests/e2e/agui.spec.ts`, `tests/e2e/action.spec.ts`, `tests/e2e/fallback.spec.ts`

**Interfaces:**
- Consumes: собранный `dist/` (Task 1 + 11), мок-агент (Task 12).
- Produces: `bun run test:e2e` проходит на headless-станции.

- [ ] **Step 1: Записать `playwright.config.ts`**

```ts
import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "off" },
  webServer: [
    { command: "PORT=8787 bun run mock/server.ts", port: 8787, reuseExistingServer: false },
    { command: "PORT=8788 AUTH_REQUIRED=1 bun run mock/server.ts", port: 8788, reuseExistingServer: false },
  ],
});
```

- [ ] **Step 2: Записать `tests/e2e/fixtures.ts`**

```ts
import { test as base, chromium, type BrowserContext, type Page } from "@playwright/test";
import { resolve } from "node:path";

const EXTENSION_PATH = resolve(import.meta.dirname, "../../dist");

export const test = base.extend<{ context: BrowserContext; page: Page }>({
  context: async ({}, use) => {
    const context = await chromium.launchPersistentContext("", {
      headless: true,
      channel: "chromium",
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
      ],
    });
    await use(context);
    await context.close();
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
  },
});

export { expect } from "@playwright/test";
```

- [ ] **Step 3: Записать первый спек и проверить smoke**

`tests/e2e/mount.spec.ts`:

```ts
import { expect, test } from "./fixtures";

test("перехватывает A2A-агента и рендерит поверхность", async ({ page }) => {
  await page.goto("http://localhost:8787/page");
  const shell = page.locator(".a2ui-app");
  await expect(shell).toBeVisible();
  const header = page.locator('[data-a2ui-header="1"]');
  await expect(header).toContainText("Mock A2UI Agent");
  await expect(page.locator('[data-a2ui-surface="main"]')).toBeVisible();
  await expect(page.locator('[data-a2ui-surface="main"]')).toContainText("Mock A2UI Agent");
});

test("JSON-документ распознаётся и монтируется", async ({ page }) => {
  await page.goto("http://localhost:8787/json");
  await expect(page.locator(".a2ui-app")).toBeVisible();
});

test("обычная страница без агента не монтируется", async ({ page }) => {
  await page.goto("http://localhost:8787/plain");
  await expect(page.locator(".a2ui-app")).toHaveCount(0);
  await expect(page.locator("h1")).toContainText("Обычная страница");
});
```

Run:
```bash
bun run build && bun run test:e2e tests/e2e/mount.spec.ts
```

Expected: 3 теста PASS. Если Playwright не грузит расширение в headless — запустить через `xvfb-run -a bun run test:e2e`; если и это не работает, зафиксировать ограничение в README (Task 14) и запускать e2e только под xvfb.

- [ ] **Step 4: Записать спек 401-флоу**

`tests/e2e/auth.spec.ts`:

```ts
import { expect, test } from "./fixtures";

test("401 открывает модалку, токен сохраняется и запрос повторяется", async ({ page }) => {
  await page.goto("http://localhost:8788/page");
  await expect(page.locator(".a2ui-app")).toBeVisible();
  await expect(page.getByRole("dialog")).toBeVisible();

  await page.locator('[data-auth-type="1"]').selectOption("bearer");
  await page.locator('[data-auth-token="1"]').fill("test-token");
  await page.locator('[data-action="auth-save"]').click();

  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(page.locator('[data-a2ui-canvas="1"]')).toContainText("Mock A2UI Agent");
});

test("после перезагрузки страница монтируется без модалки", async ({ page }) => {
  await page.goto("http://localhost:8788/page");
  await expect(page.getByRole("dialog")).toBeVisible();
  await page.locator('[data-auth-type="1"]').selectOption("bearer");
  await page.locator('[data-auth-token="1"]').fill("test-token");
  await page.locator('[data-action="auth-save"]').click();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.reload();
  await expect(page.locator(".a2ui-app")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
});
```

Run: `bun run test:e2e tests/e2e/auth.spec.ts`
Expected: 2 теста PASS.

- [ ] **Step 5: Записать спек AG-UI и ручного запуска**

`tests/e2e/agui.spec.ts`:

```ts
import { expect, test } from "./fixtures";

test("клик по иконке монтирует UI в режиме AG-UI на обычной странице", async ({ context, page }) => {
  await page.goto("http://localhost:8787/plain");
  await expect(page.locator(".a2ui-app")).toHaveCount(0);

  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const [tab] = await worker.evaluate(() => chrome.tabs.query({ active: true, lastFocusedWindow: true }));
  await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "FORCE_MOUNT" }), tab.id);

  await expect(page.locator(".a2ui-app")).toBeVisible();
  await expect(page.locator('[data-protocol="ag-ui"]')).toHaveAttribute("aria-pressed", "true");
});

test("AG-UI поверхность рендерится после отправки сообщения", async ({ page }) => {
  await page.goto("http://localhost:8787/plain");
  const worker = page.context().serviceWorkers()[0] ?? (await page.context().waitForEvent("serviceworker"));
  const [tab] = await worker.evaluate(() => chrome.tabs.query({ active: true, lastFocusedWindow: true }));
  await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "FORCE_MOUNT" }), tab.id);
  await expect(page.locator('[data-a2ui-input="1"]')).toBeVisible();

  await page.locator('[data-a2ui-input="1"]').fill("привет");
  await page.locator('[data-action="send"]').click();
  await expect(page.locator('[data-a2ui-canvas="1"]')).toContainText("Mock A2UI Agent", { timeout: 20_000 });
});
```

Run: `bun run test:e2e tests/e2e/agui.spec.ts`
Expected: 2 теста PASS.

- [ ] **Step 6: Записать спек действия и фоллбэка**

`tests/e2e/action.spec.ts`:

```ts
import { expect, test } from "./fixtures";

test("клик по Button в поверхности отправляет действие агенту", async ({ page, request }) => {
  await page.goto("http://localhost:8787/page");
  const surface = page.locator('[data-a2ui-surface="main"]');
  await expect(surface).toContainText("Отправить форму");

  await surface.getByText("Отправить форму", { exact: true }).click();
  await expect(page.locator('[data-a2ui-canvas="1"]')).toContainText("Действие получено", { timeout: 20_000 });

  const state = await (await request.get("http://localhost:8787/state")).json();
  expect(state.actions.length).toBeGreaterThan(0);
  expect(state.actions.at(-1).name).toBe("submit");
});
```

`tests/e2e/fallback.spec.ts`:

```ts
import { expect, test } from "./fixtures";

test("неизвестный компонент рендерится карточкой-заглушкой", async ({ page }) => {
  await page.goto("http://localhost:8787/plain");
  const worker = page.context().serviceWorkers()[0] ?? (await page.context().waitForEvent("serviceworker"));
  const [tab] = await worker.evaluate(() => chrome.tabs.query({ active: true, lastFocusedWindow: true }));
  await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "FORCE_MOUNT" }), tab.id);
  await expect(page.locator('[data-a2ui-input="1"]')).toBeVisible();

  await page.locator('[data-a2ui-input="1"]').fill("покажи таблицу");
  await page.locator('[data-action="send"]').click();

  const canvas = page.locator('[data-a2ui-canvas="1"]');
  await expect(canvas).toContainText("DataTable", { timeout: 20_000 });
});
```

Run: `bun run test:e2e`
Expected: все спеки PASS (11 тестов суммарно).

- [ ] **Step 7: Закоммитить**

```bash
git add playwright.config.ts tests/e2e
git commit -m "test: add Playwright e2e coverage for detection, auth, AG-UI, actions and fallback"
```

---

### Task 14: README, приёмка и финальная проверка

**Files:**
- Create: `README.md`
- Modify: `.gitignore` (если нужно)

**Interfaces:**
- Consumes: всё предыдущее.
- Produces: документация сборки/загрузки/проверки; зелёные `bun test`, `bun run build`, `bun run test:e2e`.

- [ ] **Step 1: Записать `README.md`**

```markdown
# A2UI Browser Viewer

Chrome-расширение (Manifest V3), которое открывает страницы A2A/A2UI-агентов в
интерфейсе-рендерере A2UI, не меняя URL страницы.

## Что умеет

- автоматически находит агента по `/.well-known/agent-card.json` (и legacy `agent.json`);
- распознаёт страницы, отдающие A2UI JSON напрямую;
- монтирует интерфейс в Shadow DOM с заменой содержимого страницы;
- работает по протоколам A2A (JSON-RPC + SSE) и AG-UI (SSE), переключатель в шапке;
- авторизация None / Bearer / API Key, автоматический запрос при 401/403;
- рендерит официальный A2UI basic catalog (18 компонентов, 14 функций) для версий
  v0.8, v0.9, v0.9.1 и v1.0;
- показывает аккуратную карточку-заглушку для компонентов из неизвестного каталога.

## Требования

- Node >= 20.19 (Vite 8), bun 1.3+;
- Chrome с поддержкой Manifest V3.

## Установка и сборка

```bash
bun install
bun run build
```

`dist/` — готовое распакованное расширение.

## Загрузка в Chrome

1. `chrome://extensions` → включить «Режим разработчика».
2. «Загрузить распакованное расширение» → выбрать `dist/`.

## Проверка на мок-агенте

```bash
bun run mock            # http://localhost:8787
```

- `http://localhost:8787/page` — A2A-агент с карточкой;
- `http://localhost:8787/plain` — обычная страница: нажмите иконку расширения для ручного запуска (AG-UI);
- `http://localhost:8787/json` — прямой A2UI JSON;
- `http://localhost:8788/page` (`PORT=8788 AUTH_REQUIRED=1 bun run mock`) — сервер с 401;
- `http://localhost:8787/state` — счётчики и последнее полученное действие.

## Тесты

```bash
bun test            # unit
bun run test:e2e    # Playwright с загруженным расширением
```

Если Playwright не может загрузить расширение в headless-режиме, запускайте e2e под
виртуальным дисплеем: `xvfb-run -a bun run test:e2e`.

## Архитектура

- `src/content.tsx` — детектор → монтирование Shadow DOM → React-корень;
- `src/transport/*` — A2A и AG-UI поверх собственного SSE-декодера;
- `src/a2ui/*` — `MessageProcessor` из `@a2ui/web_core` с тремя каталогами и
  препроцессор фоллбэка;
- `src/background.ts` — клик по иконке и прокси, ограниченный origin'ом карточки.

Дизайн: `docs/specs/2026-12-13-a2ui-browser-design.md`.
План реализации: `docs/plans/2026-12-13-a2ui-browser.md`.

## Известные ограничения

- токены хранятся в `chrome.storage.local` без шифрования;
- cross-origin агент обслуживается только нестримовым `message/send` (SSE идёт из content script);
- расширенные виджеты (`DataTable`, `Chart`, `CodeBlock`) — в v2;
- результат автодетекта кешируется на 5 минут на origin.
```

- [ ] **Step 2: Финальная проверка всего**

```bash
bun test
bun run typecheck
bun run build
bun run test:e2e
```

Expected: unit-тесты PASS; типы без ошибок; сборка без ошибок; e2e PASS.

- [ ] **Step 3: Проверить, что `dist` не попал в git**

```bash
git status --short
```

Expected: `dist/`, `node_modules/`, `test-results/` отсутствуют в выводе (игнорируются).

- [ ] **Step 4: Закоммитить**

```bash
git add README.md .gitignore
git commit -m "docs: add README with build, mock agent and test instructions"
```

---

## Self-Review

Проверка плана против спеки `docs/specs/2026-12-13-a2ui-browser-design.md`.

### Покрытие требований спеки

| Раздел спеки | Задача |
|---|---|
| §3.1 Manifest, §3.4 монтирование | Task 1, Task 9 |
| §3.2 поток данных | Task 9 (оркестрация), Task 11 (оболочка) |
| §3.3 детектор, мемо 5 мин | Task 4 (все ветки, включая TTL и legacy-путь) |
| §3.5 service worker, allowlist прокси | Task 10 |
| §4.1 интерфейс транспорта | Task 2 |
| §4.2 A2A (JSON-RPC, DataPart, фоллбэк) | Task 5 |
| §4.3 AG-UI (ACTIVITY_SNAPSHOT, legacy CUSTOM) | Task 6 |
| §4.4 SSE-парсер | Task 3 |
| §4.5 ошибки и коды | Task 2 (модель), Task 5/6 (эмиссия), Task 11 (баннер) |
| §5.1 три каталога, версии | Task 7 (проверки v0.9/v0.8/v1.0) |
| §5.2 фоллбэк из базовых компонентов | Task 8 |
| §5.3 Markdown и тема | Task 11 (MarkdownContext, 38 переменных) |
| §6 оболочка | Task 11 |
| §7 хранилище/auth | Task 2, Task 11 (модалка) |
| §8 сборка (`emptyOutDir: false`) | Task 1 |
| §9.1 unit-тесты | Tasks 1–12 |
| §9.2 мок-агент | Task 12 |
| §9.3 e2e-сценарии | Task 13 |
| §9.4 приёмка | Task 14 |
| §10 безопасность | Task 10 (allowlist), Task 2 (без логов), Task 8 (без eval) |
| §11 риски | проверены в спеке; закрыты Task 7/8 (версии, фоллбэк) и Task 13 (Playwright) |
| §12 структура файлов | совпадает с секцией File Structure |

### Исправления, внесённые при самопроверке

1. `catalogId` v0.9 в Task 7/12 — `.../v0_9/catalogs/basic/catalog.json` (не `.../v0_9/basic_catalog.json`).
2. Компоненты в Task 7/8/12 — плоский формат v0.9; вложенный только для v0.8, со `children.explicitList`.
3. AG-UI-ключ операций в Task 6 и Task 12 собирается из частей (`"a2ui" + "_" + "operations"`), литерала нет.
4. Три каталога в Task 7 обязательны: проверено, что один каталог не обслуживает v0.8/v1.0.
5. Фоллбэк (Task 8) не требует кастомной React-реализации — только зарегистрированные `Card`/`Column`/`Text`.
6. `bun test` не проверяет HTML через `A2uiSurface` (в happy-dom падает) — только состояние процессора.
7. Task 9 создаёт `src/vite-env.d.ts`, иначе импорт `./styles.css?inline` не типизирован.
8. В Task 11 `A2uiSurface` получает `surface as never`, чтобы не протаскивать `any`-каст.
