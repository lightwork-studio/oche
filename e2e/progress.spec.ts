import type { Page } from "@playwright/test";
import { CAST } from "../src/core/content/cast";
import { GAME_CONTENT } from "../src/core/content/game";
import { quirkDetail } from "../src/core/content/quirks";
import { ACHIEVEMENTS } from "../src/core/meta/achievements";
import { NEW_PROFILE } from "../src/core/meta/profile";
import { decodeProfile, encodeProfile } from "../src/core/meta/profile-save";
import { TEXT_SIZES } from "../src/platform/settings";
import { NOTICES } from "../src/ui/hud-model";
import { RESET_GUARD_MS } from "../src/ui/progress-model";
import {
  advance,
  expect,
  pickStyle,
  readState,
  scenarioUrl,
  settingsPage,
  test,
  waitForReady,
} from "./support";

/**
 * What outlives a run: the record book, the notes of what was just earned, the summary's lines and
 * the reset.
 */

const PROFILE_KEY = "oche.save.profile";
const SIZES = [
  [1280, 720],
  [1024, 768],
  [800, 600],
  [600, 900],
] as const;
/** Windows about as wide as tall, where the board meets the right column and what is under it. */
const SQUARES = [
  [960, 1040],
  [800, 800],
  [768, 1024],
  [720, 800],
  [1280, 1300],
  [900, 800],
  [760, 740],
] as const;

const longest = (texts: readonly string[]): string =>
  texts.reduce((a, b) => (b.length > a.length ? b : a));
const HABITS = [...GAME_CONTENT.ofKind("habit"), ...GAME_CONTENT.ofKind("strength")];
/** The longest texts a note of something earned can hold, and an opponent's longest line. */
const LONGEST = {
  name: longest(ACHIEVEMENTS.map((a) => a.name)),
  how: longest(ACHIEVEMENTS.map((a) => a.how)),
  line: longest([...CAST.values()].flatMap((c) => Object.values(c.banter).flat())),
  notice: longest(Object.values(NOTICES)),
  habit: {
    label: "Habit",
    name: longest(HABITS.map((h) => h.name)),
    about: longest(HABITS.map((h) => h.description)),
    detail: longest(HABITS.map(quirkDetail)),
    status: "Blowing a gale: your aim sways",
  },
};

/** Puts a notice about the save on show. Time is frozen, so the HUD leaves it there. */
async function showNotice(page: Page, words: string): Promise<void> {
  await page.getByTestId("save-notice").evaluate((notice: HTMLElement, words) => {
    const text = notice.querySelector('[data-testid="save-notice-text"]');
    if (text === null) throw new Error("the notice has no text");
    text.textContent = words;
    notice.hidden = false;
  }, words);
}

/** The profile the page has stored. */
async function stored(page: Page) {
  const text = await page.evaluate((key) => localStorage.getItem(key), PROFILE_KEY);
  return text === null ? null : decodeProfile(text);
}

/** What of the parts of `selector` sticks out of the window or is wider than its box. */
async function misfits(page: Page, selector: string): Promise<string[]> {
  return page.evaluate((selector) => {
    const root = document.querySelector(selector);
    if (root === null) throw new Error(`no ${selector} on the page`);
    const found: string[] = [];
    const box = root.getBoundingClientRect();
    if (box.left < 0 || box.top < 0 || box.right > innerWidth || box.bottom > innerHeight) {
      found.push(`${selector} leaves the window`);
    }
    for (const e of root.querySelectorAll<HTMLElement>("*")) {
      // What is hidden has no box.
      if (e.getClientRects().length === 0) continue;
      const { left, right } = e.getBoundingClientRect();
      const name = `${e.className}: ${e.textContent?.slice(0, 30)}`;
      if (left < box.left - 1 || right > box.right + 1) found.push(`sticks out, ${name}`);
      if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1) found.push(`too wide, ${name}`);
    }
    return found;
  }, selector);
}

