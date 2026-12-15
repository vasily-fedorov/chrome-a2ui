import { expect, test } from "bun:test";
import {
  A2UI_OPERATIONS_KEY,
  capabilityErrorFrames,
  hasA2uiCapabilities,
  v10SurfaceMessages,
  actionTurnMessages,
  actionTextFrames,
  agentCard,
  agUiSseFrames,
  a2aSseFrames,
  firstTurnMessages,
  unknownComponentMessages,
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
  expect(JSON.stringify(messages)).toContain("submit");
});

test("actionTextFrames отдаёт несколько дельт, склейка равна исходному тексту", () => {
  const events = actionTextFrames("Заказ принят.").map((frame) => JSON.parse(frame.slice(6)));
  const deltas = events
    .filter((event) => event.type === "TEXT_MESSAGE_CONTENT")
    .map((event) => event.delta);
  expect(deltas.length).toBeGreaterThan(1);
  expect(deltas.join("")).toBe("Заказ принят.");
  expect(events[0].type).toBe("RUN_STARTED");
  expect(events.at(-1).type).toBe("RUN_FINISHED");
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

test("v1.0 поверхность: deleteSurface + createSurface с компонентами внутри", () => {
  const messages = v10SurfaceMessages() as any[];
  expect(messages[0].version).toBe("1.0");
  expect(messages[0].deleteSurface.surfaceId).toBe("order_form");
  expect(messages[1].createSurface.catalogId).toBe(
    "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json",
  );
  expect(messages[1].createSurface.components.length).toBeGreaterThan(3);
});

test("AG-UI кадры формы: ACTIVITY_SNAPSHOT с массивом операций, без CUSTOM", () => {
  const frames = agUiSseFrames(v10SurfaceMessages());
  const parsed = frames.map((frame) => JSON.parse(frame.slice(6)));
  const customs = parsed.filter((event) => event.type === "CUSTOM");
  expect(customs).toHaveLength(0);
  const snapshots = parsed.filter((event) => event.type === "ACTIVITY_SNAPSHOT");
  expect(snapshots).toHaveLength(1);
  expect(snapshots[0].activityType).toBe("a2ui-surface");
  expect(snapshots[0].replace).toBe(true);
  expect(Array.isArray(snapshots[0].content[A2UI_OPERATIONS_KEY])).toBe(true);
  expect(parsed[0].type).toBe("RUN_STARTED");
  expect(parsed.at(-1).type).toBe("RUN_FINISHED");
});

test("hasA2uiCapabilities требует оба ключа с непустыми каталогами", () => {
  expect(hasA2uiCapabilities(undefined)).toBe(false);
  expect(hasA2uiCapabilities({})).toBe(false);
  expect(
    hasA2uiCapabilities({ a2uiRendererCapabilities: { "1.0": { supportedCatalogIds: ["x"] } } }),
  ).toBe(false);
  expect(
    hasA2uiCapabilities({
      a2uiRendererCapabilities: { "1.0": { supportedCatalogIds: ["x"] } },
      a2uiClientCapabilities: { "v0.9": { supportedCatalogIds: ["y"] } },
    }),
  ).toBe(true);
});

test("кадры ошибки отсутствия capabilities содержат RUN_ERROR", () => {
  const frames = capabilityErrorFrames();
  expect(frames.some((frame) => frame.includes('"no_capabilities"'))).toBe(true);
});
