import { expect, test } from "bun:test";
import { initialState, reduce } from "../../src/components/appState";

const config = { protocol: "a2a" as const, auth: { type: "none" as const }, force: false, updatedAt: 1 };

test("initialState берёт протокол из конфигурации", () => {
  expect(initialState(config).protocol).toBe("a2a");
  expect(initialState(undefined).protocol).toBe("ag-ui");
});

test("setProtocol меняет протокол", () => {
  const next = reduce(initialState(config), { type: "setProtocol", protocol: "ag-ui" });
  expect(next.protocol).toBe("ag-ui");
});

test("appendStatus накапливает дельты, setStreaming сохраняет результат", () => {
  let state = reduce(initialState(config), { type: "setStreaming", value: true });
  state = reduce(state, { type: "appendStatus", text: "Заказ " });
  state = reduce(state, { type: "appendStatus", text: "принят" });
  state = reduce(state, { type: "appendStatus", text: "." });
  expect(state.status).toBe("Заказ принят.");
  state = reduce(state, { type: "setStreaming", value: false });
  expect(state.status).toBe("Заказ принят.");
});

test("новый ход очищает текст предыдущего", () => {
  let state = reduce(initialState(config), { type: "appendStatus", text: "старое" });
  state = reduce(state, { type: "setStreaming", value: true });
  expect(state.status).toBe("");
});

test("setError сохраняет код и сообщение, clearError очищает", () => {
  const errored = reduce(initialState(config), {
    type: "setError",
    error: { code: "AUTH_REQUIRED", message: "нужен токен" },
  });
  expect(errored.error?.code).toBe("AUTH_REQUIRED");
  expect(errored.authOpen).toBe(true);
  const cleared = reduce(errored, { type: "clearError" });
  expect(cleared.error).toBeUndefined();
});

test("setError с AUTH_REQUIRED открывает модалку, прочие коды — нет", () => {
  const auth = reduce(initialState(config), {
    type: "setError",
    error: { code: "AUTH_REQUIRED", message: "x" },
  });
  expect(auth.authOpen).toBe(true);
  const net = reduce(initialState(config), { type: "setError", error: { code: "NETWORK", message: "x" } });
  expect(net.authOpen).toBe(false);
});

test("setSurfaces заменяет список", () => {
  const next = reduce(initialState(config), { type: "setSurfaces", surfaceIds: ["a", "b"] });
  expect(next.surfaceIds).toEqual(["a", "b"]);
});

test("openAuth/closeAuth переключают модалку", () => {
  const open = reduce(initialState(config), { type: "openAuth" });
  expect(open.authOpen).toBe(true);
  expect(reduce(open, { type: "closeAuth" }).authOpen).toBe(false);
});
