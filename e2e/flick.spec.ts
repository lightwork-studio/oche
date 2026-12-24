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
 * have their times from the test, also those with the browser's own mouse (`handOn`), so a slow machine
 * makes no slow throws of them.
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

const BUTTON_BITS = { left: 1, right: 2 } as const;
type Button = keyof typeof BUTTON_BITS;

/**
 * A hand on the browser's own mouse, at `T20`. The browser holds the pointer for it as for any other, but
 * each event has its time from the test: a real hand's push doesn't get slower with the page, and one that
 * is handed over a step at a time does, by seconds where the page draws a frame a second.
 */
async function handOn(page: Page) {
  const browser = await page.context().newCDPSession(page);
  let at = { x: T20.x * 1280, y: T20.y * 720 };
  let buttons = 0;
  let atMs = 0;
  const send = (
    type: "mousePressed" | "mouseMoved" | "mouseReleased",
    button: Button | "none",
  ): Promise<unknown> =>
    browser.send("Input.dispatchMouseEvent", {
      type,
      ...at,
      button,
      buttons,
      clickCount: button === "none" ? 0 : 1,
      timestamp: atMs / 1000,
    });
  return {
    /** Presses a button. The first one is pressed now, by the page's clock, and all else goes on from there. */
    async press(button: Button = "left"): Promise<void> {
      if (buttons === 0) {
        at = { x: T20.x * 1280, y: T20.y * 720 };
        atMs = await page.evaluate(() => performance.timeOrigin + performance.now());
      } else atMs += 20;
      buttons |= BUTTON_BITS[button];
      await send("mousePressed", button);
    },
    /** Once the browser holds the pointer, pushes up by `dy` pixels in a tenth of a second. */
    async push(dy: number): Promise<void> {
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(true);
      const [from, fromMs] = [at.y, atMs + 50];
      const steps = 6;
      for (let i = 1; i <= steps; i++) {
        at = { ...at, y: from - (dy * i) / steps };
        atMs = fromMs + (100 * i) / steps;
        await send("mouseMoved", "none");
      }
    },
    async release(button: Button = "left"): Promise<void> {
      atMs += 5;
      buttons &= ~BUTTON_BITS[button];
      await send("mouseReleased", button);
    },
  };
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
    const hand = await handOn(page);
    for (let dart = 1; dart <= 3; dart++) {
      await hand.press();
      // Further than the window goes.
      await hand.push(500);
      await advance(page, 20);
      expect(await game(page)).toMatchObject({ aim, darts: { length: dart - 1 } });
      await hand.release();
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(false);
      await advance(page, 20);
      const thrown = await game(page);
      expect(thrown?.darts, `dart ${dart}`).toHaveLength(dart);
      expect(thrown?.aim).toEqual(aim);
      const { controls, input } = await readState(page);
      expect(controls?.said).toEqual({ speed: "clean", side: "clean" });
      expect(input.pointer).toEqual({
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
    const hand = await handOn(page);
    await hand.press();
    await hand.push(150);
    await page.keyboard.press("Escape");
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(false);
    await hand.release();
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
    const hand = await handOn(page);
    for (const [dart, first] of (["left", "right"] as const).entries()) {
      await mouse.move(start.x, start.y);
      await advance(page, 50);
      await hand.press(first);
      await hand.press(first === "left" ? "right" : "left");
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(true);
      expect((await readState(page)).input.buttons).toEqual([0, 2]);
      await hand.push(150);
      await hand.release("left");
      // The right one is still down.
      await expect.poll(() => held(page), { timeout: 30_000 }).toBe(false);
      await advance(page, 20);
      const state = await readState(page);
      expect(state.input.buttons).toEqual([2]);
      expect(state.controls).toMatchObject({ gripped: false, said: { speed: "clean" } });
      expect(state.game?.darts, first).toHaveLength(dart + 1);
      await hand.release("right");
      expect((await readState(page)).input.buttons).toEqual([]);
      await advance(page, 700);
    }
    // With the right one let go first, the dart stays in the hand until the left one is up.
    await mouse.move(start.x, start.y);
    await hand.press("left");
    await hand.press("right");
    await expect.poll(() => held(page), { timeout: 30_000 }).toBe(true);
    await hand.release("right");
    expect((await readState(page)).controls?.gripped).toBe(true);
    await hand.release("left");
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
    await advance(page, 600);
    await sendInput(page, { type: "pointer-down", ...T20 });
    await advance(page, 20);
    expect((await game(page))?.phase).toBe("flight");
  });
});
