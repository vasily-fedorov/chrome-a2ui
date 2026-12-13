import { appFrame, expect, test } from "./fixtures";

test("клик по Button в поверхности отправляет действие агенту", async ({ page, request }) => {
  await page.goto("http://localhost:8787/page");
  const app = appFrame(page);
  await app.locator('[data-a2ui-input="1"]').fill("привет");
  await app.locator('[data-action="send"]').click();

  const surface = app.locator('[data-a2ui-surface="main"]');
  await expect(surface).toContainText("Отправить форму");

  await surface.getByText("Отправить форму", { exact: true }).click();
  await expect(app.locator('[data-a2ui-canvas="1"]')).toContainText("Действие получено", {
    timeout: 20_000,
  });
  await expect(app.locator('[data-a2ui-status="1"]')).toContainText("Заказ принят.");

  const state = await (await request.get("http://localhost:8787/state")).json();
  expect(state.actions.length).toBeGreaterThan(0);
  expect(state.actions.at(-1).name).toBe("submit");
});
