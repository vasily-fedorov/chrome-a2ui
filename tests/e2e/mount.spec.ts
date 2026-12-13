import { appFrame, expect, test } from "./fixtures";

test("перехватывает A2A-агента, монтирует iframe и рендерит поверхность", async ({ page }) => {
  await page.goto("http://localhost:8787/page");
  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();

  const app = appFrame(page);
  await expect(app.locator("[data-a2ui-header]")).toContainText("Mock A2UI Agent");
  await expect(app.locator('[data-a2ui-canvas="1"]')).toContainText("Отправьте сообщение");

  await app.locator('[data-a2ui-input="1"]').fill("привет");
  await app.locator('[data-action="send"]').click();

  await expect(app.locator('[data-a2ui-surface="main"]')).toBeVisible();
  await expect(app.locator('[data-a2ui-surface="main"]')).toContainText("Mock A2UI Agent");
});

test("URL агента остаётся в адресной строке и переживает перезагрузку", async ({ page }) => {
  await page.goto("http://localhost:8787/page");
  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();

  await page.reload();
  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();
  expect(page.url()).toBe("http://localhost:8787/page");
});

test("JSON-документ распознаётся и монтируется", async ({ page }) => {
  await page.goto("http://localhost:8787/json");
  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();
});

test("страница без agent card не монтируется автоматически", async ({ page }) => {
  await page.goto("http://localhost:8789/plain");
  await page.waitForTimeout(1500);
  await expect(page.locator("#a2ui-viewer-frame")).toHaveCount(0);
  await expect(page.locator("h1")).toContainText("Обычная страница");
});

// Тема объявлена на :root: если селектор снова станет :host (документ app.html —
// не shadow root), переменные --a2ui-* не применятся и фон станет прозрачным.
test("фон интерфейса непрозрачный и светлый", async ({ page }) => {
  await page.goto("http://localhost:8787/page");
  await expect(page.locator("#a2ui-viewer-frame")).toBeVisible();

  const app = appFrame(page);
  const shell = app.locator('[data-a2ui-app="1"]');
  await expect(shell).toBeVisible();

  const bg = await shell.evaluate((el) => getComputedStyle(el).backgroundColor);
  console.log(`[e2e] backgroundColor=${bg}`);
  expect(bg).not.toBe("rgba(0, 0, 0, 0)");
  expect(bg).not.toBe("transparent");

  const scheme = await app.locator("html").evaluate((el) => getComputedStyle(el).colorScheme);
  console.log(`[e2e] colorScheme=${scheme}`);
  expect(scheme).toBe("light");
});
