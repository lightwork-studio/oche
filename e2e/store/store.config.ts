import { defineConfig } from "@playwright/test";
import base, { testBuildServer } from "../../playwright.config";

/**
 * The store kit (docs/store/README.md): `pnpm store:shots` draws the capsules and the screenshots, and
 * `pnpm store:trailer` films the trailer. Both run the game headless, in the browser and on the software GPU of
 * the browser tests, so a picture is the same on every PC. They check nothing, so no other run includes them.
 */
export default defineConfig({
  testDir: ".",
  outputDir: "../../test-results/playwright-store",
  forbidOnly: true,
  fullyParallel: true,
  // Each draws with several threads of its own.
  workers: 2,
  reporter: "list",
  use: { ...base.use, trace: "off" },
  projects: [
    { name: "pictures", testMatch: /pictures\.store\.ts$/ },
    { name: "shots", testMatch: /shots\.store\.ts$/ },
    { name: "trailer", testMatch: /trailer\.store\.ts$/, dependencies: ["shots"] },
  ],
  webServer: [{ ...testBuildServer, cwd: "../.." }],
});
