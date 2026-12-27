import type { Page } from "@playwright/test";
import { checksumOf, SAVE_FORMAT, SAVE_VERSION } from "../src/core/run/save";
import type { Vec2 } from "../src/core/vec2";
import { foeOn } from "./content";
import { hold, PAD, plugIn, tap } from "./gamepad";
import {
  advance,
  drawFrame,
  expect,
  pickStyle,
  readState,
  resizeTo,
  scenarioUrl,
  settingsPage,
  test,
  waitForReady,
} from "./support";

type State = Awaited<ReturnType<typeof readState>>;
type Game = NonNullable<State["game"]>;

async function game(page: Page): Promise<Game> {
  const { game } = await readState(page);
  if (game === null) throw new Error("the page shows no game");
  return game;
}

/** One dart through the hook: aim, hold the breath, click, and wait for it to stick. */
async function throwDart(page: Page, at: Vec2): Promise<void> {
  await page.evaluate((point) => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    const p = hook.boardToViewport(point);
    hook.input({ type: "pointer-move", ...p });
    hook.input({ type: "key-down", code: "Space", key: " " });
    hook.advance(300);
    hook.input({ type: "pointer-down", ...p, button: 0 });
    hook.input({ type: "pointer-up", ...p, button: 0 });
    hook.input({ type: "key-up", code: "Space", key: " " });
    hook.advance(300);
  }, at);
}

/**
 * Past the time a screen ignores presses once it is on show (`SCREEN_GUARD_MS` and
 * `CHOICE_GUARD_MS`, 300 ms), so a press meant for the screen before doesn't act on it.
 */
const GUARD_MS = 400;

const TREBLE_20: Vec2 = { x: 0, y: 103 };
/** Below the board, clear of every bed: a dart there scores nothing. */
const WIDE: Vec2 = { x: 0, y: -235 };

/**
 * Plays the leg at the oche to its end: the player aims at `aim` (by default down the checkout
 * route when there is one, otherwise at the treble 20), and waits out the opponent's visits.
 */
async function playLeg(page: Page, aim?: Vec2): Promise<Game> {
  for (let step = 0; step < 800; step++) {
    const g = await game(page);
    if (g.phase === "leg-over") return g;
    if (g.phase === "aiming" && g.turn === 0) {
      await throwDart(page, aim ?? g.checkout?.[0]?.aim ?? TREBLE_20);
    } else {
      await advance(page, 500);
    }
  }
  throw new Error("the leg didn't end");
}

/**
 * Clicks the middle of `testId` with the real mouse, and checks the press never reaches the game.
 * Waits for the button first: the HUD draws a new screen at the next display frame.
 */
async function clickButton(page: Page, testId: string): Promise<void> {
  await expect(page.getByTestId(testId)).toBeVisible();
  const box = await page.getByTestId(testId).boundingBox();
  if (!box) throw new Error(`no ${testId} on screen`);
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  expect((await readState(page)).input.buttons, `a press on ${testId}`).toEqual([]);
  await page.mouse.up();
}

/** A save as a newer version of the game might write it. */
function newerSave(): string {
  const version = SAVE_VERSION + 1;
  const data = JSON.stringify({ shape: "new" });
  const checksum = checksumOf(SAVE_FORMAT, version, data);
  return JSON.stringify({ format: SAVE_FORMAT, version, checksum, data: JSON.parse(data) });
}

