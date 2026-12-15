import { AppError } from "../errors";

export const A2UI_MESSAGE_KEYS: ReadonlySet<string> = new Set([
  "surfaceUpdate",
  "beginRendering",
  "dataModelUpdate",
  "createSurface",
  "updateComponents",
  "updateDataModel",
  "deleteSurface",
  "callRendererFunction",
  "agentFunctionResponse",
]);

export interface ExtractionResult {
  messages: unknown[];
  errors: AppError[];
  status?: string;
}

export function isDataPart(part: unknown): part is { kind: "data"; data: unknown } {
  return !!part && typeof part === "object" && (part as { kind?: unknown }).kind === "data";
}

export function isA2uiMessage(value: unknown): boolean {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  return Object.keys(value as Record<string, unknown>).some((key) => A2UI_MESSAGE_KEYS.has(key));
}

function preview(value: unknown): string {
  let text: string;
  try {
    text = typeof value === "string" ? value : JSON.stringify(value);
  } catch {
    text = String(value);
  }
  if (text === undefined) return String(value);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

function dataPartMimeType(part: Record<string, unknown>): string | undefined {
  const metadata = part.metadata;
  if (!metadata || typeof metadata !== "object") return undefined;
  const mimeType = (metadata as Record<string, unknown>).mimeType;
  return typeof mimeType === "string" ? mimeType : undefined;
}

export function extractParts(parts: unknown): ExtractionResult {
  const result: ExtractionResult = { messages: [], errors: [] };
  if (!Array.isArray(parts)) return result;

  const texts: string[] = [];
  for (const part of parts) {
    if (!part || typeof part !== "object") continue;
    const record = part as Record<string, unknown>;

    if (record.kind === "text") {
      if (typeof record.text === "string" && record.text) texts.push(record.text);
      continue;
    }

    if (record.kind === "error") {
      const text = typeof record.text === "string" && record.text ? record.text : "Ошибка агента";
      result.errors.push(new AppError("PROTOCOL", text, record));
      continue;
    }

    if (record.kind !== "data") continue;

    const mimeType = dataPartMimeType(record);
    if (mimeType && mimeType !== "application/a2ui+json") continue;

    const data = record.data;
    const elements = Array.isArray(data) ? data : data === undefined || data === null ? [] : [data];
    for (const element of elements) {
      if (isA2uiMessage(element)) {
        result.messages.push(element);
      } else {
        result.errors.push(
          new AppError("PROTOCOL", `Некорректный элемент A2UI DataPart: ${preview(element)}`, element),
        );
      }
    }
  }

  if (texts.length) result.status = texts.join("\n");
  return result;
}

function extractMessage(message: unknown): ExtractionResult {
  if (!isRecord(message)) return { messages: [], errors: [] };
  if (message.role === "user") return { messages: [], errors: [] };
  return extractParts(message.parts);
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return !!value && typeof value === "object" && !Array.isArray(value);
}

export function extractA2aPayload(payload: unknown): ExtractionResult {
  const out: ExtractionResult = { messages: [], errors: [] };
  if (!payload || typeof payload !== "object") return out;

  const envelope = payload as Record<string, unknown>;
  if (envelope.error && typeof envelope.error === "object") {
    const error = envelope.error as Record<string, unknown>;
    const code = error.code !== undefined ? String(error.code) : "error";
    const message = typeof error.message === "string" ? error.message : preview(error);
    out.errors.push(new AppError("PROTOCOL", `JSON-RPC ${code}: ${message}`, error));
    return out;
  }

  const result = (envelope.result ?? payload) as Record<string, unknown> | undefined;
  if (!result || typeof result !== "object") return out;

  const merge = (part: ExtractionResult): void => {
    out.messages.push(...part.messages);
    out.errors.push(...part.errors);
    if (part.status) out.status = out.status ? `${out.status}\n${part.status}` : part.status;
  };

  switch (result.kind) {
    case "task": {
      const status = result.status as Record<string, unknown> | undefined;
      merge(extractMessage(status?.message));
      const artifacts = result.artifacts;
      if (Array.isArray(artifacts)) {
        for (const artifact of artifacts) {
          merge(extractParts((artifact as Record<string, unknown>)?.parts));
        }
      }
      break;
    }
    case "message":
      merge(extractMessage(result));
      break;
    case "status-update": {
      const status = result.status as Record<string, unknown> | undefined;
      merge(extractMessage(status?.message));
      break;
    }
    case "artifact-update": {
      const artifact = result.artifact as Record<string, unknown> | undefined;
      merge(extractParts(artifact?.parts));
      break;
    }
    default:
      break;
  }
  return out;
}
