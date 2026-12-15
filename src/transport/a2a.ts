import type { RendererCapabilities } from "../a2ui/catalogs";
import { AppError, toAppError } from "../errors";
import { connectGuard, resolveTimeouts, type ResolvedTimeouts, type TimeoutOptions } from "./abort";
import { capabilityMetadata } from "./capabilities";
import { extractA2aPayload } from "./extract";
import { parseSseStream } from "./sse";
import type { ActionPayload, InboundEvent, OutgoingInput, Transport } from "./types";

export const A2A_EXTENSION_URI_V09 = "https://a2ui.org/a2a-extension/a2ui/v0.9";
export const A2A_EXTENSION_URI_V10 = "https://a2ui.org/a2a-extension/a2ui/v1.0";
export const A2A_EXTENSIONS_HEADER = `${A2A_EXTENSION_URI_V10}, ${A2A_EXTENSION_URI_V09}`;
export const BASIC_CATALOG_ID_V09 = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";

const FALLBACK_CODES = new Set([-32601, -32600]);

export interface A2aOptions {
  endpoint: string;
  headers: Record<string, string>;
  capabilities: RendererCapabilities;
  fetchImpl?: typeof fetch;
  timeouts?: TimeoutOptions;
}

type A2aMethod = "message/stream" | "message/send";

type A2aResponse =
  | { kind: "stream"; response: Response }
  | { kind: "json"; payload: unknown }
  | { kind: "error"; error: AppError };

function wireActionVersion(protocolVersion: string | undefined): string {
  if (protocolVersion === "1.0" || protocolVersion === "v1.0") return "1.0";
  if (protocolVersion === "v0.9.1" || protocolVersion === "0.9.1") return "v0.9.1";
  return "v0.9";
}

function wireAction(action: ActionPayload): Record<string, unknown> {
  const { protocolVersion: _protocolVersion, ...rest } = action;
  return rest;
}

export function buildA2aBody(
  input: OutgoingInput,
  options: {
    method?: A2aMethod;
    capabilities: RendererCapabilities;
    id?: string;
    messageId?: string;
    contextId?: string;
  },
): Record<string, unknown> {
  const parts =
    input.kind === "text"
      ? [{ kind: "text", text: input.text }]
      : [
          {
            kind: "data",
            data: {
              version: wireActionVersion(input.action.protocolVersion),
              action: wireAction(input.action),
            },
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
        metadata: capabilityMetadata(options.capabilities),
        ...(options.contextId ? { contextId: options.contextId } : {}),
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
  private contextId: string | undefined;

  constructor(private readonly options: A2aOptions) {
    this.fetchImpl = options.fetchImpl ?? globalThis.fetch.bind(globalThis);
  }

  abort(): void {
    this.controller.abort();
    this.controller = new AbortController();
  }

  async *send(input: OutgoingInput): AsyncGenerator<InboundEvent> {
    const timeouts = resolveTimeouts(this.options.timeouts);
    const first = await this.request(input, "message/stream", timeouts);
    const seen = new Set<string>();

    if (first.kind === "stream") {
      let needsFallback = false;
      try {
        for await (const frame of parseSseStream(first.response.body!, {
          signal: this.controller.signal,
          idleTimeoutMs: timeouts.idleMs,
        })) {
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
          yield* this.toEvents(payload, seen);
        }
      } catch (error) {
        yield { kind: "error", error: toAppError(error) };
        return;
      }
      if (!needsFallback) return;
      yield* this.emit(await this.request(input, "message/send", timeouts), seen);
      return;
    }

    const code = first.kind === "json" ? fallbackCode(first.payload) : undefined;
    if (code !== undefined && FALLBACK_CODES.has(code)) {
      yield* this.emit(await this.request(input, "message/send", timeouts), seen);
      return;
    }
    yield* this.emit(first, seen);
  }

  private async request(
    input: OutgoingInput,
    method: A2aMethod,
    timeouts: ResolvedTimeouts,
  ): Promise<A2aResponse> {
    const body = buildA2aBody(input, {
      method,
      capabilities: this.options.capabilities,
      contextId: this.contextId,
    });
    let response: Response;
    const guard = connectGuard(timeouts.connectMs, this.controller.signal);
    try {
      response = await this.fetchImpl(this.options.endpoint, {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "text/event-stream, application/json",
          "X-A2A-Extensions": A2A_EXTENSIONS_HEADER,
          ...this.options.headers,
        },
        body: JSON.stringify(body),
        signal: guard.signal,
      });
    } catch (error) {
      const message = guard.timedOut()
        ? `таймаут соединения (${timeouts.connectMs} мс)`
        : this.controller.signal.aborted
          ? "Запрос прерван"
          : "Не удалось подключиться к агенту";
      return { kind: "error", error: new AppError("NETWORK", message, error) };
    } finally {
      guard.dispose();
    }

    if (response.status === 401 || response.status === 403) {
      return {
        kind: "error",
        error: new AppError("AUTH_REQUIRED", `Агент требует авторизации (${response.status})`),
      };
    }
    if (!response.ok) {
      const hint =
        response.status === 404 || response.status === 405 ? ": проверьте эндпоинт в настройках" : "";
      return { kind: "error", error: new AppError("PROTOCOL", `HTTP ${response.status}${hint}`) };
    }

    const contentType = response.headers.get("Content-Type") ?? "";
    if (contentType.includes("text/event-stream") && response.body) return { kind: "stream", response };

    const payload = await response.json().catch(() => undefined);
    return { kind: "json", payload };
  }

  private rememberContext(payload: unknown): void {
    if (!payload || typeof payload !== "object") return;
    const result = (payload as { result?: Record<string, unknown> }).result;
    if (!result || typeof result !== "object") return;
    const status = result.status as Record<string, unknown> | undefined;
    const message = status?.message as Record<string, unknown> | undefined;
    const contextId = result.contextId ?? message?.contextId;
    if (typeof contextId === "string" && contextId) this.contextId = contextId;
  }

  private *toEvents(payload: unknown, seen: Set<string>): Generator<InboundEvent> {
    this.rememberContext(payload);
    const { messages, errors, status } = extractA2aPayload(payload);
    const fresh: unknown[] = [];
    for (const message of messages) {
      let key: string;
      try {
        key = JSON.stringify(message);
      } catch {
        key = String(message);
      }
      if (seen.has(key)) continue;
      seen.add(key);
      fresh.push(message);
    }
    if (fresh.length) yield { kind: "messages", messages: fresh };
    if (status) yield { kind: "status", text: status };
    for (const error of errors) yield { kind: "error", error };
  }

  private *emit(result: A2aResponse, seen: Set<string>): Generator<InboundEvent> {
    if (result.kind === "error") {
      yield { kind: "error", error: result.error };
      return;
    }
    if (result.kind === "json") yield* this.toEvents(result.payload, seen);
  }
}
