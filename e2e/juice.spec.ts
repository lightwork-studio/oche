import type { Page } from "@playwright/test";
import type { TestState } from "../src/testing/hook";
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

async function game(page: Page): Promise<NonNullable<TestState["game"]>> {
  const { game } = await readState(page);
  if (game === null) throw new Error("the page shows no game");
  return game;
}

/** Steps the `leg-maximum` scenario to the step its third dart lands in, and reads the state. */
async function toTheMaximum(page: Page): Promise<TestState> {
  return page.evaluate(() => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    hook.advance(1700);
    for (let i = 0; i < 60; i++) {
      const state = hook.state();
      if (state.sounds.some((s) => s.name === "maximum")) return state;
      hook.advance(1000 / 60);
    }
    throw new Error("no 180 was called");
  });
}

test.describe("juice", () => {
  test("a 180 thunks, plays its sound, is called out and holds a hit-stop with a shake", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("leg-maximum", "1"));
    await waitForReady(page);
    const landed = await toTheMaximum(page);
    // Every dart thunked as it landed, and the 180 played on the third dart's step.
    // Each was heard leaving the hand and paid gold, and the crowd cheered on that last step too.
    expect(landed.sounds.map((s) => [s.name, s.ring ?? s.reaction ?? null])).toEqual([
      ...[1, 2].flatMap(() => [
        ["throw", null],
        ["thunk", "treble"],
        ["gold", null],
      ]),
      ["throw", null],
      ["thunk", "treble"],
      ["maximum", null],
      ["gold", null],
      ["crowd", "cheer"],
    ]);
    const [thunk, ...rest] = landed.sounds.slice(-4).map((s) => s.atMs);
    expect(thunk).toBeCloseTo(landed.clock.timeMs, 6);
    expect(rest).toEqual([thunk, thunk, thunk]);
    expect(landed.settings.reducedMotion).toBe(false);
    expect(landed.game).toMatchObject({ phase: "visit-over", scores: [321, 501] });
    expect(landed.juice).toMatchObject({
      hitStopMs: 120,
      callout: { text: "ONE HUNDRED AND EIGHTY", tone: "maximum", you: true },
    });
    await advance(page, 1000 / 60);
    const shaken = (await readState(page)).juice?.shake ?? { x: 0, y: 0 };
    expect(Math.hypot(shaken.x, shaken.y)).toBeGreaterThan(0);
    await advance(page, 200);
    await expect(page.getByTestId("callout")).toBeVisible();
    await expect(page.getByTestId("callout-text")).toHaveText("ONE HUNDRED AND EIGHTY");
    await expect(page.getByTestId("callout")).toHaveAttribute("data-tone", "maximum");

    // The darts stay in for the 1.4 s pause, which the hit-stop holds back a little.
    await advance(page, 1450 - 1000 / 60 - 200);
    expect(await game(page)).toMatchObject({ phase: "visit-over", turn: 0 });
    await advance(page, 150);
    expect(await game(page)).toMatchObject({ phase: "aiming", turn: 1 });
    await expect(page.getByTestId("callout")).toBeHidden();
  });

  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
    [800, 600],
    [600, 900],
  ] as const) {
    test(`the longest total a caller can have to say fits ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("leg-maximum", "1"));
      await waitForReady(page);
      await toTheMaximum(page);
      await advance(page, 400);
      await expect(page.getByTestId("callout")).toBeVisible({ timeout: 30_000 });
      const box = await page.getByTestId("callout-text").evaluate((text) => {
        const { height: line } = text.getBoundingClientRect();
        text.textContent = "SEVEN HUNDRED AND SEVENTY-SEVEN";
        const { left, right } = text.getBoundingClientRect();
        return { left, right, line, font: Number.parseFloat(getComputedStyle(text).fontSize) };
      });
      // A 180 itself stays on one line.
      expect(box.line).toBeLessThan(2 * box.font);
      expect(box.left).toBeGreaterThanOrEqual(0);
      expect(box.right).toBeLessThanOrEqual(width);
    });
  }

  test("with the system asking for reduced motion, a 180 has its sounds and callout but no hit-stop or shake", async ({
    page,
  }) => {
    // Nothing is stored, so the game follows the system's setting.
    await page.emulateMedia({ reducedMotion: "reduce" });
    await page.goto(scenarioUrl("leg-maximum", "1"));
    await waitForReady(page);
    const calm = await toTheMaximum(page);
    expect(calm.settings.reducedMotion).toBe(true);
    await expect(page.getByTestId("hud")).toHaveAttribute("data-reduced-motion", "true");
    expect(calm.sounds.map((s) => s.name)).toEqual([
      ...["throw", "thunk", "gold", "throw", "thunk", "gold"],
      ...["throw", "thunk", "maximum", "gold", "crowd"],
    ]);
    expect(calm.juice).toEqual({
      hitStopMs: 0,
      shake: { x: 0, y: 0 },
      callout: { text: "ONE HUNDRED AND EIGHTY", tone: "maximum", you: true },
      // The third treble pays 4 gold, and the 180 its bonus of 30, floating up together.
      gold: { amount: 34 },
    });
    await expect(page.getByTestId("gold-pop")).toHaveText("+34 gold");
    await advance(page, 1000 / 60);
    expect((await readState(page)).juice?.shake).toEqual({ x: 0, y: 0 });
    await expect(page.getByTestId("callout-text")).toHaveText("ONE HUNDRED AND EIGHTY");
    // Without a hit-stop the pause ends on time.
    await advance(page, 1450 - 1000 / 60);
    expect(await game(page)).toMatchObject({ phase: "aiming", turn: 1 });
  });

  test("the settings panel keeps volume and reduced motion across a reload, and its clicks throw no dart", async ({
    page,
  }) => {
    // Two page loads, each of which can take 10 s on CI's software WebGL.
    test.setTimeout(60_000);
    await page.goto("/?seed=settings-e2e");
    await waitForReady(page);
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    expect((await readState(page)).settings).toEqual({
      volume: 70,
      effects: 100,
      music: 70,
      crowd: 80,
      muted: false,
      reducedMotion: false,
      throwing: "click",
      swayAssist: "off",
      seen: ["lesson"],
      runSummary: null,
      dailySummary: null,
      textSize: "normal",
      colours: "usual",
      bindings: {},
    });
    const panel = page.getByTestId("settings-panel");
    await expect(panel).toBeHidden();

    await page.mouse.move(640, 250);
    await page.getByTestId("settings-button").click();
    await expect(panel).toBeVisible();
    await page.getByTestId("volume").fill("35");
    await expect(page.getByTestId("volume-value")).toHaveText("35");
    for (const [channel, value] of Object.entries({ effects: "90", music: "15", crowd: "0" })) {
      await page.getByTestId(`volume-${channel}`).fill(value);
      await expect(page.getByTestId(`volume-${channel}-value`)).toHaveText(value);
    }
    await page.getByTestId("mute").check();
    await page.getByTestId("mute").uncheck();
    await settingsPage(page, "picture");
    await page.getByTestId("reduced-motion").check();
    await expect(page.getByTestId("hud")).toHaveAttribute("data-reduced-motion", "true");

    // A press held on the panel never reaches the game, and none of the clicks threw.
    const box = await panel.boundingBox();
    if (!box) throw new Error("the panel isn't on screen");
    await page.mouse.move(box.x + 30, box.y + 12);
    await page.mouse.down();
    expect((await readState(page)).input.buttons).toEqual([]);
    await page.mouse.up();
    await advance(page, 100);
    expect(await game(page)).toMatchObject({ phase: "aiming", dartsLeft: 3, darts: [] });
    expect((await readState(page)).settings).toEqual({
      volume: 35,
      effects: 90,
      music: 15,
      crowd: 0,
      muted: false,
      reducedMotion: true,
      throwing: "click",
      swayAssist: "off",
      seen: ["lesson"],
      runSummary: null,
      dailySummary: null,
      textSize: "normal",
      colours: "usual",
      bindings: {},
    });

    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();

    await page.reload();
    await waitForReady(page);
    // The run was saved, so the title offers to continue it. Continue it, and let the guard on
    // clicks after the button pass.
    await page.getByTestId("continue-run").click();
    await advance(page, 600);
    expect((await readState(page)).settings).toEqual({
      volume: 35,
      effects: 90,
      music: 15,
      crowd: 0,
      muted: false,
      reducedMotion: true,
      throwing: "click",
      swayAssist: "off",
      seen: ["lesson"],
      runSummary: null,
      dailySummary: null,
      textSize: "normal",
      colours: "usual",
      bindings: {},
    });
    await expect(page.getByTestId("hud")).toHaveAttribute("data-reduced-motion", "true");
    await page.getByTestId("settings-button").click();
    await expect(page.getByTestId("volume")).toHaveValue("35");
    await expect(page.getByTestId("volume-effects")).toHaveValue("90");
    await expect(page.getByTestId("volume-music")).toHaveValue("15");
    await expect(page.getByTestId("volume-crowd")).toHaveValue("0");
    await expect(page.getByTestId("reduced-motion")).toBeChecked();
    await expect(page.getByTestId("mute")).not.toBeChecked();

    // Opening it puts the focus on the volume slider, and Tab moves on over the channels to the
    // switches.
    await expect(page.getByTestId("volume")).toBeFocused();
    for (const channel of ["effects", "music", "crowd"]) {
      await page.keyboard.press("Tab");
      await expect(page.getByTestId(`volume-${channel}`)).toBeFocused();
    }
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("mute")).toBeFocused();

    // Space on the focused switch flips it, and the game doesn't take it as a held breath.
    const before = await game(page);
    await page.keyboard.down("Space");
    expect((await readState(page)).input.keys).toEqual([]);
    await advance(page, 300);
    await page.keyboard.up("Space");
    await expect(page.getByTestId("mute")).toBeChecked();
    const after = await readState(page);
    expect(after.settings.muted).toBe(true);
    expect(after.input.keys).toEqual([]);
    expect(after.game?.breath).toEqual(before.breath);

    // Tab stays in the dialog: round to the gear, and on to the tab of the open page.
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("settings-button")).toBeFocused();
    await page.keyboard.press("Tab");
    await expect(page.getByTestId("settings-tab-sound")).toBeFocused();
    // The arrows turn the pages, and Tab goes on into the one that is open.
    for (const [tab, first] of [
      ["picture", "text-size"],
      ["game", "flick"],
      ["controls", "bind-throw-hand"],
    ] as const) {
      await page.keyboard.press("ArrowRight");
      await expect(page.getByTestId(`settings-tab-${tab}`)).toBeFocused();
      await expect(page.getByTestId(`settings-page-${tab}`)).toBeVisible();
      await page.keyboard.press("Tab");
      await expect(page.getByTestId(first)).toBeFocused();
      await page.keyboard.press("Shift+Tab");
    }
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("settings-button")).toBeFocused();
    await page.keyboard.press("Shift+Tab");
    await expect(page.getByTestId("bindings-reset")).toBeFocused();

    // Escape closes it and leaves nothing focused, so Space is the breath again.
    await page.keyboard.press("Escape");
    await expect(panel).toBeHidden();
    expect(await page.evaluate(() => document.activeElement === document.body)).toBe(true);
    await page.keyboard.down("Space");
    expect((await readState(page)).input.keys).toEqual(["Space"]);
    await page.keyboard.up("Space");

    await page.getByTestId("settings-button").click();
    await expect(panel).toBeVisible();
    // A click beside the panel while it is open only closes it.
    await page.mouse.click(200, 250);
    await expect(panel).toBeHidden();
    await advance(page, 600);
    expect((await game(page)).darts).toEqual([]);

    // With the panel shut, and the guard on clicks after it over, a click on the board throws.
    await page.mouse.click(640, 250);
    await advance(page, 20);
    expect((await game(page)).darts).toHaveLength(1);
  });
});
