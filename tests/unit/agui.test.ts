import { expect, test } from "bun:test";
import {
  AGUI_OPERATIONS_KEY,
  A2UI_ACTIVITY_TYPE,
  AgUiTransport,
  agUiEventToMessages,
  buildAgUiBody,
  surfaceTextFromOperations,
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

const CLIENT_CAPS = {
  "v0.9": { supportedCatalogIds: [V09] },
  "v0.9.1": { supportedCatalogIds: [V09] },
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
  expect(body.forwardedProps.a2uiClientCapabilities).toEqual(CLIENT_CAPS);
});

test("buildAgUiBody: действие уходит в forwardedProps, messages пуст", () => {
  const body = buildAgUiBody({ kind: "action", action: ACTION }, { threadId: "t1", capabilities: CAPABILITIES }) as any;
  expect(body.messages).toEqual([]);
  expect(body.forwardedProps.a2uiAction.userAction).toEqual(ACTION);
  expect(body.forwardedProps.a2uiAction.surfaceId).toBe(ACTION.surfaceId);
  expect(body.forwardedProps.a2uiAction.name).toBe(ACTION.name);
  expect(body.forwardedProps.a2uiRendererCapabilities).toEqual({ "1.0": { supportedCatalogIds: [V10] } });
  expect(body.forwardedProps.a2uiClientCapabilities).toEqual(CLIENT_CAPS);
});

test("buildAgUiBody: protocolVersion не утекает в a2uiAction", () => {
  const body = buildAgUiBody(
    { kind: "action", action: { ...ACTION, protocolVersion: "v0.9" } },
    { threadId: "t1", capabilities: CAPABILITIES },
  ) as any;
  expect(body.forwardedProps.a2uiAction.protocolVersion).toBeUndefined();
  expect(body.forwardedProps.a2uiAction.userAction).toEqual(ACTION);
});

test("agUiEventToMessages: ACTIVITY_SNAPSHOT с массивом операций", () => {
  const event = {
    type: "ACTIVITY_SNAPSHOT",
    messageId: "a2ui-surface-s",
    activityType: A2UI_ACTIVITY_TYPE,
    content: { [AGUI_OPERATIONS_KEY]: [{ createSurface: { surfaceId: "s" } }] },
  };
  expect(agUiEventToMessages(event)).toEqual([{ createSurface: { surfaceId: "s" } }]);
});

test("agUiEventToMessages: одиночный объект вместо массива — ошибка протокола", () => {
  const event = {
    type: "ACTIVITY_SNAPSHOT",
    messageId: "a2ui-surface-s",
    activityType: A2UI_ACTIVITY_TYPE,
    content: { [AGUI_OPERATIONS_KEY]: { createSurface: { surfaceId: "s" } } },
  };
  expect(() => agUiEventToMessages(event)).toThrow(/массивом/);
});

test("agUiEventToMessages: ACTIVITY_SNAPSHOT без messageId — ошибка протокола", () => {
  const event = {
    type: "ACTIVITY_SNAPSHOT",
    activityType: A2UI_ACTIVITY_TYPE,
    content: { [AGUI_OPERATIONS_KEY]: [] },
  };
  expect(() => agUiEventToMessages(event)).toThrow(/messageId/);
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

function sseResponse(frames: unknown[], close = true): Response {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const frame of frames) controller.enqueue(enc.encode(`data: ${JSON.stringify(frame)}\n\n`));
      if (close) controller.close();
    },
  });
  return new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

function snapshot(ops: unknown[], options: { messageId?: string; replace?: boolean } = {}) {
  const { messageId = "a2ui-surface-mock", replace } = options;
  return {
    type: "ACTIVITY_SNAPSHOT",
    messageId,
    activityType: A2UI_ACTIVITY_TYPE,
    content: { [AGUI_OPERATIONS_KEY]: ops },
    ...(replace === undefined ? {} : { replace }),
  };
}

