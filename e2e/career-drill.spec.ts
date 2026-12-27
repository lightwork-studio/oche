import type { Page } from "@playwright/test";
import { SETTINGS_VERSION } from "../src/platform/settings";
import { lookAt } from "./career-script";
import { focused, PAD, plugIn, tap } from "./gamepad";
import { drawNothing } from "./gpu-work";
import { advance, drawFrame, expect, readState, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";
import { WINDOWS } from "./windows";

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
        // As far as a dart flies or is looked at, so that few pictures are drawn.
        hook.advance(1000);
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
  // The one with the fewest darts.
  await page.getByTestId("career-slot-0").click();
  await page.getByTestId("career-answer-pressure").click();
  // The second of two quick presses was meant for the first one's button, and doesn't begin it unread.
  await page.getByTestId("career-slot-play-0").focus();
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await settle(page);
  await page.keyboard.press("Enter");
  await settle(page);
  await expect(page.getByTestId("career-drill-play")).toHaveText("To the board");
  await expect(page.getByTestId("career-drill-play")).toHaveCSS("opacity", "0.45");
  await lookAt(page, "career-drill");
  await expect(page.getByTestId("career-drill-name")).toHaveText("Pressure Practice");
  await expect(page.getByTestId("career-drill-text")).not.toBeEmpty();
  await page.getByTestId("career-drill-play").click();
  await settle(page);
  await expect(page.getByTestId("career-drill-asked")).toHaveText(/^Double \d+$/);
  await expect(page.getByTestId("career-drill-progress")).toHaveText("Dart 1 of 15");
  await expect(page.getByTestId("career-drill-says")).toContainText(/^Double \d+\./);
  await play(page, "dart");
  await play(page, "dart");
  await expect(page.getByTestId("career-drill-progress")).toHaveText("Dart 3 of 15");

  // Closing the page in the middle of a visit loses nothing, and the drill waits.
  await page.reload();
  await waitForReady(page);
  await drawFrame(page);
  const back = page.getByTestId("career-drill-play");
  await expect(back).toHaveText("Back to the board");
  await lookAt(page, "career-drill");
  await back.click();
  await settle(page);
  await expect(page.getByTestId("career-drill-progress")).toHaveText("Dart 3 of 15");
  expect(await thrown(page)).toBe(2);

  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("pause-menu")).toBeVisible();
  await page.getByTestId("career-board-leave").click();
  await settle(page);
  // From the office the way on is back to it, and there is no way round it.
  await page.getByTestId("career-back").click();
  await expect(page.getByTestId("career-go-on")).toContainText("Back to practice");
  await lookAt(page, "career-office");
  await page.keyboard.press("Enter");
  await lookAt(page, "career-drill");
  await back.click();
  await settle(page);

  await play(page, "card");
  await expect(page.getByTestId("career-drill-score")).toHaveText(/^\d+ points?$/);
  await expect(page.getByTestId("career-drill-trained")).toContainText("Nerve +");
  await expect(page.getByTestId("career-drill-says")).toContainText("Nerve");
  await advance(page, 400);
  await page.keyboard.press("Enter");
  await settle(page);
  // Nor does a second one play the week behind the result.
  const office = page.getByTestId("career-office");
  await expect(office).toBeVisible();
  const week = await office.textContent();
  await page.keyboard.press("Enter");
  await settle(page);
  await expect(office).toHaveText(week ?? "");
  await expect(page.getByTestId("career-slot-0")).toContainText("Done");
  await expect(page.getByTestId("career-slot-play-0")).toHaveCount(0);
  await page.getByTestId("career-nav-training").click();
  await settle(page);
  const row = page.getByTestId("career-drills").locator("tr", { hasText: "Pressure Practice" });
  await expect(row).toContainText(/\d+ points?/);
});

