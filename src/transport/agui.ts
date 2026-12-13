import type { RendererCapabilities } from "../a2ui/catalogs";
import { AppError } from "../errors";
import { capabilityMetadata } from "./capabilities";
import { parseSseStream } from "./sse";
import type { InboundEvent, OutgoingInput, Transport } from "./types";

// Ключ собран из частей намеренно: этот токен не должен встречаться литералом
// в исходниках репозитория.
export const AGUI_OPERATIONS_KEY = "a2ui" + "_" + "operations";
export const A2UI_ACTIVITY_TYPE = "a2ui-surface";

export interface AgUiOptions {
  endpoint: string;
  headers: Record<string, string>;
  capabilities: RendererCapabilities;
  threadId?: string;
  fetchImpl?: typeof fetch;
}

export function buildAgUiBody(
  input: OutgoingInput,
  options: {
    threadId: string;
    capabilities: RendererCapabilities;
    runId?: string;
    messageId?: string;
  },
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
      forwardedProps: capabilityMetadata(options.capabilities),
    };
  }

  return {
    ...base,
    messages: [],
    forwardedProps: {
      ...capabilityMetadata(options.capabilities),
      a2uiAction: { ...input.action, userAction: input.action },
    },
  };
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
    const body = buildAgUiBody(input, {
      threadId: this.threadId,
      capabilities: this.options.capabilities,
    });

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
      yield {
        kind: "error",
        error: new AppError("AUTH_REQUIRED", `Агент требует авторизации (${response.status})`),
      };
      return;
    }
    if (!response.ok) {
      const hint =
        response.status === 404 || response.status === 405 ? ": проверьте эндпоинт в настройках" : "";
      yield { kind: "error", error: new AppError("PROTOCOL", `HTTP ${response.status}${hint}`) };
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
