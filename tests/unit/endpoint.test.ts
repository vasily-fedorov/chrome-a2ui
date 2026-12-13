import { expect, test } from "bun:test";
import { resolveEndpoint } from "../../src/endpoint";

test("приоритет: сохранённый эндпоинт важнее карточки и страницы", () => {
  expect(
    resolveEndpoint({
      saved: { endpoint: "https://a.test/awp" },
      cardUrl: "https://a.test/a2a",
      href: "https://a.test/",
    }),
  ).toBe("https://a.test/awp");
});

test("карточка важнее URL страницы", () => {
  expect(resolveEndpoint({ cardUrl: "https://a.test/a2a", href: "https://a.test/" })).toBe("https://a.test/a2a");
});

test("пустой сохранённый эндпоинт игнорируется", () => {
  expect(resolveEndpoint({ saved: { endpoint: "  " }, href: "https://a.test/" })).toBe("https://a.test/");
});
