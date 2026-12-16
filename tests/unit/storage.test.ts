import { expect, test } from "bun:test";
import {
  PROBE_TTL_MS,
  authHeaders,
  historyKey,
  isFresh,
  originKey,
  probeKey,
  readConfig,
  readHistory,
  readProbe,
  writeConfig,
  writeHistory,
  writeProbe,
  type StorageAreaLike,
} from "../../src/storage";
import { AppError, toAppError } from "../../src/errors";

function memoryArea(): StorageAreaLike & { data: Record<string, unknown> } {
  const data: Record<string, unknown> = {};
  return {
    data,
    async get(key: string) {
      return key in data ? { [key]: data[key] } : {};
    },
    async set(items: Record<string, unknown>) {
      Object.assign(data, items);
    },
  };
}

test("originKey/probeKey используют origin как есть", () => {
  expect(originKey("http://localhost:10002")).toBe("a2ui.origin.http://localhost:10002");
  expect(probeKey("http://localhost:10002")).toBe("a2ui.probe.http://localhost:10002");
});

test("writeConfig → readConfig возвращает ту же конфигурацию", async () => {
  const area = memoryArea();
  await writeConfig(
    "http://a.test",
    { protocol: "a2a", auth: { type: "none" }, force: false, updatedAt: 1 },
    area,
  );
  const cfg = await readConfig("http://a.test", area);
  expect(cfg?.protocol).toBe("a2a");
  expect(cfg?.auth.type).toBe("none");
});

test("readConfig: endpoint необязателен, но при наличии должен быть строкой", async () => {
  const area = memoryArea();
  await writeConfig(
    "http://legacy.test",
    { protocol: "a2a", auth: { type: "none" }, force: false, updatedAt: 1 },
    area,
  );
  const legacy = await readConfig("http://legacy.test", area);
  expect(legacy).toBeDefined();
  expect(legacy?.endpoint).toBeUndefined();

  await writeConfig(
    "http://endpoint.test",
    { protocol: "a2a", auth: { type: "none" }, force: false, endpoint: "https://a.test/awp", updatedAt: 1 },
    area,
  );
  expect((await readConfig("http://endpoint.test", area))?.endpoint).toBe("https://a.test/awp");

  area.data[originKey("http://number.test")] = {
    protocol: "a2a",
    auth: { type: "none" },
    force: false,
    endpoint: 42,
    updatedAt: 1,
  };
  expect(await readConfig("http://number.test", area)).toBeUndefined();
});

test("история диалога сохраняется по origin и проверяется", async () => {
  const area = memoryArea();
  await writeHistory(
    "http://hist.test",
    [
      { id: "u1", role: "user", content: "привет" },
      { id: "bad", role: "tool" as unknown as "user", content: "x" },
      { id: "a1", role: "assistant", content: "ответ" },
    ],
    area,
  );
  expect(historyKey("http://hist.test")).toBe("a2ui.history.http://hist.test");
  expect(await readHistory("http://hist.test", area)).toEqual([
    { id: "u1", role: "user", content: "привет" },
    { id: "a1", role: "assistant", content: "ответ" },
  ]);
  expect(await readHistory("http://other.test", area)).toEqual([]);
});

test("readHistory: мусор в хранилище не ломает чтение", async () => {
  const area = memoryArea();
  area.data[historyKey("http://junk.test")] = "oops";
  expect(await readHistory("http://junk.test", area)).toEqual([]);
});

test("readConfig: threadId диалога сохраняется и проверяется", async () => {
  const area = memoryArea();
  await writeConfig(
    "http://thread.test",
    {
      protocol: "ag-ui",
      auth: { type: "none" },
      force: false,
      endpoint: "http://thread.test/awp",
      threadId: "t-1",
      updatedAt: 1,
    },
    area,
  );
  expect((await readConfig("http://thread.test", area))?.threadId).toBe("t-1");

  area.data[originKey("http://empty-thread.test")] = {
    protocol: "ag-ui",
    auth: { type: "none" },
    force: false,
    threadId: "",
    updatedAt: 1,
  };
  expect(await readConfig("http://empty-thread.test", area)).toBeUndefined();
});

test("readConfig возвращает undefined для неизвестного origin", async () => {
  expect(await readConfig("http://none.test", memoryArea())).toBeUndefined();
});

test("readConfig отбрасывает повреждённые записи", async () => {
  const area = memoryArea();
  area.data[originKey("http://bad.test")] = { protocol: "nope" };
  expect(await readConfig("http://bad.test", area)).toBeUndefined();
});

test("authHeaders: none — пусто, bearer и apiKey — соответствующие заголовки", () => {
  expect(authHeaders({ type: "none" })).toEqual({});
  expect(authHeaders({ type: "bearer", token: "t" })).toEqual({ Authorization: "Bearer t" });
  expect(authHeaders({ type: "apiKey", token: "k" })).toEqual({ "X-API-Key": "k" });
});

test("authHeaders не отдаёт заголовок без токена", () => {
  expect(authHeaders({ type: "bearer" })).toEqual({});
  expect(authHeaders({ type: "apiKey", token: "" })).toEqual({});
});

test("мемо: свежее < TTL, старое — нет", async () => {
  const area = memoryArea();
  await writeProbe("http://p.test", "a2a", area, 1_000);
  const memo = await readProbe("http://p.test", area);
  expect(isFresh(memo, 1_000 + PROBE_TTL_MS - 1)).toBe(true);
  expect(isFresh(memo, 1_000 + PROBE_TTL_MS)).toBe(false);
  expect(isFresh(undefined, 5_000)).toBe(false);
});

test("toAppError сохраняет AppError и оборачивает прочие", () => {
  const original = new AppError("PROTOCOL", "bad");
  expect(toAppError(original)).toBe(original);
  const wrapped = toAppError(new Error("boom"));
  expect(wrapped.code).toBe("UNKNOWN");
  expect(wrapped.message).toBe("boom");
});

test("toAppError: структурированная ошибка рендерера не даёт [object Object]", () => {
  const err = toAppError({ version: "v0.9", error: { code: "VALIDATION_FAILED", message: "Invalid v0.9 message" } });
  expect(err.code).toBe("RENDER");
  expect(err.message).toBe("VALIDATION_FAILED: Invalid v0.9 message");
  expect(err.message).not.toContain("[object Object]");
});

test("toAppError: объект без message сериализуется в JSON", () => {
  const err = toAppError({ code: 42, detail: { x: 1 } });
  expect(err.message).not.toContain("[object Object]");
  expect(err.message).toContain("42");
});
