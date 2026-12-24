import type { Page } from "@playwright/test";
import { CAST } from "../src/core/content/cast";
import { BINDINGS, useBindings } from "../src/platform/bindings";
import type { ControlsView } from "../src/platform/controls";
import { tableOf } from "../src/platform/remap";
import { everyLessonLine } from "../src/testing/lesson-lines";
import { doingOf, hintOf, promptsOf } from "../src/ui/controls-model";
import { dailyLine, dailyUncounted, keepNumbers } from "../src/ui/daily-model";
import { NOTICES } from "../src/ui/hud-model";
import { withControls } from "../src/ui/lesson-model";
import { drawNothing } from "./gpu-work";
import { advance, expect, resizeTo, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";

/** How far out the board goes, its numbers included. */
const BOARD_MM = 225;

const WINDOWS = [
  [800, 600],
  [1080, 720],
  [1280, 720],
  [1280, 800],
  [1920, 1080],
  [2560, 1080],
  [3440, 1440],
  [1280, 1024],
  [1000, 900],
  [900, 900],
  [768, 1024],
  [600, 900],
  [600, 1000],
] as const;

/** What to look at: a scenario, played on to the moment it is here for. */
interface Screen {
  readonly scenario: string;
  readonly seed?: string;
  /** How far to play it. */
  readonly atMs?: number;
  /** What it is here for, which has to be on show: a selector, and how many of it. */
  readonly shows: readonly [selector: string, count: number];
  /** The tabs to look at, one after the other. */
  readonly tabs?: readonly string[];
  /** The gamepad's buttons under a screen that waits for the player. */
  readonly prompts?: { readonly back: boolean; readonly pages: boolean };
  /** What must not lie over the board. It is all the screen is here for, so one full HUD beside it will do. */
  readonly clear?: string;
}

/** The screens with the most to say. Every other screen has the same parts with less in them. */
const SCREENS: readonly Screen[] = [
  { scenario: "leg-earned-twist", atMs: 1500, shows: [".hud-earned-note", 3] },
  { scenario: "leg-first-hazard", atMs: 600, shows: [".hud-tip", 1], clear: ".hud-tip" },
  { scenario: "leg-spare-flight", shows: ['[data-testid="checkout-hint"]', 1] },
  { scenario: "leg-four-darts", atMs: 2900, shows: [".hud-slot:not(:empty)", 3] },
  { scenario: "twist-stay-on", shows: [".hud-hazard-about", 2] },
  { scenario: "twist-head-start", shows: [".hud-hazard-about", 2] },
  { scenario: "habit-shuts-up-shop", shows: [".hud-hazard-about", 2] },
  {
    scenario: "leg-lost",
    seed: "16",
    atMs: 3600,
    shows: ['[data-testid="result-action"]', 1],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "run-paused",
    shows: ['[data-testid="resume"]', 1],
    prompts: { back: true, pages: false },
  },
  // The full shop, with the tip of a first visit over it.
  {
    scenario: "run-first-shop",
    atMs: 600,
    shows: ['[data-testid="shop-tip"]', 1],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "run-choice",
    shows: [".hud-opponent", 2],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "boss-league-final",
    shows: [".hud-screen-card", 1],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "run-summary-earned",
    shows: [".hud-summary-earned", 1],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "daily-summary",
    shows: [".hud-summary-earned", 1],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "daily-question",
    shows: ['[data-testid="daily-question"]', 1],
    prompts: { back: true, pages: false },
  },
  {
    scenario: "style-choice",
    shows: [".hud-style", 4],
    prompts: { back: true, pages: false },
  },
  {
    scenario: "record-book",
    shows: ['[data-testid="record-book"]', 1],
    tabs: ["book-tab-stats", "book-tab-unlocks", "book-tab-achievements", "book-tab-daily"],
    prompts: { back: true, pages: true },
  },
  {
    scenario: "menu-title",
    shows: ['[data-testid="open-book"]', 1],
    tabs: [
      "",
      "settings-tab-sound",
      "settings-tab-picture",
      "settings-tab-game",
      "settings-tab-controls",
    ],
    prompts: { back: true, pages: true },
  },
];

const longest = (texts: readonly string[]): string =>
  texts.reduce((a, b) => (b.length > a.length ? b : a));

/**
 * What is said of the controls: for a flick with the mouse, with a gamepad, and with the longest names there
 * are. The lines under the board, and the longest of all the lesson's.
 */
const [HINTS, LESSON_LINE] = ((): readonly [readonly string[], string] => {
  const view = { scheme: "flick", said: null, gripped: false, pad: "playstation" } as const;
  const mouse = { ...view, device: "mouse" } as const;
  const gamepad = { ...view, device: "gamepad" } as const;
  const lessonLine = (on: ControlsView): string =>
    longest(everyLessonLine().map((line) => withControls(line, doingOf(on))));
  const hints = [hintOf(mouse).text, hintOf(gamepad).text];
  const lines = [lessonLine(mouse), lessonLine(gamepad)];
  useBindings(tableOf({ throw: { hand: "Mouse1" }, breathe: { hand: "Mouse2" } }));
  hints.push(hintOf(mouse).text);
  lines.push(lessonLine(mouse));
  useBindings(BINDINGS);
  return [hints, longest(lines)];
})();

/** What the title offers somebody new, which is longer than what it says to everybody else. */
const LEARN = "Learn to play · 3 minutes";

/** The most the title says of the daily run: a try that isn't finished, after one with the longest score. */
const DAILY_LINE = ((): string => {
  const best = { won: false, legs: 12, points: 123456, eased: true };
  const day = "2026-09-30";

  return keepNumbers(dailyLine(day, { day, leg: 11, legs: 13 }, best));
})();

/** The longest of what is said of a daily run that no longer counts, and where it stands. */
const DAILY_UNCOUNTED = longest(
  (["day", "nothing"] as const).map(
    (counts) => dailyUncounted({ day: "2026-09-30", score: null, kept: null, counts }, true) ?? "",
  ),
);
const UNCOUNTED = {
  "daily-question": "daily-question-uncounted",
  "daily-summary": "summary-uncounted",
  "run-paused": "pause-uncounted",
};

/** What a new player's first run earns, which their daily run can be. */
const EARNED =
  "Unlocked: Prize Cheque · Sea Legs · Brass Barrels · Encore. Achieved: First Round's on Them · Heads Turn at the Bar · On the Fixture List · Mind the Lampshade · and 4 more";

/** An opponent's longest line, over their plate, and the longest notice about the save. */
const BANTER = longest([...CAST.values()].flatMap((c) => Object.values(c.banter).flat()));
const NOTICE = longest(Object.values(NOTICES));

/**
 * Fills a leg's HUD with the longest it can hold. Time is frozen, so the HUD doesn't draw over it. It has
 * the hint in the parts the HUD makes of it.
 */
async function fillLeg(page: Page, hint: string, notice: string | null): Promise<void> {
  await page.evaluate(
    ({ hint, banter, notice }) => {
      const get = (id: string): HTMLElement => {
        const e = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        if (e === null) throw new Error(`the HUD has no ${id}`);
        return e;
      };
      get("controls-hint").textContent = hint;
      const line = get("banter");
      line.hidden = false;
      line.textContent = banter;
      get("save-notice").hidden = notice === null;
      get("save-notice-text").textContent = notice;
      [...document.querySelectorAll(".hud-slot")].forEach((slot, i) => {
        slot.textContent = i % 2 === 0 ? "MISS" : "BULL";
      });
    },
    { hint, banter: BANTER, notice },
  );
}

/** Puts `text` where the HUD has something shorter, or nothing. */
async function write(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).evaluate((e, text) => {
    (e as HTMLElement).hidden = false;
    e.textContent = text;
  }, text);
}

