import { expect, test } from "bun:test";
import { ProxyAllowlist, isAllowedProxyUrl } from "../../src/backgroundCore";

test("allowlist пускает только зарегистрированный origin", () => {
  const list = new ProxyAllowlist();
  list.add(7, "http://localhost:10002");
  expect(list.has(7, "http://localhost:10002/a2a")).toBe(true);
  expect(list.has(7, "http://evil.test/a2a")).toBe(false);
  expect(list.has(8, "http://localhost:10002/a2a")).toBe(false);
});

test("allowlist не пускает похожий домен", () => {
  expect(isAllowedProxyUrl("http://localhost:10002/a2a?x=1", "http://localhost:10002")).toBe(true);
  expect(isAllowedProxyUrl("http://localhost:10002/", "http://localhost:10002")).toBe(true);
  expect(isAllowedProxyUrl("http://localhost:10002.evil.test/", "http://localhost:10002")).toBe(false);
});

test("не-http(s) схемы запрещены", () => {
  expect(isAllowedProxyUrl("file:///etc/passwd", "file://")).toBe(false);
  expect(isAllowedProxyUrl("javascript:alert(1)", "http://x")).toBe(false);
  expect(isAllowedProxyUrl("https://a.test/x", "https://a.test")).toBe(true);
});

test("очистка вкладки убирает её origin'ы", () => {
  const list = new ProxyAllowlist();
  list.add(1, "http://a.test");
  list.clear(1);
  expect(list.has(1, "http://a.test")).toBe(false);
});
