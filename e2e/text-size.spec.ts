import type { Page } from "@playwright/test";
import { CAST } from "../src/core/content/cast";
import { BINDINGS, useBindings } from "../src/platform/bindings";
import type { ControlsView } from "../src/platform/controls";
import { tableOf } from "../src/platform/remap";
import { everyLessonLine } from "../src/testing/lesson-lines";
import { doingOf, hintOf, promptsOf } from "../src/ui/controls-model";
import { NOTICES } from "../src/ui/hud-model";
import { withControls } from "../src/ui/lesson-model";
import { drawNothing } from "./gpu-work";
import {
  advance,
  expect as expectSoon,
  resizeTo,
  scenarioUrl,
  test,
  waitForReady,
} from "./support";
import { textFaults } from "./text-fit";

/** CI's software GPU can hold a new frame up for longer than the default 5 s. */
const expect = expectSoon.configure({ timeout: 30_000 });

/** How far out the board goes, its numbers included. */
const BOARD_MM = 225;

const WINDOWS = [
  [800, 600],
  [1080, 720],
  [1280, 720],
  [1920, 1080],
  [3440, 1440],
  [1280, 1024],
  [900, 900],
  [600, 900],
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
  /** What must not lie over the board, its numbers included. */
  readonly clear?: string;
  /** Whether it is the lesson at the oche, whose strip has the longest lines there are. */
  readonly lesson?: boolean;
}

/** The screens with the most to say. Every other screen has the same parts with less in them. */
const SCREENS: readonly Screen[] = [
  { scenario: "leg-earned-twist", atMs: 1500, shows: [".hud-earned-note", 3] },
  { scenario: "leg-first-hazard", atMs: 600, shows: [".hud-tip", 1], clear: ".hud-tip" },
  {
    scenario: "lesson-hazard",
    atMs: 600,
    shows: [".hud-hazard-about", 1],
    clear: ".hud-lesson",
    lesson: true,
  },
  { scenario: "leg-spare-flight", shows: ['[data-testid="checkout-hint"]', 1] },
  { scenario: "leg-four-darts", atMs: 2900, shows: [".hud-slot:not(:empty)", 3] },
  { scenario: "twist-stay-on", shows: [".hud-hazard-about", 2] },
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
  {
    scenario: "run-shop-full",
    shows: [".hud-offer", 5],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "run-first-shop",
    atMs: 600,
    shows: ['[data-testid="shop-tip"]', 1],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "lesson-shop",
    shows: ['[data-testid="shop-skip-lesson"]', 1],
    prompts: { back: false, pages: false },
  },
  {
    scenario: "lesson-end",
    shows: ['[data-testid="lesson-end-line"]', 1],
    prompts: { back: true, pages: false },
  },
  {
    scenario: "menu-title-new",
    shows: ['[data-testid="start-lesson"]', 1],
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
    scenario: "style-choice",
    shows: [".hud-style", 4],
    prompts: { back: true, pages: false },
  },
  {
    scenario: "record-book",
    shows: ['[data-testid="record-book"]', 1],
    tabs: ["book-tab-stats", "book-tab-unlocks", "book-tab-achievements"],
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
 * are. First the lines under the board, then the lesson's longest.
 */
const [HINTS, LESSON_LINES] = ((): readonly [readonly string[], readonly string[]] => {
  const view = { scheme: "flick", said: null, gripped: false, pad: "playstation" } as const;
  const mouse = { ...view, device: "mouse" } as const;
  const views = [mouse, { ...view, device: "gamepad" } as const];
  const lines = everyLessonLine();
  const strip = (on: ControlsView): string =>
    longest(lines.map((line) => withControls(line, doingOf(on))));
  const hints = views.map((on) => hintOf(on).text);
  const strips = views.map(strip);
  useBindings(tableOf({ throw: { hand: "Mouse1" }, breathe: { hand: "Mouse2" } }));
  hints.push(hintOf(mouse).text);
  strips.push(strip(mouse));
  useBindings(BINDINGS);
  return [hints, strips];
})();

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

for (const { scenario, seed = "1", atMs, shows, tabs = [""], prompts, clear, lesson } of SCREENS) {
  test(`${scenario} fits its writing in every size and window`, async ({ page }) => {
    test.setTimeout(180_000);
    // Only the writing over the picture counts here.
    await drawNothing(page);
    await page.goto(scenarioUrl(scenario, seed));
    await waitForReady(page);
    if (atMs !== undefined) await advance(page, atMs);
    const [selector, count] = shows;
    await expect(page.locator(selector).filter({ visible: true })).toHaveCount(count);
    for (const [width, height] of WINDOWS) {
      const where = `${width}x${height}`;
      await resizeTo(page, { width, height });
      const staysClear = async (): Promise<void> => {
        if (clear === undefined) return;
        expect.soft(await clearOfBoard(page, clear), where).toBeGreaterThan(BOARD_MM);
      };
      if (lesson === true) {
        for (const line of new Set(LESSON_LINES)) {
          await page.getByTestId("lesson-text").evaluate((strip, line) => {
            strip.textContent = line;
          }, line);
          expect.soft(await textFaults(page), `${where}, "${line}"`).toEqual([]);
        }
        await staysClear();
        continue;
      }
      if (prompts === undefined) {
        for (const hint of HINTS) {
          await fillLeg(page, hint, null);
          expect.soft(await textFaults(page), `${where}, "${hint}"`).toEqual([]);
        }
        await staysClear();
        // The last of them is the longest.
        await fillLeg(page, HINTS.at(-1) ?? "", NOTICE);
        expect.soft(await textFaults(page), `${where}, with a notice`).toEqual([]);
        continue;
      }
      for (const tab of tabs) {
        if (tab === "settings-tab-sound") await page.getByTestId("title-settings").click();
        if (tab !== "") await page.getByTestId(tab).click();
        await showPrompts(page, prompts);
        expect.soft(await textFaults(page), `${tab} at ${where}`).toEqual([]);
      }
      // The title is the next window's first look again.
      if (scenario === "menu-title") await page.keyboard.press("Escape");
    }
  });
}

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
