import { expect, test } from "bun:test";
import {
  A2A_EXTENSIONS_HEADER,
  A2aTransport,
  buildA2aBody,
} from "../../src/transport/a2a";
import {
  extractA2aPayload,
  extractParts,
} from "../../src/transport/extract";
import { CAPABILITIES } from "../../src/a2ui/catalogs";

const CAPS = CAPABILITIES;
const V09 = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";
const V10 = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
const CLIENT_CAPS = {
  "v0.9": { supportedCatalogIds: [V09] },
  "v0.9.1": { supportedCatalogIds: [V09] },
};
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
  expect(body.params.message.metadata.a2uiRendererCapabilities).toEqual({
    "1.0": { supportedCatalogIds: [V10] },
  });
  expect(body.params.message.metadata.a2uiClientCapabilities).toEqual(CLIENT_CAPS);
  expect(typeof body.params.message.messageId).toBe("string");
});

test("buildA2aBody: действие — DataPart.data объектом (не массивом)", () => {
  const body = buildA2aBody({ kind: "action", action: ACTION }, { capabilities: CAPS }) as any;
  const part = body.params.message.parts[0];
  expect(part.kind).toBe("data");
  expect(part.metadata.mimeType).toBe("application/a2ui+json");
  expect(Array.isArray(part.data)).toBe(false);
  expect(part.data).toEqual({ version: "v0.9", action: ACTION });
});

test("buildA2aBody: действие v1.0 отправляет version 1.0 и не шлёт protocolVersion", () => {
  const body = buildA2aBody(
    { kind: "action", action: { ...ACTION, protocolVersion: "1.0" } },
    { capabilities: CAPS },
  ) as any;
  const part = body.params.message.parts[0];
  expect(part.data.version).toBe("1.0");
  expect(part.data.action).toEqual(ACTION);
  expect(part.data.action.protocolVersion).toBeUndefined();
});

test("buildA2aBody: явные method и id", () => {
  const body = buildA2aBody(
    { kind: "text", text: "x" },
    { method: "message/send", capabilities: CAPS, id: "r1" },
  ) as any;
  expect(body.method).toBe("message/send");
  expect(body.id).toBe("r1");
});

test("extractParts: data массивом и объектом, text — статус, error — ошибка", () => {
  const extracted = extractParts([
    { kind: "text", text: "статус" },
    { kind: "data", data: [{ createSurface: { surfaceId: "a" } }, { deleteSurface: { surfaceId: "b" } }] },
    { kind: "data", data: { updateDataModel: { surfaceId: "a" } } },
    { kind: "error", text: "bad" },
  ]);
  expect(extracted.messages).toEqual([
    { createSurface: { surfaceId: "a" } },
    { deleteSurface: { surfaceId: "b" } },
    { updateDataModel: { surfaceId: "a" } },
  ]);
  expect(extracted.status).toBe("статус");
  expect(extracted.errors).toHaveLength(1);
  expect(extracted.errors[0]!.message).toBe("bad");
});

test("extractA2aPayload: сообщение с role user (эхо запроса) игнорируется", () => {
  const payload = {
    result: {
      kind: "status-update",
      contextId: "ctx",
      status: {
        message: {
          role: "user",
          parts: [
            { kind: "text", text: "hello" },
            { kind: "data", data: { version: "1.0", action: { name: "x" } } },
          ],
        },
      },
    },
  };
  const extracted = extractA2aPayload(payload);
  expect(extracted.messages).toEqual([]);
  expect(extracted.errors).toEqual([]);
  expect(extracted.status).toBeUndefined();
});

test("extractParts: не-A2UI элемент в data даёт ошибку протокола", () => {
  const extracted = extractParts([
    { kind: "data", data: [{ hello: "world" }] },
    { kind: "data", data: { version: "v0.9", action: {} } },
  ]);
  expect(extracted.messages).toEqual([]);
  expect(extracted.errors).toHaveLength(2);
  expect(extracted.errors[0]!.code).toBe("PROTOCOL");
});

