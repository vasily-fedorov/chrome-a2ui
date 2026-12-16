export type Protocol = "a2a" | "ag-ui";

export interface AgentCard {
  name: string;
  url?: string;
  capabilities?: Record<string, unknown>;
  [key: string]: unknown;
}

export interface ActionPayload {
  name: string;
  surfaceId: string;
  sourceComponentId: string;
  timestamp: string;
  context: Record<string, unknown>;
  protocolVersion?: string;
  [key: string]: unknown;
}

export type OutgoingInput =
  | { kind: "text"; text: string }
  | { kind: "action"; action: ActionPayload };

export type InboundEvent =
  | { kind: "messages"; messages: unknown[] }
  | { kind: "status"; text: string }
  | { kind: "agent"; card: AgentCard }
  | { kind: "error"; error: unknown };

/** Одна реплика диалога AG-UI: клиент пересылает всю переписку. */
export interface ChatMessage {
  id: string;
  role: "user" | "assistant";
  content: string;
}

export interface Transport {
  readonly protocol: Protocol;
  /** AG-UI thread of the dialog; the caller persists it across reloads. */
  readonly threadId?: string;
  send(input: OutgoingInput): AsyncGenerator<InboundEvent>;
  abort(): void;
}
