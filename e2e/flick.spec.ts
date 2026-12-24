import type { Page } from "@playwright/test";
import {
  advance,
  drawFrame,
  expect,
  pickStyle,
  readState,
  sendInput,
  settingsPage,
  test,
  waitForReady,
} from "./support";

/**
 * The Flick controls in the page: switched on in the settings, a push of the mouse throws. The pushes
 * have their times from the test, so a slow machine makes no slow throws of them. Those with the browser's
 * own mouse, which it holds in place, are as slow as the machine, so they are only checked for the throw.
 */

/** Where the treble 20 is in the window, about. */
const T20 = { x: 0.5, y: 0.4 };

async function atTheOche(page: Page): Promise<void> {
  await page.setViewportSize({ width: 1280, height: 720 });
  await page.goto("/?seed=flick");
  await waitForReady(page);
  await page.getByTestId("title-settings").click();
  await settingsPage(page, "game");
  await page.getByTestId("flick").click();
  await page.keyboard.press("Escape");
  await page.getByTestId("new-run").click();
  await pickStyle(page);
  await advance(page, 600);
  await sendInput(page, { type: "pointer-move", ...T20 });
  await advance(page, 50);
}

let clock = 1000;
/**
 * Presses at `T20`, pushes the mouse by `dx`, `dy` window heights (up counts up) over `ms`, and lets go
 * at once or `restMs` later.
 */
async function push(page: Page, dx: number, dy: number, ms: number, restMs = 0): Promise<void> {
  clock += 10_000;
  await sendInput(page, { type: "pointer-down", ...T20, atMs: clock });
  await advance(page, 50);
  const steps = 12;
  let at = { ...T20 };
  for (let i = 1; i <= steps; i++) {
    at = { x: T20.x + ((dx * 9) / 16) * (i / steps), y: T20.y - dy * (i / steps) };
    await sendInput(page, { type: "pointer-move", ...at, atMs: clock + 50 + (ms * i) / steps });
  }
  await sendInput(page, { type: "pointer-up", ...at, atMs: clock + 50 + ms + restMs });
  await advance(page, 20);
}

const game = async (page: Page) => (await readState(page)).game;

const held = (page: Page) => page.evaluate(() => document.pointerLockElement !== null);

/** Grips with the browser's own mouse at `T20` and pushes it up by `dy` pixels. It is still held then. */
async function gripAndPush(page: Page, dy: number): Promise<void> {
  await page.mouse.down();
  await expect.poll(() => held(page), { timeout: 30_000 }).toBe(true);
  await page.mouse.move(T20.x * 1280, T20.y * 720 - dy, { steps: 6 });
}

