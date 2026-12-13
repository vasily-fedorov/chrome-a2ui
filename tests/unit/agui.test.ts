import { expect, test } from "bun:test";
import {
  AGUI_OPERATIONS_KEY,
  A2UI_ACTIVITY_TYPE,
  AgUiTransport,
  agUiEventToMessages,
  buildAgUiBody,
} from "../../src/transport/agui";
import { createTransport } from "../../src/transport/index";
import { CAPABILITIES } from "../../src/a2ui/catalogs";

const V09 = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";
const V10 = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";

const ACTION = {
  name: "pick",
  surfaceId: "s1",
  sourceComponentId: "btn",
  timestamp: "2026-01-01T00:00:00Z",
  context: { id: 3 },
};

test("ключ операций и activityType соответствуют протоколу", () => {
  expect(AGUI_OPERATIONS_KEY).toBe("a2ui" + "_" + "operations");
  expect(A2UI_ACTIVITY_TYPE).toBe("a2ui-surface");
});

test("buildAgUiBody: текстовый ввод", () => {
  const body = buildAgUiBody({ kind: "text", text: "привет" }, { threadId: "t1", capabilities: CAPABILITIES }) as any;
  expect(body.threadId).toBe("t1");
  expect(body.messages).toHaveLength(1);
  expect(body.messages[0].role).toBe("user");
  expect(body.messages[0].content).toBe("привет");
  expect(body.context).toEqual([{ description: "a2ui_supported", value: "true" }]);
  expect(typeof body.runId).toBe("string");
  expect(body.forwardedProps.a2uiRendererCapabilities).toEqual({ "1.0": { supportedCatalogIds: [V10] } });
  expect(body.forwardedProps.a2uiClientCapabilities).toEqual({ "v0.9": { supportedCatalogIds: [V09] } });
});

test("buildAgUiBody: действие уходит в forwardedProps, messages пуст", () => {
  const body = buildAgUiBody({ kind: "action", action: ACTION }, { threadId: "t1", capabilities: CAPABILITIES }) as any;
  expect(body.messages).toEqual([]);
  expect(body.forwardedProps.a2uiAction.userAction).toEqual(ACTION);
  expect(body.forwardedProps.a2uiAction.surfaceId).toBe(ACTION.surfaceId);
  expect(body.forwardedProps.a2uiAction.name).toBe(ACTION.name);
  expect(body.forwardedProps.a2uiRendererCapabilities).toEqual({ "1.0": { supportedCatalogIds: [V10] } });
  expect(body.forwardedProps.a2uiClientCapabilities).toEqual({ "v0.9": { supportedCatalogIds: [V09] } });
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
  expect(
    agUiEventToMessages({ type: "CUSTOM", name: "a2ui", value: [{ createSurface: { surfaceId: "s" } }] }),
  ).toEqual([{ createSurface: { surfaceId: "s" } }]);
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

  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);

  expect(transport.threadId).toBe("server-thread");
  expect(events).toEqual([
    { kind: "messages", messages: [{ createSurface: { surfaceId: "s" } }] },
    { kind: "status", text: "думаю" },
  ]);
});

test("AgUiTransport: RUN_ERROR даёт PROTOCOL", async () => {
  const fetchImpl = (async () =>
    sseResponse([{ type: "RUN_ERROR", message: "сломалось" }])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("PROTOCOL");
});

test("AgUiTransport: 401 даёт AUTH_REQUIRED", async () => {
  const fetchImpl = (async () => new Response("", { status: 401 })) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].error.code).toBe("AUTH_REQUIRED");
});

test("AgUiTransport: не-SSE ответ даёт PROTOCOL", async () => {
  const fetchImpl = (async () =>
    new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" },
    })) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].error.code).toBe("PROTOCOL");
});

test("createTransport выбирает реализацию по протоколу", () => {
  const fetchImpl = (async () => new Response("")) as unknown as typeof fetch;
  const a2a = createTransport({ protocol: "a2a", endpoint: "http://x/a2a", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const agui = createTransport({ protocol: "ag-ui", endpoint: "http://x/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  expect(a2a.protocol).toBe("a2a");
  expect(agui.protocol).toBe("ag-ui");
});
