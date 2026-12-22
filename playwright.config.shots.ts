import { defineConfig } from "@playwright/test";
import base, { shotsProject, testBuildServer } from "./playwright.config";

/** `pnpm shots`: only the screenshots, so only the test build gets built and served. */
export default defineConfig({
  ...base,
  projects: [shotsProject],
  webServer: [testBuildServer],
});
