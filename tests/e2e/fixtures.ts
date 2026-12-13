import { test as base, chromium, type BrowserContext, type Page } from "@playwright/test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const EXTENSION_PATH = resolve(import.meta.dirname, "../../dist");

export const test = base.extend<{ context: BrowserContext; page: Page }>({
  // Расширение грузится только в persistent context, и каждому тесту нужен свежий
  // профиль: иначе storage и memo детекта перетекают между тестами.
  context: async ({}, use) => {
    const userDataDir = mkdtempSync(join(tmpdir(), "a2ui-e2e-"));
    const context = await chromium.launchPersistentContext(userDataDir, {
      headless: true,
      channel: "chromium",
      args: [
        `--disable-extensions-except=${EXTENSION_PATH}`,
        `--load-extension=${EXTENSION_PATH}`,
      ],
    });
    await use(context);
    await context.close();
    rmSync(userDataDir, { recursive: true, force: true });
  },
  page: async ({ context }, use) => {
    const page = context.pages()[0] ?? (await context.newPage());
    await use(page);
  },
});

export { expect } from "@playwright/test";

/** Интерфейс живёт в iframe расширения: locators ищут внутри него. */
export function appFrame(page: Page) {
  return page.frameLocator("#a2ui-viewer-frame");
}

/** Отправляет FORCE_MOUNT в активную вкладку через service worker расширения. */
export async function forceMount(page: Page): Promise<void> {
  const context = page.context();
  const worker = context.serviceWorkers()[0] ?? (await context.waitForEvent("serviceworker"));
  const [tab] = await worker.evaluate(() =>
    chrome.tabs.query({ active: true, lastFocusedWindow: true }),
  );
  if (typeof tab?.id !== "number") throw new Error("активная вкладка не найдена");
  await worker.evaluate((tabId) => chrome.tabs.sendMessage(tabId, { type: "FORCE_MOUNT" }), tab.id);
}
