import type { Page } from "@playwright/test";
import { bossRuleStatus } from "../src/core/content/boss-rules";
import { CAST } from "../src/core/content/cast";
import { GAME_CONTENT } from "../src/core/content/game";
import { HAZARD_CONTENT } from "../src/core/content/hazards";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { OLD_BUSINESS, oldBusinessDetail } from "../src/core/content/old-business";
import { quirkStatus } from "../src/core/content/quirks";
import { UPGRADE_CONTENT } from "../src/core/content/upgrades";
import { BINDINGS, useBindings } from "../src/platform/bindings";
import type { ControlsView } from "../src/platform/controls";
import { tableOf } from "../src/platform/remap";
import { TEXT_SIZES } from "../src/platform/settings";
import { everyLessonLine } from "../src/testing/lesson-lines";
import { doingOf, hintOf, promptsOf } from "../src/ui/controls-model";
import { dailyLine, dailyUncounted, keepNumbers } from "../src/ui/daily-model";
import { NOTICES } from "../src/ui/hud-model";
import { withControls } from "../src/ui/lesson-model";
import { drawNothing } from "./gpu-work";
import { advance, expect, resizeTo, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";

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
  [600, 901],
  [600, 1000],
  // Between a ratio of 749/1000 and 3/4.
  [768, 1025],
  [768, 1366],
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
  /** Has the last boss at the oche, whose rule has more to say than any habit. A boss brings no twist. */
  readonly lastBoss?: boolean;
  /** Whether it also has to have room for a notice. */
  readonly withNotice?: boolean;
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
  { scenario: "habit-shuts-up-shop", shows: [".hud-hazard-about", 2], lastBoss: true },
  // The last boss's three rules at once: the most the panel has to say.
  { scenario: "rule-any-other-business-new", shows: ['[data-testid="quirk-status"] > div', 3] },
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
    withNotice: true,
  },
  {
    scenario: "daily-summary",
    shows: [".hud-summary-earned", 1],
    prompts: { back: false, pages: false },
    withNotice: true,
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
    withNotice: true,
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

/** The longest an achievement says of how far it is: the one with the highest goal, just before the end. */
const GOAL = "19,999 of 20,000";

/** An opponent's longest line, over their plate, and the longest notice about the save. */
const BANTER = longest([...CAST.values()].flatMap((c) => Object.values(c.banter).flat()));
const NOTICE = longest(Object.values(NOTICES));

/** The longest the last boss's announcement says of the rules she brings back, by whom the run has met. */
const RULES_BACK = longest(
  PLACEHOLDER_LADDER.legs
    .flatMap(({ waiting }) => (waiting ? [waiting] : []))
    .slice(0, -1)
    .reduce<readonly string[][]>(
      (all, waiting) => all.flatMap((met) => waiting.map((id) => [...met, id])),
      [[]],
    )
    .map((met) => oldBusinessDetail(GAME_CONTENT.get(OLD_BUSINESS), met) ?? ""),
);

/** What her rule can be doing in the leg's first visit. */
const TIDE_NOW = "High water: wide trebles, thin doubles";

/** The two hazards with the most to say. */
const WORDIEST = HAZARD_CONTENT.map(({ name, description }) => ({ name, description }))
  .sort((a, b) => b.description.length - a.description.length)
  .slice(0, 2);

/**
 * Fills a leg's HUD with the longest it can hold. Time is frozen, so the HUD doesn't draw over it. It has
 * the hint in the parts the HUD makes of it.
 */
async function fillLeg(page: Page, hint: string, notice: string | null): Promise<void> {
  await page.evaluate(
    ({ hint, banter, notice, wordiest }) => {
      const get = (id: string): HTMLElement => {
        const e = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        if (e === null) throw new Error(`the HUD has no ${id}`);
        return e;
      };
      get("controls-hint").textContent = hint;
      const line = get("banter");
      line.hidden = false;
      line.textContent = banter;
      // As it stands once it is in: until then nothing of it is to be seen.
      line.style.setProperty("--enter", "1");
      line.style.setProperty("--leave", "0");
      get("save-notice").hidden = notice === null;
      get("save-notice-text").textContent = notice;
      [...document.querySelectorAll(".hud-slot")].forEach((slot, i) => {
        slot.textContent = i % 2 === 0 ? "MISS" : "BULL";
      });
      // Any two hazards can be new in one leg, so what they do is as long as it gets.
      [...document.querySelectorAll(".hud-hazard-about")].forEach((note, i) => {
        const [name, what] = note.children;
        if (name === undefined || what === undefined) throw new Error("a note has another shape");
        name.textContent = wordiest[i]?.name ?? "";
        what.textContent = wordiest[i]?.description ?? "";
      });
    },
    { hint, banter: BANTER, notice, wordiest: WORDIEST },
  );
}

/** Has the last boss at the oche as her leg begins, with the longest there is to say of her rule. */
async function meetLastBoss(page: Page): Promise<void> {
  const { name, description } = GAME_CONTENT.get(OLD_BUSINESS);
  await page.getByTestId("twist").evaluate((e: HTMLElement) => {
    e.hidden = true;
  });
  await page.getByTestId("quirk").evaluate((e: HTMLElement) => {
    e.dataset.rule = "true";
  });
  await write(page, "quirk-name", name);
  await write(page, "quirk-about", description);
  await write(page, "quirk-detail", RULES_BACK);
  await write(page, "quirk-status", TIDE_NOW);
}

/** Puts `text` where the HUD has something shorter, or nothing. */
async function write(page: Page, testId: string, text: string): Promise<void> {
  await page.getByTestId(testId).evaluate((e, text) => {
    (e as HTMLElement).hidden = false;
    e.textContent = text;
  }, text);
}

async function setHidden(page: Page, testId: string, hidden: boolean): Promise<void> {
  await page.getByTestId(testId).evaluate((e: HTMLElement, hidden) => {
    e.hidden = hidden;
  }, hidden);
}

/**
 * Lays the page out as ever but paints none of it, since only where things are counts here. A software GPU
 * takes seconds over the HUD's shadows in every size and window, and the next page to load waits for them.
 */
async function paintNothing(page: Page): Promise<void> {
  await page.addStyleTag({ content: "html { opacity: 0 }" });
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

for (const screen of SCREENS) {
  const { scenario, seed = "1", atMs, shows, tabs = [""], prompts, clear } = screen;
  const { lastBoss = false, withNotice = false } = screen;
  test(`${scenario}${lastBoss ? " with the last boss" : ""} fits its writing in every size and window`, async ({
    page,
  }) => {
    test.setTimeout(180_000);
    // Only the writing over the picture counts here.
    await drawNothing(page);
    await page.goto(scenarioUrl(scenario, seed));
    await waitForReady(page);
    await paintNothing(page);
    if (atMs !== undefined) await advance(page, atMs);
    const [selector, count] = shows;
    await expect(page.locator(selector).filter({ visible: true })).toHaveCount(count);
    if (lastBoss) await meetLastBoss(page);
    for (const [width, height] of WINDOWS) {
      const where = `${width}x${height}`;
      await resizeTo(page, { width, height });
      if (clear !== undefined) {
        await fillLeg(page, longest(HINTS), null);
        expect.soft(await textFaults(page, clear), where).toEqual([]);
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
        if (scenario === "boss-league-final") await write(page, "boss-rule-detail", RULES_BACK);
        if (scenario === "daily-summary") await write(page, "summary-earned", EARNED);
        for (const [of, id] of Object.entries(UNCOUNTED)) {
          if (scenario !== of) continue;
          await write(page, id, DAILY_UNCOUNTED);
          await expect(page.getByTestId(id)).toBeVisible();
        }
        if (tab === "book-tab-achievements") {
          // In every row, since only those in view are looked at.
          const goals = page.locator(".hud-goal-progress");
          await expect(goals).not.toHaveCount(0);
          await goals.evaluateAll((all, text) => {
            for (const e of all) e.textContent = text;
          }, GOAL);
        }
        await showPrompts(page, prompts);
        expect.soft(await textFaults(page), `${tab} at ${where}`).toEqual([]);
        if (tab === "" && withNotice) {
          await write(page, "save-notice-text", NOTICE);
          await setHidden(page, "save-notice", false);
          expect.soft(await textFaults(page), `with a notice at ${where}`).toEqual([]);
          await setHidden(page, "pad-prompts", true);
          expect
            .soft(await textFaults(page), `with a notice and the mouse at ${where}`)
            .toEqual([]);
          await setHidden(page, "save-notice", true);
        }
      }
      // The title is the next window's first look again.
      if (scenario === "menu-title") await page.keyboard.press("Escape");
    }
  });
}

/** What the panel beside the leg says somebody does their own way, and what that is doing now. */
interface Quirk {
  readonly name: string;
  readonly rule: boolean;
  readonly status: readonly string[];
}

/**
 * The most the bosses' rules say while a hazard is still new, which is for the player's first two visits. At the
 * end of the second, Hortense has a quarter shut or the tide, and is fed or has the snow, by whom the run met.
 * What she brings back in the third round starts after that. Under the snow lies a number, and another is close
 * to it, in Odile's own leg too.
 */
const BUSIEST_RULES = ((): readonly Quirk[] => {
  const hers = GAME_CONTENT.get(OLD_BUSINESS);
  const now = { rounds: 2, taken: 0, fed: true };
  const [shut = "", fed = ""] = quirkStatus(hers, now, now, {
    follows: false,
    lostMs: 0,
    headStart: 0,
  });
  const snow = GAME_CONTENT.get("snowed-under");
  const lies = { hits: [[19, 2]], buried: [{ number: 20, dug: [19] }], waits: 0 } as const;
  // Beside other rules the snow says less.
  const snowed = bossRuleStatus(snow, lies, lies, true) ?? [];
  return [
    ...[
      [shut, fed],
      [fed, TIDE_NOW],
      [shut, ...snowed],
      [TIDE_NOW, ...snowed],
    ].map((status) => ({ name: hers.name, rule: true, status })),
    { name: snow.name, rule: true, status: bossRuleStatus(snow, lies, lies) ?? [] },
  ];
})();

/** Has that panel say `quirk`. */
async function sayQuirk(page: Page, quirk: Quirk): Promise<void> {
  await page.getByTestId("quirk").evaluate((panel: HTMLElement, { name, rule, status }) => {
    panel.dataset.rule = String(rule);
    panel.querySelector(".hud-quirk-name")?.replaceChildren(name);
    const doing = panel.querySelector<HTMLElement>(".hud-quirk-status");
    if (doing === null) throw new Error("the panel has no status");
    doing.hidden = status.length === 0;
    doing.replaceChildren(
      ...status.map((line) => {
        const e = document.createElement("div");
        e.textContent = line;
        return e;
      }),
    );
  }, quirk);
}

/** Has the hazards' notes say the tallest texts any hazard has, with the largest writing in this window. */
async function sayTallest(page: Page): Promise<void> {
  await setSize(page, "largest");
  await page.locator(".hud-hazard-about").evaluateAll(
    (notes, hazards) => {
      const write = (note: Element, [name, description]: readonly [string, string]): number => {
        note.querySelector("strong")?.replaceChildren(name);
        note.querySelector("span")?.replaceChildren(description);
        return note.getBoundingClientRect().height;
      };
      // Of those as tall as each other, the one with the most to say takes another line first.
      const tallest = hazards
        .map((says) => ({ says, height: Math.max(...notes.map((note) => write(note, says))) }))
        .sort((a, b) => b.height - a.height || b.says[1].length - a.says[1].length);
      notes.forEach((note, i) => {
        const next = tallest[i];
        if (next !== undefined) write(note, next.says);
      });
    },
    HAZARD_CONTENT.map((h) => [h.name, h.description] as const),
  );
}

test("the longest notes of two hazards have room in a squarer and in a tall window", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("habit-shuts-up-shop", "1"));
  await waitForReady(page);
  await advance(page, 600);
  await paintNothing(page);
  await expect(page.locator(".hud-hazard-about")).toHaveCount(2);
  const habit: Quirk = {
    name: await page.getByTestId("quirk-name").innerText(),
    rule: false,
    status: [await page.getByTestId("quirk-status").innerText()],
  };
  for (const [width, height] of [
    [800, 600],
    [1024, 768],
    [1080, 810],
    [1280, 1024],
    [1080, 900],
    [1000, 900],
    [900, 900],
    [768, 1024],
    [600, 900],
    [600, 901],
    [600, 910],
    [600, 937],
    [600, 1000],
    [600, 1028],
    [600, 1029],
    [768, 1366],
    [1080, 1920],
  ] as const) {
    await resizeTo(page, { width, height });
    await fillLeg(page, longest(HINTS), null);
    await sayTallest(page);
    // The habit is doing something, or it says what to do about it. A boss's rule says up to three things at once.
    for (const quirk of [...BUSIEST_RULES, { ...habit, status: [] }, habit]) {
      await sayQuirk(page, quirk);
      const where = `${width}x${height}, "${[quirk.name, ...quirk.status].join(" / ")}"`;
      expect.soft(await textFaults(page, ".hud-hazard-notes"), where).toEqual([]);
    }
    // Where there is no room for both, the opponent makes way and never the notes.
    expect
      .soft(await page.getByTestId("banter").isVisible(), `a line at ${width}x${height}`)
      .toBe(width / height <= 7 / 12);
    // Over a notice about the save they stand elsewhere, and other texts may be the tallest there.
    await fillLeg(page, longest(HINTS), NOTICE);
    await sayTallest(page);
    expect
      .soft(await textFaults(page, ".hud-hazard-notes"), `${width}x${height}, with a notice`)
      .toEqual([]);
  }
});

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
    expect.soft(await textFaults(page, ".hud-lesson"), where).toEqual([]);
  }
  await expect(page.getByTestId("lesson-text")).toHaveText(LESSON_LINE);
});

