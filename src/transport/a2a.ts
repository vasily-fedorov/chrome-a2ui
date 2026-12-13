import type { RendererCapabilities } from "../a2ui/catalogs";
import { AppError } from "../errors";
import { capabilityMetadata } from "./capabilities";
import { a2aPayloadToMessages, textFromParts } from "./extract";
import { parseSseStream } from "./sse";
import type { ActionPayload, InboundEvent, OutgoingInput, Transport } from "./types";

export const A2A_EXTENSION_URI = "https://a2ui.org/a2a-extension/a2ui/v0.9";
export const BASIC_CATALOG_ID_V09 = "https://a2ui.org/specification/v0_9/catalogs/basic/catalog.json";

const FALLBACK_CODES = new Set([-32601, -32600]);

export interface A2aOptions {
  endpoint: string;
  headers: Record<string, string>;
  capabilities: RendererCapabilities;
  fetchImpl?: typeof fetch;
}

type A2aMethod = "message/stream" | "message/send";

type A2aResponse =
  | { kind: "stream"; response: Response }
  | { kind: "json"; payload: unknown }
  | { kind: "error"; error: AppError };

export function buildA2aBody(
  input: OutgoingInput,
  options: {
    method?: A2aMethod;
    capabilities: RendererCapabilities;
    id?: string;
    messageId?: string;
  },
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
        metadata: capabilityMetadata(options.capabilities),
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
        yield* this.toEvents(payload);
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
    if (result.kind === "json") yield* this.toEvents(result.payload);
  }

  private statusText(payload: unknown): string | undefined {
    const result = (payload as { result?: Record<string, unknown> } | undefined)?.result;
    if (!result) return undefined;
    const status = result.status as Record<string, unknown> | undefined;
    const message = status?.message as Record<string, unknown> | undefined;
    return textFromParts(message?.parts) ?? textFromParts(result.parts);
  }
}
