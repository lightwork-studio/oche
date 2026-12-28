import type { Page } from "@playwright/test";
import type { DisplayState } from "../src/platform/desktop";
import { SETTINGS_VERSION } from "../src/platform/settings";
import { dailyLine, keepNumbers } from "../src/ui/daily-model";
import { lookAt, openCareer, pressOn } from "./career-script";
import { focused, PAD, plugIn, tap } from "./gamepad";
import { drawNothing } from "./gpu-work";
import {
  advance,
  drawFrame,
  expect,
  pickStyle,
  readState,
  scenarioUrl,
  test,
  waitForReady,
} from "./support";
import { longestNotice, showNotice, textFaults } from "./text-fit";
import { SQUARE_WINDOWS, WINDOWS } from "./windows";

/** A career's matches at the board, on the real tour (`src/scenarios/career/board.ts`). */

async function open(page: Page, scenario: string, seed = "career"): Promise<void> {
  await page.goto(scenarioUrl(scenario, seed));
  await waitForReady(page);
  await drawFrame(page);
}

/** Has the page show what a click or a key on it has done. Time stands still, so it draws only for a step. */
async function settle(page: Page): Promise<void> {
  await advance(page, 20);
  await drawFrame(page);
}

type Until = "bull-over" | "card" | "dart";

/**
 * Throws for the player, as they would with a steady hand: at the way out, at the bull for the start, and
 * at the treble twenty otherwise. It stops once the throw at the bull is over, at a card, or after a dart.
 * What stands on the page changes with the frames, so it draws one wherever it has to look at it.
 */
async function play(page: Page, until: Until): Promise<void> {
  await drawFrame(page);
  await page.evaluate(async (stop) => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    const frame = () => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)));
    const shown = (id: string): boolean => {
      const element = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
      return element !== null && !element.hidden;
    };
    // The visit is only written down once the match is on.
    let bull = !shown("visit");
    for (let i = 0; i < 1500; i++) {
      const { game } = hook.state();
      if (game === null) return;
      if (bull) {
        await frame();
        bull = !shown("visit");
      }
      if (stop === "bull-over" && !bull) return;
      if (stop === "card" && game.phase === "leg-over") {
        await frame();
        if (shown("career-board-card")) return;
      }
      if (game.phase !== "aiming" || game.turn !== 0) {
        hook.advance(250);
        continue;
      }
      const at = bull ? { x: 0, y: 0 } : (game.checkout?.[0]?.aim ?? { x: 0, y: 103 });
      const p = hook.boardToViewport(at);
      hook.input({ type: "pointer-move", ...p });
      hook.input({ type: "key-down", code: "Space", key: " " });
      hook.advance(700);
      hook.input({ type: "pointer-down", ...p, button: 0 });
      hook.input({ type: "pointer-up", ...p, button: 0 });
      hook.input({ type: "key-up", code: "Space", key: " " });
      hook.advance(400);
      if (stop === "dart" && !bull) return;
    }
    throw new Error("the match never gets there");
  }, until);
  await drawFrame(page);
}

/** The tournament, on the page before the player's match, which the office leads to. */
async function openMatch(page: Page, seed?: string): Promise<void> {
  await open(page, "career-tournament", seed);
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await lookAt(page, "career-match");
}

const left = (page: Page) => page.getByTestId("score-you-left");

test("a short match, from the throw at the bull to the result and on in the tournament", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await open(page, "career-short");
  // Read out by a screen reader, like the caller.
  await expect(page.getByRole("status").and(page.getByTestId("career-board-line"))).toHaveText(
    "One dart at the bull. The nearer one starts.",
  );
  await expect(page.getByTestId("callout")).toHaveAttribute("role", "status");
  await expect(page.getByTestId("visit")).toBeHidden();
  await play(page, "bull-over");
  await expect(page.getByTestId("scoreboard")).toContainText("Best of 3 legs");
  await play(page, "card");
  const card = page.getByTestId("career-board-card");
  await expect(card).toHaveAttribute("data-kind", "match");
  const score = await page.getByTestId("career-board-final").textContent();
  expect(score).toMatch(/^(2–[01]|[01]–2)$/);
  await expect(page.getByTestId("career-board-on")).toBeFocused();
  await advance(page, 500);
  await pressOn(page.getByTestId("career-board-on"));
  await settle(page);
  await expect(page.getByTestId("career-match-result")).toBeVisible();
  await expect(page.getByTestId("career-final-score")).toHaveText(score ?? "");
  // From there the week goes on.
  await lookAt(page, "career-match-result");
  await pressOn(page.getByRole("button", { name: "Go on" }));
  await expect(page.getByTestId("career-office")).toBeVisible();
});

