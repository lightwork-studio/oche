import type { Page } from "@playwright/test";
import { median, readBoard } from "./board-pixels";
import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";

/** Plays on until the turn is `turn`'s, one step at a time, and stops on its first frame. */
async function untilTurn(page: Page, turn: number): Promise<void> {
  const arrived = await page.evaluate((wanted) => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    for (let ms = 0; ms < 20_000; ms += 1000 / 60) {
      if (hook.state().game?.turn === wanted) return true;
      hook.advance(1000 / 60);
    }
    return false;
  }, turn);
  expect(arrived, `the turn comes to player ${turn}`).toBe(true);
}

/** How wide the treble and the double ring show on screen, in board millimetres. */
async function ringWidths(page: Page): Promise<{ treble: number; double: number }> {
  const { treble, double } = await readBoard(page);
  return {
    treble: median(treble.map((r) => r.width)),
    double: median(double.map((r) => r.width)),
  };
}

// The scenario's board of the player's own has a treble ring 16.8 mm wide and a double ring 20 mm
// wide, whatever the shop's upgrades do, where the house's are 8 mm. The wires take 1.4 mm off what
// shows of each.
for (const reduced of [false, true]) {
  test(`the board shows the thrower's rings as the turn changes, ${
    reduced ? "at once with reduced motion" : "sliding there and back"
  }`, async ({ page }) => {
    // A few screenshots of a whole room, which CI's software GPU draws at about a frame a second.
    test.setTimeout(120_000);
    await page.emulateMedia({ reducedMotion: reduced ? "reduce" : "no-preference" });
    await page.goto(scenarioUrl("leg-own-board", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("turn-board")).toHaveText("Your board");
    const own = await ringWidths(page);
    expect(own.treble).toBeGreaterThan(13);
    expect(own.double).toBeGreaterThan(14);

    await untilTurn(page, 1);
    if (!reduced) {
      // Early in the change the rings are still about the player's, halfway they are between.
      const early = await ringWidths(page);
      expect(early.treble).toBeGreaterThan(own.treble - 1.5);
      await advance(page, 150);
      const halfway = await ringWidths(page);
      expect(halfway.treble).toBeGreaterThan(8);
      expect(halfway.treble).toBeLessThan(own.treble - 1.5);
      await advance(page, 200);
    }
    const house = await ringWidths(page);
    expect(house.treble).toBeLessThan(7.6);
    expect(house.double).toBeLessThan(7.6);
    await expect(page.getByTestId("turn-board")).toHaveText("House board");
    expect((await readState(page)).game?.board).toBe("house");

    await untilTurn(page, 0);
    if (!reduced) await advance(page, 350);
    const back = await ringWidths(page);
    expect(Math.abs(back.treble - own.treble)).toBeLessThan(1);
    expect(Math.abs(back.double - own.double)).toBeLessThan(1);
    await expect(page.getByTestId("turn-board")).toHaveText("Your board");
  });
}
