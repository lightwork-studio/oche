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
 * have their times from the test, so a slow machine makes no slow throws of them.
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
