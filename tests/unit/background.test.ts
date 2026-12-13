import { expect, test } from "bun:test";
import { FORCE_MOUNT, IFRAME_ID } from "../../src/backgroundCore";

test("сообщение ручного запуска и id контейнера стабильны", () => {
  expect(FORCE_MOUNT).toBe("FORCE_MOUNT");
  expect(IFRAME_ID).toBe("a2ui-viewer-frame");
});
