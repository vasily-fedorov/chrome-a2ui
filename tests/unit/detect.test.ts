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
    fetchImpl: fakeFetch((url) =>
      url.endsWith("/.well-known/agent-card.json") ? jsonResponse(CARD) : notFound(),
    ),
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
    fetchImpl: fakeFetch((url) =>
      url.endsWith("/.well-known/agent.json") ? jsonResponse(CARD) : notFound(),
    ),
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

test("свежее мемо с положительным результатом монтирует без сети", async () => {
  let calls = 0;
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    memo: { result: "a2a", at: 1_000 },
    now: 2_000,
    fetchImpl: fakeFetch(() => {
      calls += 1;
      return jsonResponse(CARD);
    }),
  });
  expect(calls).toBe(0);
  expect(result.mount).toBe(true);
  expect(result.protocol).toBe("a2a");
});

test("свежее мемо json-a2ui монтирует в режиме AG-UI", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/data`,
    contentType: "application/json",
    memo: { result: "json-a2ui", at: 1_000 },
    now: 2_000,
    fetchImpl: fakeFetch(() => {
      throw new Error("сеть не должна вызываться");
    }),
  });
  expect(result.mount).toBe(true);
  expect(result.protocol).toBe("ag-ui");
});

test("протухшее мемо игнорируется", async () => {
  const result = await detect({
    origin: ORIGIN,
    href: `${ORIGIN}/`,
    contentType: "text/html",
    memo: { result: "none", at: 0 },
    now: 10 * 60 * 1000,
    fetchImpl: fakeFetch((url) =>
      url.endsWith("/.well-known/agent-card.json") ? jsonResponse(CARD) : notFound(),
    ),
  });
  expect(result.mount).toBe(true);
});