test("a match that is left goes on where it was, also after a reload", async ({ page }) => {
  test.setTimeout(180_000);
  await openMatch(page);
  const ways = page.getByTestId("career-match");
  await expect(ways).toContainText("Every leg, from the first dart.");
  await pressOn(page.getByTestId("career-take-play"));
  await settle(page);
  await play(page, "bull-over");
  await play(page, "dart");
  await advance(page, 600);
  await drawFrame(page);
  const stood = await left(page).textContent();
  expect(Number(stood)).toBeLessThan(501);

  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("pause-menu")).toBeVisible();
  await pressOn(page.getByTestId("career-board-leave"));
  await settle(page);
  const back = page.getByTestId("career-take-play");
  await expect(back).toHaveText("Back to the board");
  await expect(ways).toContainText("It goes on from where you left it.");
  await expect(ways).not.toContainText("from the first dart");
  await expect(page.getByTestId("career-take-join")).toBeDisabled();
  await expect(ways).toContainText("Too late for that. The match has begun.");
  await expect(page.getByTestId("career-take-simulate")).toBeDisabled();
  await expect(ways).toContainText("The menu at the board can simulate the rest.");

  await page.reload();
  await waitForReady(page);
  await drawFrame(page);
  await expect(back).toHaveText("Back to the board");
  await pressOn(back);
  await settle(page);
  await expect(left(page)).toHaveText(stood ?? "");
  await expect(page.getByTestId("visit")).toBeVisible();

  // Closing the page in the middle of it keeps it too.
  await play(page, "dart");
  await advance(page, 600);
  await drawFrame(page);
  const later = await left(page).textContent();
  await page.reload();
  await waitForReady(page);
  await drawFrame(page);
  await pressOn(back);
  await settle(page);
  await expect(left(page)).toHaveText(later ?? "");
});

test("a match can be joined at the first leg that can win it, given up, and simulated", async ({
  page,
}) => {
  test.setTimeout(180_000);
  await openMatch(page, "join-3");
  await expect(page.getByTestId("career-match")).toContainText(
    "From the first leg that can win the match, for you or for them.",
  );
  await pressOn(page.getByTestId("career-take-join"));
  await settle(page);
  // Two legs to one, and no throw at the bull any more.
  await expect(page.getByTestId("score-you-legs")).toHaveText("2");
  await expect(page.getByTestId("score-them-legs")).toHaveText("1");
  await expect(page.getByTestId("visit")).toBeVisible();
  await advance(page, 50);
  await drawFrame(page);
  await expect(page.getByTestId("career-board-line")).toHaveText(
    "The first 3 legs were simulated. This leg wins you the match",
  );

  await page.keyboard.press("Escape");
  await settle(page);
  await pressOn(page.getByTestId("career-board-give-up"));
  await pressOn(page.getByTestId("career-board-no"));
  await expect(page.getByTestId("career-board-question")).toBeHidden();
  await expect(page.getByTestId("career-board-give-up")).toBeFocused();
  await page.keyboard.press("Enter");
  await pressOn(page.getByTestId("career-board-yes"));
  await settle(page);
  await expect(page.getByTestId("career-final-score")).toHaveText("2–3");

  // Another career, and nothing kept of the first.
  await page.evaluate(() => localStorage.clear());
  await openMatch(page, "join-2");
  await pressOn(page.getByTestId("career-take-simulate"));
  await settle(page);
  await expect(page.getByTestId("career-match-result")).toBeVisible();
});