/** All six sets fit beside the counter, so the ways to get to the ones that don't need longer rows. */
async function makeSetsTooLong(page: Page): Promise<void> {
  await page.addStyleTag({ content: ".hud-shop .hud-set { min-height: calc(110 * var(--u)); }" });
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
  await makeSetsTooLong(page);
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

/** The windows and sizes in which the shop is one column that scrolls behind its two ways on. */
const ONE_COLUMN = [
  [900, 900, "normal"],
  [1000, 900, "normal"],
  [1280, 1024, "large"],
  [768, 1024, "large"],
  [768, 1024, "largest"],
] as const;

async function setSize(page: Page, size: string): Promise<void> {
  await page.evaluate((size) => {
    const root = document.querySelector<HTMLElement>("[data-text-size]");
    if (root === null) throw new Error("no HUD on the page");
    root.dataset.textSize = size;
  }, size);
}

/** Scrolls the shop's one column to `share` of the way, and says how much of it there is to scroll. */
async function scrollShop(page: Page, share: number): Promise<number> {
  return page.locator(".hud-shop-body").evaluate((e, share) => {
    const most = e.scrollHeight - e.clientHeight;
    e.scrollTop = share * most;
    return most;
  }, share);
}

test("left and right go between a shop's two ways on, wherever its one column is scrolled to", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  const reroll = page.getByTestId("shop-reroll");
  const onward = page.getByTestId("shop-continue");
  for (const [width, height, size] of ONE_COLUMN) {
    await resizeTo(page, { width, height });
    await setSize(page, size);
    for (const share of [0, 0.5, 1]) {
      const where = `${width}x${height}, ${size}, scrolled ${share}`;
      expect(await scrollShop(page, share), where).toBeGreaterThan(20);
      await onward.focus();
      await page.keyboard.press("ArrowLeft");
      await expect.soft(reroll, `left at ${where}`).toBeFocused();
      await reroll.focus();
      await page.keyboard.press("ArrowRight");
      await expect.soft(onward, `right at ${where}`).toBeFocused();
    }
  }
});

