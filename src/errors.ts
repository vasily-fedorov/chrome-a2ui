export type ErrorCode = "AUTH_REQUIRED" | "NETWORK" | "PROTOCOL" | "RENDER" | "UNKNOWN";

export class AppError extends Error {
  readonly code: ErrorCode;
  readonly cause?: unknown;

  constructor(code: ErrorCode, message: string, cause?: unknown) {
    super(message);
    this.name = "AppError";
    this.code = code;
    this.cause = cause;
  }
}

function asRecord(value: unknown): Record<string, unknown> | undefined {
  return !!value && typeof value === "object" && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : undefined;
}

function describeObjectError(value: Record<string, unknown>, depth = 0): { code?: string; message?: string } {
  if (depth < 3) {
    const nested = asRecord(value.error);
    if (nested) {
      const inner = describeObjectError(nested, depth + 1);
      if (inner.message) return inner;
    }
  }
  const message =
    typeof value.message === "string"
      ? value.message
      : typeof value.detail === "string"
        ? value.detail
        : undefined;
  const rawCode = value.code;
  const code =
    typeof rawCode === "string"
      ? rawCode
      : typeof rawCode === "number"
        ? String(rawCode)
        : undefined;
  return { message, code };
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error) return new AppError("UNKNOWN", error.message, error);

  const record = asRecord(error);
  const { message, code } = record ? describeObjectError(record) : {};
  if (record && message) {
    const text = code ? `${code}: ${message}` : message;
    return new AppError(record.error ? "RENDER" : "UNKNOWN", text, error);
  }
  if (record) {
    let text: string;
    try {
      text = JSON.stringify(error) ?? String(error);
    } catch {
      text = String(error);
    }
    return new AppError("UNKNOWN", text.slice(0, 500), error);
  }
  return new AppError("UNKNOWN", String(error), error);
}
