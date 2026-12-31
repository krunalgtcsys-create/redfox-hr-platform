import { defineConfig, devices } from "@playwright/test";
import { mkdtempSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";

const testRoot = mkdtempSync(join(tmpdir(), "redfox-e2e-"));
const webPort = Number(process.env.REDFOX_TEST_WEB_PORT ?? "4210");
const apiPort = Number(process.env.REDFOX_TEST_API_PORT ?? "4211");
const baseURL = `http://127.0.0.1:${webPort}`;
const apiURL = `http://127.0.0.1:${apiPort}`;
const localChrome = process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE;

export default defineConfig({
  testDir: "./tests",
  timeout: 30_000,
  fullyParallel: false,
  workers: 1,
  reporter: "list",
  use: {
    ...devices["Desktop Chrome"],
    baseURL,
    trace: "retain-on-failure",
    ...(localChrome ? { launchOptions: { executablePath: localChrome } } : {}),
  },
  webServer: [
    {
      command: "npm run start:api",
      url: `${apiURL}/api/health`,
      timeout: 60_000,
      env: {
        PORT: String(apiPort),
        REDFOX_PORT: String(apiPort),
        REDFOX_DATA_DIR: testRoot,
        REDFOX_WEB_ORIGINS: baseURL,
        REDFOX_ADMIN_EMAIL: "qa@example.test",
        REDFOX_ADMIN_PASSWORD: "RedFox_QA_Only-2026!",
        REDFOX_DEMO_SEED: "1",
      },
    },
    {
      command: `../../node_modules/.bin/next start --port ${webPort} --hostname 127.0.0.1`,
      cwd: "./apps/web",
      url: baseURL,
      timeout: 60_000,
      env: { REDFOX_API_ORIGIN: apiURL, REDFOX_API_URL: apiURL },
    },
  ],
});
