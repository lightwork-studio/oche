import type { Page } from "@playwright/test";
import { GAME_CONTENT } from "../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { encodeRunSave } from "../src/core/run/save";
import { startRunSession } from "../src/core/run/session";
import { RUN_SLOT } from "../src/platform/run-save";
import { slotFiles } from "../src/platform/save-slot";
import { SAVE_KEY_PREFIX } from "../src/platform/storage";
import { nightFactor } from "./content";
import { focused, lean, look, PAD, plugIn, tap } from "./gamepad";
import { countGpuWork, drawNothing, type GpuWork, gpuWork } from "./gpu-work";
import {
  advance,
  drawFrame,
  expect,
  readState,
  scenarioUrl,
  sendInput,
  settingsPage,
  test,
  waitForReady,
} from "./support";

/**
 * The player's controls and what is only drawn when it has to be: the menus answer the gamepad while the
 * picture behind them stands still, and the points beside the aim go where the aim goes, however it is
 * moved, and leave with the hints.
 */

/** A new frame can take a while on CI's software GPU. */
const SOON = { timeout: 30_000 };
/** Longer than a screen holds a pick off for. */
const GUARD_MS = 510;

const drawsSoFar = (page: Page): Promise<number> =>
  page.evaluate(() => (window as unknown as { gpuWork: GpuWork }).gpuWork.draws);

/** What `act` has the page draw, up to the next still picture. */
async function drawsOf(page: Page, act: () => Promise<void>): Promise<number> {
  await gpuWork(page, 0);
  const before = await drawsSoFar(page);
  await act();
  await gpuWork(page, 0);
  return (await drawsSoFar(page)) - before;
}

test.describe("frames that are left out", () => {
  test.describe.configure({ timeout: 120_000 });

  test("the pause menu answers the gamepad without a new picture, until play goes on", async ({
    page,
  }) => {
    await countGpuWork(page);
    await plugIn(page);
    await page.goto(scenarioUrl("run-paused", "1"));
    await waitForReady(page);
    const prompts = page.getByTestId("pad-prompts");
    await expect(page.getByTestId("resume")).toBeVisible(SOON);
    await expect(prompts).toBeHidden();

    // The first press brings the prompts, and each one moves the focus.
    expect(await drawsOf(page, () => tap(page, PAD.down)), "the prompts and the focus").toBe(0);
    await expect(prompts).toContainText("Select");
    const first = await focused(page);
    expect(await drawsOf(page, () => tap(page, PAD.down)), "the focus moves on").toBe(0);
    expect(await focused(page)).not.toBe(first);

    // The mouse takes the prompts away again.
    const byMouse = async () => {
      await sendInput(page, { type: "pointer-move", x: 0.31, y: 0.62 });
      await look(page);
    };
    expect(await drawsOf(page, byMouse), "the mouse is back").toBe(0);
    await expect(prompts).toBeHidden();

    // Play goes on in the frame of the press, before time has moved a step.
    expect(await drawsOf(page, () => tap(page, PAD.menu)), "resumed").toBeGreaterThan(0);
    expect((await readState(page)).run?.paused).toBe(false);
    await expect(page.getByTestId("resume")).toBeHidden();
    expect(await drawsOf(page, () => tap(page, PAD.menu)), "paused again").toBeGreaterThan(0);
    await expect(page.getByTestId("resume")).toBeVisible();
  });

  test("the night of a new run is picked with the gamepad while time stands still", async ({
    page,
  }) => {
    await countGpuWork(page);
    await plugIn(page);
    await page.goto(scenarioUrl("style-choice", "1"));
    await waitForReady(page);
    await advance(page, GUARD_MS);
    const pick = async () => {
      await tap(page, PAD.up);
      while ((await focused(page)) !== "night-saturday") await tap(page, PAD.right);
      await tap(page, PAD.a);
    };
    expect(await drawsOf(page, pick), "the same room behind the cards").toBe(0);
    await expect(page.getByTestId("night-saturday")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("night-factor")).toHaveText(nightFactor("saturday"));
  });

  test("a dart gripped for a flick shows at once", async ({ page }) => {
    await countGpuWork(page);
    await page.goto(scenarioUrl("run-no-hints", "1"));
    await waitForReady(page);
    await page.getByTestId("settings-button").click();
    await settingsPage(page, "game");
    await page.getByTestId("flick").click();
    await page.keyboard.press("Escape");
    await advance(page, GUARD_MS);
    await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.4 });
    await advance(page, 50);
    const press = async () => {
      await sendInput(page, { type: "pointer-down", x: 0.5, y: 0.4, atMs: 1000 });
      await advance(page, 0);
    };
    expect(await drawsOf(page, press), "the grip on the reticle").toBeGreaterThan(0);
    expect((await readState(page)).controls?.gripped).toBe(true);
    expect((await gpuWork(page, 0)).draws, "and nothing more").toBe(0);
  });
});

