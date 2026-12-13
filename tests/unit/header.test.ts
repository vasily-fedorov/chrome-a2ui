import { expect, test } from "bun:test";
import { authLabel } from "../../src/components/Header";

test("authLabel без конфигурации — нет", () => {
  expect(authLabel(undefined)).toBe("Auth: нет");
});

test("authLabel различает типы", () => {
  expect(authLabel({ protocol: "a2a", auth: { type: "none" }, force: false, updatedAt: 1 })).toBe(
    "Auth: нет",
  );
  expect(
    authLabel({ protocol: "a2a", auth: { type: "bearer", token: "t" }, force: false, updatedAt: 1 }),
  ).toBe("Auth: Bearer");
  expect(
    authLabel({ protocol: "a2a", auth: { type: "apiKey", token: "k" }, force: false, updatedAt: 1 }),
  ).toBe("Auth: API Key");
});

test("authLabel не показывает токен", () => {
  const label = authLabel({
    protocol: "a2a",
    auth: { type: "bearer", token: "secret" },
    force: false,
    updatedAt: 1,
  });
  expect(label).not.toContain("secret");
});
