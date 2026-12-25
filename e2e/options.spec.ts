import type { Page } from "@playwright/test";
import { SETTINGS_VERSION } from "../src/platform/settings";
import { focused, hold, look, PAD, plugIn, tap } from "./gamepad";
import { drawNothing } from "./gpu-work";
import {
  advance,
  drawFrame,
  expect,
  pickStyle,
  readState,
  scenarioUrl,
  sendInput,
  settingsPage,
  stableScreenshot,
  test,
  waitForReady,
} from "./support";

/**
 * The options of the player's own: other keys and buttons, the sway assist, larger writing and the
 * colour-blind safe colours, from the settings to the game and over a reload. What each does by itself is in
 * the unit tests beside `remap.ts`, `play.ts`, `palette.css` and `skins.ts`, and that every screen holds
 * the larger writing in `text-size.spec.ts`.
 */

const hint = (page: Page) => page.getByTestId("controls-hint");
const said = (page: Page) => page.getByTestId("bindings-said");

/** The colour of the double 5 on screen: a green bed on the usual board, and clear of the reticle. */
async function doubleFive(page: Page): Promise<{ green: number; blue: number }> {
  await drawFrame(page);
  const png = (await stableScreenshot(page)).toString("base64");
  return page.evaluate(async (base64) => {
    const hook = window.__oche;
    if (!hook) throw new Error("no test hook on this page");
    const image = new Image();
    image.src = `data:image/png;base64,${base64}`;
    await image.decode();
    const canvas = document.createElement("canvas");
    canvas.width = image.width;
    canvas.height = image.height;
    const ctx = canvas.getContext("2d");
    if (ctx === null) throw new Error("no 2D context");
    ctx.drawImage(image, 0, 0);
    const turn = Math.PI / 10;
    const at = hook.boardToViewport({ x: -166 * Math.sin(turn), y: 166 * Math.cos(turn) });
    const pixel = ctx.getImageData(at.x * image.width, at.y * image.height, 1, 1).data;
    return { green: pixel[1] ?? 0, blue: pixel[2] ?? 0 };
  }, png);
}

test("keys, mouse buttons and the other options are the player's to pick, and are kept", async ({
  page,
}) => {
  test.setTimeout(150_000);
  await drawNothing(page);
  await page.goto("/?seed=options");
  await waitForReady(page);
  await page.getByTestId("title-settings").click();
  await settingsPage(page, "controls");

  // A key, and what is in the way of another, in words.
  await page.getByTestId("bind-throw-hand").click();
  await expect(said(page)).toHaveText(
    "Press a key or a mouse button for Throw. Esc leaves it as it is.",
  );
  await page.keyboard.press("KeyF");
  await expect(said(page)).toHaveText("Throw is on F now.");
  await expect(page.getByTestId("bind-throw-hand")).toHaveText("F");
  await page.getByTestId("bind-reroll-hand").click();
  await page.keyboard.press("ArrowUp");
  await expect(said(page)).toHaveText("Up is always Move up. Pick another key.");
  await page.getByTestId("bind-reroll-hand").click();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("bind-reroll-hand")).toHaveText("R");
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  // A mouse button, pressed anywhere.
  await page.getByTestId("bind-breathe-hand").click();
  await said(page).click({ button: "right" });
  await expect(said(page)).toHaveText("Steady breath is on Right click now.");

  await settingsPage(page, "picture");
  await page.getByTestId("text-size").selectOption("largest");
  await expect(page.locator("[data-text-size]")).toHaveAttribute("data-text-size", "largest");
  await settingsPage(page, "game");
  await page.getByTestId("sway-assist").selectOption("strong");
  const kept = (await readState(page)).settings;
  expect(kept).toMatchObject({ textSize: "largest", swayAssist: "strong", colours: "usual" });

  await page.reload();
  await waitForReady(page);
  expect((await readState(page)).settings).toEqual(kept);
  await page.getByTestId("new-run").click();
  await pickStyle(page);
  await advance(page, 600);
  await expect(hint(page)).toHaveText(
    "Move to aim · F to throw · Hold the right button to steady your breath",
  );

  // At the oche the new ones do it, and the old ones don't.
  await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.4 });
  await page.mouse.move(640, 290);
  await page.mouse.down({ button: "right" });
  await advance(page, 500);
  expect((await readState(page)).game?.breath.steadiness).toBeGreaterThan(0.5);
  await page.mouse.up({ button: "right" });
  await page.mouse.down();
  await page.mouse.up();
  await advance(page, 50);
  expect((await readState(page)).game?.phase).toBe("aiming");
  await page.keyboard.press("KeyF");
  await advance(page, 50);
  expect((await readState(page)).game?.phase).toBe("flight");
  await advance(page, 1000);

  // One button puts them all back, and the prompts with them.
  await page.getByTestId("settings-button").click();
  await settingsPage(page, "controls");
  await page.getByTestId("bindings-reset").click();
  expect((await readState(page)).settings.bindings).toEqual({});
  await page.keyboard.press("Escape");
  await advance(page, 20);
  await expect(hint(page)).toHaveText(
    "Move to aim · Click to throw · Hold Space to steady your breath",
  );
});

