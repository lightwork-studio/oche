import type { Page } from "@playwright/test";
import type { Vec2 } from "../src/core/vec2";
import {
  advance,
  expect as expectSoon,
  pickStyle,
  readState,
  resizeTo,
  test,
  waitForReady,
} from "./support";
import { textFaults } from "./text-fit";

/** CI's software GPU can hold a new frame up for longer than the default 5 s. */
const expect = expectSoon.configure({ timeout: 30_000 });

const RUN_KEY = "oche.save.run";
const PROFILE_KEY = "oche.save.profile";
const GUARD_MS = 400;

const BULL: Vec2 = { x: 0, y: 0 };
const SINGLE_20: Vec2 = { x: 0, y: 135 };
const TREBLE_20: Vec2 = { x: 0, y: 103 };
const DOUBLE_20: Vec2 = { x: 0, y: 166 };

async function label(page: Page): Promise<string | null> {
  return (await readState(page)).hud?.lesson?.label ?? null;
}

/**
 * One dart with the mouse, thrown as the ring is on `at`, held breath or not, and waits for it to stick.
 * The hand drifts a little on the step of the click, and every dart scatters, so it may still miss.
 */
async function throwDart(page: Page, at: Vec2, breathe = false): Promise<void> {
  await page.evaluate(
    ({ at, breathe }) => {
      const hook = window.__oche;
      if (!hook) throw new Error("no test hook on this page");
      if (breathe) {
        hook.input({ type: "key-down", code: "Space", key: " " });
        hook.advance(400);
      }
      const game = hook.state().game;
      if (game === null) throw new Error("the page shows no game");
      const { aim, reticle } = game;
      const p = hook.boardToViewport({
        x: at.x - reticle.x + aim.x,
        y: at.y - reticle.y + aim.y,
      });
      hook.input({ type: "pointer-move", ...p });
      hook.input({ type: "pointer-down", ...p, button: 0 });
      hook.input({ type: "pointer-up", ...p, button: 0 });
      hook.advance(300);
      if (breathe) hook.input({ type: "key-up", code: "Space", key: " " });
    },
    { at, breathe },
  );
}

/** Throws at `at` until the lesson has gone on from its step `n`. */
async function through(page: Page, n: number, at: Vec2, breathe = false): Promise<void> {
  const here = `Lesson ${n} of 11`;
  expect(await label(page)).toBe(here);
  for (let i = 0; i < 60; i++) {
    const { game, hud } = await readState(page);
    if (hud?.lesson?.label !== here) return;
    const ready = game?.phase === "aiming" && hud.lesson.tone !== "good";
    if (ready) await throwDart(page, at, breathe);
    else await advance(page, 500);
  }
  throw new Error(`the lesson didn't go on from step ${n}`);
}