/** How far `selector` keeps from the middle of the board with the largest writing, in the board's millimetres. */
async function clearOfBoard(page: Page, selector: string): Promise<number> {
  return page.locator(selector).evaluate((e) => {
    const root = document.querySelector<HTMLElement>("[data-text-size]");
    const hook = window.__oche;
    if (root === null || hook === undefined) throw new Error("no game on the page");
    const set = root.dataset.textSize;
    root.dataset.textSize = "largest";
    const { left, top, right, bottom } = e.getBoundingClientRect();
    root.dataset.textSize = set;
    const middle = hook.boardToViewport({ x: 0, y: 0 });
    const across = hook.boardToViewport({ x: 100, y: 0 });
    const [x, y] = [middle.x * innerWidth, middle.y * innerHeight];
    const away = Math.hypot(Math.max(left - x, 0, x - right), Math.max(top - y, 0, y - bottom));
    return (away * 100) / (across.x * innerWidth - x);
  });
}

/**
 * Lays the page out as ever but paints none of it, since only where things are counts here. A software GPU
 * takes seconds over the HUD's shadows in every size and window, and the next page to load waits for them.
 */
async function paintNothing(page: Page): Promise<void> {
  await page.addStyleTag({ content: "html { opacity: 0 }" });
}

/** Expects `selector` to keep off the board and its numbers in the window `where`. */
async function expectClear(page: Page, selector: string, where: string): Promise<void> {
  expect.soft(await clearOfBoard(page, selector), where).toBeGreaterThan(BOARD_MM);
}

