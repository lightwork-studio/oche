import type { Page } from "@playwright/test";
import type { DisplayState } from "../src/platform/desktop";
import { runScore } from "./content";
import { focused, focusShows, look, PAD, plugIn, tap } from "./gamepad";
import { advance, expect, pickStyle, readState, scenarioUrl, test, waitForReady } from "./support";

/**
 * The daily run in the menus: started, stopped and gone on with beside the other run, its summary and its
 * days in the record book, with the mouse, the keyboard and a gamepad. `src/render/daily-game.test.ts` has
 * its rules, and `text-size.spec.ts` checks that what it says fits.
 */

/** Longer than a screen holds a press off for. */
const GUARD_MS = 510;

/** Opens the game at `time` on the player's clock, which stands still until a test sets it again. */
async function openAt(page: Page, time: Date): Promise<void> {
  await page.clock.setFixedTime(time);
  await page.goto("/?seed=other-run");
  await waitForReady(page);
}

const run = async (page: Page) => (await readState(page)).run;
const line = (page: Page) => page.getByTestId("daily-line");

/** Leaves the run at the oche for the title, with the mouse. */
async function quit(page: Page): Promise<void> {
  await advance(page, GUARD_MS);
  await page.keyboard.press("Escape");
  await advance(page, 20);
  await page.getByTestId("quit-to-menu").click();
  await advance(page, GUARD_MS);
  await expect(page.getByTestId("title")).toBeVisible();
}

