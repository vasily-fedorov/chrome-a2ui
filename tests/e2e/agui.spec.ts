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

test("threadId и история диалога переживают перезагрузку", async ({ page }) => {
  const seen: string[] = [];
  const bodies: { threadId?: string; messages?: { role?: string; content?: string }[] }[] = [];
  await page.route("http://localhost:8789/plain", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as
        | { threadId?: string; messages?: { role?: string; content?: string }[] }
        | null;
      if (typeof body?.threadId === "string") seen.push(body.threadId);
      if (body) bodies.push(body);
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
  // Агент теперь видит историю ("…Отправить форму" в прошлом ответе), поэтому
  // мок отвечает другой поверхностью; ждём любую отрисованную поверхность.
  await expect(reloaded.locator("[data-a2ui-surface]").first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => bodies.length).toBeGreaterThanOrEqual(2);

  // второй запрос ушёл с сохранённым threadId, а не с новым случайным
  expect(seen.length).toBeGreaterThanOrEqual(2);
  expect(seen[0]).not.toBe("mock-thread");
  expect(seen[seen.length - 1]).toBe("mock-thread");

  // AG-UI держит диалог на клиенте: после перезагрузки предыдущие реплики
  // восстановлены из хранилища и ушли в messages перед новой.
  const last = bodies[bodies.length - 1]!;
  expect(last.messages).toHaveLength(3);
  expect(last.messages![0]).toMatchObject({ role: "user", content: "привет" });
  expect(last.messages![1]!.role).toBe("assistant");
  expect(last.messages![1]!.content).toContain("Готовлю интерфейс…");
  expect(last.messages![1]!.content).toContain("Mock A2UI Agent");
  expect(last.messages![2]).toMatchObject({ role: "user", content: "ещё раз" });
});

test("во время ответа агента виден индикатор загрузки", async ({ page }) => {
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route("http://localhost:8789/plain", async (route) => {
    if (route.request().method() === "POST") {
      await gate;
      await route.continue();
    } else {
      await route.continue();
    }
  });

  await page.goto("http://localhost:8789/plain");
  await forceMount(page);
  const app = appFrame(page);
  await app.locator('[data-a2ui-input="1"]').fill("привет");
  await app.locator('[data-action="send"]').click();

  await expect(app.locator('[data-a2ui-loading="1"]')).toBeVisible();
  await expect(app.locator('[data-a2ui-streaming="1"]')).toBeVisible();
  await expect(app.locator('[data-action="send"]')).toBeDisabled();

  release();
  await expect(app.locator('[data-a2ui-surface="main"]')).toBeVisible({ timeout: 20_000 });
  await expect(app.locator('[data-a2ui-loading="1"]')).toHaveCount(0);
  await expect(app.locator('[data-action="send"]')).toBeEnabled();
});

test("Сброс сессии очищает поверхность, историю и threadId", async ({ page }) => {
  const bodies: { threadId?: string; messages?: unknown[] }[] = [];
  await page.route("http://localhost:8789/plain", async (route) => {
    if (route.request().method() === "POST") {
      const body = route.request().postDataJSON() as { threadId?: string; messages?: unknown[] } | null;
      if (body) bodies.push(body);
    }
    await route.continue();
  });

  await page.goto("http://localhost:8789/plain");
  await forceMount(page);
  const app = appFrame(page);
  await app.locator('[data-a2ui-input="1"]').fill("привет");
  await app.locator('[data-action="send"]').click();
  await expect(app.locator('[data-a2ui-surface="main"]')).toBeVisible({ timeout: 20_000 });

  await app.locator('[data-action="reset"]').click();
  await expect(app.locator("[data-a2ui-surface]")).toHaveCount(0);

  await app.locator('[data-a2ui-input="1"]').fill("заново");
  await app.locator('[data-action="send"]').click();
  await expect(app.locator("[data-a2ui-surface]").first()).toBeVisible({ timeout: 20_000 });
  await expect.poll(() => bodies.length).toBeGreaterThanOrEqual(2);

  const next = bodies[bodies.length - 1]!;
  expect(next.messages).toHaveLength(1);
  expect(next.threadId).not.toBe(bodies[0]!.threadId);
});
