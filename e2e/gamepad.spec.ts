import type { Page } from "@playwright/test";
import { nightFactor, price, reroll } from "./content";
import { connect, focused, focusShows, hold, lean, look, PAD, plugIn, tap } from "./gamepad";
import {
  advance,
  expect,
  readState,
  resizeTo,
  scenarioUrl,
  sendInput,
  test,
  waitForReady,
} from "./support";

/**
 * The game with a gamepad and nothing else: every screen from the title to the summary, with a focus
 * that always shows, and prompts that go by what the player used last. The gamepad is a made-up one
 * (`gamepad.ts`).
 */

const SIZES = [
  [1280, 720],
  [1024, 768],
  [800, 600],
  [600, 900],
] as const;

/** Longer than a screen holds a pick off for. */
const GUARD_MS = 510;

async function open(page: Page, url: string): Promise<void> {
  await plugIn(page);
  await page.goto(url);
  await waitForReady(page);
}

/** Presses the button, and expects the focus on `next` and to show there. */
async function moves(page: Page, button: number, next: string): Promise<void> {
  await tap(page, button);
  expect(await focused(page)).toBe(next);
  expect(await focusShows(page), `the focus on ${next} shows`).toBe(true);
}

const prompts = (page: Page) => page.getByTestId("pad-prompts");
const hint = (page: Page) => page.getByTestId("controls-hint");