test("the shop's one column fits its writing wherever it is scrolled to", async ({ page }) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  await paintNothing(page);
  for (const [width, height, size] of ONE_COLUMN) {
    await resizeTo(page, { width, height });
    await setSize(page, size);
    // In small steps, so that every row comes by what is over the list and under it.
    for (let share = 0.125; share <= 1; share += 0.125) {
      expect(await scrollShop(page, share)).toBeGreaterThan(20);
      const where = `${width}x${height}, ${size}, scrolled ${share}`;
      expect.soft(await textFaults(page), where).toEqual([]);
    }
  }
});

test("a shop at the ratio between its two layouts has only one of them", async ({ page }) => {
  test.setTimeout(60_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  /** How much the counter and the sets hide, each on its own. */
  const hidden = (): Promise<number[]> =>
    page
      .locator(".hud-shop-goods, .hud-shop-sets")
      .evaluateAll((all) => all.map((e) => e.scrollHeight - e.clientHeight));
  for (const width of [1248, 1249]) {
    await resizeTo(page, { width, height: 1000 });
    expect(await hidden(), `${width}x1000`).toEqual([0, 0]);
  }
});

test("the arrow keys get to the end of a counter that ends in free slots", async ({ page }) => {
  test.setTimeout(60_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop", "1"));
  await waitForReady(page);
  await resizeTo(page, { width: 1280, height: 720 });
  await setSize(page, "largest");
  const goods = page.locator(".hud-shop-goods");
  const under = (): Promise<number> =>
    goods.evaluate((e) => e.scrollHeight - e.clientHeight - e.scrollTop);
  expect(await under()).toBeGreaterThan(10);
  await page.getByTestId("shop-buy-1").focus();
  for (let i = 0; i < 12 && (await under()) > 1; i++) await page.keyboard.press("ArrowDown");
  expect(await under(), "what is still hidden").toBeLessThanOrEqual(1);
  const last = page.getByTestId("shop-owned").locator("li").last();
  await expect(last).toHaveText("Free slot");
  await expect(last).toBeFocused();
  // From there the focus goes on as from any other control.
  await page.keyboard.press("ArrowUp");
  await expect(page.locator(".hud-shop button:focus")).toHaveCount(1);
});

test("Enter doesn't leave the shop from what is only read there", async ({ page }) => {
  test.setTimeout(60_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop", "1"));
  await waitForReady(page);
  await resizeTo(page, { width: 1280, height: 720 });
  await setSize(page, "largest");
  await makeSetsTooLong(page);
  const shop = page.getByTestId("shop");
  const free = page.getByTestId("shop-owned").locator("li").last();
  const sets = page.locator(".hud-shop-sets");
  for (const read of [free, sets]) {
    await expect(read).toHaveAttribute("tabindex", "0");
    await read.focus();
    await page.keyboard.press("Enter");
    await advance(page, 200);
    await expect(shop).toBeVisible();
    await expect(read).toBeFocused();
  }
  // With the focus on nothing in the shop, it is the way on.
  await sets.evaluate((e) => e.blur());
  await page.keyboard.press("Enter");
  await advance(page, 200);
  await expect(shop).toBeHidden();
});

/** What every upgrade says it does, at each of its levels. */
const DESCRIPTIONS = UPGRADE_CONTENT.flatMap((d) => [
  d.description,
  ...(d.levels ?? []).map((level) => level.description),
]);

/** What every upgrade is called. */
const NAMES = UPGRADE_CONTENT.map((d) => d.name);

/** The longest description of every upgrade that needs more letters than most, with its name. */
const WORDIEST_UPGRADES = [...UPGRADE_CONTENT]
  .sort((a, b) => b.description.length - a.description.length)
  .slice(0, 7)
  .map(({ name, description }) => ({ name, description }));

test("the shop has room for the wordiest upgrades in every size and window", async ({ page }) => {
  test.setTimeout(180_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  await paintNothing(page);
  // Time is frozen, so the HUD doesn't draw over what is set here.
  await page.evaluate((cards) => {
    const say = (selector: string, from: number): void => {
      [...document.querySelectorAll(`.hud-shop ${selector}`)].forEach((e, i) => {
        const card = cards[from + i];
        if (card === undefined) throw new Error(`no card for ${selector} ${i}`);
        const name = e.querySelector(".hud-offer-name, .hud-owned-name");
        const text = e.querySelector(".hud-offer-text, .hud-owned-text");
        if (name === null || text === null) throw new Error(`${selector} ${i} says nothing`);
        name.textContent = card.name;
        text.textContent = card.description;
      });
    };
    say(".hud-shop-offers .hud-offer", 0);
    say(".hud-owned", 3);
  }, WORDIEST_UPGRADES);
  for (const [width, height] of WINDOWS) {
    await resizeTo(page, { width, height });
    expect.soft(await textFaults(page), `${width}x${height}`).toEqual([]);
  }
});

test("the dart case cuts off no upgrade's last words, in any size and window", async ({ page }) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  await paintNothing(page);
  for (const [width, height] of WINDOWS) {
    await resizeTo(page, { width, height });
    for (const size of TEXT_SIZES) {
      await setSize(page, size);
      const cut = await page
        .locator(".hud-owned-text")
        .first()
        .evaluate((line: HTMLElement, texts) => {
          // Another system draws the same font a little wider.
          line.style.width = `${line.clientWidth * 0.95}px`;
          const said = line.textContent;
          const cut = texts.filter((text) => {
            line.textContent = text;
            return line.scrollHeight > line.clientHeight + 1;
          });
          line.textContent = said;
          line.style.width = "";
          return cut;
        }, DESCRIPTIONS);
      expect.soft(cut, `${width}x${height}, ${size}`).toEqual([]);
    }
  }
});

test("no upgrade's name or level runs under its Pawn button, in any size and window", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  await paintNothing(page);
  for (const [width, height] of WINDOWS) {
    await resizeTo(page, { width, height });
    for (const size of TEXT_SIZES) {
      await setSize(page, size);
      const under = await page
        .locator(".hud-owned:has(.hud-owned-raise)")
        .first()
        .evaluate((row: HTMLElement, names) => {
          const name = row.querySelector<HTMLElement>(".hud-owned-name");
          const sell = row.querySelector(".hud-owned-sell");
          const text = row.querySelector(".hud-owned-text");
          const level = row.querySelector(".hud-owned-level");
          const gold = sell?.querySelector(".hud-price > :last-child") ?? null;
          if (name === null || sell === null || text === null || level === null || gold === null)
            throw new Error("no upgrade with levels is held");
          const said = name.textContent;
          // The most that one pays back has three digits.
          const pays = gold.textContent;
          gold.textContent = "270";
          // Another system draws the same font a little wider.
          name.style.letterSpacing = "0.02em";
          const under = names.flatMap((n) => {
            name.textContent = n;
            const range = document.createRange();
            range.selectNodeContents(name);
            const box = range.getBoundingClientRect();
            const right = Math.max(box.right, level.getBoundingClientRect().right);
            const over = Math.round(right - sell.getBoundingClientRect().left);
            const down = Math.round(box.bottom - text.getBoundingClientRect().top);
            // The line's box is a little higher than its letters.
            return over > 0 || down > 4 ? [`${n}: ${over} across, ${down} down`] : [];
          });
          name.textContent = said;
          gold.textContent = pays;
          name.style.letterSpacing = "";
          return under;
        }, NAMES);
      expect.soft(under, `${width}x${height}, ${size}`).toEqual([]);
    }
  }
});

test("the shop shows all six sets, or says that they are below", async ({ page }) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  await paintNothing(page);
  const sets = page.getByTestId("shop-sets").locator(":scope > li");
  await expect(sets).toHaveCount(6);
  const label = page.getByTestId("shop-sets-label");
  for (const [width, height] of WINDOWS) {
    await resizeTo(page, { width, height });
    for (const size of TEXT_SIZES) {
      await setSize(page, size);
      const where = `${width}x${height}, ${size}`;
      const oneColumn = await label.evaluate((e) => getComputedStyle(e).position === "sticky");
      if (oneColumn) {
        const more = (): Promise<string> =>
          label.evaluate((e) => getComputedStyle(e, "::after").content);
        const most = await scrollShop(page, 0);
        // It may stand a part of a pixel under the edge.
        await expect(label, where).toBeInViewport({ ratio: 0.95 });
        // The arrow is there as long as there is more, and only then.
        await expect.poll(more, { message: where }).toBe(most > 4 ? '" ▾"' : "none");
        await scrollShop(page, 1);
        await expect.poll(more, { message: where }).toBe("none");
      }
      // In the page's fonts, and with room for a system that draws them a little wider.
      for (const spacing of ["", "0.025em"]) {
        await page.getByTestId("shop-sets").evaluate((e, spacing) => {
          for (const at of e.querySelectorAll<HTMLElement>("*")) at.style.letterSpacing = spacing;
        }, spacing);
        if (oneColumn) await scrollShop(page, 1);
        for (const set of await sets.all()) {
          await expect.soft(set, `${where}, ${spacing}`).toBeInViewport({ ratio: 0.99 });
        }
      }
    }
  }
});

test("sets that are longer than their place fade out at its edge until the last is reached", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await drawNothing(page);
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  await resizeTo(page, { width: 800, height: 600 });
  await setSize(page, "largest");
  await makeSetsTooLong(page);
  const sets = page.getByTestId("shop-sets");
  const fades = (): Promise<boolean> =>
    sets.evaluate((e) => getComputedStyle(e).maskImage !== "none");
  await expect.poll(fades).toBe(true);
  await sets.evaluate((e) => {
    e.scrollTop = e.scrollHeight;
  });
  await expect.poll(fades).toBe(false);
});