test("the opponent's visit goes at the player's pace, and a click skips it", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, "career-board");
  const turn = async (): Promise<number | null> => (await readState(page)).game?.turn ?? null;
  const theirs = async (): Promise<void> => {
    for (let i = 0; (await turn()) !== 1; i++) {
      expect(i).toBeLessThan(12);
      await play(page, "dart");
      await advance(page, 1700);
    }
  };
  await theirs();
  await advance(page, 200);
  await drawFrame(page);
  await expect(page.getByTestId("help")).toHaveText("Click to skip");
  await page.mouse.click(640, 200);
  await advance(page, 50);
  expect((await readState(page)).game?.phase).toBe("visit-over");
  expect((await readState(page)).game?.turn).toBe(1);

  await page.keyboard.press("Escape");
  await settle(page);
  await page.getByTestId("opponent-pace").selectOption("instant");
  await pressOn(page.getByTestId("resume"));
  await advance(page, 2200);
  expect(await turn()).toBe(0);
  await theirs();
  await advance(page, 50);
  expect((await readState(page)).game?.phase).toBe("visit-over");
});

test("a set ends with a break that Enter ends", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, "career-sets");
  await page.keyboard.down("Space");
  await play(page, "card");
  await expect(page.getByTestId("career-board-card")).toHaveAttribute("data-kind", "set");
  await expect(page.getByTestId("career-board-on")).toHaveText("Back to the board");
  await expect(page.getByTestId("career-board-on")).toBeFocused();
  await advance(page, 6000);
  await drawFrame(page);
  // Held since before the card, for a calm breath, the key repeats. Let go, it presses no button.
  await page.keyboard.down("Space");
  await page.keyboard.up("Space");
  await settle(page);
  await expect(page.getByTestId("career-board-card")).toBeVisible();
  await page.keyboard.press("Enter");
  await advance(page, 50);
  await drawFrame(page);
  await expect(page.getByTestId("career-board-card")).toBeHidden();
});

test("the heart shows at the edge and is heard, but not with reduced motion", async ({ page }) => {
  test.setTimeout(180_000);
  await open(page, "career-decider");
  const beats = async (): Promise<number> =>
    (await readState(page)).sounds.filter((s) => s.name === "heartbeat").length;
  await advance(page, 4000);
  await drawFrame(page);
  await expect(page.getByTestId("heartbeat")).toBeVisible();
  expect(await beats()).toBeGreaterThan(0);

  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "career-decider");
  await advance(page, 4000);
  await drawFrame(page);
  await expect(page.getByTestId("heartbeat")).toBeHidden();
  expect(await beats()).toBe(0);
});

test("the gamepad pauses, moves through the menu and goes back to the board", async ({ page }) => {
  test.setTimeout(120_000);
  await plugIn(page);
  await open(page, "career-board");
  await tap(page, PAD.menu);
  await settle(page);
  await expect(page.getByTestId("pause-menu")).toBeVisible();
  await expect(page.getByTestId("pad-prompts")).toBeVisible();
  expect(await focused(page)).toBe("resume");
  await tap(page, PAD.a);
  await settle(page);
  await expect(page.getByTestId("pause-menu")).toBeHidden();
});

