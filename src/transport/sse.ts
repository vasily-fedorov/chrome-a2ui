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

export async function* parseSseStream(
  stream: ReadableStream<Uint8Array>,
  signal?: AbortSignal,
): AsyncGenerator<string> {
  const reader = stream.getReader();
  const decoder = new TextDecoder();
  const sse = new SseDecoder();
  try {
    for (;;) {
      if (signal?.aborted) throw new AppError("NETWORK", "SSE-поток прерван");
      const { done, value } = await reader.read();
      if (done) break;
      for (const event of sse.push(decoder.decode(value, { stream: true }))) yield event;
    }
    for (const event of sse.push(decoder.decode())) yield event;
    for (const event of sse.flush()) yield event;
  } finally {
    reader.releaseLock();
  }
}
