import { expect, test } from "bun:test";
import { A2A_EXTENSION_URI, A2aTransport, buildA2aBody } from "../../src/transport/a2a";
import { a2aPayloadToMessages, partsToMessages } from "../../src/transport/extract";

import { CAPABILITIES } from "../../src/a2ui/catalogs";

const CAPS = CAPABILITIES;
const V09 = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";
const V10 = "https://a2ui.org/specification/v1_0/catalogs/basic/catalog.json";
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
  expect(body.params.message.metadata.a2uiClientCapabilities).toEqual({
    "v0.9": { supportedCatalogIds: [V09] },
  });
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
  const body = buildA2aBody(
    { kind: "text", text: "x" },
    { method: "message/send", capabilities: CAPS, id: "r1" },
  ) as any;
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
      artifacts: [
        { parts: [{ kind: "data", data: [{ updateComponents: { surfaceId: "s", components: [] } }] }] },
      ],
    },
  };
  expect(a2aPayloadToMessages(payload)).toEqual([
    { createSurface: { surfaceId: "s" } },
    { updateComponents: { surfaceId: "s", components: [] } },
  ]);
});

test("a2aPayloadToMessages: message, status-update, artifact-update", () => {
  expect(
    a2aPayloadToMessages({
      result: { kind: "message", parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "x" } } }] },
    }),
  ).toEqual([{ deleteSurface: { surfaceId: "x" } }]);
  expect(
    a2aPayloadToMessages({
      result: {
        kind: "status-update",
        status: { message: { parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "y" } } }] } },
      },
    }),
  ).toEqual([{ deleteSurface: { surfaceId: "y" } }]);
  expect(
    a2aPayloadToMessages({
      result: {
        kind: "artifact-update",
        artifact: { parts: [{ kind: "data", data: { deleteSurface: { surfaceId: "z" } } }] },
      },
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
