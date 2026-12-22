import { fileURLToPath } from "node:url";

/**
 * One PNG per scenario and seed. The scenario determinism check writes them, so `pnpm e2e` (and
 * `pnpm check`) does, and `pnpm shots` runs only that check.
 */
export const SHOTS_DIR = fileURLToPath(new URL("../test-results/shots/", import.meta.url));
/** The production build, from `vite build`. */
export const PRODUCTION_DIR = fileURLToPath(new URL("../dist/", import.meta.url));
/** The test build, from `pnpm build:test`. */
export const TEST_BUILD_DIR = fileURLToPath(new URL("../dist-test/", import.meta.url));
