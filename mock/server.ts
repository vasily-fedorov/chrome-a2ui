import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import {
  a2aSseFrames,
  a2aTextFrames,
  actionTextFrames,
  actionTurnMessages,
  agentCard,
  agUiCustomFrames,
  agUiSseFrames,
  capabilityErrorFrames,
  firstTurnMessages,
  hasA2uiCapabilities,
  unknownComponentMessages,
  v10SurfaceMessages,
} from "./agent";

const PORT = Number(process.env.PORT ?? 8787);
const AUTH_REQUIRED = process.env.AUTH_REQUIRED === "1";
const NO_CARD = process.env.NO_CARD === "1";
const BASE = `http://localhost:${PORT}`;

const state = {
  actions: [] as unknown[],
  a2aCalls: 0,
  agUiCalls: 0,
};

function json(res: ServerResponse, status: number, body: unknown): void {
  const payload = JSON.stringify(body);
  res.writeHead(status, {
    "Content-Type": "application/json",
    "Content-Length": Buffer.byteLength(payload),
  });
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

function extractAction(body: any): unknown {
  const parts = body?.params?.message?.parts;
  if (!Array.isArray(parts)) return undefined;
  for (const part of parts) {
    if (part?.kind !== "data") continue;
    const value = Array.isArray(part.data) ? part.data[0] : part.data;
    if (value?.action) return value.action;
  }
  return undefined;
}

const PAGE = `<!doctype html><html><head><meta charset="utf-8"><title>Mock page</title></head>
<body><h1>Обычная страница</h1><p>Здесь расширение должно смонтировать интерфейс.</p></body></html>`;

const server = createServer(async (req, res) => {
  const url = new URL(req.url ?? "/", BASE);

  if (url.pathname === "/state") {
    json(res, 200, state);
    return;
  }

  if (
    req.method === "GET" &&
    (url.pathname === "/page" || url.pathname === "/plain" || url.pathname === "/auth-page")
  ) {
    html(res, PAGE);
    return;
  }

  if (url.pathname === "/.well-known/agent-card.json" || url.pathname === "/.well-known/agent.json") {
    if (NO_CARD) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("no card");
      return;
    }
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
    const body: any = await readBody(req);
    const action = extractAction(body);
    if (action) state.actions.push(action);

    const wantsStream = typeof body?.method === "string" && body.method === "message/stream";
    if (wantsStream) {
      const frames = action
        ? [...a2aSseFrames(actionTurnMessages(action as any)), ...a2aTextFrames("Заказ принят.")]
        : a2aSseFrames(firstTurnMessages());
      sse(res, frames);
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
    return;
  }

  if ((url.pathname === "/agui" || (NO_CARD && url.pathname === "/plain")) && req.method === "POST") {
    state.agUiCalls += 1;
    if (!authorized(req)) {
      res.writeHead(401, { "Content-Type": "application/json" });
      res.end(JSON.stringify({ error: "unauthorized" }));
      return;
    }
    const body: any = await readBody(req);
    if (!hasA2uiCapabilities(body?.forwardedProps)) {
      sse(res, capabilityErrorFrames());
      return;
    }
    const action = body?.forwardedProps?.a2uiAction?.userAction;
    if (action) state.actions.push(action);
    const text: string = Array.isArray(body?.messages)
      ? body.messages.map((m: any) => String(m?.content ?? "")).join(" ")
      : "";
    if (!action && /форм/i.test(text)) {
      sse(res, agUiCustomFrames(v10SurfaceMessages()));
      return;
    }
    if (action) {
      sse(res, actionTextFrames("Заказ принят."));
      return;
    }
    const messages = /таблиц/i.test(text) ? unknownComponentMessages() : firstTurnMessages();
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
  console.log(`[mock] http://localhost:${PORT} auth=${AUTH_REQUIRED ? "on" : "off"} card=${NO_CARD ? "off" : "on"}`);
});