test("a drill that waits leaves the rest of the plan alone", async ({ page }) => {
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await open(page, "career-practice", "drill");
  // A day of rest before it, which it then counts on.
  await page.getByTestId("career-slot-0").click();
  await page.getByTestId("career-answer-rest").click();
  await page.getByTestId("career-slot-1").click();
  await page.getByTestId("career-answer-clock").click();
  await settle(page);
  await expect(page.getByTestId("career-slot-play-1")).toHaveText("Play it");
  await page.getByTestId("career-slot-play-1").click();
  await lookAt(page, "career-drill");
  await page.getByTestId("career-drill-play").click();
  await settle(page);
  await page.keyboard.press("Escape");
  await settle(page);
  await page.getByTestId("career-board-leave").click();
  await settle(page);
  await page.getByTestId("career-back").click();
  await lookAt(page, "career-office");

  // Its own day can't be changed, and says so. No other drill can be begun.
  await expect(page.getByTestId("career-slot-1")).toContainText("Waits at the board");
  await expect(page.locator("button[data-testid=career-slot-1]")).toHaveCount(0);
  await expect(page.locator("[data-testid^=career-slot-play]")).toHaveCount(1);
  await expect(page.getByTestId("career-slot-play-1")).toHaveText("Go on");

  await page.getByTestId("career-slot-0").click();
  await page.getByTestId("career-answer-pressure").click();
  await expect(page.getByTestId("career-slot-0")).toContainText("Pressure Practice");
  await page.getByTestId("career-slot-2").click();
  await page.getByTestId("career-answer-pressure").click();
  await expect(page.getByTestId("career-slot-2")).toContainText("Pressure Practice");
  await expect(page.locator("[data-testid^=career-slot-play]")).toHaveCount(1);

  await page.getByTestId("career-nav-training").click();
  await page.getByTestId("career-standing-0").click();
  await page.getByTestId("career-answer-long-breath").click();
  await expect(page.getByTestId("career-standing-0")).toContainText("Long Breath");
  await page.getByTestId("career-nav-calendar").click();
  await page.getByTestId("career-automatic").click();
  const first = page.getByRole("switch").first();
  const was = await first.getAttribute("aria-checked");
  await first.click();
  await expect(page.getByRole("switch").first()).not.toHaveAttribute("aria-checked", was ?? "");
  await page.getByTestId("career-ask-close").click();

  await page.getByTestId("career-nav-office").click();
  await expect(page.getByTestId("career-slot-0")).toContainText("Pressure Practice");
  await page.getByTestId("career-slot-play-1").click();
  await expect(page.getByTestId("career-drill-name")).toHaveText("Round the Clock");
  expect(errors).toEqual([]);
});

