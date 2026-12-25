import type { Page } from "@playwright/test";
import { focused, PAD, plugIn, tap } from "./gamepad";
import { advance, drawFrame, expect, readState, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";

/** The career's training drills at the board (`src/scenarios/career/drills.ts`). */

async function open(page: Page, scenario: string, seed: string): Promise<void> {
  await page.goto(scenarioUrl(scenario, seed));
  await waitForReady(page);
  await drawFrame(page);
}

/** Has the page show what a click or a key on it has done. */
async function settle(page: Page): Promise<void> {
  await advance(page, 20);
  await drawFrame(page);
}

/** Throws at `(0, 103)`, the treble 20, with the breath held: one dart, or until the drill has its card. */
async function play(page: Page, until: "dart" | "card"): Promise<void> {
  await drawFrame(page);
  await page.evaluate(async (stop) => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    for (let i = 0; i < 1500; i++) {
      const { game } = hook.state();
      if (game === null) return;
      if (game.phase !== "aiming" || game.turn !== 0) {
        hook.advance(250);
        await frame();
        const card = document.querySelector<HTMLElement>('[data-testid="career-drill-card"]');
        if (stop === "card" && card !== null && !card.hidden) return;
        continue;
      }
      const p = hook.boardToViewport({ x: 0, y: 103 });
      hook.input({ type: "pointer-move", ...p });
      hook.input({ type: "key-down", code: "Space", key: " " });
      hook.advance(500);
      hook.input({ type: "pointer-down", ...p, button: 0 });
      hook.input({ type: "pointer-up", ...p, button: 0 });
      hook.input({ type: "key-up", code: "Space", key: " " });
      hook.advance(300);
      if (stop === "dart") return;
    }
    throw new Error("the drill never gets there");
  }, until);
  await drawFrame(page);
}

const thrown = async (page: Page): Promise<number> =>
  (await readState(page)).game?.darts.length ?? -1;

test("a drill from the week's plan, left, reloaded, and played to its result", async ({ page }) => {
  test.setTimeout(240_000);
  await open(page, "career-practice", "drill");
  await page.getByTestId("career-slot-play-0").click();
  await settle(page);
  await expect(page.getByTestId("career-drill-name")).toHaveText("Round the Clock");
  await expect(page.getByTestId("career-drill-text")).not.toBeEmpty();
  await page.getByTestId("career-drill-play").click();
  await settle(page);
  await expect(page.getByTestId("career-drill-asked")).toHaveText("Number 1");
  await expect(page.getByTestId("career-drill-says")).toContainText("Number 1");
  await play(page, "dart");
  await play(page, "dart");
  await expect(page.getByTestId("career-drill-row-score")).toHaveText("2");

  // Closing the page in the middle of a visit loses nothing, and the drill waits.
  await page.reload();
  await waitForReady(page);
  await drawFrame(page);
  const back = page.getByTestId("career-drill-play");
  await expect(back).toHaveText("Back to the board");
  await back.click();
  await settle(page);
  await expect(page.getByTestId("career-drill-row-score")).toHaveText("2");
  expect(await thrown(page)).toBe(2);

  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("pause-menu")).toBeVisible();
  await page.getByTestId("career-board-leave").click();
  await settle(page);
  // From the office the way on is back to it, and there is no way round it.
  await page.getByTestId("career-back").click();
  await expect(page.getByTestId("career-go-on")).toContainText("Back to practice");
  await page.keyboard.press("Enter");
  await settle(page);
  await back.click();
  await settle(page);

  await play(page, "card");
  await expect(page.getByTestId("career-drill-score")).toHaveText(/^\d+ darts$/);
  await expect(page.getByTestId("career-drill-trained")).toContainText("Steadiness +");
  await expect(page.getByTestId("career-drill-says")).toContainText("Steadiness");
  await advance(page, 400);
  await page.keyboard.press("Enter");
  await settle(page);
  await expect(page.getByTestId("career-office")).toBeVisible();
  await expect(page.getByTestId("career-slot-0")).toContainText("Done");
  await expect(page.getByTestId("career-slot-play-0")).toHaveCount(0);
  await page.getByTestId("career-nav-training").click();
  await settle(page);
  await expect(page.getByTestId("career-drills")).toContainText(/\d+ darts/);
});

test("the gamepad stops a drill for good, which doesn't count", async ({ page }) => {
  test.setTimeout(120_000);
  await plugIn(page);
  await open(page, "career-drill", "pressure");
  await tap(page, PAD.menu);
  await settle(page);
  expect(await focused(page)).toBe("resume");
  await page.getByTestId("career-drill-stop").focus();
  await tap(page, PAD.a);
  await settle(page);
  await expect(page.getByTestId("career-board-question")).toBeVisible();
  await page.getByTestId("career-board-yes").focus();
  await tap(page, PAD.a);
  await settle(page);
  await expect(page.getByTestId("career-slot-0")).toContainText("Done");
});

test("the heart doesn't show with reduced motion", async ({ page }) => {
  await open(page, "career-drill", "pressure");
  await advance(page, 2000);
  await drawFrame(page);
  await expect(page.getByTestId("heartbeat")).toBeVisible();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "career-drill", "pressure");
  await advance(page, 2000);
  await drawFrame(page);
  await expect(page.getByTestId("heartbeat")).toBeHidden();
});

const WINDOWS = [
  [800, 600],
  [1024, 768],
  [1280, 720],
  [3440, 1440],
  [900, 900],
] as const;

test("the drills have room for their writing in every size and window", async ({ page }) => {
  test.setTimeout(300_000);
  const faults: string[] = [];
  const look = async (what: string): Promise<void> => {
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height });
      await drawFrame(page);
      const found = await textFaults(page);
      faults.push(...found.map((fault) => `${what}, ${width}x${height}, ${fault}`));
    }
  };
  for (const drill of ["one-two-one", "practice-match", "long-breath", "pressure"]) {
    await open(page, "career-drill", drill);
    await look(drill);
  }
  await page.keyboard.press("Escape");
  await settle(page);
  await look("the menu");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByTestId("resume").click();
  await play(page, "card");
  await look("the result");
  await page.evaluate(() => localStorage.clear());
  await open(page, "career-practice", "drill");
  await look("the week");
  await page.getByTestId("career-slot-play-0").click();
  await settle(page);
  await look("the page before it");
  await page.getByTestId("career-back").click();
  await settle(page);
  await page.getByTestId("career-slot-play-1").click();
  await settle(page);
  await expect(page.getByTestId("career-drill-name")).toHaveText("Practice Match");
  await look("the page before a match");
  expect(faults).toEqual([]);
});