test("extractParts: data с чужим mimeType игнорируется", () => {
  const extracted = extractParts([
    { kind: "data", data: { notA2ui: true }, metadata: { mimeType: "application/json" } },
    { kind: "data", data: { createSurface: { surfaceId: "s" } }, metadata: { mimeType: "application/a2ui+json" } },
  ]);
  expect(extracted.messages).toEqual([{ createSurface: { surfaceId: "s" } }]);
  expect(extracted.errors).toHaveLength(0);
});

test("extractA2aPayload: task со status.message и artifacts", () => {
  const payload = {
    result: {
      kind: "task",
      status: { message: { parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] } },
      artifacts: [
        { parts: [{ kind: "data", data: [{ updateComponents: { surfaceId: "s", components: [] } }] }] },
      ],
    },
  };
  expect(extractA2aPayload(payload).messages).toEqual([
    { createSurface: { surfaceId: "s" } },
    { updateComponents: { surfaceId: "s", components: [] } },
  ]);
});

test("extractA2aPayload: message, status-update, artifact-update", () => {
  expect(
    extractA2aPayload({
      result: { kind: "message", parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "x" } } }] },
    }).messages,
  ).toEqual([{ deleteSurface: { surfaceId: "x" } }]);
  expect(
    extractA2aPayload({
      result: {
        kind: "status-update",
        status: { message: { parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "y" } } }] } },
      },
    }).messages,
  ).toEqual([{ deleteSurface: { surfaceId: "y" } }]);
  expect(
    extractA2aPayload({
      result: {
        kind: "artifact-update",
        artifact: { parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "z" } } }] },
      },
    }).messages,
  ).toEqual([{ deleteSurface: { surfaceId: "z" } }]);
});

test("extractA2aPayload: JSON-RPC error даёт ошибку протокола с code и message", () => {
  const extracted = extractA2aPayload({
    jsonrpc: "2.0",
    error: { code: -32602, message: "DataPart.data: Input should be a valid dictionary" },
  });
  expect(extracted.messages).toEqual([]);
  expect(extracted.errors).toHaveLength(1);
  expect(extracted.errors[0]!.code).toBe("PROTOCOL");
  expect(extracted.errors[0]!.message).toContain("-32602");
  expect(extracted.errors[0]!.message).toContain("valid dictionary");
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
    {
      jsonrpc: "2.0",
      id: "r",
      result: {
        kind: "status-update",
        status: { message: { parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] } },
      },
    },
    {
      jsonrpc: "2.0",
      id: "r",
      result: { kind: "artifact-update", artifact: { parts: [{ kind: "data", data: [{ deleteSurface: { surfaceId: "s" } }] }] } },
    },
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

test("A2aTransport: одинаковое сообщение из status-update и artifact-update не дублируется", async () => {
  const surface = { version: "1.0", createSurface: { surfaceId: "login", catalogId: V10 } };
  const frames = [
    {
      jsonrpc: "2.0",
      id: "r",
      result: {
        kind: "status-update",
        contextId: "ctx-1",
        status: {
          message: {
            role: "agent",
            parts: [{ kind: "data", data: surface, metadata: { mimeType: "application/a2ui+json" } }],
          },
        },
      },
    },
    {
      jsonrpc: "2.0",
      id: "r",
      result: {
        kind: "artifact-update",
        contextId: "ctx-1",
        artifact: { parts: [{ kind: "data", data: surface, metadata: { mimeType: "application/a2ui+json" } }] },
      },
    },
  ];
  const fetchImpl = (async () => sseResponse(frames)) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  const messageEvents = events.filter((e) => e.kind === "messages");
  expect(messageEvents).toHaveLength(1);
  expect(messageEvents[0].messages).toEqual([surface]);
});

test("A2aTransport: contextId из ответа уходит в следующем запросе", async () => {
  const bodies: any[] = [];
  let call = 0;
  const fetchImpl = (async (_url: unknown, init?: RequestInit) => {
    bodies.push(JSON.parse(String(init?.body)));
    call += 1;
    if (call === 1) {
      return sseResponse([
        {
          jsonrpc: "2.0",
          id: "r",
          result: {
            kind: "status-update",
            contextId: "ctx-42",
            status: {
              message: {
                role: "agent",
                parts: [{ kind: "data", data: { createSurface: { surfaceId: "s" } } }],
              },
            },
          },
        },
      ]);
    }
    return sseResponse([]);
  }) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  for await (const _e of transport.send({ kind: "text", text: "first" })) {
    // drain
  }
  for await (const _e of transport.send({ kind: "text", text: "second" })) {
    // drain
  }
  expect(bodies[0].params.message.contextId).toBeUndefined();
  expect(bodies[1].params.message.contextId).toBe("ctx-42");
});

test("A2aTransport: error-часть в SSE даёт ошибку", async () => {
  const frames = [
    {
      jsonrpc: "2.0",
      id: "r",
      result: {
        kind: "status-update",
        status: {
          message: {
            parts: [
              { kind: "error", text: "агент упал" },
              { kind: "data", data: [{ createSurface: { surfaceId: "s" } }] },
            ],
          },
        },
      },
    },
  ];
  const fetchImpl = (async () => sseResponse(frames)) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events.some((e) => e.kind === "messages")).toBe(true);
  const error = events.find((e) => e.kind === "error");
  expect(error.error.code).toBe("PROTOCOL");
  expect(error.error.message).toBe("агент упал");
});