test("a held breath is announced once, and the dart says that it goes by itself", async ({
  page,
}) => {
  await open(page, "career-drill", "long-breath");
  await expect(page.getByTestId("help")).toContainText("The dart goes by itself");
  const said = await page.evaluate(async () => {
    const hook = window.__oche;
    const says = document.querySelector('[data-testid="career-drill-says"]');
    if (!hook || says === null) throw new Error("no drill on this page");
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const heard: string[] = [];
    // Every time the line is written counts: the same words again are read out again.
    const watch = new MutationObserver((all) => {
      for (const _ of all) heard.push(says.textContent ?? "");
    });
    watch.observe(says, { childList: true, characterData: true, subtree: true });
    const score = () =>
      document.querySelector('[data-testid="career-drill-row-score"]')?.textContent ?? "";
    hook.input({ type: "pointer-move", ...hook.boardToViewport({ x: 0, y: 0 }) });
    const scores = new Set<string>();
    const breath = () => /Breath \d+/.exec(says.textContent ?? "")?.[0];
    const from = breath();
    hook.input({ type: "key-down", code: "Space", key: " " });
    let steps = 0;
    // Every step draws two pictures, which take long without a graphics card: no more of them than it needs.
    for (; steps < 60 && breath() === from; steps++) {
      hook.advance(hook.state().game?.phase === "aiming" ? 150 : 400);
      await frame();
      scores.add(score());
    }
    hook.input({ type: "key-up", code: "Space", key: " " });
    watch.disconnect();
    return { heard, scores: scores.size, steps };
  });
  // The score on show went up all the time, and only the next breath was worth a word.
  expect(said.scores).toBeGreaterThan(5);
  expect(said.steps).toBeLessThan(20);
  expect(said.heard).toHaveLength(1);
  expect(said.heard[0]).toMatch(/^Hold the bull\. Breath \d+ of 12\. Score \d+\.$/);
  await expect(page.getByTestId("visit").locator(".career-board-slot")).toHaveCount(1);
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
  await expect(page.getByTestId("career-slot-1")).toContainText("Done");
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

/** What is wrong with the writing on the page in every window and size. */
async function faultsOf(page: Page, what: string): Promise<string[]> {
  const faults: string[] = [];
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    await drawFrame(page);
    const found = await textFaults(page);
    faults.push(...found.map((fault) => `${what}, ${width}x${height}, ${fault}`));
  }
  return faults;
}

// A test each, so that the machines on CI share them.
for (const drill of ["clock", "one-two-one", "practice-match", "long-breath", "pressure"]) {
  test(`${drill} has room for its writing in every size and window`, async ({ page }) => {
    test.setTimeout(120_000);
    await drawNothing(page);
    await open(page, "career-drill", drill);
    expect(await faultsOf(page, drill)).toEqual([]);
  });
}

test("a drill's menu, its page and its result have room for their writing", async ({ page }) => {
  test.setTimeout(180_000);
  await drawNothing(page);
  await open(page, "career-drill", "pressure");
  await page.keyboard.press("Escape");
  await settle(page);
  const faults = await faultsOf(page, "the menu");
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.getByTestId("career-board-leave").click();
  await settle(page);
  // What it brings isn't settled as long as the rest before it is.
  await expect(page.getByTestId("career-drill-open")).toContainText("for good");
  faults.push(...(await faultsOf(page, "the page of a drill that waits")));
  await page.setViewportSize({ width: 1280, height: 720 });
  await lookAt(page, "career-drill");
  await page.getByTestId("career-drill-play").click();
  await settle(page);
  await play(page, "card");
  await expect(page.getByTestId("career-drill-open")).toContainText("for good");
  await expect(page.getByTestId("career-drill-says")).toContainText("for good");
  faults.push(...(await faultsOf(page, "the result")));
  expect(faults).toEqual([]);
});

test("a practice match's menu says that the partner's pace isn't kept, where no setting is", async ({
  page,
}) => {
  await drawNothing(page);
  const note = page.getByTestId("opponent-pace-not-kept");
  const pause = async (drill: string): Promise<void> => {
    await open(page, "career-drill", drill);
    await page.keyboard.press("Escape");
    await settle(page);
    await expect(page.getByTestId("pause-menu")).toBeVisible();
  };
  await pause("practice-match");
  await expect(note).toBeHidden();
  const newer = JSON.stringify({ version: SETTINGS_VERSION + 1 });
  await page.evaluate((text) => localStorage.setItem("oche.settings", text), newer);
  await pause("practice-match");
  await page.getByTestId("opponent-pace").selectOption("instant");
  await expect(note).toContainText("from a newer version");
  expect(await faultsOf(page, "the menu of a practice match")).toEqual([]);
  // Without a partner there is no pace to keep.
  await pause("pressure");
  await expect(note).toBeHidden();
});

test("the pages before a drill have room for their writing", async ({ page }) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await open(page, "career-practice", "drill");
  const faults = await faultsOf(page, "the week");
  await page.getByTestId("career-slot-play-0").click();
  await settle(page);
  // Nothing comes before the first day, so what it brings can't change.
  await expect(page.getByTestId("career-drill-open")).toHaveCount(0);
  faults.push(...(await faultsOf(page, "the page before it")));
  await page.getByTestId("career-back").click();
  await lookAt(page, "career-office");
  await page.getByTestId("career-slot-play-1").click();
  await settle(page);
  await expect(page.getByTestId("career-drill-name")).toHaveText("Practice Match");
  faults.push(...(await faultsOf(page, "the page before a match")));
  expect(faults).toEqual([]);
});