test.describe("the record book", () => {
  test.describe.configure({ timeout: 120_000 });

  for (const [width, height] of SIZES) {
    test(`fits a ${width}×${height} window, page by page, and each page scrolls to its end`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("record-book", "1"));
      await waitForReady(page);
      const book = page.getByTestId("book-page");
      for (const tab of ["stats", "unlocks", "achievements", "daily"]) {
        await page.getByTestId(`book-tab-${tab}`).click();
        await expect(page.getByTestId(`book-tab-${tab}`)).toHaveAttribute("aria-selected", "true");
        await expect(book).toHaveAttribute("data-page", tab);
        expect(await misfits(page, ".hud-book"), tab).toEqual([]);
        // The wheel scrolls the page and nothing else, and its last line comes into view.
        await book.hover();
        await page.mouse.wheel(0, 5000);
        const last = book.locator("tr, li").last();
        await expect(last).toBeInViewport({ ratio: 0.99 });
        await expect(page.getByTestId("book-back")).toBeInViewport({ ratio: 1 });
      }
    });
  }

  test("opens from the title, turns its pages and closes with the keyboard alone", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("menu-title", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("continue-run")).toBeFocused();
    // Continue, New run, the seed, the lesson, the daily run, the record book.
    for (let i = 0; i < 5; i++) await page.keyboard.press("Tab");
    await expect(page.getByTestId("open-book")).toBeFocused();
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await expect(page.getByTestId("record-book")).toBeVisible();
    await expect(page.getByTestId("title")).toBeHidden();
    await expect(page.getByTestId("book-tab-stats")).toBeFocused();
    expect((await readState(page)).run?.screen).toBe("book");

    const book = page.getByTestId("book-page");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("book-tab-unlocks")).toBeFocused();
    await expect(book).toHaveAttribute("data-page", "unlocks");
    await expect(book.locator("li")).toHaveCount(19);
    await page.keyboard.press("End");
    await expect(book.locator("li").last()).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("Home");
    await expect(book.locator("li").first()).toBeInViewport({ ratio: 0.99 });
    await page.keyboard.press("ArrowLeft");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("book-tab-daily")).toBeFocused();
    await expect(book).toContainText("You haven't played one yet");
    await page.keyboard.press("ArrowLeft");
    await expect(page.getByTestId("book-tab-achievements")).toBeFocused();
    await expect(book.locator("li")).toHaveCount(25);

    // Back on the title, where the focus was, with the run still there.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("record-book")).toBeHidden();
    await expect(page.getByTestId("open-book")).toBeFocused();
    expect((await readState(page)).run).toMatchObject({ screen: "title", canContinue: true });
  });
});

