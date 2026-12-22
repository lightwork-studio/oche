import { DEV_PORT } from "./ports";
import { expect, readState, test, waitForReady } from "./support";

test.describe("test hook in the dev server", () => {
  test("is there, with time running in real time", async ({ page }) => {
    // Soon after the game starts, CI's software WebGL can block the page's main thread for up to
    // about ten seconds, and no frame comes until that is over. So the wait below gets 30 s, and
    // the test gets room for it.
    test.setTimeout(60_000);
    await page.goto(`http://localhost:${DEV_PORT}/?scenario=board-default&seed=dev`);
    await waitForReady(page);

    const state = await readState(page);
    expect(state).toMatchObject({ scenario: "board-default", seed: "dev" });
    expect(state.clock.mode).toBe("realtime");
    await expect
      .poll(async () => (await readState(page)).clock.frame, {
        message: "frames advance on their own",
        timeout: 30_000,
      })
      .toBeGreaterThan(state.clock.frame);

    const advanceError = await page.evaluate(() => {
      try {
        window.__oche?.advance(100);
        return null;
      } catch (error) {
        return String(error);
      }
    });
    expect(advanceError).toContain("real time");
  });
});
