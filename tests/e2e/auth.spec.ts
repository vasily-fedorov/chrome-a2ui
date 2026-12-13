import { appFrame, expect, test } from "./fixtures";

test("401 открывает модалку, сохранение токена перезапускает интерфейс с авторизацией", async ({
  page,
}) => {
  await page.goto("http://localhost:8788/page");
  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();

  const app = appFrame(page);
  await expect(app.getByRole("dialog")).toBeVisible();

  await app.locator('[data-auth-type="1"]').selectOption("bearer");
  await app.locator('[data-auth-token="1"]').fill("test-token");
  await app.locator('[data-action="auth-save"]').click();

  await expect(app.getByRole("dialog")).toHaveCount(0);
  await expect(app.locator("[data-a2ui-header]")).toContainText("Mock A2UI Agent");
});

test("после перезагрузки интерфейс монтируется без модалки и диалог работает", async ({ page }) => {
  await page.goto("http://localhost:8788/page");
  const app = appFrame(page);
  await app.locator('[data-auth-type="1"]').selectOption("bearer");
  await app.locator('[data-auth-token="1"]').fill("test-token");
  await app.locator('[data-action="auth-save"]').click();
  await expect(app.getByRole("dialog")).toHaveCount(0);

  await page.reload();
  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();
  const reloaded = appFrame(page);
  await expect(reloaded.getByRole("dialog")).toHaveCount(0);

  await reloaded.locator('[data-a2ui-input="1"]').fill("привет");
  await reloaded.locator('[data-action="send"]').click();
  await expect(reloaded.locator('[data-a2ui-surface="main"]')).toContainText("Mock A2UI Agent");
});