test.describe("the Flick controls", () => {
  test.describe.configure({ timeout: 120_000 });

  test("a quick straight push throws at the aim, which stands still until then", async ({
    page,
  }) => {
    await atTheOche(page);
    const hint = page.getByTestId("controls-hint");
    await drawFrame(page);
    await expect(hint).toContainText("Hold the button, push up and let go to throw");
    const aim = (await game(page))?.aim;
    await push(page, 0, 0.2, 80);
    const thrown = await game(page);
    expect(thrown?.phase).toBe("flight");
    expect(thrown?.aim).toEqual(aim);
    await drawFrame(page);
    await expect(hint).toHaveText("Clean throw");
    expect((await readState(page)).controls?.said).toEqual({ speed: "clean", side: "clean" });
    // The dart goes where a click would have sent it: to the reticle, but for the hand's own scatter.
    const [dart] = thrown?.darts ?? [];
    expect(Math.hypot((dart?.x ?? 0) - (aim?.x ?? 0), (dart?.y ?? 0) - (aim?.y ?? 0))).toBeLessThan(
      40,
    );
    // The mouse is well above the board's middle now, and the aim still isn't.
    await advance(page, 1000);
    expect((await game(page))?.aim.y).toBeCloseTo(aim?.y ?? 0, 0);
  });

  test("a slow push drops, a leaning one strays to its side, and the line says so", async ({
    page,
  }) => {
    await atTheOche(page);
    await push(page, 0, 0.2, 600);
    expect((await readState(page)).controls?.said).toMatchObject({ speed: "soft" });
    const [soft] = (await game(page))?.darts ?? [];
    const { aim } = (await game(page)) ?? { aim: { x: 0, y: 0 } };
    expect(soft?.y).toBeLessThan(aim.y - 5);
    await drawFrame(page);
    await expect(page.getByTestId("controls-hint")).toHaveText("Soft: the dart drops");

    await advance(page, 1000);
    await push(page, 0.12, 0.2, 80);
    expect((await readState(page)).controls?.said).toEqual({ speed: "clean", side: "right" });
    const right = (await game(page))?.darts.at(-1);
    expect(right?.x).toBeGreaterThan(5);
  });

  test("a click, a drawn-back push and one that is taken back throw nothing", async ({ page }) => {
    await atTheOche(page);
    await push(page, 0, 0, 30);
    expect((await readState(page)).controls?.said).toBe("short");
    await push(page, 0, -0.2, 80);
    expect(await game(page)).toMatchObject({ phase: "aiming", dartsLeft: 3, darts: [] });
  });

  test("says how a flick went only when it threw a dart", async ({ page }) => {
    await atTheOche(page);
    await push(page, 0.12, 0.2, 80);
    const said = (await readState(page)).controls?.said;
    expect(said).toMatchObject({ side: "right" });
    expect((await game(page))?.phase).toBe("flight");
    // Another one while that dart is in the air throws nothing.
    await push(page, 0, 0.2, 80);
    expect((await game(page))?.darts).toHaveLength(1);
    expect((await readState(page)).controls?.said).toEqual(said);
    // Nor on the opponent's turn.
    await advance(page, 1000);
    for (let dart = 0; dart < 2; dart++) {
      await push(page, 0, 0.2, 80);
      await advance(page, 1700);
    }
    expect((await game(page))?.turn).toBe(1);
    await push(page, 0, 0.2, 80);
    expect((await readState(page)).controls?.said).toBeNull();
  });

  test("the browser holds the mouse for the push and has it back in its place, dart after dart", async ({
    page,
  }) => {
    await atTheOche(page);
    await page.mouse.move(T20.x * 1280, T20.y * 720);
    await advance(page, 50);
    const aim = (await game(page))?.aim;
    for (let dart = 1; dart <= 3; dart++) {
      // Further than the window goes.
      await gripAndPush(page, 500);
      await advance(page, 20);
      expect(await game(page)).toMatchObject({ aim, darts: { length: dart - 1 } });
      await page.mouse.up();
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(false);
      await advance(page, 20);
      const thrown = await game(page);
      expect(thrown?.darts, `dart ${dart}`).toHaveLength(dart);
      expect(thrown?.aim).toEqual(aim);
      expect((await readState(page)).input.pointer).toEqual({
        x: expect.closeTo(T20.x, 3),
        y: expect.closeTo(T20.y, 3),
      });
      // A browser that is told where its mouse is has it at the end of the push. A real one hasn't moved.
      await page.mouse.move(T20.x * 1280, T20.y * 720);
      await advance(page, 700);
    }
  });

  test("Escape takes a push back, and only that", async ({ page }) => {
    await atTheOche(page);
    await page.mouse.move(T20.x * 1280, T20.y * 720);
    await advance(page, 50);
    const aim = (await game(page))?.aim;
    await gripAndPush(page, 150);
    await page.keyboard.press("Escape");
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(false);
    await page.mouse.up();
    await advance(page, 20);
    const state = await readState(page);
    expect(state.game).toMatchObject({ phase: "aiming", dartsLeft: 3, aim });
    expect(state.controls).toMatchObject({ gripped: false, said: null });
    expect(state.run?.paused).toBe(false);
    await page.keyboard.press("Escape");
    expect((await readState(page)).run?.paused).toBe(true);
    // Paused, a press beside the menu grips nothing.
    await advance(page, 20);
    await page.mouse.move(40, 300);
    await page.mouse.down();
    await drawFrame(page);
    expect(await held(page)).toBe(false);
    await page.mouse.up();
  });

  test("left and right together let go of the mouse with the left one, in either order", async ({
    page,
  }) => {
    await atTheOche(page);
    const { mouse } = page;
    const start = { x: T20.x * 1280, y: T20.y * 720 };
    for (const [dart, first] of (["left", "right"] as const).entries()) {
      await mouse.move(start.x, start.y);
      await advance(page, 50);
      await mouse.down({ button: first });
      await mouse.down({ button: first === "left" ? "right" : "left" });
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(true);
      expect((await readState(page)).input.buttons).toEqual([0, 2]);
      await mouse.move(start.x, start.y - 150, { steps: 6 });
      await mouse.up({ button: "left" });
      // The right one is still down.
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(false);
      await advance(page, 20);
      const state = await readState(page);
      expect(state.input.buttons).toEqual([2]);
      expect(state.controls?.gripped).toBe(false);
      expect(state.game?.darts, first).toHaveLength(dart + 1);
      await mouse.up({ button: "right" });
      expect((await readState(page)).input.buttons).toEqual([]);
      await advance(page, 700);
    }
    // With the right one let go first, the dart stays in the hand until the left one is up.
    await mouse.move(start.x, start.y);
    await mouse.down();
    await mouse.down({ button: "right" });
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(true);
    await mouse.up({ button: "right" });
    expect((await readState(page)).controls?.gripped).toBe(true);
    await mouse.up();
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(false);
    const { input, controls } = await readState(page);
    expect(input.buttons).toEqual([]);
    expect(controls?.gripped).toBe(false);
  });

  test("a click with the other controls never holds the mouse", async ({ page }) => {
    await page.goto("/?seed=click");
    await waitForReady(page);
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await advance(page, 600);
    await page.mouse.move(640, 300);
    await page.evaluate(() => {
      const asked = window as unknown as { asked: number };
      asked.asked = 0;
      Element.prototype.requestPointerLock = () => {
        asked.asked++;
        return Promise.resolve();
      };
    });
    await page.mouse.down();
    await advance(page, 20);
    await page.mouse.up();
    expect((await game(page))?.phase).toBe("flight");
    expect(await page.evaluate(() => (window as unknown as { asked: number }).asked)).toBe(0);
  });

  test("is still on after a reload, and off again when switched off", async ({ page }) => {
    await atTheOche(page);
    await page.reload();
    await waitForReady(page);
    expect((await readState(page)).settings.throwing).toBe("flick");
    await page.getByTestId("continue-run").click();
    await advance(page, 600);
    await push(page, 0, 0.2, 80);
    expect((await game(page))?.phase).toBe("flight");
    await advance(page, 1000);
    await page.getByTestId("settings-button").click();
    await settingsPage(page, "game");
    await page.getByTestId("flick").click();
    await page.keyboard.press("Escape");
    await advance(page, 50);
    await sendInput(page, { type: "pointer-down", ...T20 });
    await advance(page, 20);
    expect((await game(page))?.phase).toBe("flight");
  });
});