/** Shows the gamepad's buttons under a screen, beside the keys' caps, which they come instead of. */
async function showPrompts(page: Page, on: NonNullable<Screen["prompts"]>): Promise<void> {
  await page.getByTestId("pad-prompts").evaluate(
    (bar: HTMLElement, prompts) => {
      bar.hidden = false;
      bar.replaceChildren(
        ...prompts.map(({ button, text }) => {
          const prompt = document.createElement("span");
          prompt.className = "hud-prompt";
          const cap = document.createElement("kbd");
          cap.className = "hud-key hud-pad-key";
          cap.textContent = button;
          const says = document.createElement("span");
          says.textContent = text;
          prompt.append(cap, says);
          return prompt;
        }),
      );
    },
    promptsOf("playstation", on),
  );
}

for (const { scenario, seed = "1", atMs, shows, tabs = [""], prompts, clear } of SCREENS) {
  test(`${scenario} fits its writing in every size and window`, async ({ page }) => {
    test.setTimeout(180_000);
    // Only the writing over the picture counts here.
    await drawNothing(page);
    await page.goto(scenarioUrl(scenario, seed));
    await waitForReady(page);
    await paintNothing(page);
    if (atMs !== undefined) await advance(page, atMs);
    const [selector, count] = shows;
    await expect(page.locator(selector).filter({ visible: true })).toHaveCount(count);
    for (const [width, height] of WINDOWS) {
      const where = `${width}x${height}`;
      await resizeTo(page, { width, height });
      if (clear !== undefined) {
        await fillLeg(page, longest(HINTS), null);
        expect.soft(await textFaults(page), where).toEqual([]);
        await expectClear(page, clear, where);
        continue;
      }
      if (prompts === undefined) {
        for (const hint of HINTS) {
          await fillLeg(page, hint, null);
          expect.soft(await textFaults(page), `${where}, "${hint}"`).toEqual([]);
        }
        // The last of them is the longest.
        await fillLeg(page, HINTS.at(-1) ?? "", NOTICE);
        expect.soft(await textFaults(page), `${where}, with a notice`).toEqual([]);
        continue;
      }
      for (const tab of tabs) {
        if (tab === "settings-tab-sound") await page.getByTestId("title-settings").click();
        if (tab !== "") await page.getByTestId(tab).click();
        else if (scenario === "menu-title") {
          await write(page, "start-lesson", LEARN);
          await write(page, "daily-line", DAILY_LINE);
        }
        if (scenario === "daily-summary") await write(page, "summary-earned", EARNED);
        for (const [of, id] of Object.entries(UNCOUNTED)) {
          if (scenario !== of) continue;
          await write(page, id, DAILY_UNCOUNTED);
          await expect(page.getByTestId(id)).toBeVisible();
        }
        await showPrompts(page, prompts);
        expect.soft(await textFaults(page), `${tab} at ${where}`).toEqual([]);
      }
      // The title is the next window's first look again.
      if (scenario === "menu-title") await page.keyboard.press("Escape");
    }
  });
}