test("buildAgUiBody: история диалога идёт перед новой репликой", () => {
  const history = [
    { id: "u1", role: "user", content: "меня зовут Василий" },
    { id: "a1", role: "assistant", content: "Запомнил." },
  ] as const;
  const body = buildAgUiBody(
    { kind: "text", text: "как меня зовут?" },
    { threadId: "t1", capabilities: CAPABILITIES, history: [...history], messageId: "u2" },
  ) as any;
  expect(body.messages).toEqual([...history, { id: "u2", role: "user", content: "как меня зовут?" }]);
});

test("surfaceTextFromOperations: текст Text-компонентов в порядке обхода", () => {
  const text = surfaceTextFromOperations([
    { createSurface: { surfaceId: "s" } },
    {
      updateComponents: {
        surfaceId: "s",
        components: [
          { id: "root", component: "Column", children: ["title", "card"] },
          { id: "title", component: "Text", text: "Питомцы" },
          { id: "card", component: "Card", child: "note" },
          { id: "note", component: "Text", text: { literalString: "Всего 2" } },
          { id: "btn", component: "Button", child: "btnLabel" },
          { id: "btnLabel", component: "Text", text: "Обновить" },
        ],
      },
    },
  ]);
  expect(text).toBe("Питомцы\nВсего 2\nОбновить");
});

test("AgUiTransport: ход записывается в историю и уходит в следующем messages", async () => {
  const seen: any[] = [];
  const fetchImpl = (async (_url: string, init?: RequestInit) => {
    seen.push(JSON.parse(String(init?.body)));
    return sseResponse([
      { type: "RUN_STARTED", threadId: "t" },
      { type: "TEXT_MESSAGE_CONTENT", delta: "Запомнил." },
      snapshot(
        [
          {
            updateComponents: {
              surfaceId: "s",
              components: [
                { id: "root", component: "Text", text: "Готово" },
              ],
            },
          },
        ],
        { replace: true },
      ),
      { type: "RUN_FINISHED" },
    ]);
  }) as unknown as typeof fetch;

  const transport = new AgUiTransport({
    endpoint: "http://a.test/agui",
    headers: {},
    capabilities: CAPABILITIES,
    fetchImpl,
  });
  for await (const _event of transport.send({ kind: "text", text: "Меня зовут Василий" })) void _event;

  expect(transport.dialogHistory().map((message) => message.role)).toEqual(["user", "assistant"]);
  const answer = transport.dialogHistory()[1]!;
  expect(answer.content).toContain("Запомнил.");
  expect(answer.content).toContain("Готово");

  for await (const _event of transport.send({ kind: "text", text: "Как меня зовут?" })) void _event;
  expect(seen[1].messages).toHaveLength(3);
  expect(seen[1].messages[0]).toMatchObject({ role: "user", content: "Меня зовут Василий" });
  expect(seen[1].messages[1]).toMatchObject({ role: "assistant", content: answer.content });
  expect(seen[1].messages[2]).toMatchObject({ role: "user", content: "Как меня зовут?" });
});

test("AgUiTransport: RUN_ERROR не записывает ход в историю", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      { type: "TEXT_MESSAGE_CONTENT", delta: "половина" },
      { type: "RUN_ERROR", message: "сломалось" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({
    endpoint: "http://a.test/agui",
    headers: {},
    capabilities: CAPABILITIES,
    fetchImpl,
  });
  for await (const _event of transport.send({ kind: "text", text: "привет" })) void _event;
  expect(transport.dialogHistory()).toEqual([]);
});

test("AgUiTransport: действие не пишет user-реплику, но ответ попадает в историю", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      { type: "TEXT_MESSAGE_CONTENT", delta: "Сохранено" },
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({
    endpoint: "http://a.test/agui",
    headers: {},
    capabilities: CAPABILITIES,
    fetchImpl,
  });
  for await (const _event of transport.send({ kind: "action", action: ACTION })) void _event;
  expect(transport.dialogHistory()).toHaveLength(1);
  expect(transport.dialogHistory()[0]).toMatchObject({ role: "assistant", content: "Сохранено" });
});

