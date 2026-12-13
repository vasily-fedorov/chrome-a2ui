import { defineConfig } from "@playwright/test";

export default defineConfig({
  testDir: "tests/e2e",
  timeout: 60_000,
  expect: { timeout: 10_000 },
  fullyParallel: false,
  workers: 1,
  reporter: [["list"]],
  use: { trace: "off" },
  webServer: [
    {
      command: "PORT=8787 bun run mock/server.ts",
      port: 8787,
      reuseExistingServer: true,
      timeout: 15_000,
    },
    {
      command: "PORT=8788 AUTH_REQUIRED=1 bun run mock/server.ts",
      port: 8788,
      reuseExistingServer: true,
      timeout: 15_000,
    },
    {
      command: "PORT=8789 NO_CARD=1 bun run mock/server.ts",
      port: 8789,
      reuseExistingServer: true,
      timeout: 15_000,
    },
  ],
});