test.describe("what the player earns", () => {
  test.describe.configure({ timeout: 120_000 });

  const places = [
    ...SIZES.map(([width, height]) => ({ width, height, scenario: "leg-earned" })),
    ...[...SIZES, ...SQUARES].map(([width, height]) => ({
      width,
      height,
      scenario: "leg-earned-twist",
    })),
  ];
  for (const { width, height, scenario } of places) {
    test(`shows at the oche clear of the board and the HUD at ${width}×${height}, and takes no mouse (${scenario})`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl(scenario, "1"));
      await waitForReady(page);
      await advance(page, 1500);
      const notes = page.locator(".hud-earned-note");
      await expect(notes).toHaveCount(3);
      const clash = ({ longest, sizes }: { longest: typeof LONGEST; sizes: readonly string[] }) => {
        const hook = window.__oche;
        if (!hook) throw new Error("no test hook on this page");
        // Time is frozen, so the HUD doesn't draw over what is set here before it is measured: the
        // wordiest notes, and the opponent's longest line over their plate.
        for (const note of document.querySelectorAll(".hud-earned-note")) {
          for (const [part, words] of [
            [".hud-goal-name", longest.name],
            [".hud-goal-how", longest.how],
          ] as const) {
            const e = note.querySelector(part);
            if (e !== null) e.textContent = words;
          }
        }
        const banter = document.querySelector<HTMLElement>('[data-testid="banter"]');
        if (banter === null) throw new Error("the HUD has no banter");
        const seen = (e: Element): boolean => getComputedStyle(e).visibility === "visible";
        banter.hidden = false;
        banter.textContent = longest.line;
        // A habit beside the leg takes some of the column too.
        const quirk = document.querySelector<HTMLElement>('[data-testid="quirk"]');
        if (quirk === null) throw new Error("the HUD has no habit");
        quirk.hidden = false;
        for (const [part, words] of Object.entries(longest.habit)) {
          const e = quirk.querySelector<HTMLElement>(`[data-testid="quirk-${part}"]`);
          if (e === null) throw new Error(`the habit has no ${part}`);
          e.hidden = false;
          e.textContent = words;
        }
        // The whole board, numbers and all.
        const board = Array.from({ length: 72 }, (_, i) => {
          const a = (i / 72) * 2 * Math.PI;
          const p = hook.boardToViewport({ x: 225 * Math.cos(a), y: 225 * Math.sin(a) });
          return { x: p.x * innerWidth, y: p.y * innerHeight };
        });
        const parts = [
          "run-bar",
          "twist",
          "quirk",
          "hazards",
          "turn",
          "scoreboard",
          "visit",
          "economy",
          "banter",
        ];
        const found: string[] = [];
        const root = document.querySelector<HTMLElement>("[data-text-size]");
        if (root === null) throw new Error("the page has no text size");
        const set = root.dataset.textSize;
        const everySize = sizes.flatMap((size) =>
          [...document.querySelectorAll(".hud-earned-note")].map((note) => ({ size, note })),
        );
        for (const { size, note } of everySize) {
          root.dataset.textSize = size;
          const b = note.getBoundingClientRect();
          const name = `${size}: ${note.textContent}`;
          if (b.left < 0 || b.right > innerWidth || b.bottom > innerHeight) {
            found.push(`${name} leaves the window`);
          }
          if (board.some((p) => p.x > b.left && p.x < b.right && p.y > b.top && p.y < b.bottom)) {
            found.push(`${name} lies over the board`);
          }
          const under = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
          if (under !== null && note.contains(under)) found.push(`${name} takes the mouse`);
          for (const id of [...parts, "rival", "settings-button", "save-notice"]) {
            const other = document.querySelector(`[data-testid="${id}"]`);
            // The opponent makes way for a notice.
            if (other === null || !seen(other)) continue;
            const o = other.getBoundingClientRect();
            if (b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top) {
              found.push(`${name} lies over ${id}`);
            }
          }
        }
        root.dataset.textSize = set;
        return found;
      };
      const words = { longest: LONGEST, sizes: TEXT_SIZES };
      expect(await page.evaluate(clash, words)).toEqual([]);
      // With a notice about the save up, they are clear of that as well.
      await showNotice(page, LONGEST.notice);
      expect(await page.evaluate(clash, words), "with a notice").toEqual([]);
      // Each comes with its sound.
      expect((await readState(page)).sounds.filter((s) => s.name === "unlock")).toHaveLength(3);
      // And goes again on its own.
      await advance(page, 40_000);
      await expect(notes).toHaveCount(0);
    });
  }

  for (const [width, height] of SIZES) {
    test(`is listed in the run's summary, which still fits, at ${width}×${height}`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("run-summary-earned", "1"));
      await waitForReady(page);
      await expect(page.getByTestId("summary-earned")).toContainText("Unlocked: Prize Cheque");
      await expect(page.getByTestId("summary-earned")).toContainText(
        "Achieved: First Round's on Them",
      );
      expect(await misfits(page, ".hud-screen-card")).toEqual([]);
    });
  }

  test("counts a lost run, unlocks for the next one, and is there after a reload", async ({
    page,
  }) => {
    test.setTimeout(240_000);
    // One lost leg short of an unlock.
    const before = encodeProfile({
      ...NEW_PROFILE,
      counted: { floor: 1, runs: [] },
      totals: { ...NEW_PROFILE.totals, runs: 1, runsLost: 1, legsLost: 1 },
    });
    // Once: a reload must find what the game wrote.
    await page.goto(scenarioUrl("board-default", "1"));
    await page.evaluate(([key, text]) => localStorage.setItem(key, text), [
      PROFILE_KEY,
      before,
    ] as const);
    await page.goto(scenarioUrl("run-start", "progress-e2e"));
    await waitForReady(page);
    const start = (await readState(page)).run;
    expect(start?.number).toBe(2);
    expect(start?.unlocked).not.toContain("second-wind");

    // The player never throws, so every visit runs out and the leg is lost.
    for (let i = 0; i < 120; i++) {
      if ((await readState(page)).game?.phase === "leg-over") break;
      await advance(page, 5000);
    }
    expect((await readState(page)).game?.result?.winner).toBe(1);
    await advance(page, 1000);
    await expect(page.getByTestId("earned-second-wind")).toContainText("Second Wind");
    // As many as there can be stand over the result's backdrop, not dimmed by it, and clear of its
    // card and of a notice about the save, whatever the window.
    const wrong = (longest: typeof LONGEST): string[] => {
      const list = document.querySelector(".hud-earned");
      const card = document.querySelector(".hud-result .hud-card")?.getBoundingClientRect();
      const gear = document
        .querySelector('[data-testid="settings-button"]')
        ?.getBoundingClientRect();
      if (list === null || card === undefined || gear === undefined) {
        throw new Error("the leg has no result");
      }
      const own = list.children.length;
      while (list.children.length < 3) list.append(list.children[0]?.cloneNode(true) ?? "");
      const found: string[] = [];
      for (const note of list.querySelectorAll<HTMLElement>(".hud-earned-note")) {
        const how = note.querySelector(".hud-goal-how");
        if (how !== null) how.textContent = longest.how;
        const b = note.getBoundingClientRect();
        if (b.left < 0 || b.right > innerWidth || b.top < 0 || b.bottom > innerHeight) {
          found.push("leaves the window");
        }
        const notice = document.querySelector('[data-testid="save-notice"]');
        for (const o of [card, gear, notice?.getBoundingClientRect() ?? card]) {
          if (b.left < o.right && b.right > o.left && b.top < o.bottom && b.bottom > o.top) {
            found.push(
              `lies over the ${o === card ? "card" : o === gear ? "settings' button" : "notice"}`,
            );
          }
        }
        // It takes no mouse, so what is on top only shows while it does.
        note.style.pointerEvents = "auto";
        const top = document.elementFromPoint(b.x + b.width / 2, b.y + b.height / 2);
        note.style.pointerEvents = "";
        if (!note.contains(top)) found.push("is under the backdrop");
      }
      for (const extra of [...list.children].slice(own)) extra.remove();
      return found;
    };
    for (const [width, height] of [...SIZES, ...SQUARES]) {
      await page.setViewportSize({ width, height });
      expect(await page.evaluate(wrong, LONGEST), `${width}×${height}`).toEqual([]);
      await showNotice(page, LONGEST.notice);
      const under = await page.evaluate(wrong, LONGEST);
      expect(under, `${width}×${height} with a notice`).toEqual([]);
      await page.getByTestId("save-notice").evaluate((notice: HTMLElement) => {
        notice.hidden = true;
      });
    }
    await page.setViewportSize({ width: 1280, height: 720 });
    // The card ignores a press in its first moment.
    await advance(page, 400);
    await page.getByTestId("result-action").click();
    await advance(page, 400);
    await expect(page.getByTestId("summary-earned")).toContainText("Unlocked: Second Wind");
    await expect(page.getByTestId("earned-second-wind")).toHaveCount(0);
    expect((await stored(page))?.totals).toMatchObject({ runs: 2, runsLost: 2, legsLost: 2 });

    // The game as the player opens it.
    await page.goto("/?seed=progress-e2e-2");
    await waitForReady(page);
    await page.getByTestId("open-book").click();
    await advance(page, 20);
    await page.getByTestId("book-tab-unlocks").click();
    await expect(page.getByTestId("goal-second-wind")).toHaveAttribute("data-done", "true");
    await page.getByTestId("book-back").click();
    await advance(page, 20);
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await advance(page, 400);
    const next = (await readState(page)).run;
    expect(next?.number).toBe(3);
    expect(next?.unlocked).toContain("second-wind");
  });
});

