import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator } from "@playwright/test";
import { characterOf } from "../src/core/content/cast";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { PRODUCTION_DIR, TEST_BUILD_DIR } from "./paths";
import { PRODUCTION_PORT } from "./ports";
import { expect, test } from "./support";

/**
 * Strings that only test-only code contains: the hook's global, its error messages and the
 * scenario boot's error box. Both builds come from Playwright's web servers, which run first.
 */
const TEST_ONLY_MARKERS = [
  "__oche",
  "the page failed to start",
  "the page isn't ready yet",
  "unknown scenario",
  "boot-error",
  "only test builds freeze it",
  "this scene shows no board",
  "a scripted input needs a scene with a board",
  "throw-visit",
  "leg-opponent",
  "the audio lab got no sound",
];

/** The code a build ships to run: its scripts and pages. */
function shippedCode(dir: string): { file: string; text: string }[] {
  return readdirSync(dir, { recursive: true, encoding: "utf8" })
    .filter((file) => /\.(js|mjs|html)$/.test(file))
    .map((file) => ({ file, text: readFileSync(join(dir, file), "utf8") }));
}

test.describe("production build", () => {
  test("ships no trace of the test hook or the scenarios", () => {
    const production = shippedCode(PRODUCTION_DIR);
    expect(production.some((f) => f.file.endsWith(".js"))).toBe(true);
    const testBuild = shippedCode(TEST_BUILD_DIR);

    for (const marker of TEST_ONLY_MARKERS) {
      // The same search finds the marker in the test build, so it would catch a leak.
      expect(
        testBuild.some((f) => f.text.includes(marker)),
        `the test build contains "${marker}"`,
      ).toBe(true);
      const leaks = production.filter((f) => f.text.includes(marker)).map((f) => f.file);
      expect(leaks, `production files that contain "${marker}"`).toEqual([]);
    }
  });

  test("shows its name while it loads, until the game is there", async ({ page }) => {
    let letGo = (): void => {};
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    await page.route(/\/assets\/index-.*\.js$/, async (route) => {
      await held;
      await route.continue();
    });
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`, { waitUntil: "commit" });
    const loading = page.locator("#loading");
    await expect(loading).toBeVisible();
    expect(await loading.innerText()).toMatch(/^Oche\s+Loading$/);
    const top = async (name: Locator) => (await name.boundingBox())?.y ?? Number.NaN;
    const before = await top(page.locator("#loading-name"));
    letGo();
    await expect(page.getByTestId("title")).toBeVisible();
    // The title's own name comes up about where that one was. It is lower for a new player, and higher for one
    // with a run to go on with.
    expect(Math.abs((await top(page.locator(".hud-menu-name"))) - before)).toBeLessThan(40);
    await expect(loading).toHaveCount(0);
  });

  test("leads from the title into the career and back, and goes on with it after a reload", async ({
    page,
  }) => {
    test.setTimeout(120_000);
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
    await page.getByTestId("open-career").click();
    await expect(page.getByTestId("career-create")).toBeVisible();
    await expect(page.getByTestId("title")).toHaveCount(0);
    await page.getByTestId("career-first").fill("Robin");
    // It takes no press before it has come up.
    await expect(page.getByTestId("career-start")).toHaveCSS("opacity", "1");
    await page.getByTestId("career-start").click();
    await expect(page.getByTestId("career-office")).toBeVisible();
    await expect(page.getByTestId("career-note")).toBeHidden();

    await page.reload();
    await page.getByTestId("open-career").click();
    await expect(page.getByTestId("career-you-name")).toContainText("Robin");
    await page.getByTestId("career-leave").click();
    await expect(page.getByTestId("title")).toBeVisible();
    await expect(page.getByTestId("career-office")).toHaveCount(0);
  });

  test("says so when its script can't be loaded", async ({ page, pageErrors }) => {
    await page.route(/\/assets\/index-.*\.js$/, (route) => route.abort());
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
    await expect(page.getByRole("alert")).toHaveText(
      "The game couldn't be loaded. Check your connection, then load this page again.",
    );
    await expect(page.locator("#loading-wait")).toBeHidden();
    // The browser logs the request the test stopped.
    await expect.poll(() => pageErrors).toEqual([expect.stringContaining("ERR_FAILED")]);
    pageErrors.length = 0;
  });

  for (const [how, body] of [
    ["can't be read", "this isn't a script"],
    ["stops as it starts", 'throw new Error("too old")'],
  ] as const) {
    test(`says so when its script ${how}, and doesn't blame the connection`, async ({
      page,
      pageErrors,
    }) => {
      await page.route(/\/assets\/index-.*\.js$/, (route) =>
        route.fulfill({ contentType: "text/javascript", body }),
      );
      await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
      await expect(page.getByRole("alert")).toHaveText(
        "The game couldn't start. Load this page again. If that doesn't help, update your browser or try another one.",
      );
      await expect(page.locator("#loading-wait")).toBeHidden();
      await expect.poll(() => pageErrors).toHaveLength(1);
      pageErrors.length = 0;
    });
  }

  test("says what helps in the desktop game when its script can't be loaded or read", async ({
    page,
    pageErrors,
  }) => {
    await page.addInitScript(() => Object.assign(window, { ocheDesktop: {} }));
    for (const lost of [true, false]) {
      await page.route(/\/assets\/index-.*\.js$/, (route) =>
        lost
          ? route.abort()
          : route.fulfill({ contentType: "text/javascript", body: "this isn't a script" }),
      );
      await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
      await expect(page.getByRole("alert")).toHaveText(
        "The game couldn't start. Start it again. If that doesn't help, install it again.",
      );
      await expect(page.locator("#loading-wait")).toBeHidden();
      await expect.poll(() => pageErrors).toHaveLength(1);
      pageErrors.length = 0;
      await page.unrouteAll();
    }
  });

  test("shows its name before the script that watches the loading is there, and says the same later", async ({
    page,
    pageErrors,
  }) => {
    let letGo = (): void => {};
    const held = new Promise<void>((resolve) => {
      letGo = resolve;
    });
    await page.route("**/loading.js", async (route) => {
      await held;
      await route.continue();
    });
    await page.route(/\/assets\/index-.*\.js$/, (route) => route.abort());
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`, { waitUntil: "commit" });
    await expect
      .poll(() =>
        page.evaluate(() => performance.getEntriesByName("first-contentful-paint").length),
      )
      .toBe(1);
    await expect(page.locator("#loading-wait")).toBeVisible();
    letGo();
    await expect(page.getByRole("alert")).toContainText("The game couldn't be loaded.");
    await expect.poll(() => pageErrors).toHaveLength(1);
    pageErrors.length = 0;
  });

  test("runs the game without the hook, even when the URL asks for a scenario", async ({
    page,
  }) => {
    await page.goto(`http://localhost:${PRODUCTION_PORT}/?scenario=board-default&seed=1`);
    await expect(page.locator("#app canvas")).toBeVisible();
    expect(await page.evaluate(() => "__oche" in window)).toBe(false);
    await expect(page.getByTestId("startup-error")).toHaveCount(0);
  });

  test("F3 shows how fast the game draws and how soon it started, and hides it again", async ({
    page,
  }) => {
    test.setTimeout(90_000);
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
    await expect(page.getByTestId("new-run")).toBeVisible({ timeout: 30_000 });
    const meter = page.getByTestId("frame-meter");
    await expect(meter).toHaveCount(0);
    await page.keyboard.press("F3");
    // It has something to say after two pictures, and says it at most twice a second. How the numbers
    // come about is in frame-meter.test.ts.
    await expect(meter).toHaveText(
      /^\d+ fps, 60 is full speed · asked for \d+ a second\s+\d+\.\d ms a picture, longest \d+\.\d ms · \d+\.\d ms of work each\s+1280 × 720 pixels · first picture after \d+\.\d\d s$/,
      { timeout: 30_000 },
    );
    const paintMs = await page.evaluate(
      () => performance.getEntriesByName("first-contentful-paint")[0]?.startTime ?? 0,
    );
    expect(paintMs).toBeGreaterThan(0);
    await expect(meter).toContainText(`first picture after ${(paintMs / 1000).toFixed(2)} s`);
    // It takes no clicks away from the game.
    await expect(meter).toHaveCSS("pointer-events", "none");
    await page.keyboard.press("F3");
    await expect(meter).toHaveCount(0);
  });

  test("starts a real leg against the AI, and a real click throws the player's first dart", async ({
    page,
  }) => {
    // The same game the test build's main entry starts. e2e/leg.spec.ts plays its first leg to a
    // result (past the title, through the `run-start` scenario). Here the clock is the browser's
    // own, so game time follows the frames. On CI's software WebGL a frame can take about a second,
    // and the loop moves the game at most 100 ms a frame (`MAX_FRAME_TIME_MS`), so a second of game
    // time can take ten or more of wall time. The waits below are wall-clock limits on short spans
    // of game time, and the test gets room for both.
    test.setTimeout(90_000);
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
    // The title first, with nothing saved to continue.
    await expect(page.getByTestId("title-name")).toHaveText("Oche");
    await expect(page).toHaveTitle("Oche");
    await expect(page.getByTestId("continue-run")).toBeHidden();
    // Every text the timer shows, from before the run starts. Reading it from here can take a busy
    // machine seconds, and it runs in real time.
    await page.evaluate(() => {
      const timer = document.querySelector('[data-testid="timer-seconds"]');
      if (timer === null) throw new Error("no timer on the page");
      const texts: string[] = [];
      Object.assign(window, { timerTexts: texts });
      new MutationObserver(() => texts.push(timer.textContent ?? "")).observe(timer, {
        childList: true,
        characterData: true,
        subtree: true,
      });
    });
    await page.getByTestId("new-run").click();
    // The title goes with the next frame.
    await expect(page.getByTestId("title")).toBeHidden();
    // A new player's one open style has the focus. A pick in the first moment is held off, so Enter
    // is pressed until it counts.
    const house = page.getByTestId("style-house-darts");
    await expect(house).toBeFocused();
    await expect(async () => {
      if (await house.isVisible()) await house.press("Enter", { timeout: 1000 });
      await expect(house).toBeHidden({ timeout: 2000 });
    }).toPass({ timeout: 30_000 });
    await expect(page.getByTestId("player-0")).toContainText("You");
    // One of the venue's regulars, drawn by the run's own seed.
    const regulars = (PLACEHOLDER_LADDER.venues[0]?.regulars ?? []).map(
      (id) => characterOf(id).name,
    );
    await expect(page.getByTestId("player-1")).toContainText(
      new RegExp(`^(${regulars.join("|")})`),
    );
    await expect(page.getByTestId("score-0")).toHaveText("501");
    await expect(page.getByTestId("score-1")).toHaveText("501");
    await expect(page.getByTestId("turn-name")).toHaveText("Your throw");
    await expect(page.getByTestId("visit-timer")).toBeVisible();
    const timerSeconds = (): Promise<number[]> =>
      page.evaluate(() =>
        (window as unknown as { timerTexts: string[] }).timerTexts
          .filter((text, i, all) => text !== all[i - 1])
          .map((text) => (/^\d+s$/.test(text) ? Number.parseInt(text, 10) : Number.NaN)),
      );
    let seconds: number[] = [];
    await expect
      .poll(
        async () => {
          seconds = await timerSeconds();
          return seconds.length;
        },
        { timeout: 30_000 },
      )
      .toBeGreaterThan(1);
    expect([15, 14], "where the timer starts").toContain(seconds[0]);
    expect(seconds, "the timer only goes down").toEqual(
      [...new Set(seconds)].sort((a, b) => b - a),
    );
    await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", "3");
    // Clicks are held off for half a second of game time after the pick: wait until the timer shows
    // a second gone.
    await expect(page.getByTestId("timer-seconds")).toHaveText(/^1[0-4]s$/, { timeout: 30_000 });

    await page.mouse.move(640, 300);
    await page.mouse.click(640, 300);
    // The dart counts as thrown when it leaves the hand, before it lands.
    await expect(page.getByTestId("darts-left")).toHaveAttribute("data-left", "2", {
      timeout: 15_000,
    });
  });
});
