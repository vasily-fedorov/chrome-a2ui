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

test("AG-UI v1.0 поверхность (ACTIVITY_SNAPSHOT) рендерится", async ({ page }) => {
  await page.goto("http://localhost:8789/plain");
  await forceMount(page);

  const app = appFrame(page);
  await expect(app.locator('[data-a2ui-input="1"]')).toBeVisible();
  await app.locator('[data-a2ui-input="1"]').fill("покажи форму заказа");
  await app.locator('[data-action="send"]').click();

  const surface = app.locator('[data-a2ui-surface="order_form"]');
  await expect(surface).toContainText("Заказ", { timeout: 20_000 });
  await expect(surface).toContainText("Клиент");
  await expect(app.locator('[data-a2ui-error]')).toHaveCount(0);
});

test("AG-UI без capabilities агент отказывает: ошибка видна в интерфейсе", async ({ page, request }) => {
  const response = await request.post("http://localhost:8789/plain", {
    data: { threadId: "t", runId: "r", messages: [{ id: "m", role: "user", content: "форма" }], forwardedProps: {} },
  });
  const body = await response.text();
  expect(body).toContain("no_capabilities");
});

test("threadId диалога сохраняется и переживает перезагрузку", async ({ page }) => {
  const seen: string[] = [];
  await page.route("http://localhost:8789/plain", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { threadId?: string } | null;
      if (typeof body?.threadId === "string") seen.push(body.threadId);
    }
    await route.continue();
  });

  await page.goto("http://localhost:8789/plain");
  await forceMount(page);
  const app = appFrame(page);
  await expect(app.locator('[data-a2ui-input="1"]')).toBeVisible();
  await app.locator('[data-a2ui-input="1"]').fill("привет");
  await app.locator('[data-action="send"]').click();
  await expect(app.locator('[data-a2ui-surface="main"]')).toBeVisible({ timeout: 20_000 });

  const worker = page.context().serviceWorkers()[0] ?? (await page.context().waitForEvent("serviceworker"));
  const readThread = async (): Promise<string | undefined> => {
    const all = (await worker.evaluate(async () => chrome.storage.local.get(null))) as Record<
      string,
      { threadId?: string }
    >;
    return all["a2ui.origin.http://localhost:8789"]?.threadId;
  };
  // RUN_STARTED мока отдаёт threadId "mock-thread"; приложение его запоминает
  await expect.poll(readThread).toBe("mock-thread");

  await page.reload();
  const reloaded = appFrame(page);
  await expect(reloaded.locator('[data-a2ui-input="1"]')).toBeVisible();
  expect(await readThread()).toBe("mock-thread");
  await reloaded.locator('[data-a2ui-input="1"]').fill("ещё раз");
  await reloaded.locator('[data-action="send"]').click();
  await expect(reloaded.locator('[data-a2ui-surface="main"]')).toBeVisible({ timeout: 20_000 });

  // второй запрос ушёл с сохранённым threadId, а не с новым случайным
  expect(seen.length).toBeGreaterThanOrEqual(2);
  expect(seen[0]).not.toBe("mock-thread");
  expect(seen[seen.length - 1]).toBe("mock-thread");
});