test.describe("the menus", () => {
  // Room for one such wait or two on top of what a test takes.
  test.describe.configure({ timeout: 120_000 });

  test("go from the title through two legs and the shop to a game over", async ({ page }) => {
    // Two whole legs through the hook, which can take a while on CI's software WebGL.
    test.setTimeout(180_000);
    await page.goto("/?seed=menu-e2e");
    await waitForReady(page);

    // The title, over the board. Nothing is saved, so there is nothing to continue, and the lesson,
    // which somebody new is offered first, has the focus.
    await expect(page.getByTestId("title")).toBeVisible();
    await expect(page.getByTestId("title-name")).toHaveText("Oche");
    await expect(page.getByTestId("continue-run")).toBeHidden();
    await expect(page.getByTestId("start-lesson")).toBeFocused();
    await expect(page.getByTestId("scoreboard")).toBeHidden();
    expect((await readState(page)).run).toMatchObject({ screen: "title", canContinue: false });
    expect(await page.evaluate(() => localStorage.getItem("oche.save.run"))).toBeNull();

    // A seed that is too long is refused, with the reason, and Enter starts nothing.
    const field = page.getByTestId("seed-input");
    await field.fill("x".repeat(33));
    await expect(page.getByTestId("seed-error")).toHaveText("A seed is at most 32 characters.");
    await expect(page.getByTestId("new-run")).toBeDisabled();
    await field.press("Enter");
    await advance(page, 20);
    expect((await readState(page)).run?.screen).toBe("title");

    // An entered seed is trimmed. New run and a style, with the mouse, start the run on it. It is played on
    // the night without spare legs, so the first loss ends it.
    await field.fill("  Pub Crawl 7  ");
    await expect(page.getByTestId("seed-error")).toBeHidden();
    await clickButton(page, "new-run");
    await advance(page, GUARD_MS);
    await clickButton(page, "night-saturday");
    await clickButton(page, "style-house-darts");
    await advance(page, 600);
    await expect(page.getByTestId("title")).toBeHidden();
    const start = await readState(page);
    expect(start.run).toMatchObject({ seed: "Pub Crawl 7", leg: 0, screen: null, paused: false });
    expect(start.game).toMatchObject({ phase: "aiming", turn: 0, darts: [] });
    await expect(page.getByTestId("run-leg")).toHaveText("Leg 1 of 13");

    // Leg 1, won against the ladder's weakest opponent.
    const first = await playLeg(page);
    expect(first.result?.winner).toBe(0);
    await expect(page.getByTestId("result-action")).toHaveText("Next leg");
    // What it earned stands out over the result, but not over the settings.
    const earned = page.getByTestId("earned");
    await expect(earned.locator(".hud-earned-note")).not.toHaveCount(0);
    await expect(earned).toHaveAttribute("data-over", "true");
    await page.getByTestId("settings-button").click();
    await advance(page, 20);
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await expect(earned).toHaveAttribute("data-over", "false");
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(earned).toHaveAttribute("data-over", "true");
    // The card ignores a press in its first moment, and right after the settings.
    await advance(page, 600);
    await clickButton(page, "result-action");
    await advance(page, GUARD_MS);

    // The shop: buy what the gold pays for, then on to the next leg.
    await expect(page.getByTestId("shop")).toBeVisible();
    const shop = (await readState(page)).hud?.screen;
    if (shop?.kind !== "shop") throw new Error("the shop isn't on show");
    const buy = [...shop.offers, ...shop.staples].find((c) => c.state === "buy");
    if (buy !== undefined) {
      await clickButton(page, `shop-buy-${buy.key}`);
      await advance(page, 20);
      expect((await readState(page)).run?.upgrades).toHaveLength(1);
    }
    await clickButton(page, "shop-continue");
    await advance(page, GUARD_MS);
    // Should the next leg have opponent cards, pick the safer one.
    if ((await readState(page)).run?.screen === "choice") {
      await clickButton(page, "card-safer");
      await advance(page, GUARD_MS);
    }
    await advance(page, 200);
    const second = await readState(page);
    expect(second.run).toMatchObject({ leg: 1, screen: null, opponent: foeOn("Pub Crawl 7", 1) });
    expect(second.game).toMatchObject({ darts: [], scores: [501, 501] });

    // Leg 2, lost: every dart wide of the board.
    const lost = await playLeg(page, WIDE);
    expect(lost.result?.winner).toBe(1);
    expect(lost.scores[0]).toBe(501);
    await expect(page.getByTestId("result-action")).toHaveText("Run over");
    // The card ignores a press in its first moment.
    await advance(page, 400);
    await clickButton(page, "result-action");
    await advance(page, 20);

    // Game over: the summary, with the run's seed to copy.
    await expect(page.getByTestId("run-screen")).toBeVisible();
    await expect(page.getByTestId("screen-title")).toHaveText("Run over");
    await expect(page.getByTestId("screen-line")).toHaveText(
      "Knocked out on leg 2 of 13, at The Back Room.",
    );
    await expect(page.getByTestId("summary-seed-value")).toHaveValue("Pub Crawl 7");
    expect((await readState(page)).run).toMatchObject({
      status: "lost",
      screen: "summary",
      stats: { legsWon: 1, legsPlayed: 2 },
    });

    // Escape backs out to the title, which has no run to continue: this one is over. Not at once: a double
    // click on the last result may land on the summary's button.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("run-screen")).toBeVisible();
    await advance(page, GUARD_MS);
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("title")).toBeVisible();
    await expect(page.getByTestId("continue-run")).toBeHidden();
    expect((await readState(page)).run).toMatchObject({ screen: "title", canContinue: false });
  });

  test("show a finished run's summary once, after quitting at its result or closing the game", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto("/?seed=missed-e2e");
    await waitForReady(page);
    // One loss ends a run on Saturday.
    await clickButton(page, "new-run");
    await advance(page, GUARD_MS);
    await clickButton(page, "night-saturday");
    await clickButton(page, "style-house-darts");
    await advance(page, 600);
    await playLeg(page, WIDE);
    await expect(page.getByTestId("result-action")).toHaveText("Run over");
    const totals = (await readState(page)).run?.profile?.totals;
    expect(totals).toMatchObject({ runs: 1 });

    // Quitting there, even with a double click, leads to the summary, and then to the title.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await clickButton(page, "quit-to-menu");
    await advance(page, 20);
    await expect(page.getByTestId("screen-title")).toHaveText("Run over");
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("run-screen")).toBeVisible();
    await advance(page, GUARD_MS);
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("title")).toBeVisible();
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("title")).toBeVisible();
    expect((await readState(page)).run?.profile?.totals).toEqual(totals);

    // The daily run has a spare leg. The game is closed on the last result.
    await clickButton(page, "daily-run");
    await advance(page, 600);
    await playLeg(page, WIDE);
    await advance(page, GUARD_MS);
    await clickButton(page, "result-action");
    await advance(page, 600);
    await playLeg(page, WIDE);
    expect((await readState(page)).run).toMatchObject({ status: "lost", screen: null });
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("run-screen")).toBeVisible();
    const missed = (await readState(page)).run;
    expect(missed).toMatchObject({
      screen: "summary",
      status: "lost",
      profile: { totals: { runs: 2 } },
    });
    expect(missed?.daily).not.toBeNull();
    // It comes up again until it has been on show for a moment.
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("run-screen")).toBeVisible();
    await advance(page, GUARD_MS);
    await page.reload();
    await waitForReady(page);
    await advance(page, 100);
    await expect(page.getByTestId("title")).toBeVisible();
    expect((await readState(page)).run?.profile?.totals).toEqual(missed?.profile?.totals);
  });

  test("pause with Escape or when the window loses the focus, and nothing moves until resumed", async ({
    page,
    context,
  }) => {
    await context.grantPermissions(["clipboard-read", "clipboard-write"]);
    await page.goto(scenarioUrl("run-start", "pause-e2e"));
    await waitForReady(page);
    await throwDart(page, TREBLE_20);
    await advance(page, 1000);
    const before = await readState(page);
    expect(before.game).toMatchObject({ phase: "aiming", turn: 0, dartsLeft: 2 });
    await expect(page.getByTestId("pause")).toBeHidden();

    // Escape pauses. The menu shows where the run stands and its seed, with Resume focused.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("pause")).toBeVisible();
    await expect(page.getByTestId("pause-line")).toHaveText(
      `Leg 1 of 13 at The Back Room, against ${foeOn("pause-e2e")}.`,
    );
    await expect(page.getByTestId("pause-seed-value")).toHaveValue("pause-e2e");
    await expect(page.getByTestId("resume")).toBeFocused();
    const paused = await readState(page);
    expect(paused.run).toMatchObject({ paused: true });

    // Time doesn't move: no step, so the visit timer, the reticle's sway, the breath and the
    // hazards all stand still. A press on the menu's background doesn't reach the game.
    await advance(page, 5000);
    await page.mouse.move(100, 100);
    await page.mouse.down();
    expect((await readState(page)).input.buttons).toEqual([]);
    await page.mouse.up();
    const still = await readState(page);
    expect(still.clock.frame).toBe(paused.clock.frame);
    expect(still.game).toEqual(paused.game);
    expect(still.game?.timer?.leftMs).toBe(paused.game?.timer?.leftMs);
    expect(still.game?.hazards).toEqual(paused.game?.hazards);

    // Copy puts the seed on the clipboard.
    await page.getByTestId("pause-seed-copy").click();
    await expect(page.getByTestId("pause-seed-copy")).toHaveText("Copied");
    expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("pause-e2e");

    // Settings open over the menu. Escape closes them, and only them.
    await page.getByTestId("pause-settings").click();
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("settings-panel")).toBeHidden();
    await expect(page.getByTestId("pause")).toBeVisible();
    expect((await readState(page)).run?.paused).toBe(true);

    // Escape again backs out of the pause, and time moves on from where it stood.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("pause")).toBeHidden();
    const resumed = await readState(page);
    expect(resumed.run?.paused).toBe(false);
    expect(resumed.clock.frame).toBeGreaterThan(paused.clock.frame);
    expect(resumed.game?.timer?.leftMs).toBeLessThan(paused.game?.timer?.leftMs ?? 0);
    expect(resumed.game?.darts).toEqual(before.game?.darts);

    // The window losing the focus pauses too.
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await advance(page, 20);
    await expect(page.getByTestId("pause")).toBeVisible();
    const blurred = await readState(page);
    expect(blurred.run?.paused).toBe(true);
    await advance(page, 3000);
    expect((await readState(page)).game).toEqual(blurred.game);

    // Resume with the mouse. The click's second press, on the board once the menu has gone,
    // throws nothing; once the guard is over, a click throws.
    const box = await page.getByTestId("resume").boundingBox();
    if (!box) throw new Error("no Resume on screen");
    const x = box.x + box.width / 2;
    const y = box.y + box.height / 2;
    await clickButton(page, "resume");
    await advance(page, 17);
    await expect(page.getByTestId("pause")).toBeHidden();
    await page.mouse.click(x, y);
    await advance(page, 50);
    expect((await game(page)).darts).toHaveLength(1);
    await advance(page, 500);
    await page.mouse.click(x, y);
    await advance(page, 20);
    expect((await game(page)).darts).toHaveLength(2);
  });

  test("the settings opened at the oche stop the game and cover the board, and it goes on as they close", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await page.goto(scenarioUrl("run-start", "gear-e2e"));
    await waitForReady(page);
    const panel = page.getByTestId("settings-panel");
    const gear = page.getByTestId("settings-button");
    const timer = async () => (await game(page)).timer?.leftMs ?? 0;
    /** Those of the board's middle, its trebles and its doubles that can be seen. */
    const bedsInView = async (over: string) => {
      await drawFrame(page);
      return page.evaluate((over) => {
        const beds = [0, 103, 166].flatMap((r) =>
          Array.from({ length: 8 }, (_, i) => ({
            x: r * Math.sin((i * Math.PI) / 4),
            y: r * Math.cos((i * Math.PI) / 4),
          })),
        );
        return beds.filter((bed) => {
          const at = window.__oche?.boardToViewport(bed) ?? { x: 0, y: 0 };
          const top = document.elementFromPoint(at.x * innerWidth, at.y * innerHeight);
          return top?.closest(over) == null;
        });
      }, over);
    };
    await throwDart(page, TREBLE_20);
    await advance(page, 1000);

    // Much longer than a visit has, on every page of them.
    await gear.click();
    await expect(panel).toBeVisible();
    await advance(page, 20);
    await drawFrame(page);
    const before = await readState(page);
    expect(before.run).toMatchObject({ paused: true, screen: null });
    expect(before.audio.scene?.mood).toBe("paused");
    for (const to of ["picture", "game", "controls"] as const) {
      await settingsPage(page, to);
      await advance(page, 20_000);
    }
    const after = await readState(page);
    expect(after.game).toEqual(before.game);
    expect(after.clock.frame).toBe(before.clock.frame);
    // Nothing of the board to line a dart up on, as behind the pause menu.
    await expect(page.getByTestId("reticle")).toBeHidden();
    await expect(page.getByTestId("pause")).toBeHidden();
    for (const [width, height] of [
      [1280, 720],
      [800, 600],
      [600, 1000],
    ] as const) {
      await resizeTo(page, { width, height });
      expect(await bedsInView('[data-testid="settings-panel"]'), `${width}×${height}`).toEqual([]);
    }
    await resizeTo(page, { width: 1280, height: 720 });

    // It goes on where it was. Neither the click that closes them nor its double click throws a dart.
    await page.mouse.click(300, 300, { clickCount: 2 });
    await advance(page, 20);
    await expect(panel).toBeHidden();
    await expect(page.getByTestId("pause")).toBeHidden();
    expect((await readState(page)).run?.paused).toBe(false);
    expect((await game(page)).darts).toHaveLength(1);
    const left = await timer();
    expect(left).toBeLessThan(before.game?.timer?.leftMs ?? 0);
    expect(left).toBeGreaterThan((before.game?.timer?.leftMs ?? 0) - 100);
    // Nor does the key, though it throws at the oche too.
    await gear.click();
    await settingsPage(page, "controls");
    await page.getByTestId("bind-throw-hand").click();
    await page.keyboard.press("KeyT");
    await page.getByTestId("bind-back-hand").click();
    await page.keyboard.press("KeyT");
    await page.keyboard.press("KeyT");
    await expect(panel).toBeHidden();
    await advance(page, 100);
    expect(await game(page)).toMatchObject({ phase: "aiming", dartsLeft: 2 });
    await advance(page, 500);
    await page.keyboard.press("KeyT");
    await advance(page, 20);
    const flying = await game(page);
    expect(flying.phase).toBe("flight");

    // A dart in the air waits as well.
    await gear.click();
    await advance(page, 5000);
    expect(await game(page)).toEqual(flying);
    // The window loses the focus: then the pause menu is what they lead back to.
    await page.evaluate(() => window.dispatchEvent(new Event("blur")));
    await advance(page, 20);
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("volume")).toBeFocused();
    await page.keyboard.press("Escape");
    await advance(page, 5000);
    await expect(page.getByTestId("pause")).toBeVisible();
    await expect(page.getByTestId("resume")).toBeFocused();
    expect(await game(page)).toEqual(flying);
    await page.keyboard.press("Enter");
    await advance(page, 1000);
    expect((await game(page)).darts).toHaveLength(2);
  });

  test("the settings at the oche dim neither the gamepad's buttons nor a notice, whose OK still works", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await plugIn(page);
    await page.goto(scenarioUrl("board-default", "1"));
    await page.evaluate(() => localStorage.setItem("oche.save.run", "{ not a run"));
    await page.goto("/?seed=gear-notice");
    await waitForReady(page);
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await advance(page, 600);
    const notice = page.getByTestId("save-notice");
    await expect(notice).toContainText("Your saved run couldn't be read");

    await page.getByTestId("settings-button").click();
    await advance(page, 20);
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await tap(page, PAD.down);
    await expect(page.getByTestId("settings-veil")).toBeVisible();
    await expect(page.getByTestId("pad-prompts")).toBeVisible();
    const covered = await page.evaluate(() =>
      ["pad-prompts", "save-notice"].filter((id) => {
        const part = document.querySelector<HTMLElement>(`[data-testid="${id}"]`);
        if (part === null) return true;
        // Only what takes the pointer is found at a point.
        part.style.pointerEvents = "auto";
        const { left, top, width, height } = part.getBoundingClientRect();
        const there = document.elementFromPoint(left + width / 2, top + height / 2);
        part.style.pointerEvents = "";
        return !part.contains(there);
      }),
    );
    expect(covered).toEqual([]);

    await page.getByTestId("save-notice-dismiss").click();
    await advance(page, 20);
    await expect(notice).toBeHidden();
    await advance(page, 600);
    expect((await game(page)).darts).toEqual([]);
  });

  test("the settings let go of a dart gripped for a flick, and stop the lesson's clock too", async ({
    page,
  }) => {
    test.setTimeout(180_000);
    await plugIn(page);
    await page.goto("/?seed=gear-lesson");
    await waitForReady(page);
    await page.getByTestId("start-lesson").click();
    await advance(page, 700);
    await page.getByTestId("settings-button").click();
    await settingsPage(page, "game");
    await page.getByTestId("flick").click();
    const before = await game(page);
    await advance(page, 30_000);
    expect(await game(page)).toEqual(before);
    // Off with the gamepad, whose trigger throws nothing by it.
    await hold(page, PAD.rightTrigger);
    await tap(page, PAD.b);
    await expect(page.getByTestId("settings-panel")).toBeHidden();
    await expect(page.getByTestId("pause")).toBeHidden();
    await advance(page, 600);
    expect(await game(page)).toMatchObject({ phase: "aiming", darts: [] });

    // The gear from the keyboard, in the middle of a push.
    await page.mouse.move(640, 250);
    await page.mouse.down();
    await advance(page, 20);
    expect((await readState(page)).controls?.gripped).toBe(true);
    await page.getByTestId("settings-button").focus();
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await drawFrame(page);
    expect((await readState(page)).controls?.gripped).toBe(false);
    await page.mouse.move(640, 100);
    await page.mouse.up();
    await page.keyboard.press("Escape");
    await advance(page, 600);
    expect(await game(page)).toMatchObject({ phase: "aiming", darts: [] });
  });

  test("quit to the title saves first, Continue picks the run up, and New run asks before replacing it", async ({
    page,
  }) => {
    await page.goto("/?seed=quit-e2e");
    await waitForReady(page);
    // From the keyboard: New run is right under the lesson, which somebody new is offered first.
    await expect(page.getByTestId("start-lesson")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("new-run")).toBeFocused();
    await page.keyboard.press("Enter");
    // And Enter once more, on the style that is offered.
    await advance(page, GUARD_MS);
    await expect(page.getByTestId("style-house-darts")).toBeFocused();
    await page.keyboard.press("Enter");
    await advance(page, 600);
    expect((await readState(page)).run).toMatchObject({ seed: "quit-e2e", screen: null });
    // Escape goes by what is on show, so the leg has to be drawn first.
    await expect(page.getByTestId("scoreboard")).toBeVisible();
    await throwDart(page, TREBLE_20);
    await advance(page, 400);

    // Pause and quit to the title. The run is saved as it stood.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    const before = await game(page);
    await clickButton(page, "quit-to-menu");
    await advance(page, 20);
    await expect(page.getByTestId("title")).toBeVisible();
    await expect(page.getByTestId("continue-run")).toBeFocused();
    await expect(page.getByTestId("title-resume")).toHaveText(
      `Saved run: Leg 1 of 13 at The Back Room, against ${foeOn("quit-e2e")}.`,
    );
    const saved = await page.evaluate(() => localStorage.getItem("oche.save.run"));
    expect(saved).toContain('"seed":"quit-e2e"');
    // Nothing moves behind the title.
    await advance(page, 2000);
    expect(await game(page)).toEqual(before);

    // New run asks, and a second click right after the first replaces nothing, even one on "Start new run".
    // Where the two buttons are depends on what else the title has to say, so the click goes there itself.
    await page.getByTestId("new-run").click();
    await advance(page, 20);
    await expect(page.getByTestId("confirm")).toBeVisible();
    const yes = await page.getByTestId("confirm-new-run").boundingBox();
    if (!yes) throw new Error("no Start new run on screen");
    await page.mouse.click(yes.x + yes.width / 2, yes.y + yes.height / 2);
    await advance(page, 20);
    await expect(page.getByTestId("confirm")).toBeVisible();
    expect((await readState(page)).run).toMatchObject({ seed: "quit-e2e", screen: "confirm" });
    expect(await page.evaluate(() => localStorage.getItem("oche.save.run"))).toBe(saved);
    await page.keyboard.press("Escape");
    await advance(page, 20);

    // New run asks first, with the focus on keeping the saved run. Escape keeps it.
    await page.getByTestId("new-run").click();
    await advance(page, 20);
    await expect(page.getByTestId("confirm")).toBeVisible();
    await expect(page.getByTestId("confirm-line")).toHaveText(
      `It replaces your saved run: leg 1 of 13 at The Back Room, against ${foeOn("quit-e2e")}.`,
    );
    await expect(page.getByTestId("confirm-back")).toBeFocused();
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("title")).toBeVisible();
    // And so does the button.
    await page.getByTestId("new-run").click();
    await advance(page, 20);
    await clickButton(page, "confirm-back");
    await advance(page, 20);
    await expect(page.getByTestId("title")).toBeVisible();
    expect(await page.evaluate(() => localStorage.getItem("oche.save.run"))).toBe(saved);

    // A reload finds the saved run on the title, as it stood when the player quit, to the step.
    await page.reload();
    await waitForReady(page);
    expect((await readState(page)).run).toMatchObject({ screen: "title", canContinue: true });
    expect(await game(page)).toEqual(before);

    // Continue goes on from there.
    await clickButton(page, "continue-run");
    await advance(page, 20);
    await expect(page.getByTestId("title")).toBeHidden();
    const continued = await game(page);
    expect(continued.darts).toEqual(before.darts);
    expect(continued.scores).toEqual(before.scores);
    expect(continued.dartsLeft).toBe(2);
    expect(continued.timer?.leftMs).toBeLessThan(before.timer?.leftMs ?? 0);

    // Back to the title, where saying yes to New run replaces the run, on a seed of the game's.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await page.getByTestId("quit-to-menu").click();
    await advance(page, 20);
    await page.getByTestId("new-run").click();
    await advance(page, GUARD_MS);
    await clickButton(page, "confirm-new-run");
    await advance(page, 20);
    await expect(page.getByTestId("confirm")).toBeHidden();
    // Nothing is replaced until the style is picked.
    expect((await readState(page)).run).toMatchObject({ seed: "quit-e2e", screen: "style" });
    expect(await page.evaluate(() => localStorage.getItem("oche.save.run"))).toContain(
      '"seed":"quit-e2e"',
    );
    await pickStyle(page);
    await advance(page, 20);
    const fresh = await readState(page);
    expect(fresh.run).toMatchObject({ seed: "quit-e2e-1", leg: 0, screen: null });
    expect(fresh.game).toMatchObject({ darts: [], scores: [501, 501] });
    const replaced = await page.evaluate(() => localStorage.getItem("oche.save.run"));
    expect(replaced).toContain('"seed":"quit-e2e-1"');
  });

  test("at the opponent cards, Escape pauses, and quitting and Continue bring the cards back", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-choice", "1"));
    await waitForReady(page);
    expect((await readState(page)).run).toMatchObject({
      screen: "choice",
      choice: { picked: null },
    });
    await advance(page, 200);

    // Escape pauses over the cards. Paused, a pick does nothing, however long the pause.
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("pause")).toBeVisible();
    await expect(page.getByTestId("pause-line")).toHaveText(
      "Leg 4 of 13 at The Harbour Bar, your opponent still to choose.",
    );
    await page.keyboard.press("1");
    await advance(page, 3000);
    expect((await readState(page)).run).toMatchObject({ paused: true, choice: { picked: null } });

    // Quitting saves the run at its cards; Continue brings them back, guarded again.
    await clickButton(page, "quit-to-menu");
    await advance(page, 20);
    await expect(page.getByTestId("title-resume")).toHaveText(
      "Saved run: Leg 4 of 13 at The Harbour Bar, your opponent still to choose.",
    );
    await clickButton(page, "continue-run");
    await advance(page, 20);
    expect((await readState(page)).run).toMatchObject({ screen: "choice", paused: false });
    await expect(page.getByTestId("card-safer")).toBeVisible();
    await page.keyboard.press("2");
    await advance(page, 20);
    expect((await readState(page)).run?.choice?.picked).toBeNull();
    await advance(page, GUARD_MS);
    await clickButton(page, "card-safer");
    await advance(page, 20);
    expect((await readState(page)).run).toMatchObject({
      screen: null,
      opponent: "Bram",
      choice: { picked: "safer" },
    });
  });

  test("with storage blocked, the title and the pause menu say runs aren't saved", async ({
    page,
  }) => {
    await page.addInitScript(() => {
      Object.defineProperty(window, "localStorage", {
        get() {
          throw new DOMException("blocked", "SecurityError");
        },
      });
    });
    await page.goto("/?seed=blocked-e2e");
    await waitForReady(page);
    const note = "Oche can't write its saves here, so the runs you play aren't kept.";
    await expect(page.getByTestId("title-note")).toHaveText(note);
    await expect(page.getByTestId("continue-run")).toBeHidden();
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await advance(page, 600);
    await throwDart(page, TREBLE_20);
    expect((await game(page)).darts).toHaveLength(1);
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("pause-note")).toHaveText(note);
    await page.getByTestId("quit-to-menu").click();
    await advance(page, 20);
    await expect(page.getByTestId("title-note")).toHaveText(note);
    await expect(page.getByTestId("continue-run")).toBeHidden();
  });

  test("without a picture the game stays paused, says why, and goes on once it is back", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-start", "1"));
    await waitForReady(page);
    /** Has the graphics card lose the picture, or give it back. */
    const picture = (there: boolean): Promise<void> =>
      page.evaluate(async (back) => {
        const canvas = document.querySelector("canvas");
        const holder = window as { lose?: WEBGL_lose_context | null };
        holder.lose ??= canvas?.getContext("webgl2")?.getExtension("WEBGL_lose_context") ?? null;
        if (canvas === null || holder.lose === null) throw new Error("no picture to lose");
        const name = back ? "webglcontextrestored" : "webglcontextlost";
        const heard = new Promise((r) => canvas.addEventListener(name, r, { once: true }));
        if (back) holder.lose.restoreContext();
        else holder.lose.loseContext();
        await heard;
      }, there);
    await picture(false);
    await advance(page, 20);
    await expect(page.getByTestId("pause")).toBeVisible();
    await expect(page.getByTestId("pause-held")).toHaveText(
      "The picture is gone for a moment. You can go on once it is back.",
    );
    const resume = page.getByTestId("resume");
    await expect(resume).toBeFocused();
    await expect(resume).toHaveAttribute("aria-disabled", "true");
    const { clock } = await readState(page);
    // Neither the button nor a key goes on.
    await resume.click({ force: true });
    await resume.focus();
    await page.keyboard.press("Enter");
    await page.keyboard.press("Escape");
    await advance(page, 500);
    expect((await readState(page)).run?.paused).toBe(true);
    expect((await readState(page)).clock.frame).toBe(clock.frame);

    // The title, on plain grey now, says it as well.
    await page.getByTestId("quit-to-menu").click();
    await advance(page, 20);
    await expect(page.getByTestId("title-note")).toHaveText(
      "The picture is gone for a moment. You can go on once it is back.",
    );
    await advance(page, 400);
    await page.getByTestId("continue-run").click();
    await advance(page, 20);
    await expect(page.getByTestId("pause-held")).toBeVisible();

    await picture(true);
    await advance(page, 20);
    await expect(page.getByTestId("pause-held")).toBeHidden();
    await resume.click();
    await advance(page, 100);
    await expect(page.getByTestId("pause")).toBeHidden();
    expect((await readState(page)).clock.frame).toBeGreaterThan(clock.frame);
  });

  test("a save from a newer version: the title says so, and the run played doesn't overwrite it", async ({
    page,
  }) => {
    const newer = newerSave();
    await page.addInitScript((text) => {
      if (localStorage.getItem("oche.save.run") === null) {
        localStorage.setItem("oche.save.run", text);
      }
    }, newer);
    await page.goto("/?seed=newer-e2e");
    await waitForReady(page);
    expect((await readState(page)).run).toMatchObject({
      screen: "title",
      canContinue: false,
      loaded: { status: "newer" },
    });
    await expect(page.getByTestId("continue-run")).toBeHidden();
    await expect(page.getByTestId("title-note")).toHaveText(
      "Your save is from a newer version of Oche, so it is kept as it is and runs played here aren't saved.",
    );

    // New run asks nothing: it replaces nothing. The run plays, unsaved.
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await advance(page, 600);
    await expect(page.getByTestId("confirm")).toBeHidden();
    await throwDart(page, TREBLE_20);
    expect((await game(page)).darts).toHaveLength(1);
    expect((await readState(page)).run?.saved).toMatchObject({ ok: false, reason: "read-only" });
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("pause-note")).toHaveText(
      "Your save is from a newer version of Oche, so it is kept as it is and runs played here aren't saved.",
    );
    await page.getByTestId("quit-to-menu").click();
    await advance(page, 20);
    await expect(page.getByTestId("continue-run")).toBeHidden();
    expect(
      await page.evaluate(() => ({
        save: localStorage.getItem("oche.save.run"),
        backup: localStorage.getItem("oche.save.run.backup"),
      })),
    ).toEqual({ save: newer, backup: null });
  });
});