test.describe("with a gamepad only", () => {
  test.describe.configure({ timeout: 180_000 });

  test("a run goes from the title through its first throw, the pause menu and the settings", async ({
    page,
  }) => {
    await open(page, "/?seed=pad-run");
    // Plugged in, but not used yet: the page is still the mouse's.
    await expect(prompts(page)).toBeHidden();
    await moves(page, PAD.down, "new-run");
    await moves(page, PAD.down, "seed-input");
    await expect(prompts(page)).toHaveText("ASelect");
    await moves(page, PAD.up, "new-run");
    await tap(page, PAD.a);
    await expect(page.getByTestId("style-choice")).toBeVisible();
    await expect(prompts(page)).toHaveText("ASelectBBack");
    expect(await focused(page)).toBe("style-house-darts");

    // Back and forth, then the night, the hints and the darts.
    await tap(page, PAD.b);
    await expect(page.getByTestId("title-name")).toBeVisible();
    expect(await focused(page)).toBe("new-run");
    await tap(page, PAD.a);
    await advance(page, GUARD_MS);
    await moves(page, PAD.up, "night-tuesday");
    await moves(page, PAD.right, "night-thursday");
    await tap(page, PAD.a);
    await expect(page.getByTestId("night-thursday")).toHaveAttribute("aria-pressed", "true");
    await moves(page, PAD.right, "night-saturday");
    await moves(page, PAD.right, "hints");
    await tap(page, PAD.a);
    await expect(page.getByTestId("hints")).not.toBeChecked();
    await expect(page.getByTestId("night-factor")).toHaveText(nightFactor("thursday", false));
    await moves(page, PAD.left, "night-saturday");
    await moves(page, PAD.left, "night-thursday");
    await moves(page, PAD.left, "night-tuesday");
    await moves(page, PAD.down, "style-house-darts");
    await tap(page, PAD.a);
    await advance(page, 20);
    expect((await readState(page)).run).toMatchObject({ seed: "pad-run", screen: null, leg: 0 });

    // At the oche: the stick aims from where the aim is and leaves it there.
    await expect(hint(page)).toHaveText(
      "Left stick to aim · RT to throw · Hold LT to steady your breath",
    );
    await expect(prompts(page)).toBeHidden();
    await advance(page, GUARD_MS);
    const before = (await readState(page)).game?.aim;
    await lean(page, 0, 1);
    await advance(page, 250);
    await lean(page, 0, 0);
    await advance(page, 50);
    const aim = (await readState(page)).game?.aim;
    expect((aim?.y ?? 0) - (before?.y ?? 0)).toBeGreaterThan(60);
    expect(aim?.x).toBeCloseTo(before?.x ?? 0, 6);
    await hold(page, PAD.leftTrigger);
    await advance(page, 500);
    expect((await readState(page)).game?.breath.steadiness).toBeGreaterThan(0.5);
    expect((await readState(page)).game?.aim).toEqual(aim);
    await hold(page, PAD.rightTrigger);
    await advance(page, 50);
    expect((await readState(page)).game?.phase).toBe("flight");
    // Held down it throws once.
    await advance(page, 1500);
    expect((await readState(page)).game?.dartsLeft).toBe(2);
    await hold(page, PAD.rightTrigger, 0);
    await hold(page, PAD.leftTrigger, 0);

    await tap(page, PAD.menu);
    expect((await readState(page)).run?.paused).toBe(true);
    expect(await focused(page)).toBe("resume");
    expect(await focusShows(page)).toBe(true);
    await moves(page, PAD.down, "pause-settings");
    await tap(page, PAD.a);
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    expect(await focused(page)).toBe("volume");
    expect(await focusShows(page)).toBe(true);
    const volume = await page.getByTestId("volume").inputValue();
    await tap(page, PAD.left);
    expect(Number(await page.getByTestId("volume").inputValue())).toBe(Number(volume) - 5);
    for (const next of ["volume-effects", "volume-music", "volume-crowd", "mute"])
      await moves(page, PAD.down, next);
    // The bumpers turn the pages from anywhere, and the prompts say so.
    await expect(prompts(page)).toHaveText("LB RBPageASelectBBack");
    await tap(page, PAD.rightBumper);
    expect(await focused(page)).toBe("settings-tab-picture");
    await tap(page, PAD.rightBumper);
    expect(await focused(page)).toBe("settings-tab-game");
    await moves(page, PAD.down, "flick");
    await tap(page, PAD.a);
    expect((await readState(page)).settings.throwing).toBe("flick");
    await tap(page, PAD.b);
    await expect(page.getByTestId("settings-panel")).toBeHidden();
    expect((await readState(page)).run?.paused).toBe(true);
    await tap(page, PAD.menu);
    expect((await readState(page)).run?.paused).toBe(false);
    await expect(hint(page)).toContainText("Flick the right stick up to throw");
  });

  test("the shop is bought from, rerolled and left", async ({ page }) => {
    await open(page, scenarioUrl("run-shop", "1"));
    await expect(page.getByTestId("shop")).toBeVisible({ timeout: 30_000 });
    await moves(page, PAD.down, "shop-buy-3");
    await advance(page, GUARD_MS);
    // The key caps say the gamepad's buttons.
    const cap = (id: string) =>
      page
        .getByTestId(id)
        .locator(".hud-key")
        .evaluate((e) => getComputedStyle(e, "::after").content);
    expect(await cap("shop-reroll")).toBe('"X"');
    expect(await cap("shop-continue")).toBe('"Y"');
    const gold = Number(await page.getByTestId("shop-gold").textContent());
    const cost = price((await readState(page)).run?.shop?.offers[2]?.id ?? "");
    await tap(page, PAD.a);
    await advance(page, 20);
    // It is sold, and something near it has the focus now.
    await look(page);
    expect((await readState(page)).hud?.screen).toMatchObject({ kind: "shop" });
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - cost));
    expect(await focused(page)).toMatch(/^shop-/);
    expect(await focusShows(page)).toBe(true);
    await tap(page, PAD.x);
    await advance(page, 20);
    await expect(page.getByTestId("shop-gold")).toHaveText(String(gold - cost - reroll(0)));
    expect(await focusShows(page)).toBe(true);
    await tap(page, PAD.y);
    await advance(page, 20);
    expect((await readState(page)).run).toMatchObject({ screen: null, leg: 1 });
  });

  test("an opponent's card is picked, and a boss stepped up to", async ({ page }) => {
    await open(page, scenarioUrl("run-choice", "1"));
    await moves(page, PAD.left, "card-riskier");
    await moves(page, PAD.right, "card-safer");
    await advance(page, GUARD_MS);
    await tap(page, PAD.a);
    await advance(page, 20);
    expect((await readState(page)).run).toMatchObject({ screen: null, leg: 3 });

    await page.goto(scenarioUrl("boss-back-room", "1"));
    await waitForReady(page);
    await advance(page, GUARD_MS);
    await tap(page, PAD.down);
    expect(await focusShows(page)).toBe(true);
    await tap(page, PAD.a);
    await advance(page, 20);
    expect((await readState(page)).run?.screen).toBeNull();
  });

  test("a lost leg is played again from its result card", async ({ page }) => {
    await open(page, scenarioUrl("run-spare-leg", "1"));
    await advance(page, 4000);
    await tap(page, PAD.down);
    expect(await focused(page)).toBe("result-action");
    expect(await focusShows(page)).toBe(true);
    await tap(page, PAD.a);
    await advance(page, 20);
    expect((await readState(page)).game).toMatchObject({ phase: "aiming", scores: [501, 501] });
  });

  test("the record book's pages turn and scroll, and the summary goes back to the title", async ({
    page,
  }) => {
    await open(page, scenarioUrl("record-book", "1"));
    await tap(page, PAD.rightBumper);
    expect(await focused(page)).toBe("book-tab-unlocks");
    await expect(prompts(page)).toHaveText("LB RBPageASelectBBack");
    await tap(page, PAD.rightBumper);
    expect(await focused(page)).toBe("book-tab-achievements");
    await tap(page, PAD.leftBumper);
    expect(await focused(page)).toBe("book-tab-unlocks");
    expect(await focusShows(page)).toBe(true);
    await tap(page, PAD.b);
    await advance(page, 20);
    await expect(page.getByTestId("title-name")).toBeVisible();

    await page.goto(scenarioUrl("run-summary", "1"));
    await waitForReady(page);
    await moves(page, PAD.right, "summary-new-run");
    await advance(page, GUARD_MS);
    await tap(page, PAD.b);
    await advance(page, 20);
    expect((await readState(page)).run?.screen).toBe("title");
  });

  for (const scenario of ["run-summary-earned", "run-first-shop", "boss-league-final"]) {
    test(`a notice over ${scenario} is reached and put away, by gamepad and by arrow keys`, async ({
      page,
    }) => {
      await page.addInitScript(() =>
        localStorage.setItem("oche.settings", JSON.stringify({ version: 99 })),
      );
      const presses = {
        gamepad: {
          ways: [PAD.down, PAD.left].map((to) => () => tap(page, to)),
          use: () => tap(page, PAD.a),
        },
        keys: {
          ways: ["ArrowDown", "ArrowLeft"].map((to) => () => page.keyboard.press(to)),
          use: () => page.keyboard.press("Enter"),
        },
      };
      const notice = page.getByTestId("save-notice");
      const screen = page.getByTestId(scenario === "run-first-shop" ? "shop" : "run-screen");
      for (const [by, { ways, use }] of Object.entries(presses)) {
        await open(page, scenarioUrl(scenario, "1"));
        await advance(page, GUARD_MS);
        for (const [width, height] of SIZES) {
          await resizeTo(page, { width, height });
          await look(page);
          await expect(notice).toBeVisible();
          // Up and down, or along the row: it stands under some screens and beside others.
          for (const go of ways) {
            for (let i = 0; i < 9; i++) {
              if ((await focused(page)) === "save-notice-dismiss") break;
              await go();
            }
          }
          const where = `${by}, ${width}×${height}`;
          expect(await focused(page), where).toBe("save-notice-dismiss");
          expect(await focusShows(page), where).toBe(true);
        }
        await use();
        await look(page);
        await expect(notice).toBeHidden();
        // It pressed nothing else.
        await expect(screen).toBeVisible();
      }
    });
  }

  for (const scenario of ["run-summary-earned", "run-first-shop", "boss-league-final"]) {
    for (const way of ["gamepad", "Enter", "Enter, with no focus before"] as const) {
      test(`a second press right after a notice's OK does nothing on ${scenario}: ${way}`, async ({
        page,
      }) => {
        await page.addInitScript(() =>
          localStorage.setItem("oche.settings", JSON.stringify({ version: 99 })),
        );
        await open(page, scenarioUrl(scenario, "1"));
        await advance(page, GUARD_MS);
        // The page's clock stands still but for this, since a busy PC would stretch it.
        let now = await page.evaluate(() => performance.now());
        const wait = async (ms: number): Promise<void> => {
          now += ms;
          await page.evaluate((at) => {
            performance.now = () => at;
          }, now);
        };
        await wait(0);
        const pad = way === "gamepad";
        const press = async (): Promise<void> => {
          if (pad) await tap(page, PAD.a);
          else await page.keyboard.press("Enter");
          await look(page);
        };
        const state = async () => {
          const { run } = await readState(page);
          return { id: run?.id, screen: run?.screen, upgrades: run?.upgrades, shop: run?.shop };
        };
        const OK = "save-notice-dismiss";
        let from: string | null = null;
        if (way === "Enter, with no focus before") {
          expect(await focused(page)).toBeNull();
          await page.getByTestId(OK).focus();
          await look(page);
        } else {
          for (const [button, key] of [
            [PAD.down, "ArrowDown"],
            [PAD.left, "ArrowLeft"],
          ] as const) {
            for (let i = 0; i < 9 && (await focused(page)) !== OK; i++) {
              from = await focused(page);
              if (pad) await tap(page, button);
              else await page.keyboard.press(key);
              await look(page);
            }
          }
          expect(from).not.toBeNull();
        }
        expect(await focused(page)).toBe(OK);
        const before = await state();
        await press();
        await expect(page.getByTestId("save-notice")).toBeHidden();
        expect(await focused(page)).toBe(from);
        for (const ms of [100, 500]) {
          await wait(ms);
          await press();
          expect(await state(), `${ms} ms later`).toEqual(before);
          expect(await focused(page)).toBe(from);
        }
        // Later it is a press of its own. With no focus, Enter isn't a way on from the summary.
        await wait(200);
        await press();
        if (scenario === "run-summary-earned" && from === null) return;
        expect(await state()).not.toEqual(before);
      });
    }
  }

  for (const way of ["gamepad", "keys"] as const) {
    test(`a press soon after a notice's OK counts once the focus was moved: ${way}`, async ({
      page,
    }) => {
      await page.addInitScript(() =>
        localStorage.setItem("oche.settings", JSON.stringify({ version: 99 })),
      );
      await open(page, scenarioUrl("run-summary-earned", "1"));
      await advance(page, GUARD_MS);
      await page.evaluate(() => {
        const at = performance.now();
        performance.now = () => at;
      });
      const go = async (button: number, key: string): Promise<void> => {
        if (way === "gamepad") await tap(page, button);
        else await page.keyboard.press(key);
        await look(page);
      };
      await go(PAD.down, "ArrowDown");
      expect(await focused(page)).toBe("summary-new-run");
      await go(PAD.left, "ArrowLeft");
      expect(await focused(page)).toBe("save-notice-dismiss");
      await go(PAD.a, "Enter");
      await expect(page.getByTestId("save-notice")).toBeHidden();
      await go(PAD.right, "ArrowRight");
      expect(await focused(page)).toBe("main-menu");
      await go(PAD.a, "Enter");
      expect((await readState(page)).run?.screen).toBe("title");
    });
  }

  test("the prompts go by what was used last, and by whose gamepad it is", async ({ page }) => {
    await plugIn(page, "Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)");
    await page.goto(scenarioUrl("run-no-hints", "1"));
    await waitForReady(page);
    await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.5 });
    await advance(page, 50);
    await expect(hint(page)).toContainText("Click to throw");
    await lean(page, 1, 0);
    await advance(page, 50);
    await lean(page, 0, 0);
    await advance(page, 50);
    await look(page);
    await expect(hint(page)).toContainText("R2 to throw");
    await sendInput(page, { type: "pointer-move", x: 0.45, y: 0.5 });
    await advance(page, 50);
    await look(page);
    await expect(hint(page)).toContainText("Click to throw");
    expect((await readState(page)).controls).toMatchObject({ device: "mouse", pad: "playstation" });
  });

  test("the game pauses when the gamepad in use goes, and not when an idle one does", async ({
    page,
  }) => {
    await open(page, scenarioUrl("run-no-hints", "1"));
    await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.5 });
    await advance(page, 50);
    await connect(page, false);
    await look(page);
    expect((await readState(page)).run?.paused).toBe(false);
    await connect(page, true);
    await lean(page, 1, 0);
    await advance(page, 50);
    await connect(page, false);
    await look(page);
    expect((await readState(page)).run?.paused).toBe(true);
  });

  test("a throttle and pedals move neither the focus nor the aim", async ({ page }) => {
    for (const [name, axes] of [
      ["Pedals", [0, -1, 0]],
      ["Throttle", [-1, -1, 0, 0]],
    ] as const) {
      await plugIn(page, name, { axes });
      await page.goto("/?seed=throttle");
      await waitForReady(page);
      const start = await focused(page);
      for (let i = 0; i < 20; i++) await advance(page, 100);
      expect(await focused(page), name).toBe(start);
      await expect(prompts(page), name).toBeHidden();
    }

    await page.goto(scenarioUrl("run-no-hints", "1"));
    await waitForReady(page);
    await sendInput(page, { type: "pointer-move", x: 0.5, y: 0.5 });
    await advance(page, 50);
    const before = await readState(page);
    expect(before.controls).toMatchObject({ device: "mouse" });
    await sendInput(page, { type: "pointer-move", x: 0.55, y: 0.4 });
    await advance(page, 500);
    const to = (await readState(page)).game?.aim ?? { x: 0, y: 0 };
    expect(to.x).toBeGreaterThan((before.game?.aim.x ?? 0) + 10);
    expect(to.y).toBeGreaterThan((before.game?.aim.y ?? 0) + 10);
  });

  for (const scenario of [
    "run-shop",
    "run-shop-full",
    "run-choice",
    "style-choice",
    "run-paused",
  ]) {
    test(`the prompts cover no control of ${scenario} at any size`, async ({ page }) => {
      await open(page, scenarioUrl(scenario, "1"));
      await tap(page, PAD.down);
      for (const [width, height] of SIZES) {
        await resizeTo(page, { width, height });
        await look(page);
        await expect(prompts(page)).toBeVisible();
        const covered = await page.evaluate(() => {
          const bar = document
            .querySelector('[data-testid="pad-prompts"]')
            ?.getBoundingClientRect();
          if (bar === undefined) throw new Error("no prompts on the page");
          return [...document.querySelectorAll("button, input")]
            .filter((e) => e.getClientRects().length > 0 && !e.closest("[hidden]"))
            .filter((e) => {
              const b = e.getBoundingClientRect();
              return (
                b.left < bar.right && b.right > bar.left && b.top < bar.bottom && b.bottom > bar.top
              );
            })
            .map((e) => e.getAttribute("data-testid"));
        });
        expect(covered, `${width}×${height}`).toEqual([]);
      }
    });
  }
});