test("the gamepad leaves the match and comes back, and no press counts twice", async ({ page }) => {
  test.setTimeout(180_000);
  await plugIn(page);
  await openMatch(page);
  const press = async (button: number): Promise<void> => {
    await tap(page, button);
    await settle(page);
  };
  /** Moves down through the menu to one of its buttons and presses it. */
  const choose = async (id: string): Promise<void> => {
    for (let i = 0; (await focused(page)) !== id; i++) {
      expect(i, `the way to ${id}`).toBeLessThan(8);
      await press(PAD.down);
    }
    await press(PAD.a);
  };
  const menu = page.getByTestId("pause-menu");
  await press(PAD.a);
  await expect(page.getByTestId("scoreboard")).toBeVisible();
  // Every button of the menu once: up it comes, and away again both ways.
  await press(PAD.menu);
  await press(PAD.a);
  await press(PAD.menu);
  await expect(menu).toBeVisible();
  await press(PAD.b);
  await expect(menu).toBeHidden();
  await press(PAD.menu);
  await choose("career-board-leave");
  await expect(page.getByTestId("career-match")).toBeVisible();
  await expect(page.getByTestId("career-take-play")).toHaveText("Back to the board");
  expect(await focused(page)).toBe("career-take-play");
  await lookAt(page, "career-match");
  await press(PAD.a);
  await expect(page.getByTestId("scoreboard")).toBeVisible();
  await expect(menu).toBeHidden();

  await press(PAD.menu);
  await choose("career-board-simulate");
  await expect(page.getByTestId("career-board-question")).toBeVisible();
  await choose("career-board-yes");
  await settle(page);
  await expect(page.getByTestId("career-match-result")).toBeVisible();
});

test("the second of two quick presses doesn't take a result away unread", async ({ page }) => {
  test.setTimeout(120_000);
  await plugIn(page);
  await openMatch(page, "g1");
  const result = page.getByTestId("career-match-result");
  const press = async (button: number): Promise<void> => {
    await tap(page, button);
    await settle(page);
  };
  await press(PAD.a);
  await press(PAD.menu);
  await pressOn(page.getByTestId("career-board-give-up"));
  await page.getByTestId("career-board-yes").focus();
  await press(PAD.a);
  await expect(result).toBeVisible();
  expect(await focused(page)).toBe("career-result-on");
  await advance(page, 60);
  for (const button of [PAD.a, PAD.b]) {
    await press(button);
    await expect(result).toBeVisible();
  }
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await page.getByTestId("career-result-on").click();
  await expect(result).toBeVisible();
  // A moment later a press is meant for it.
  await advance(page, 300);
  await press(PAD.a);
  await expect(result).toBeHidden();
  await expect(page.getByTestId("career-office")).toBeVisible();
});

test("the match's menu says that the opponent's pace isn't kept, where no setting is", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  const note = page.getByTestId("opponent-pace-not-kept");
  const pause = async (): Promise<void> => {
    await open(page, "career-board");
    await page.keyboard.press("Escape");
    await settle(page);
    await expect(page.getByTestId("pause-menu")).toBeVisible();
  };
  await pause();
  await page.getByTestId("opponent-pace").selectOption("quick");
  await expect(note).toBeHidden();

  const newer = JSON.stringify({ version: SETTINGS_VERSION + 1 });
  await page.evaluate((text) => localStorage.setItem("oche.settings", text), newer);
  await pause();
  await page.getByTestId("opponent-pace").selectOption("instant");
  await expect(note).toBeVisible();
  await expect(note).toContainText("from a newer version");
  expect(await page.evaluate(() => localStorage.getItem("oche.settings"))).toBe(newer);
  const faults: string[] = [];
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    await drawFrame(page);
    faults.push(...(await textFaults(page)).map((fault) => `${width}x${height}, ${fault}`));
  }
  expect(faults).toEqual([]);
});

test("a match that can't be saved says so, and isn't dropped on the way to the title", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const files = (now: "full" | "other" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  await open(page, "career-trouble");
  await openCareer(page);
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "career-office");
  // Through the week to its league night, and then to the match.
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await pressOn(page.getByTestId("career-take-play"));
  await settle(page);
  await play(page, "dart");
  const slot = page.locator(".career-board-slot").first();
  await expect(slot).not.toHaveText("·");
  const thrown = (await slot.textContent()) ?? "";
  await files("full");
  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("career-board-problem")).toContainText("couldn't be saved");
  await pressOn(page.getByTestId("career-board-leave"));
  await settle(page);
  await expect(page.getByTestId("career-note")).toContainText("couldn't be saved");
  // Back at the board it still isn't, though nothing has happened there since.
  await lookAt(page, "career-match");
  await pressOn(page.getByTestId("career-take-play"));
  await settle(page);
  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("career-board-problem")).toContainText("couldn't be saved");
  await pressOn(page.getByTestId("career-board-leave"));
  await settle(page);
  await pressOn(page.getByTestId("career-leave"));
  await expect(page.getByTestId("career-question")).toBeVisible();
  await files("");
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-again"));
  await settle(page);
  await expect(page.getByTestId("title")).toBeVisible();
  // It goes on after that dart.
  await openCareer(page);
  await pressOn(page.getByTestId("career-take-play"));
  await settle(page);
  await expect(slot).toHaveText(thrown);

  // Another window ends the match while this one can't save it. The player says which one goes on.
  await files("full");
  await play(page, "dart");
  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("career-board-problem")).toContainText("couldn't be saved");
  await files("other");
  await pressOn(page.getByTestId("career-board-leave"));
  await settle(page);
  await expect(page.getByTestId("career-question")).toContainText("Which one goes on?");
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-replace"));
  await lookAt(page, "career-office");
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await expect(page.getByTestId("career-take-play")).toHaveText("Back to the board");
});