/** A save of a run on its first leg whose trebles pay half as much again, with the hints on or off. */
function savedRun(hints: boolean): string {
  const options = { ladder: PLACEHOLDER_LADDER, content: GAME_CONTENT };
  const session = startRunSession("aim-hints", options, { tier: "tuesday", hints });
  const { run } = session.save();
  return encodeRunSave({ run: { ...run, upgrades: ["needle-point"] }, leg: null });
}

test.describe("the points beside the aim", () => {
  test.describe.configure({ timeout: 120_000 });

  test("follow the gamepad's stick, and stand still with the aim while a dart is gripped", async ({
    page,
  }) => {
    await plugIn(page);
    await page.goto(scenarioUrl("leg-changed-scores", "1"));
    await waitForReady(page);
    const number = page.getByTestId("aim-points");
    await expect(number).toHaveText("70", SOON); // the bull
    await lean(page, 0, 1);
    await advance(page, 240);
    await lean(page, 0, 0);
    await advance(page, 50);
    const aim = (await readState(page)).game?.aim;
    expect(aim?.y).toBeGreaterThan(99);
    expect(aim?.y).toBeLessThan(107);
    await expect(number).toHaveText("108", SOON); // the treble 20
    const beside = await number.boundingBox();

    await page.getByTestId("settings-button").click();
    await settingsPage(page, "game");
    await page.getByTestId("flick").click();
    await page.keyboard.press("Escape");
    await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.5 });
    await advance(page, 50);
    await expect(number).toHaveText("70", SOON);
    const bull = await number.boundingBox();
    expect(bull?.y).toBeGreaterThan((beside?.y ?? 0) + 50);
    await sendInput(page, { type: "pointer-down", x: 0.5, y: 0.5, atMs: 1000 });
    await advance(page, 20);
    await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.35, atMs: 1040 });
    await advance(page, 20);
    await drawFrame(page);
    await expect(number).toHaveText("70");
    expect(await number.boundingBox()).toEqual(bull);
  });

  test("grow with the text size and take the safe colours, at once and as quiet as before", async ({
    page,
  }) => {
    // The number is part of the page, not of the picture.
    await drawNothing(page);
    await page.goto(scenarioUrl("leg-changed-scores", "1"));
    await waitForReady(page);
    const number = page.getByTestId("aim-points");
    // A single pays nothing here, so it is the number with the triangle down.
    const single = await page.evaluate(() => window.__oche?.boardToViewport({ x: 0, y: 70 }));
    await sendInput(page, { type: "pointer-move", x: single?.x ?? 0, y: single?.y ?? 0 });
    await advance(page, 20);
    await expect(number).toHaveText("0", SOON);
    const look = () =>
      number.evaluate((text) => {
        const group = text.parentElement;
        const mark = group?.querySelector("path");
        if (!group || !mark) throw new Error("the number has no triangle");
        const { fill, opacity } = getComputedStyle(group);
        const { height } = text.getBoundingClientRect();
        return { fill, opacity, height, mark: getComputedStyle(mark).fill };
      });
    const usual = await look();
    expect(usual).toMatchObject({ fill: "rgb(255, 128, 98)", opacity: "0.85" });
    expect(usual.mark).toBe(usual.fill);

    await page.getByTestId("settings-button").click();
    await settingsPage(page, "picture");
    await page.getByTestId("text-size").selectOption("largest");
    await page.getByTestId("safe-colours").click();
    await page.keyboard.press("Escape");
    // No time passes, so only the settings can have it drawn again.
    await advance(page, 0);
    await expect.poll(async () => (await look()).height / usual.height, SOON).toBeCloseTo(17 / 13);
    expect(await look()).toMatchObject({
      fill: "rgb(255, 124, 154)",
      mark: "rgb(255, 124, 154)",
      opacity: "0.85",
    });
  });

  test("are a hint: a run without hints doesn't show them", async ({ page }) => {
    for (const hints of [true, false]) {
      // From a page without a run: one with a run saves it again as the player leaves.
      await page.goto(scenarioUrl("board-default", "1"));
      await waitForReady(page);
      await page.evaluate(
        ([key, text]) => {
          localStorage.clear();
          localStorage.setItem(key, text);
        },
        [SAVE_KEY_PREFIX + slotFiles(RUN_SLOT).save, savedRun(hints)] as const,
      );
      await page.goto("/?seed=aim-hints");
      await waitForReady(page);
      await page.getByTestId("continue-run").click();
      await advance(page, 600);
      await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.5 });
      await advance(page, 50);
      await drawFrame(page);
      const { game, run } = await readState(page);
      expect(run).toMatchObject({ screen: null, upgrades: ["needle-point"] });
      expect(run?.stats.terms.hints).toBe(hints);
      expect(game?.phase).toBe("aiming");
      const number = page.getByTestId("aim-points");
      if (hints) await expect(number).toHaveText("50", SOON); // the bull
      await expect(number)[hints ? "toBeVisible" : "toBeHidden"](SOON);
    }
  });
});