test("AgUiTransport: история ограничена AGUI_HISTORY_LIMIT репликами", async () => {
  const history = Array.from({ length: 100 }, (_v, index) => ({
    id: `m${index}`,
    role: "user" as const,
    content: `реплика ${index}`,
  }));
  const fetchImpl = (async () => sseResponse([{ type: "RUN_FINISHED" }])) as unknown as typeof fetch;
  const transport = new AgUiTransport({
    endpoint: "http://a.test/agui",
    headers: {},
    capabilities: CAPABILITIES,
    history,
    fetchImpl,
  });
  for await (const _event of transport.send({ kind: "text", text: "последняя" })) void _event;
  const dialog = transport.dialogHistory();
  expect(dialog.length).toBe(40);
  expect(dialog[dialog.length - 1]).toMatchObject({ role: "user", content: "последняя" });
});

test("AgUiTransport запоминает threadId из RUN_STARTED и отдаёт поверхности", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      { type: "RUN_STARTED", threadId: "server-thread" },
      snapshot([{ createSurface: { surfaceId: "s" } }], { replace: true }),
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

test("AgUiTransport: RUN_FINISHED завершает поток, даже если соединение не закрыто", async () => {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "RUN_STARTED", threadId: "t" })}\n\n`));
      controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "RUN_FINISHED" })}\n\n`));
      controller.enqueue(enc.encode(`data: ${JSON.stringify({ type: "TEXT_MESSAGE_CONTENT", delta: "позже" })}\n\n`));
    },
  });
  const fetchImpl = (async () =>
    new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events).toEqual([]);
}, 3000);

test("AgUiTransport: RUN_ERROR сохраняет code и текст", async () => {
  const fetchImpl = (async () =>
    sseResponse([{ type: "RUN_ERROR", message: "сломалось", code: "a2ui_invalid_block" }])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("PROTOCOL");
  expect(events[0].error.message).toContain("сломалось");
  expect(events[0].error.message).toContain("a2ui_invalid_block");
});

test("AgUiTransport: RUN_ERROR без code не добавляет скобок", async () => {
  const fetchImpl = (async () =>
    sseResponse([{ type: "RUN_ERROR", message: "сломалось" }])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].error.message).toBe("сломалось");
});

test("AgUiTransport: replace:false с тем же messageId игнорируется", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      snapshot([{ createSurface: { surfaceId: "first" } }]),
      snapshot([{ createSurface: { surfaceId: "second" } }]),
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events).toEqual([
    { kind: "messages", messages: [{ createSurface: { surfaceId: "first" } }] },
  ]);
});

test("AgUiTransport: replace:true с тем же messageId применяется заново", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      snapshot([{ deleteSurface: { surfaceId: "s" } }], { replace: true }),
      snapshot([{ createSurface: { surfaceId: "s" } }], { replace: true }),
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events).toEqual([
    { kind: "messages", messages: [{ deleteSurface: { surfaceId: "s" } }] },
    { kind: "messages", messages: [{ createSurface: { surfaceId: "s" } }] },
  ]);
});

test("AgUiTransport: одиночный объект в ACTIVITY_SNAPSHOT даёт ошибку, не тихую подмену", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      {
        type: "ACTIVITY_SNAPSHOT",
        messageId: "a2ui-surface-s",
        activityType: A2UI_ACTIVITY_TYPE,
        content: { [AGUI_OPERATIONS_KEY]: { createSurface: { surfaceId: "s" } } },
        replace: true,
      },
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events).toHaveLength(1);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("PROTOCOL");
  expect(events[0].error.message).toContain("массивом");
});

