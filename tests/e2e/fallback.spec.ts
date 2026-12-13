import { appFrame, expect, forceMount, test } from "./fixtures";

test("неизвестный компонент рендерится карточкой-заглушкой", async ({ page }) => {
  await page.goto("http://localhost:8789/plain");
  await forceMount(page);

  const app = appFrame(page);
  await expect(app.locator('[data-a2ui-input="1"]')).toBeVisible();
  await app.locator('[data-a2ui-input="1"]').fill("покажи таблицу");
  await app.locator('[data-action="send"]').click();

  await expect(app.locator('[data-a2ui-canvas="1"]')).toContainText("DataTable", {
    timeout: 20_000,
  });
});