test.describe("the daily run", () => {
  // Room for one slow frame or two on top of what a test takes.
  test.describe.configure({ timeout: 120_000 });

  test("and the other run wait for each other, with the mouse and over a reload", async ({
    page,
  }) => {
    await openAt(page, new Date(2026, 11, 24, 20));
    await expect(line(page)).toHaveText("24 December");
    await expect(page.getByTestId("daily-safe")).toBeHidden();

    // It starts at once, with no style to pick.
    await page.getByTestId("daily-run").click();
    await advance(page, 20);
    expect(await run(page)).toMatchObject({ screen: null, number: 1, seed: "daily-2026-12-24" });
    await expect(page.getByTestId("run-night")).toHaveText("Daily run");
    await advance(page, GUARD_MS);
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await expect(page.getByTestId("pause-line")).toContainText("The daily run of 24 December. ");
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await quit(page);
    await expect(line(page)).toHaveText("24 December · on leg 1 of 13");
    await expect(page.getByTestId("continue-run")).toBeHidden();

    // Another run starts beside it, and nothing asks about it.
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    expect(await run(page)).toMatchObject({ screen: null, number: 2, seed: "other-run" });
    await quit(page);
    await page.reload();
    await waitForReady(page);
    await expect(page.getByTestId("daily-safe")).toHaveText(
      "Your saved run waits while you play it.",
    );

    // Only the unfinished daily run is asked about, and is gone on with.
    await page.getByTestId("daily-run").click();
    await advance(page, GUARD_MS);
    await expect(page.getByTestId("daily-question-line")).toContainText("24 December: Leg 1 of 13");
    await expect(page.getByTestId("daily-start")).toHaveText("Start again");
    await page.getByTestId("daily-go-on").click();
    await advance(page, 20);
    expect(await run(page)).toMatchObject({ screen: null, number: 1, seed: "daily-2026-12-24" });
    await quit(page);
    await page.getByTestId("continue-run").click();
    await advance(page, 20);
    expect(await run(page)).toMatchObject({ screen: null, number: 2, seed: "other-run" });
  });

  test("shows the new day at midnight, and plays the day that is on the button", async ({
    page,
  }) => {
    await openAt(page, new Date(2026, 11, 24, 23, 59, 59));
    await expect(line(page)).toHaveText("24 December");
    await page.clock.setFixedTime(new Date(2026, 11, 25, 0, 0, 1));
    await advance(page, 20);
    await expect(line(page)).toHaveText("25 December");
    await page.getByTestId("daily-run").click();
    await advance(page, 20);
    expect(await run(page)).toMatchObject({ screen: null, seed: "daily-2026-12-25" });
  });

  test("asks about yesterday's before today's starts, with the keyboard", async ({ page }) => {
    await page.goto(scenarioUrl("daily-question", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("daily-go-on")).toBeFocused();
    await expect(page.getByTestId("daily-question-line")).toContainText("23 December: Leg 4 of 13");
    // Back on the title, the focus is on the entry.
    await page.keyboard.press("Escape");
    await advance(page, GUARD_MS);
    await expect(page.getByTestId("daily-question")).toBeHidden();
    await expect(page.getByTestId("daily-run")).toBeFocused();
    await expect(line(page)).toContainText("24 December · 23 December's isn't finished");

    await page.keyboard.press("Enter");
    await advance(page, GUARD_MS);
    await expect(page.getByTestId("daily-go-on")).toBeFocused();
    await page.keyboard.press("ArrowDown");
    await expect(page.getByTestId("daily-start")).toHaveText("Start 24 December's");
    await expect(page.getByTestId("daily-start")).toBeFocused();
    await page.keyboard.press("Enter");
    await advance(page, 20);
    expect(await run(page)).toMatchObject({ screen: null, seed: "daily-2026-12-24" });
  });

  test("ends with the day's best and the tries, and is tried again, with a gamepad", async ({
    page,
  }) => {
    await plugIn(page);
    await page.goto(scenarioUrl("daily-summary", "1"));
    await waitForReady(page);
    const row = (label: string) =>
      page.getByTestId("run-summary").getByRole("row", { name: new RegExp(`^${label}`) });
    await expect(row("Run score")).toContainText(`${runScore("thursday", 6240)}, sway assist`);
    await expect(row("Best of the day")).toContainText(
      `5 legs, run score ${runScore("thursday", 8105)}, sway assist`,
    );
    await expect(row("Tries")).toContainText("3");
    await expect(page.getByTestId("summary-seed")).toBeHidden();

    // Its days are in the record book.
    await advance(page, GUARD_MS);
    await tap(page, PAD.b);
    await advance(page, 20);
    await expect(line(page)).toHaveText("24 December · best 5 legs, sway assist");
    for (let i = 0; i < 9 && (await focused(page)) !== "open-book"; i++) await tap(page, PAD.down);
    await tap(page, PAD.a);
    await advance(page, 20);
    await tap(page, PAD.leftBumper);
    expect(await focused(page)).toBe("book-tab-daily");
    const days = page.getByTestId("daily-days").locator("tr");
    await expect(days).toHaveCount(5);
    await expect(days.first()).toContainText("24 December");
    await expect(days.first()).toContainText("3 tries");
    await expect(days.last()).toContainText("Earlier version of the game");
    await tap(page, PAD.b);
    await advance(page, GUARD_MS);

    // The last one is over, so another starts without a question.
    await tap(page, PAD.up);
    expect(await focused(page)).toBe("daily-run");
    expect(await focusShows(page)).toBe(true);
    await tap(page, PAD.a);
    await advance(page, 20);
    await look(page);
    expect(await run(page)).toMatchObject({ screen: null, seed: "daily-2026-12-24" });
  });

  test("doesn't start with a double click on Quit to menu, in a browser and in the desktop build", async ({
    page,
  }) => {
    await page.goto("/?seed=other-run");
    await waitForReady(page);
    for (const desktop of [false, true]) {
      if (desktop) {
        await page.addInitScript(() => {
          const size = { width: 1280, height: 720 };
          const state: DisplayState = {
            ...{ mode: "windowed", resolution: size, resolutions: [size] },
            ...{ vsync: true, vsyncNow: true, kept: true },
          };
          Object.assign(window, {
            ocheDesktop: {
              storage: { read: () => null, write: () => {} },
              display: { get: () => state, set: () => state, onChange: () => () => {} },
              quit: () => {},
            },
          });
        });
        await page.reload();
        await waitForReady(page);
        await expect(page.getByTestId("quit-game")).toBeVisible();
      }
      await page.getByTestId("new-run").click();
      await pickStyle(page);
      await advance(page, GUARD_MS);
      await page.keyboard.press("Escape");
      await advance(page, 20);
      // The HUD draws a new screen at the next display frame, and `boundingBox` doesn't wait for it.
      await expect(page.getByTestId("quit-to-menu")).toBeVisible();
      const quit = await page.getByTestId("quit-to-menu").boundingBox();
      if (quit === null) throw new Error("there is no Quit to menu");
      const at = { x: quit.x + quit.width / 2, y: quit.y + quit.height / 2 };
      await page.mouse.click(at.x, at.y);
      await advance(page, 20);
      await expect(page.getByTestId("daily-run")).toBeVisible();
      const daily = await page.getByTestId("daily-run").boundingBox();
      // Where it isn't under the pointer, the press goes to it all the same.
      const under = daily !== null && at.y >= daily.y && at.y <= daily.y + daily.height;
      if (desktop) expect(under).toBe(true);
      if (under) await page.mouse.click(at.x, at.y);
      else await page.getByTestId("daily-run").click();
      await advance(page, 20);
      expect(await run(page)).toMatchObject({ screen: "title", canContinue: true });
      await expect(line(page)).toHaveText(/^\d+\s\w+$/);
      await advance(page, GUARD_MS);
    }
  });

  test("leaves a seed that is typed in alone while the game only asks about it", async ({
    page,
  }) => {
    await page.goto(scenarioUrl("daily-question", "1"));
    await waitForReady(page);
    await page.getByTestId("daily-back").click();
    await advance(page, GUARD_MS);
    await page.getByTestId("seed-input").fill("Fish and Chips");
    await page.getByTestId("daily-run").click();
    await advance(page, GUARD_MS);
    await expect(page.getByTestId("daily-question")).toBeVisible();
    await page.getByTestId("daily-back").click();
    await advance(page, 20);
    await expect(page.getByTestId("seed-input")).toHaveValue("Fish and Chips");
  });

  test("starts again from its summary", async ({ page }) => {
    await page.goto(scenarioUrl("daily-summary", "1"));
    await waitForReady(page);
    await advance(page, GUARD_MS);
    await expect(page.getByTestId("summary-new-run")).toHaveText("Try again");
    const before = (await run(page))?.number ?? 0;
    await page.getByTestId("summary-new-run").click();
    await advance(page, 20);
    expect(await run(page)).toMatchObject({ screen: null, seed: "daily-2026-12-24" });
    expect((await run(page))?.number).toBe(before + 1);
  });
});