test("A2aTransport разбирает одиночный JSON-ответ", async () => {
  const fetchImpl = (async () =>
    new Response(
      JSON.stringify({
        jsonrpc: "2.0",
        id: "r",
        result: { kind: "message", parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].messages).toEqual([{ createSurface: { surfaceId: "s" } }]);
});

test("A2aTransport: HTTP 200 + JSON-RPC ошибка показывается, а не проглатывается", async () => {
  const fetchImpl = (async () =>
    new Response(
      JSON.stringify({ jsonrpc: "2.0", id: "r", error: { code: -32602, message: "DataPart.data: Input should be a valid dictionary" } }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    )) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events).toHaveLength(1);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("PROTOCOL");
  expect(events[0].error.message).toContain("-32602");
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
      JSON.stringify({
        jsonrpc: "2.0",
        id: "r",
        result: { kind: "message", parts: [{ kind: "data", data: [{ createSurface: { surfaceId: "s" } }] }] },
      }),
      { status: 200, headers: { "Content-Type": "application/json" } },
    );
  }) as unknown as typeof fetch;
  const transport = new A2aTransport({ endpoint: "http://a.test/a2a", headers: {}, capabilities: CAPS, fetchImpl });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(methods).toEqual(["message/stream", "message/send"]);
  expect(events[0].messages).toEqual([{ createSurface: { surfaceId: "s" } }]);
});

test("A2aTransport: заголовки расширений (v1.0 и v0.9), auth и Accept", async () => {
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
  expect(captured?.get("X-A2A-Extensions")).toBe(A2A_EXTENSIONS_HEADER);
  expect(captured?.get("X-A2A-Extensions")).toContain("v1.0");
  expect(captured?.get("X-A2A-Extensions")).toContain("v0.9");
  expect(captured?.get("Authorization")).toBe("Bearer t");
  expect(captured?.get("Accept")).toContain("text/event-stream");
});

test("A2aTransport: таймаут соединения даёт NETWORK", async () => {
  const fetchImpl = ((_url: unknown, init?: RequestInit) =>
    new Promise((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(new Error("aborted")));
    })) as unknown as typeof fetch;
  const transport = new A2aTransport({
    endpoint: "http://a.test/a2a",
    headers: {},
    capabilities: CAPS,
    fetchImpl,
    timeouts: { connectMs: 30 },
  });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("NETWORK");
  expect(events[0].error.message).toContain("таймаут соединения");
}, 3000);

test("A2aTransport: idle-таймаут потока даёт NETWORK", async () => {
  const stream = new ReadableStream<Uint8Array>({ start() {} });
  const fetchImpl = (async () =>
    new Response(stream, { status: 200, headers: { "Content-Type": "text/event-stream" } })) as unknown as typeof fetch;
  const transport = new A2aTransport({
    endpoint: "http://a.test/a2a",
    headers: {},
    capabilities: CAPS,
    fetchImpl,
    timeouts: { idleMs: 30 },
  });
  const events: any[] = [];
  for await (const event of transport.send({ kind: "text", text: "hi" })) events.push(event);
  expect(events[0].kind).toBe("error");
  expect(events[0].error.code).toBe("NETWORK");
  expect(events[0].error.message).toContain("таймаут потока");
}, 3000);
