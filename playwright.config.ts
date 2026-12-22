import { defineConfig, type PlaywrightTestConfig } from "@playwright/test";
import { DEV_PORT, PRODUCTION_PORT, TEST_PORT } from "./e2e/ports";

type WebServer = NonNullable<PlaywrightTestConfig["webServer"]>;
type Project = NonNullable<PlaywrightTestConfig["projects"]>[number];

/** The test build (`vite build --mode test`), with the hook and scenarios. */
export const testBuildServer = {
  command: `pnpm build:test && pnpm exec vite preview --outDir dist-test --port ${TEST_PORT} --strictPort`,
  url: `http://localhost:${TEST_PORT}`,
  reuseExistingServer: false,
  timeout: 120_000,
} satisfies WebServer;

const productionServer = {
  command: `pnpm exec vite build && pnpm exec vite preview --port ${PRODUCTION_PORT} --strictPort`,
  url: `http://localhost:${PRODUCTION_PORT}`,
  reuseExistingServer: false,
  timeout: 120_000,
} satisfies WebServer;

const devServer = {
  command: `pnpm exec vite --port ${DEV_PORT} --strictPort`,
  url: `http://localhost:${DEV_PORT}`,
  reuseExistingServer: false,
  timeout: 120_000,
} satisfies WebServer;

/**
 * `pnpm shots`: only the scenario check, which saves one screenshot per scenario and seed. The
 * default run includes the same file, so `pnpm e2e` writes the same screenshots.
 */
export const shotsProject: Project = { name: "shots", testMatch: /scenarios\.spec\.ts$/ };

export default defineConfig({
  testDir: "e2e",
  // Playwright empties this folder on every run, so screenshots live next to it, not in it.
  outputDir: "test-results/playwright",
  globalSetup: "./e2e/clear-shots.ts",
  forbidOnly: true,
  retries: 0,
  fullyParallel: true,
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
  use: {
    browserName: "chromium",
    headless: true,
    baseURL: `http://localhost:${TEST_PORT}`,
    // A fixed window and pixel density, so every screenshot has the same size and sharpness.
    viewport: { width: 1280, height: 720 },
    deviceScaleFactor: 1,
    launchOptions: {
      // Software WebGL on every machine, so a scene renders the same with or without a GPU.
      args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader"],
    },
    trace: "retain-on-failure",
  },
  // `pnpm shots` uses playwright.config.shots.ts instead, with only the scenario check.
  projects: [{ name: "e2e" }],
  webServer: [testBuildServer, productionServer, devServer],
});