test("AgUiTransport: ACTIVITY_DELTA добавляет операцию через JSON Patch и отдаёт только новую", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      snapshot([{ createSurface: { surfaceId: "s" } }], { replace: true }),
      {
        type: "ACTIVITY_DELTA",
        messageId: "a2ui-surface-mock",
        activityType: A2UI_ACTIVITY_TYPE,
        patch: [
          {
            op: "add",
            path: `/${AGUI_OPERATIONS_KEY}/-`,
            value: { updateComponents: { surfaceId: "s", components: [] } },
          },
        ],
      },
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events).toEqual([
    { kind: "messages", messages: [{ createSurface: { surfaceId: "s" } }] },
    { kind: "messages", messages: [{ updateComponents: { surfaceId: "s", components: [] } }] },
  ]);
});

test("AgUiTransport: ACTIVITY_DELTA, меняющая применённую операцию, даёт ошибку", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      snapshot([{ createSurface: { surfaceId: "s" } }], { replace: true }),
      {
        type: "ACTIVITY_DELTA",
        messageId: "a2ui-surface-mock",
        activityType: A2UI_ACTIVITY_TYPE,
        patch: [{ op: "replace", path: `/${AGUI_OPERATIONS_KEY}/0`, value: { deleteSurface: { surfaceId: "s" } } }],
      },
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  const errors = events.filter((e) => e.kind === "error");
  expect(errors).toHaveLength(1);
  expect(errors[0].error.code).toBe("PROTOCOL");
  expect(errors[0].error.message).toContain("уже применённой");
});

test("AgUiTransport: ACTIVITY_DELTA для неизвестной activity даёт ошибку", async () => {
  const fetchImpl = (async () =>
    sseResponse([
      {
        type: "ACTIVITY_DELTA",
        messageId: "unknown",
        activityType: A2UI_ACTIVITY_TYPE,
        patch: [{ op: "add", path: `/${AGUI_OPERATIONS_KEY}/-`, value: {} }],
      },
      { type: "RUN_FINISHED" },
    ])) as unknown as typeof fetch;
  const transport = new AgUiTransport({ endpoint: "http://a.test/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.message).toContain("неизвестной activity");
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

test("AgUiTransport: таймаут соединения даёт NETWORK", async () => {
  const fetchImpl = ((_url: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as unknown as typeof fetch;
  const transport = new AgUiTransport({
    endpoint: "http://a.test/agui",
    headers: {},
    capabilities: CAPABILITIES,
    fetchImpl,
    timeouts: { connectMs: 30 },
  });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("NETWORK");
  expect(events[0].error.message).toContain("таймаут соединения");
}, 3000);

test("AgUiTransport: idle-таймаут потока даёт NETWORK", async () => {
  const stream = new ReadableStream<Uint8Array>({ start() {} });
  const fetchImpl = (async () =>
    new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as unknown as typeof fetch;
  const transport = new AgUiTransport({
    endpoint: "http://a.test/agui",
    headers: {},
    capabilities: CAPABILITIES,
    fetchImpl,
    timeouts: { idleMs: 30 },
  });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("NETWORK");
  expect(events[0].error.message).toContain("таймаут потока");
}, 3000);

test("createTransport выбирает реализацию по протоколу", () => {
  const fetchImpl = (async () => new Response("")) as unknown as typeof fetch;
  const a2a = createTransport({ protocol: "a2a", endpoint: "http://x/a2a", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  const agui = createTransport({ protocol: "ag-ui", endpoint: "http://x/agui", headers: {}, capabilities: CAPABILITIES, fetchImpl });
  expect(a2a.protocol).toBe("a2a");
  expect(agui.protocol).toBe("ag-ui");
});

test("createTransport передаёт сохранённый threadId в AG-UI транспорт", () => {
  const fetchImpl = (async () => new Response("")) as unknown as typeof fetch;
  const agui = createTransport({
    protocol: "ag-ui",
    endpoint: "http://x/awp",
    headers: {},
    capabilities: CAPABILITIES,
    threadId: "t-saved",
    fetchImpl,
  });
  expect(agui.threadId).toBe("t-saved");
});