test("nobody throws on in a match left in the middle of a leg that has ended in another window", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const files = (now: "other" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  const back = page.getByTestId("career-take-play");
  await open(page, "career-trouble");
  await openCareer(page);
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "career-office");
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await pressOn(back);
  await settle(page);
  await play(page, "dart");
  await page.keyboard.press("Escape");
  await settle(page);
  await pressOn(page.getByTestId("career-board-leave"));
  await settle(page);
  await expect(back).toHaveText("Back to the board");
  await lookAt(page, "career-match");
  await files("other");
  await pressOn(back);
  await settle(page);
  await expect(page.getByTestId("career-note")).toContainText("another window");
  await expect(page.getByTestId("career-office")).toBeVisible();
  await expect(page.getByTestId("scoreboard")).toHaveCount(0);
});

test("a second press for the board doesn't go on with the other window's career behind it", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const files = (now: "other" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  await open(page, "career-trouble");
  await openCareer(page);
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "career-office");
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await pressOn(page.getByTestId("career-go-on"));
  await settle(page);
  await pressOn(page.getByTestId("career-take-play"));
  await settle(page);
  await page.keyboard.press("Escape");
  await settle(page);
  await page.getByTestId("resume").focus();
  await files("other");
  await page.keyboard.press("Enter");
  await settle(page);
  const office = page.getByTestId("career-office");
  await expect(office).toBeVisible();
  const theirs = await office.textContent();
  // The frame that made the office took its time as well. That isn't time to see it in.
  await advance(page, 100);
  await advance(page, 250);
  await page.keyboard.press("Enter");
  await settle(page);
  await expect(page.getByTestId("career-note")).toContainText("another window");
  await expect(office).toHaveText(theirs ?? "");
  await lookAt(page, "career-office");
  await page.keyboard.press("Enter");
  await settle(page);
  await expect(page.getByTestId("career-note")).toBeHidden();
});

