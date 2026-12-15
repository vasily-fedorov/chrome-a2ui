import { AppError } from "../errors";

export const SSE_DONE = "[DONE]";

function blockToData(block: string): string | undefined {
  if (!block.trim()) return undefined;
  const values: string[] = [];
  for (const line of block.split(/\r?\n/)) {
    if (!line || line.startsWith(":")) continue;
    if (!line.startsWith("data:")) continue;
    let value = line.slice(5);
    if (value.startsWith(" ")) value = value.slice(1);
    values.push(value);
  }
  return values.length ? values.join("\n") : undefined;
}

export class SseDecoder {
  private buffer = "";

  push(chunk: string): string[] {
    this.buffer += chunk;
    const events: string[] = [];
    for (;;) {
      const separator = this.findSeparator();
      if (!separator) break;
      const block = this.buffer.slice(0, separator.index);
      this.buffer = this.buffer.slice(separator.index + separator.length);
      const data = blockToData(block);
      if (data !== undefined) events.push(data);
    }
    return events;
  }

  flush(): string[] {
    const rest = this.buffer;
    this.buffer = "";
    const data = blockToData(rest);
    return data === undefined ? [] : [data];
  }

  private findSeparator(): { index: number; length: number } | undefined {
    const crlf = this.buffer.indexOf("\r\n\r\n");
    const lf = this.buffer.indexOf("\n\n");
    if (crlf < 0 && lf < 0) return undefined;
    if (crlf >= 0 && (lf < 0 || crlf < lf)) return { index: crlf, length: 4 };
    return { index: lf, length: 2 };
  }
}

export interface SseStreamOptions {
  signal?: AbortSignal;
  idleTimeoutMs?: number;
}

function isAbortSignal(value: AbortSignal | SseStreamOptions): value is AbortSignal {
  return typeof (value as AbortSignal).aborted === "boolean";
}

type ReadResult = Awaited<ReturnType<ReadableStreamDefaultReader<Uint8Array>["read"]>>;

function readChunk(
  reader: ReadableStreamDefaultReader<Uint8Array>,
  signal: AbortSignal | undefined,
  idleTimeoutMs: number | undefined,
): Promise<ReadResult> {
  return new Promise((resolve, reject) => {
    let settled = false;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const finish = (action: () => void) => {
      if (settled) return;
      settled = true;
      if (timer !== undefined) clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      action();
    };

    const onAbort = () => finish(() => reject(new AppError("NETWORK", "SSE-поток прерван")));

    if (signal) {
      if (signal.aborted) {
        onAbort();
        return;
      }
      signal.addEventListener("abort", onAbort, { once: true });
    }

    if (idleTimeoutMs && idleTimeoutMs > 0) {
      timer = setTimeout(
        () => finish(() => reject(new AppError("NETWORK", `таймаут потока (${idleTimeoutMs} мс)`))),
        idleTimeoutMs,
      );
    }

    reader.read().then(
      (result) => finish(() => resolve(result)),
      (error) => finish(() => reject(error)),
    );
  });
}

export async function* parseSseStream(
  stream: ReadableStream<Uint8Array>,
  options: AbortSignal | SseStreamOptions = {},
): AsyncGenerator<string> {
  const opts: SseStreamOptions = isAbortSignal(options) ? { signal: options } : options;
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const sse = new SseDecoder();
  let finished = false;
  try {
    for (;;) {
      if (opts.signal?.aborted) throw new AppError("NETWORK", "SSE-поток прерван");
      const { done, value } = await readChunk(reader, opts.signal, opts.idleTimeoutMs);
      if (done) {
        finished = true;
        break;
      }
      for (const event of sse.push(decoder.decode(value, { stream: true }))) yield event;
    }
    for (const event of sse.push(decoder.decode())) yield event;
    for (const event of sse.flush()) yield event;
  } finally {
    if (!finished) {
      await reader.cancel().catch(() => undefined);
    }
    reader.releaseLock();
  }
}
