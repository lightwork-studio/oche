/**
 * The e2e servers use three ports from a base: the test build, the production build and the dev
 * server. Set `OCHE_E2E_PORT_BASE` to run two checks at once, for example from two worktrees.
 * It is read from the environment rather than picked at random, because Playwright loads this
 * file again in every worker and they must all agree.
 */
export const DEFAULT_PORT_BASE = 5181;

function portBase(): number {
  const raw = process.env.OCHE_E2E_PORT_BASE;
  if (raw === undefined || raw.trim() === "") {
    return DEFAULT_PORT_BASE;
  }
  const base = Number(raw);
  if (!Number.isInteger(base) || base < 1024 || base > 65533) {
    throw new Error(`OCHE_E2E_PORT_BASE must be a whole number from 1024 to 65533, got "${raw}"`);
  }
  return base;
}

const base = portBase();

/** Where Playwright serves the test build (`vite build --mode test`), with the hook and scenarios. */
export const TEST_PORT = base;
/** Where it serves the production build (`vite build`), only to prove the hook is gone. */
export const PRODUCTION_PORT = base + 1;
/** Where it runs the dev server (`vite`), to prove dev builds have the hook too. */
export const DEV_PORT = base + 2;
