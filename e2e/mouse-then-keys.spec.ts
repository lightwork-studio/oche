import type { Locator, Page } from "@playwright/test";
import { focused, hold, look, PAD, plugIn, tap } from "./gamepad";
import { advance, drawFrame, expect, readState, scenarioUrl, test, waitForReady } from "./support";

/**
 * A click with the mouse and then Enter: the key goes on from the screen, as it says there, and never presses
 * what stands where the click was. A hand holds the button for a few frames, so these clicks do too.
 */

/** Longer than a screen holds a pick off for. */
const GUARD_MS = 510;

async function clickSlowly(page: Page, control: Locator): Promise<void> {
  const box = await control.boundingBox();
  if (box === null) throw new Error("nothing to click");
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await advance(page, 20);
  await drawFrame(page);
  await page.mouse.up();
  await advance(page, 20);
  await drawFrame(page);
}

async function open(page: Page, scenario: string): Promise<void> {
  await page.goto(scenarioUrl(scenario, "1"));
  await waitForReady(page);
  await advance(page, GUARD_MS);
}

/** Pawns the first upgrade, which asks first. */
async function pawnFirst(page: Page): Promise<void> {
  await clickSlowly(page, page.getByTestId("shop-sell-0"));
  // Longer than the system takes two clicks for one.
  await page.waitForTimeout(600);
  await clickSlowly(page, page.getByTestId("shop-sell-0"));
}

const upgrades = async (page: Page) => (await readState(page)).run?.upgrades ?? [];

/** Presses Enter and expects the shop to be left with `kept`. */
async function leavesTheShop(page: Page, kept: readonly string[]): Promise<void> {
  expect(await focused(page)).toBeNull();
  await page.keyboard.press("Enter");
  await advance(page, 20);
  const { run } = await readState(page);
  expect(run?.upgrades).toEqual(kept);
  expect(run?.screen).not.toBe("shop");
}

test.describe("Enter after a click with the mouse", () => {
  test.describe.configure({ timeout: 120_000 });

  test("leaves the shop, and buys nothing more", async ({ page }) => {
    await open(page, "run-shop");
    const before = await upgrades(page);
    await clickSlowly(page, page.locator('[data-testid^="shop-buy-"]:not([disabled])').first());
    const bought = await upgrades(page);
    expect(bought).toHaveLength(before.length + 1);
    await leavesTheShop(page, bought);
  });

  test("leaves the shop, and Select on a key of its own sells nothing more", async ({ page }) => {
    const bindings = { confirm: { hand: "KeyG" } };
    await page.addInitScript(
      (settings) => localStorage.setItem("oche.settings", settings),
      JSON.stringify({ version: 1, bindings }),
    );
    await open(page, "run-shop");
    const buy = page.locator('[data-testid^="shop-buy-"]:not([disabled])');
    // The key does buy what has the focus, which then stays there.
    await buy.first().focus();
    await look(page);
    await page.keyboard.press("KeyG");
    await advance(page, 20);
    await look(page);
    const first = await upgrades(page);
    expect(await focused(page)).toMatch(/^shop-/);
    await pawnFirst(page);
    const kept = await upgrades(page);
    expect(kept).toHaveLength(first.length - 1);
    expect(await focused(page)).toBeNull();
    await page.keyboard.press("KeyG");
    await advance(page, 20);
    await look(page);
    expect(await upgrades(page)).toEqual(kept);
    expect((await readState(page)).run?.screen).toBe("shop");
    await leavesTheShop(page, kept);
  });

  test("leaves the shop, and sells nothing more", async ({ page }) => {
    await open(page, "run-shop-full");
    await pawnFirst(page);
    const kept = await upgrades(page);
    expect(kept).toHaveLength(3);
    await leavesTheShop(page, kept);
  });

  test("leaves the shop after a reroll, which can be out of reach then", async ({ page }) => {
    await open(page, "run-shop");
    const before = await upgrades(page);
    const reroll = page.getByTestId("shop-reroll");
    while (await reroll.isEnabled()) await clickSlowly(page, reroll);
    await leavesTheShop(page, before);
  });

  test("starts the run after the night and the hints were set", async ({ page }) => {
    await open(page, "style-choice");
    await clickSlowly(page, page.getByTestId("night-thursday"));
    // The switch, and its name beside it, which works it too.
    for (const id of ["hints", "hints-label", "hints"]) {
      await clickSlowly(page, page.getByTestId(id));
      expect(await focused(page), id).toBeNull();
    }
    await expect(page.getByTestId("hints")).not.toBeChecked();
    await page.keyboard.press("Enter");
    await advance(page, 20);
    const { run } = await readState(page);
    expect(run?.screen).toBeNull();
    expect(run?.stats.terms).toMatchObject({ tier: "thursday", hints: false });
  });

  test("goes on from a leg's result, but not at once or with a key held since", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("run-spare-leg", "1"));
    await waitForReady(page);
    const phase = async () => (await readState(page)).game?.phase;
    // The mouse was the last thing used, and the key is down as the leg ends.
    await page.mouse.click(640, 250);
    await page.keyboard.down("Enter");
    for (let i = 0; i < 400 && (await phase()) !== "leg-over"; i++) await advance(page, 20);
    await drawFrame(page);
    await expect(page.getByTestId("result-action")).toHaveText("Play it again");
    // A click with the mouse there leaves nothing in the focus.
    expect(await focused(page)).toBeNull();
    await page.keyboard.up("Enter");
    await page.keyboard.press("Enter");
    await advance(page, 20);
    expect(await phase()).toBe("leg-over");

    // Past the guard, a key that repeats since before is still no press.
    await page.keyboard.down("Enter");
    await advance(page, GUARD_MS);
    await page.keyboard.down("Enter");
    await page.keyboard.up("Enter");
    await advance(page, 20);
    expect(await phase()).toBe("leg-over");

    // The press that closes the pause menu over it doesn't go on, nor one right after.
    await page.keyboard.press("Escape");
    await look(page);
    await expect(page.getByTestId("resume")).toBeFocused();
    await page.keyboard.press("Enter");
    await look(page);
    await expect(page.getByTestId("resume")).toBeHidden();
    await page.keyboard.press("Enter");
    await advance(page, 20);
    expect(await phase()).toBe("leg-over");

    // A click beside the card doesn't go on, and Enter after it does.
    await advance(page, GUARD_MS);
    await page.mouse.click(640, 30);
    await look(page);
    expect(await phase()).toBe("leg-over");
    await page.keyboard.press("Enter");
    await advance(page, 20);
    expect(await phase()).toBe("aiming");
  });

  test("picks no card and no page that was only clicked beside", async ({ page }) => {
    await open(page, "run-choice");
    const title = page.getByTestId("screen-title");
    await clickSlowly(page, title);
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await expect(title).toBeVisible();
    await expect(page.getByTestId("opponent-cards")).toBeVisible();
  });

  test("with the keys or a gamepad the focus stays where something was bought", async ({
    page,
  }) => {
    await plugIn(page);
    await open(page, "run-shop");
    const buy = page.locator('[data-testid^="shop-buy-"]:not([disabled])').first();
    const before = await upgrades(page);
    await buy.focus();
    await look(page);
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await look(page);
    expect(await upgrades(page)).toHaveLength(before.length + 1);
    expect(await focused(page)).toMatch(/^shop-/);
    await tap(page, PAD.down);
    await hold(page, PAD.down, 0);
    expect(await focused(page)).toMatch(/^shop-/);
  });
});