// The card at its end has the parts of the pause's, with less in them.
test("the lesson fits its writing in every size and window", async ({ page }) => {
  test.setTimeout(180_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("lesson-shop", "1"));
  await waitForReady(page);
  await paintNothing(page);
  await expect(page.getByTestId("shop-skip-lesson")).toBeVisible();
  for (const [width, height] of WINDOWS) {
    await resizeTo(page, { width, height });
    await showPrompts(page, { back: false, pages: false });
    expect.soft(await textFaults(page), `the shop at ${width}x${height}`).toEqual([]);
  }
  // On to the leg with a hazard, which has the most beside the board. A shop takes no click as it opens.
  await advance(page, 600);
  await page.getByTestId("shop-continue").click();
  await advance(page, 600);
  await expect(page.locator(".hud-hazard-about")).toBeVisible();
  await page.getByTestId("pad-prompts").evaluate((bar: HTMLElement) => {
    bar.hidden = true;
  });
  await write(page, "lesson-text", LESSON_LINE);
  for (const [width, height] of WINDOWS) {
    const where = `the leg at ${width}x${height}`;
    await resizeTo(page, { width, height });
    expect.soft(await textFaults(page), where).toEqual([]);
    await expectClear(page, ".hud-lesson", where);
  }
  await expect(page.getByTestId("lesson-text")).toHaveText(LESSON_LINE);
});

test("the arrow keys get to all of a shop that the largest writing makes too long", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await page.addInitScript(() =>
    localStorage.setItem("oche.settings", JSON.stringify({ version: 1, textSize: "largest" })),
  );
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  const sets = page.getByTestId("shop-sets");
  const lastSet = sets.locator("li").last();
  const lastOwned = page.getByTestId("shop-owned").locator("li").last();
  await expect(lastSet).not.toBeInViewport({ ratio: 0.9 });
  await expect(lastOwned).not.toBeInViewport({ ratio: 0.9 });
  // Down the counter to the last of the player's upgrades, all of which comes into view.
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowDown");
  await page.getByTestId("shop-owned").locator("button").last().focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await expect(lastOwned).toBeInViewport({ ratio: 0.9 });
  // The sets take the focus to be scrolled, and let it go at their end.
  await sets.focus();
  await expect(sets).toBeFocused();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowDown");
  await expect(lastSet).toBeInViewport({ ratio: 0.9 });
  await expect(sets).not.toBeFocused();
});

test("the arrow keys get to all of a shop in one column, with its ways on always there", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await page.addInitScript(() =>
    localStorage.setItem("oche.settings", JSON.stringify({ version: 1, textSize: "large" })),
  );
  await page.setViewportSize({ width: 1280, height: 1024 });
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  const lastSet = page.getByTestId("shop-sets").locator("li").last();
  const ways = [page.getByTestId("shop-reroll"), page.getByTestId("shop-continue")];
  const waysShow = async (): Promise<void> => {
    for (const way of ways) await expect(way).toBeInViewport({ ratio: 1 });
  };
  await waysShow();
  await expect(lastSet).not.toBeInViewport({ ratio: 0.9 });
  const inWays = (): Promise<boolean> =>
    page.evaluate(() => document.activeElement?.closest(".hud-shop-foot") != null);
  // Down through the offers and the player's upgrades to the sets, and from there to the buttons.
  let seen = false;
  for (let i = 0; i < 24 && !(await inWays()); i++) {
    await page.keyboard.press("ArrowDown");
    seen ||= await page.getByTestId("shop-sets").evaluate((e) => e === document.activeElement);
  }
  expect(seen, "the sets had the focus").toBe(true);
  await expect(lastSet).toBeInViewport({ ratio: 0.9 });
  expect(await inWays()).toBe(true);
  await waysShow();
});