test.describe("the lesson", () => {
  test("goes from the title through every step to a new run, and leaves no trace of itself", async ({
    page,
  }) => {
    // Dozens of darts and a few screens, each of which can take CI's software GPU a while.
    test.setTimeout(240_000);
    await page.goto("/?seed=lesson-e2e");
    await waitForReady(page);
    const text = page.getByTestId("lesson-text");
    const start = page.getByTestId("start-lesson");
    await expect(start).toBeFocused();
    await expect(page.getByTestId("new-run")).toBeVisible();
    await start.click();
    await advance(page, 600);

    // Nothing but the board, the ring and a line about them to begin with.
    await expect(text).toHaveText(/^Move the mouse until the ring rests on the 20/);
    await expect(page.getByTestId("scoreboard")).toBeHidden();
    await expect(page.getByTestId("turn")).toBeHidden();
    await page.evaluate(
      (path) => {
        const hook = window.__oche;
        if (!hook) throw new Error("no test hook on this page");
        for (const at of path) {
          hook.input({ type: "pointer-move", ...hook.boardToViewport(at) });
          hook.advance(50);
        }
        hook.advance(1600);
      },
      [BULL, SINGLE_20],
    );
    await expect(text).toHaveText(/^Click to throw/);
    await through(page, 2, SINGLE_20);
    await through(page, 3, SINGLE_20);
    await expect(text).toHaveText(/^Hold Space to steady your breath/);
    await through(page, 4, SINGLE_20, true);

    // The visit brings the scoreboard and the clock.
    await expect(page.getByTestId("score-0")).toHaveText("501");
    await expect(page.getByTestId("visit-timer")).toBeVisible();
    await expect(page.getByTestId("economy")).toBeHidden();
    await through(page, 5, SINGLE_20);
    await expect(text).toHaveText(/counts three times/);
    await through(page, 6, TREBLE_20);
    await expect(text).toHaveText(/^Only 12 left/);
    await through(page, 7, SINGLE_20);
    await expect(text).toHaveText(/end on a double/);
    await expect(page.getByTestId("gold")).toHaveText("40");
    await through(page, 8, DOUBLE_20);

    // The real shop, with gold to spend.
    await expect(page.getByTestId("shop-line")).toHaveText(/what gold is for/);
    await advance(page, GUARD_MS);
    await page.getByTestId("shop-offers").getByRole("button").first().click();
    await advance(page, 20);
    await expect(page.getByTestId("shop-owned")).toContainText("Sea Legs");
    await page.getByTestId("shop-continue").click();
    await advance(page, 600);

    // The most the lesson has on show, in the smallest window with the largest writing.
    await expect(page.getByTestId("hazard-about-spinning-board")).toBeVisible();
    const size = page.viewportSize();
    await resizeTo(page, { width: 800, height: 600 });
    await page.evaluate(() => {
      const root = document.querySelector<HTMLElement>("[data-text-size]");
      if (root !== null) root.dataset.textSize = "largest";
    });
    expect(await page.evaluate(textFaults)).toEqual([]);
    if (size !== null) await resizeTo(page, size);
    await through(page, 10, SINGLE_20);
    await expect(text).toHaveText(/^Now the board turns, and your Sea Legs/);
    expect((await readState(page)).game?.conditions.spinDegPerS).toBeGreaterThan(0);
    await through(page, 11, SINGLE_20);

    // None of it was a run: nothing is saved and nothing is counted.
    await expect(page.getByTestId("lesson-end-line")).toContainText("take turns with an opponent");
    const kept = await page.evaluate(
      (keys) => keys.map((key) => localStorage.getItem(key)),
      [RUN_KEY, PROFILE_KEY],
    );
    expect(kept).toEqual([null, null]);
    const { run, settings } = await readState(page);
    expect(run).toMatchObject({ screen: "title", canContinue: false });
    expect(run?.profile?.totals).toMatchObject({ runs: 0, darts: 0, gold: 0 });
    expect(settings.seen).toEqual([]);

    await advance(page, GUARD_MS);
    await page.getByTestId("lesson-new-run").click();
    await pickStyle(page);
    await advance(page, 20);
    const after = await readState(page);
    expect(after.run).toMatchObject({ seed: "lesson-e2e", leg: 0, screen: null });
    expect(after.settings.seen).toEqual(["lesson"]);
    await expect(page.getByTestId("lesson")).toBeHidden();
  });

  test("can be skipped and left at any time, and is there to play again", async ({ page }) => {
    test.setTimeout(120_000);
    await page.goto("/?seed=lesson-skip-e2e");
    await waitForReady(page);
    await page.keyboard.press("Enter");
    await advance(page, 600);
    // Skipped with the mouse, which throws nothing.
    await page.getByTestId("lesson-skip").click();
    await advance(page, 20);
    expect(await label(page)).toBeNull();

    // From then on, also after a reload, the title leads with a run and keeps the lesson at hand.
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("new-run")).toBeFocused();
    const again = page.getByTestId("start-lesson");
    await expect(again).toHaveText("How to play");
    await again.click();
    await advance(page, 600);
    expect(await label(page)).toBe("Lesson 1 of 11");

    // Left from the keyboard, by the pause menu.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("quit-to-menu")).toHaveText("Leave the lesson");
    await expect(page.getByTestId("pause-seed")).toBeHidden();
    await page.getByTestId("quit-to-menu").press("Enter");
    await advance(page, 20);
    await expect(page.getByTestId("title")).toBeVisible();
    expect(await label(page)).toBeNull();
  });
});
