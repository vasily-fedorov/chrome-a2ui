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

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  if (error instanceof Error) return new AppError("UNKNOWN", error.message, error);
  return new AppError("UNKNOWN", String(error), error);
}