test.describe("resetting the progress", () => {
  test.describe.configure({ timeout: 120_000 });

  test("asks first, keeps everything on a no, and clears it on a yes", async ({ page }) => {
    await page.goto(scenarioUrl("board-default", "1"));
    const rich = encodeProfile({
      ...NEW_PROFILE,
      counted: { floor: 4, runs: [] },
      totals: { ...NEW_PROFILE.totals, runs: 4, runsLost: 4, legsWon: 6, darts: 900 },
      unlocks: [{ id: "gold-watch", run: 1 }],
      achievements: [{ id: "first-leg", run: 1 }],
    });
    await page.evaluate(([key, text]) => localStorage.setItem(key, text), [
      PROFILE_KEY,
      rich,
    ] as const);
    await page.goto("/?seed=reset-e2e");
    await waitForReady(page);
    await page.getByTestId("title-settings").click();
    await settingsPage(page, "game");
    await page.getByTestId("reset-open").click();
    // The focus is on the way out, and Escape takes it too, without closing the settings.
    await expect(page.getByTestId("reset-keep")).toBeFocused();
    // There is no run to say anything about.
    await expect(page.getByTestId("reset-question").locator(".hud-reset-ask")).toHaveText(
      "Clear your stats, unlocks, achievements and daily scores for good?",
    );
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("reset-question")).toBeHidden();
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await expect(page.getByTestId("reset-open")).toBeFocused();
    expect(await stored(page)).toMatchObject({ totals: { darts: 900 } });

    // With the keyboard: open the question, step back to Reset, and press it.
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("reset-keep")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("reset-confirm")).toBeFocused();
    await page.waitForTimeout(RESET_GUARD_MS);
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("reset-said")).toHaveText("Done. Your record book is empty.");
    expect(await stored(page)).toMatchObject({
      totals: NEW_PROFILE.totals,
      unlocks: [],
      achievements: [],
    });
    await page.keyboard.press("Escape");
    await page.getByTestId("open-book").click();
    await advance(page, 20);
    await expect(page.getByTestId("book-tab-unlocks")).toContainText("0 of 19");
  });

  /** Opens the settings with a record book to lose behind them, in the title or while paused. */
  async function settings(page: Page, where: "title" | "pause"): Promise<void> {
    await page.goto(scenarioUrl("record-book", "1"));
    await waitForReady(page);
    await page.getByTestId("book-back").click();
    await advance(page, 20);
    if (where === "pause") {
      await page.getByTestId("new-run").click();
      await advance(page, 400);
      const confirm = page.getByTestId("confirm-new-run");
      if (await confirm.isVisible()) {
        await confirm.click();
        await advance(page, 400);
      }
      await pickStyle(page);
      await advance(page, 400);
      await page.keyboard.press("Escape");
      await advance(page, 20);
      expect((await readState(page)).run?.paused).toBe(true);
    }
    await page.getByTestId(`${where}-settings`).click();
    await settingsPage(page, "game");
    await expect(page.getByTestId("reset-open")).toBeVisible();
  }

  type Box = NonNullable<Awaited<ReturnType<ReturnType<Page["getByTestId"]>["boundingBox"]>>>;
  async function boxOf(page: Page, id: string): Promise<Box> {
    const box = await page.getByTestId(id).boundingBox();
    if (box === null) throw new Error(`${id} isn't on screen`);
    return box;
  }
  /** Checks that "Keep it" is exactly where the button `was`, and that "Reset" is clear of that. */
  async function answersInPlace(page: Page, was: Box): Promise<void> {
    const keep = await boxOf(page, "reset-keep");
    for (const side of ["x", "y", "width", "height"] as const) {
      // A button under the pointer is lifted a little.
      expect(Math.abs(keep[side] - was[side]), side).toBeLessThan(3);
    }
    const yes = await boxOf(page, "reset-confirm");
    expect(yes.y).toBeGreaterThanOrEqual(0);
    expect(yes.y + yes.height).toBeLessThan(was.y);
  }

  /** The time between the clicks of each go, in milliseconds. */
  const GOES = [[100], [300], [480], [100, 100], [300, 300], [480, 480]] as const;
  for (const where of ["title", "pause"] as const) {
    for (const hasTouch of [false, true]) {
      test.describe(() => {
        test.use({ hasTouch });
        test(`isn't answered by a ${hasTouch ? "double or triple tap" : "double or triple click"}, however slow and wherever on the button (${where})`, async ({
          page,
        }) => {
          test.setTimeout(240_000);
          // Small, so a frame drawn meanwhile doesn't stretch the time between the clicks as much.
          await page.setViewportSize({ width: 800, height: 600 });
          await settings(page, where);
          const darts = async () => (await readState(page)).run?.profile?.totals.darts;
          const before = await darts();
          expect(before).toBeGreaterThan(0);
          const box = await boxOf(page, "reset-open");
          for (const part of [0.05, 0.25, 0.5, 0.75, 0.95]) {
            const x = box.x + box.width * part;
            const y = box.y + box.height / 2;
            const press = () =>
              hasTouch ? page.touchscreen.tap(x, y) : page.mouse.click(x, y, { delay: 10 });
            for (const gaps of GOES) {
              await press();
              for (const ms of gaps) {
                await page.waitForTimeout(ms);
                await press();
              }
              // The question is still up, or was answered with "Keep it".
              const now = await page.evaluate(() => ({
                darts: window.__oche?.state().run?.profile?.totals.darts,
                said: document.querySelector('[data-testid="reset-said"]') !== null,
                asked: document.querySelector('[data-testid="reset-question"]') !== null,
              }));
              expect(now, `at ${part}, after ${gaps.join(" and ")} ms`).toMatchObject({
                darts: before,
                said: false,
              });
              if (now.asked) await page.keyboard.press("Escape");
            }
          }
          // "Reset" itself still answers, and the button is where it was after that, too.
          await press(page, hasTouch, "reset-open");
          await answersInPlace(page, box);
          await page.waitForTimeout(RESET_GUARD_MS);
          await press(page, hasTouch, "reset-confirm");
          await expect(page.getByTestId("reset-said")).toContainText("Done.");
          expect(await darts()).toBe(0);
          await press(page, hasTouch, "reset-open");
          await answersInPlace(page, box);
          if (where === "title") return;
          // The run goes on, and the title says that it doesn't count any more.
          await page.keyboard.press("Escape");
          await page.keyboard.press("Escape");
          await page.getByTestId("quit-to-menu").click();
          await advance(page, 20);
          await expect(page.getByTestId("continue-run")).toBeVisible();
          await expect(page.getByTestId("title-uncounted")).toHaveText(
            "This run no longer counts in your record book.",
          );
        });
      });
    }
  }
  async function press(page: Page, touch: boolean, id: string): Promise<void> {
    const button = page.getByTestId(id);
    await (touch ? button.tap() : button.click());
  }

  test("waits again after every click it ignores", async ({ page }) => {
    await settings(page, "title");
    // All in one go in the page, so that no slow frame comes between two clicks.
    const cleared = await page.evaluate((guard) => {
      const find = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      find("reset-open")?.click();
      const yes = find("reset-confirm");
      if (yes === null) throw new Error("the question isn't up");
      const until = performance.now() + 2.5 * guard;
      while (performance.now() < until) {
        yes.click();
        const next = performance.now() + guard / 10;
        while (performance.now() < next);
      }
      return !yes.isConnected;
    }, RESET_GUARD_MS);
    expect(cleared).toBe(false);
    await page.waitForTimeout(RESET_GUARD_MS);
    await page.getByTestId("reset-confirm").click();
    await expect(page.getByTestId("reset-said")).toContainText("Done.");
  });

  for (const [width, height] of SIZES) {
    test(`the settings fit a ${width}×${height} window with the question open`, async ({
      page,
    }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("menu-title", "1"));
      await waitForReady(page);
      await page.getByTestId("title-settings").click();
      await settingsPage(page, "game");
      const was = await boxOf(page, "reset-open");
      await page.getByTestId("reset-open").click();
      await expect(page.getByTestId("reset-question")).toBeVisible();
      await answersInPlace(page, was);
      expect(await misfits(page, '[data-testid="settings-panel"]')).toEqual([]);
    });
  }
});

test("a damaged record book never stops the game, and the player is told", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(scenarioUrl("board-default", "1"));
  await page.evaluate((key) => localStorage.setItem(key, "{ not a profile"), PROFILE_KEY);
  await page.goto("/?seed=damaged-e2e");
  await waitForReady(page);
  await expect(page.getByTestId("save-notice")).toContainText("Your record book couldn't be read");
  await page.getByTestId("save-notice-dismiss").click();
  await advance(page, 20);
  await expect(page.getByTestId("save-notice")).toBeHidden();
  await page.getByTestId("new-run").click();
  await pickStyle(page);
  await advance(page, 400);
  expect((await readState(page)).run).toMatchObject({ screen: null, number: 1 });
  expect((await stored(page))?.totals.runs).toBe(1);
  // The damaged file is kept.
  expect(await page.evaluate((key) => localStorage.getItem(`${key}.corrupt.1`), PROFILE_KEY)).toBe(
    "{ not a profile",
  );
});