test("the career behind the game's title leaves the run, its save and its seeds alone", async ({
  page,
}) => {
  test.setTimeout(240_000);
  /** The game itself, without a scenario, on the seed the address says. */
  await drawNothing(page);
  await page.goto("/?seed=typed");
  await waitForReady(page);
  const seedOfRun = async () => (await readState(page)).run?.seed;
  await pressOn(page.getByTestId("new-run"));
  await pickStyle(page);
  await advance(page, 600);
  expect(await seedOfRun()).toBe("typed");
  await page.keyboard.press("Escape");
  await settle(page);
  await pressOn(page.getByTestId("quit-to-menu"));
  await advance(page, 400);

  const filesOfRun = () =>
    page.evaluate(() =>
      Object.entries(localStorage)
        .filter(([key]) => /^oche\.save\.(?!career)/.test(key))
        .sort(),
    );
  const before = await filesOfRun();
  expect(before.map(([key]) => key)).toContain("oche.save.run");
  // Two tiles side by side, equally large, that the arrow keys go between.
  const [daily, career] = [page.getByTestId("daily-run"), page.getByTestId("open-career")];
  await expect(page.getByTestId("open-career-line")).toHaveText("Start a new one");
  const [one, other] = [await daily.boundingBox(), await career.boundingBox()];
  expect(other?.y).toBe(one?.y);
  expect(other?.height).toBe(one?.height);
  expect(other?.width).toBeCloseTo(one?.width ?? 0, 0);
  await daily.focus();
  await page.keyboard.press("ArrowRight");
  await expect(career).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByTestId("start-lesson")).toBeFocused();
  await pressOn(career);
  await settle(page);
  await lookAt(page, "career-create");
  await pressOn(page.getByTestId("career-start"));
  await expect(page.getByTestId("career-office")).toBeVisible();
  // Whatever the title kept writing with would write as the page goes or is hidden. It is gone.
  const kept = await page.evaluate(() => {
    const key = "oche.save.run";
    const own = localStorage.getItem(key) ?? "";
    localStorage.setItem(key, "somebody else's");
    window.dispatchEvent(new Event("blur"));
    document.dispatchEvent(new Event("visibilitychange", { bubbles: true }));
    window.dispatchEvent(new Event("pagehide"));
    const now = localStorage.getItem(key);
    localStorage.setItem(key, own);
    return now;
  });
  expect(kept).toBe("somebody else's");
  await pressOn(page.getByTestId("career-leave"));
  await settle(page);
  expect(await filesOfRun()).toEqual(before);
  await expect(page.getByTestId("open-career-line")).toHaveText("Season 1, week 1");

  // The title is as full as it gets now.
  const day = "2026-09-30";
  const best = { won: false, legs: 12, points: 123456, eased: true };
  const longest = keepNumbers(dailyLine(day, { day, leg: 11, legs: 13 }, best));
  const faultsOfTitle = async () => {
    const faults: string[] = [];
    await page.getByTestId("daily-line").evaluate((line, text) => {
      line.textContent = text;
    }, longest);
    // Whatever is wrong with the save may stand beside it.
    for (const notice of [null, longestNotice()]) {
      await showNotice(page, notice);
      for (const [width, height] of [...WINDOWS, ...SQUARE_WINDOWS]) {
        await page.setViewportSize({ width, height });
        await drawFrame(page);
        const where = `${width}x${height}${notice === null ? "" : " with a notice"}`;
        faults.push(...(await textFaults(page)).map((fault) => `${where}, ${fault}`));
      }
    }
    await showNotice(page, null);
    return faults;
  };
  await expect(page.getByTestId("start-lesson")).toBeVisible();
  expect(await faultsOfTitle()).toEqual([]);

  await pressOn(page.getByTestId("continue-run"));
  await advance(page, 600);
  expect(await seedOfRun()).toBe("typed");
  await page.keyboard.press("Escape");
  await settle(page);
  await pressOn(page.getByTestId("quit-to-menu"));
  await advance(page, 400);
  await pressOn(page.getByTestId("new-run"));
  await advance(page, 400);
  await pressOn(page.getByTestId("confirm-new-run"));
  await pickStyle(page);
  await advance(page, 600);
  expect(await seedOfRun()).toBe("typed-1");
  // The title is made anew after the career, and still doesn't deal the first seed again.
  await page.keyboard.press("Escape");
  await settle(page);
  await pressOn(page.getByTestId("quit-to-menu"));
  await advance(page, 400);
  await openCareer(page);
  await pressOn(page.getByTestId("career-leave"));
  await settle(page);
  await advance(page, 400);
  await pressOn(page.getByTestId("new-run"));
  await advance(page, 400);
  await pressOn(page.getByTestId("confirm-new-run"));
  await pickStyle(page);
  await advance(page, 600);
  expect(await seedOfRun()).toBe("typed-2");

  // The desktop game's title has a way out of the game as well.
  await page.addInitScript(() => {
    const size = { width: 1280, height: 720 };
    const state: DisplayState = {
      ...{ mode: "windowed", resolution: size, resolutions: [size] },
      ...{ vsync: true, vsyncNow: true, kept: true },
    };
    const key = (area: string, name: string): string =>
      area === "saves" ? `oche.save.${name}` : `oche.${name}`;
    Object.assign(window, {
      ocheDesktop: {
        storage: {
          read: (area: string, name: string) => localStorage.getItem(key(area, name)),
          write: (area: string, name: string, text: string) =>
            localStorage.setItem(key(area, name), text),
        },
        display: { get: () => state, set: () => state, onChange: () => () => {} },
        quit: () => {},
      },
    });
  });
  await page.reload();
  await waitForReady(page);
  for (const id of ["continue-run", "start-lesson", "open-career", "quit-game"]) {
    await expect(page.getByTestId(id)).toBeVisible();
  }
  expect(await faultsOfTitle()).toEqual([]);
});

