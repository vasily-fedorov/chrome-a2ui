import { appFrame, expect, forceMount, test } from "./fixtures";

test("клик по иконке монтирует UI в режиме AG-UI на странице без карточки", async ({ page }) => {
  await page.goto("http://localhost:8789/plain");
  await expect(page.locator("#a2ui-viewer-frame")).toHaveCount(0);

  await forceMount(page);

  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();
  const app = appFrame(page);
  await expect(app.locator('[data-protocol="ag-ui"]')).toHaveAttribute("aria-pressed", "true");
});

test("AG-UI поверхность рендерится после отправки сообщения", async ({ page }) => {
  await page.goto("http://localhost:8789/plain");
  await forceMount(page);

  const app = appFrame(page);
  await expect(app.locator('[data-a2ui-input="1"]')).toBeVisible();
  await app.locator('[data-a2ui-input="1"]').fill("привет");
  await app.locator('[data-action="send"]').click();

  await expect(app.locator('[data-a2ui-surface="main"]')).toContainText("Mock A2UI Agent", {
    timeout: 20_000,
  });
});
