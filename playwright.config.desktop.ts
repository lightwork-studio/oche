import { defineConfig } from "@playwright/test";

/**
 * `pnpm e2e:desktop`: the packaged Windows game, as `pnpm desktop:zip` built it. It opens real
 * windows, one at a time, also in fullscreen, so CI runs it in its Windows job and `pnpm check`
 * leaves it out.
 */
export default defineConfig({
  testDir: "electron/e2e",
  outputDir: "test-results/desktop",
  forbidOnly: true,
  retries: 0,
  workers: 1,
  // What a check waits for can need a few frames, at up to 0.8 s each on CI (`desktop.spec.ts`).
  expect: { timeout: 30_000 },
  reporter: process.env.CI ? [["list"], ["github"]] : "list",
});
