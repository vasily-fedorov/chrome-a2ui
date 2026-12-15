import { expect, test } from "bun:test";
import { SseDecoder, parseSseStream } from "../../src/transport/sse";

test("одно событие в одном чанке", () => {
  const d = new SseDecoder();
  expect(d.push("data: hello\n\n")).toEqual(["hello"]);
});

test("событие, разорванное между чанками", () => {
  const d = new SseDecoder();
  expect(d.push("data: he")).toEqual([]);
  expect(d.push("llo\n")).toEqual([]);
  expect(d.push("\n")).toEqual(["hello"]);
});

test("CRLF-разделитель", () => {
  const d = new SseDecoder();
  expect(d.push("data: a\r\n\r\ndata: b\r\n\r\n")).toEqual(["a", "b"]);
});

test("многострочный data склеивается через перевод строки", () => {
  const d = new SseDecoder();
  expect(d.push("data: line1\ndata: line2\n\n")).toEqual(["line1\nline2"]);
});

test("комментарии и посторонние поля игнорируются", () => {
  const d = new SseDecoder();
  expect(d.push(": keepalive\nevent: message\nid: 7\ndata: x\n\n")).toEqual(["x"]);
});

test("событие без data не отдаётся", () => {
  const d = new SseDecoder();
  expect(d.push("event: ping\n\n")).toEqual([]);
});

test("пробел после data: снимается ровно один", () => {
  const d = new SseDecoder();
  expect(d.push("data:  two\n\n")).toEqual([" two"]);
});

test("flush отдаёт хвост без завершающего разделителя", () => {
  const d = new SseDecoder();
  expect(d.push("data: tail")).toEqual([]);
  expect(d.flush()).toEqual(["tail"]);
});

test("parseSseStream разбирает поток из нескольких чанков", async () => {
  const enc = new TextEncoder();
  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      controller.enqueue(enc.encode("data: on"));
      controller.enqueue(enc.encode("e\n\ndata: two\n\n"));
      controller.close();
    },
  });
  const out: string[] = [];
  for await (const event of parseSseStream(stream)) out.push(event);
  expect(out).toEqual(["one", "two"]);
});

test("parseSseStream прерывается по уже отменённому сигналу", async () => {
  const controller = new AbortController();
  controller.abort();
  const stream = new ReadableStream<Uint8Array>({ start() {} });
  const iterator = parseSseStream(stream, controller.signal);
  await expect(iterator.next()).rejects.toThrow();
});
test("parseSseStream: idle-таймаут при молчащем потоке", async () => {
  const stream = new ReadableStream<Uint8Array>({ start() {} });
  const iterator = parseSseStream(stream, { idleTimeoutMs: 20 });
  await expect(iterator.next()).rejects.toThrow(/таймаут потока/);
}, 2000);