/** Whether the line under the board leaves the scoreboard and the visit free, in every size and window. */
async function lineIsClear(page: Page): Promise<void> {
  for (const size of ["normal", "large", "largest"]) {
    await page.evaluate((now) => {
      const root = document.querySelector(".hud")?.parentElement;
      if (root) root.dataset.textSize = now;
    }, size);
    for (const [width, height] of [...WINDOWS, ...SQUARE_WINDOWS, [720, 1280]] as const) {
      await page.setViewportSize({ width, height });
      await drawFrame(page);
      const line = await page.getByTestId("career-board-line").boundingBox();
      const score = await page.getByTestId("scoreboard").boundingBox();
      if (line === null || score === null) throw new Error("one of them isn't there");
      // There is no visit yet at the throw for the start.
      const visit = await page.getByTestId("visit").boundingBox();
      for (const box of visit === null ? [score] : [score, visit]) {
        const beside = line.x >= box.x + box.width;
        expect(beside || line.y + line.height <= box.y, `${size}, ${width}x${height}`).toBe(true);
      }
    }
  }
}

test("the line at the throw for the start leaves the scoreboard free in every size", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await open(page, "career-bull");
  await lineIsClear(page);
});

test("the line for a player who joins does too, and stays until they throw", async ({ page }) => {
  test.setTimeout(180_000);
  await drawNothing(page);
  await openMatch(page, "join-1");
  await pressOn(page.getByTestId("career-take-join"));
  await settle(page);
  await advance(page, 50);
  await drawFrame(page);
  const line = page.getByTestId("career-board-line");
  await expect(line).toContainText("The first 2 legs were simulated.");
  // As wide as the longest name could make it.
  const widen = (width: string) => line.evaluate((e, w) => e.style.setProperty("width", w), width);
  await widen("100%");
  await lineIsClear(page);
  await widen("");
  await page.setViewportSize({ width: 1280, height: 720 });
  // The opponent throws first here. A click skips their visit, and another the look at their darts.
  for (let i = 0; (await readState(page)).game?.turn !== 0; i++) {
    expect(i).toBeLessThan(10);
    await page.mouse.click(640, 200);
    await advance(page, 400);
  }
  // It makes room for the caller for a moment.
  await advance(page, 2000);
  await drawFrame(page);
  await expect(line).toBeVisible();
  await expect(line).toContainText("The first 2 legs were simulated.");
});

for (const scenario of ["career-bull", "career-board", "career-sets", "career-decider"]) {
  test(`${scenario} has room for its writing in every size and window`, async ({ page }) => {
    test.setTimeout(240_000);
    await drawNothing(page);
    await open(page, scenario);
    const faults: string[] = [];
    const look = async (what: string): Promise<void> => {
      for (const [width, height] of WINDOWS) {
        await page.setViewportSize({ width, height });
        await drawFrame(page);
        const found = await textFaults(page);
        faults.push(...found.map((fault) => `${what}, ${width}x${height}, ${fault}`));
      }
    };
    await look("the oche");
    if (scenario === "career-board") {
      await page.keyboard.press("Escape");
      await settle(page);
      await expect(page.getByTestId("pause-menu")).toBeVisible();
      await look("the menu");
    }
    if (scenario === "career-sets") {
      await page.setViewportSize({ width: 1280, height: 720 });
      await play(page, "card");
      await look("the break");
    }
    expect(faults).toEqual([]);
  });
}