test("the safe colours change the board and the HUD at once, and back", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(scenarioUrl("leg-hud", "1"));
  await waitForReady(page);
  const alarm = () =>
    page
      .getByTestId("hud")
      .evaluate((e) => getComputedStyle(e).getPropertyValue("--kit-alarm").trim());
  const [usual, before] = [await alarm(), await doubleFive(page)];
  expect(before.green).toBeGreaterThan(before.blue);
  const turn = async (): Promise<void> => {
    await page.getByTestId("settings-button").click();
    await settingsPage(page, "picture");
    await page.getByTestId("safe-colours").click();
    await page.keyboard.press("Escape");
    // It shows in the next frame, also when no time passes that would move anything.
    await advance(page, 0);
  };
  await turn();
  await expect.poll(alarm).not.toBe(usual);
  await expect
    .poll(async () => {
      const { green, blue } = await doubleFive(page);
      return blue - green;
    })
    .toBeGreaterThan(30);
  await turn();
  await expect.poll(alarm).toBe(usual);
  await expect
    .poll(async () => {
      const { green, blue } = await doubleFive(page);
      return green - blue;
    })
    .toBeGreaterThan(10);
});

test("a gamepad's buttons are changed with the gamepad", async ({ page }) => {
  test.setTimeout(120_000);
  await drawNothing(page);
  await plugIn(page);
  await page.goto(scenarioUrl("run-paused", "1"));
  await waitForReady(page);
  await tap(page, PAD.down);
  await page.getByTestId("pause-settings").click();
  await settingsPage(page, "controls");
  await page.getByTestId("bind-throw-pad").focus();
  await tap(page, PAD.a);
  await expect(said(page)).toHaveText("Press a gamepad button for Throw. Esc leaves it as it is.");
  // The bumper is the answer, and turns no page.
  await tap(page, PAD.rightBumper);
  await expect(said(page)).toHaveText("Throw is on RB now.");
  expect(await focused(page)).toBe("bind-throw-pad");
  await tap(page, PAD.b);
  await expect(page.getByTestId("settings-panel")).toBeHidden();
  await tap(page, PAD.menu);
  await advance(page, 600);
  await look(page);
  await expect(hint(page)).toContainText("RB to throw");
  await hold(page, PAD.rightTrigger);
  await advance(page, 50);
  expect((await readState(page)).game?.phase).toBe("aiming");
  await hold(page, PAD.rightTrigger, 0);
  await hold(page, PAD.rightBumper);
  await advance(page, 50);
  expect((await readState(page)).game?.phase).toBe("flight");
  await hold(page, PAD.rightBumper, 0);

  // With the settings open over the leg every button is for them: the answer, and what selects.
  await advance(page, 1500);
  await page.getByTestId("settings-button").click();
  await settingsPage(page, "controls");
  await page.getByTestId("bind-throw-pad").focus();
  const game = async () => (await readState(page)).game;
  const before = await game();
  expect(before?.phase).toBe("aiming");
  // A step hears of the button before the page does.
  const press = async (button: number): Promise<void> => {
    await hold(page, button);
    await advance(page, 50);
    await look(page);
    await hold(page, button, 0);
    await advance(page, 50);
    await look(page);
  };
  for (const [button, name] of [
    [PAD.rightTrigger, "RT"],
    [PAD.a, "A"],
  ] as const) {
    await press(PAD.a);
    await press(button);
    await expect(said(page)).toHaveText(`Throw is on ${name} now.`);
  }
  await press(PAD.a);
  await expect(said(page)).toContainText("Press a gamepad button for Throw.");
  const after = await game();
  expect(after?.phase).toBe("aiming");
  expect(after?.darts).toEqual(before?.darts);
});

test("a mouse with the breath on one button throws with the other", async ({ page }) => {
  test.setTimeout(90_000);
  await drawNothing(page);
  await page.addInitScript(() =>
    localStorage.setItem(
      "oche.settings",
      JSON.stringify({ version: 1, bindings: { breathe: { hand: "Mouse2" } } }),
    ),
  );
  await page.goto(scenarioUrl("run-no-hints", "1"));
  await waitForReady(page);
  await advance(page, 600);
  await page.mouse.move(640, 290);
  await page.mouse.down({ button: "right" });
  await advance(page, 500);
  expect((await readState(page)).game?.breath.steadiness).toBeGreaterThan(0.5);
  await page.mouse.down();
  await advance(page, 20);
  const thrown = await readState(page);
  expect(thrown.game?.phase).toBe("flight");
  expect(thrown.input.buttons).toEqual([0, 2]);
  // Whichever is let go first, the other is still held.
  await page.mouse.up({ button: "right" });
  expect((await readState(page)).input.buttons).toEqual([0]);
  await page.mouse.up();
  expect((await readState(page)).input.buttons).toEqual([]);
});

test("settings of a newer version are left as they are, and the title and the panel say so", async ({
  page,
}) => {
  const newer = JSON.stringify({ version: SETTINGS_VERSION + 1, volume: 11 });
  await page.addInitScript((text) => localStorage.setItem("oche.settings", text), newer);
  await drawNothing(page);
  await page.goto("/?seed=newer-settings");
  await waitForReady(page);
  await expect(page.getByTestId("save-notice-text")).toHaveText(
    "Your settings are from a newer version of Oche. They are kept as they are, and what you change here won't be saved.",
  );
  await page.getByTestId("save-notice-dismiss").click();
  await advance(page, 20);
  await expect(page.getByTestId("save-notice")).toBeHidden();
  await page.getByTestId("title-settings").click();
  await settingsPage(page, "sound");
  await page.getByTestId("mute").check();
  await expect(page.getByTestId("settings-not-kept")).toHaveText(
    "Your settings are from a newer version of Oche, so they are kept as they are and what you change here isn't saved.",
  );
  expect(await page.evaluate(() => localStorage.getItem("oche.settings"))).toBe(newer);
});
