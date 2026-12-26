import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { focused, focusShows, look, PAD, plugIn, tap } from "./gamepad";
import { PRODUCTION_DIR } from "./paths";
import { PRODUCTION_PORT } from "./ports";
import { advance, drawFrame, expect, pickStyle, readState, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";

/**
 * The career's code, a script of its own that the title loads (`src/game.ts`): that it is one, and what a
 * press on the career does before it is there, and when it can't be had.
 */

const SCRIPT = /\/assets\/saved-career-.*\.js$/;

const WINDOWS = [
  [800, 600],
  [1024, 768],
  [1280, 720],
  [1920, 1080],
  [3440, 1440],
  [1280, 1024],
  [600, 900],
] as const;

/** What the title may know of the career. Everything else is in the career's own script. */
const ON_THE_TITLE = [
  "core/career/save/format.ts",
  "core/career/types.ts",
  "platform/career-slot.ts",
  "ui/career/career-shell.ts",
  "ui/career/on-demand.ts",
  "ui/career/title-entry.ts",
  "ui/career/title-line.ts",
  "ui/career/way-in.ts",
];

/** The game's own files in a script of the production build, by its source map. */
function sourcesOf(script: RegExp): string[] {
  const assets = join(PRODUCTION_DIR, "assets");
  const [map, ...others] = readdirSync(assets).filter((f) => script.test(f));
  expect(others).toEqual([]);
  const { sources } = JSON.parse(readFileSync(join(assets, map ?? ""), "utf8")) as {
    sources: string[];
  };
  return sources.flatMap((s) => /\/src\/(.*)$/.exec(s)?.[1] ?? []);
}
/** The career's drills at the board are drawn by files of their own beside the match's. */
const isCareer = (file: string): boolean =>
  /(^|\/)career(\/|-)/.test(file) || file.startsWith("render/drill-");

test("the career's code is a script of its own, and not in the main one", () => {
  const main = sourcesOf(/^index-.*\.js\.map$/);
  expect(main).toContain("render/run-scene.ts");
  expect(main.filter((f) => isCareer(f) && !ON_THE_TITLE.includes(f))).toEqual([]);
  const career = sourcesOf(/^saved-career-.*\.js\.map$/);
  for (const file of [
    "core/career/career.ts",
    "core/career/drills/drill.ts",
    "ui/career/desk.ts",
    "ui/career/drill-hud.ts",
    "render/career-game.ts",
    "render/drill-game.ts",
  ]) {
    expect(career).toContain(file);
  }
});

/** Holds the career's script back until the test lets it go, or has it fail. */
async function holdScript(page: Page) {
  let asked = 0;
  let decide = (_: "go" | "fail"): void => {};
  let verdict = new Promise<"go" | "fail">((resolve) => {
    decide = resolve;
  });
  await page.route(SCRIPT, async (route) => {
    asked++;
    if ((await verdict) === "go") await route.continue();
    else await route.abort();
  });
  return {
    asked: () => asked,
    end(how: "go" | "fail") {
      decide(how);
      verdict = new Promise((resolve) => {
        decide = resolve;
      });
    },
  };
}

const tile = (page: Page) => page.getByTestId("open-career");
const line = (page: Page) => page.getByTestId("open-career-line");
const failed = (page: Page) => page.getByTestId("career-failed");
/** Once the script is there, the career takes the title's place with the next frames. */
async function goneIn(page: Page): Promise<void> {
  await expect(line(page)).not.toHaveText("One moment…");
  await advance(page, 20);
}

/** The game on its title, whose script is still on its way. */
async function onTitle(page: Page): Promise<Awaited<ReturnType<typeof holdScript>>> {
  test.setTimeout(90_000);
  const script = await holdScript(page);
  await page.goto("/?seed=loading");
  await waitForReady(page);
  await expect(line(page)).toHaveText("Start a new one");
  await expect.poll(script.asked).toBe(1);
  return script;
}

test("a press that comes before the career waits for it, and pressing twice does no harm", async ({
  page,
}) => {
  const script = await onTitle(page);
  await tile(page).dblclick();
  await expect(line(page)).toHaveText("One moment…");
  await expect(tile(page)).toHaveAttribute("aria-busy", "true");
  await tile(page).click();
  script.end("go");
  await goneIn(page);
  await expect(page.getByTestId("career-create")).toBeVisible();
  await expect(page.getByTestId("title")).toHaveCount(0);
  expect(script.asked()).toBe(1);

  // Back on the title it is there already.
  await page.getByTestId("career-start").click();
  await page.getByTestId("career-go-on").click();
  await page.getByTestId("career-leave").click();
  await advance(page, 20);
  await expect(line(page)).toHaveText(/^Season 1/);
  await tile(page).click();
  await expect(line(page)).not.toHaveText("One moment…");
  await advance(page, 20);
  await expect(page.getByTestId("career-office")).toBeVisible();
  expect(script.asked()).toBe(1);
});

test("whoever goes on to something else while it loads stays there", async ({ page }) => {
  const script = await onTitle(page);
  const arrived = page.waitForResponse(SCRIPT).then((response) => response.finished());

  await tile(page).click();
  await expect(line(page)).toHaveText("One moment…");
  await page.keyboard.press("Escape");
  await expect(line(page)).toHaveText("Start a new one");

  await tile(page).click();
  await page.getByTestId("title-settings").click();
  await expect(line(page)).toHaveText("Start a new one");
  await page.keyboard.press("Escape");

  await tile(page).click();
  await page.getByTestId("new-run").click();
  script.end("go");
  await arrived;
  await pickStyle(page);
  await expect(page.getByTestId("title")).toBeHidden();
  await expect(page.getByTestId("career-create")).toHaveCount(0);
  expect((await readState(page)).run?.leg).toBe(0);
});

test("says so when the career can't be loaded, tries again, and touches no save", async ({
  page,
  pageErrors,
}) => {
  const script = await onTitle(page);
  await page.evaluate(() => localStorage.setItem("oche.save.career", "whatever is saved"));
  const saves = () => page.evaluate(() => JSON.stringify(Object.entries(localStorage).sort()));
  const before = await saves();
  // Nobody is told while nobody wants to go there.
  script.end("fail");
  await expect.poll(() => pageErrors.length).toBe(1);
  await expect(failed(page)).toBeHidden();

  await tile(page).click();
  await expect.poll(script.asked).toBe(2);
  script.end("fail");
  await expect(failed(page)).toBeVisible();
  await expect(failed(page).getByRole("alert")).toHaveText(
    "Try again, or load this page again. Nothing you have saved has changed.",
  );
  await page.getByTestId("career-failed-back").click();
  await expect(failed(page)).toBeHidden();
  await expect(tile(page)).toBeVisible();

  await tile(page).click();
  await expect.poll(script.asked).toBe(3);
  script.end("fail");
  const again = page.getByTestId("career-again");
  await again.dblclick();
  await expect(again).toHaveText("One moment…");
  await expect.poll(script.asked).toBe(4);
  expect(await saves()).toBe(before);
  script.end("go");
  // The file isn't a career, which the career itself says.
  await goneIn(page);
  await expect(page.getByTestId("career-trouble")).toBeVisible();
  pageErrors.length = 0;
});

test("a gamepad waits for the career, reads that it failed and tries again", async ({
  page,
  pageErrors,
}) => {
  await plugIn(page);
  const script = await onTitle(page);
  await tile(page).focus();
  await tap(page, PAD.a);
  await tap(page, PAD.a);
  await expect(line(page)).toHaveText("One moment…");
  // Back ends the wait, and leaves the player where they were.
  await tap(page, PAD.b);
  await expect(line(page)).toHaveText("Start a new one");
  expect(await focused(page)).toBe("open-career");
  await tap(page, PAD.a);
  script.end("fail");
  await expect(failed(page)).toBeVisible();
  expect(await focused(page)).toBe("career-again");
  expect(await focusShows(page)).toBe(true);
  // The bar at the bottom says that there is a way back, which the title has not.
  await look(page);
  await expect(page.getByTestId("pad-prompts")).toHaveText("ASelectBBack");
  await tap(page, PAD.down);
  expect(await focused(page)).toBe("career-failed-back");
  await tap(page, PAD.b);
  await expect(failed(page)).toBeHidden();
  expect(await focused(page)).toBe("open-career");
  await expect(page.getByTestId("pad-prompts")).toHaveText("ASelect");

  await tap(page, PAD.a);
  await expect.poll(script.asked).toBe(2);
  script.end("fail");
  await expect(failed(page)).toBeVisible();
  await tap(page, PAD.a);
  await expect.poll(script.asked).toBe(3);
  script.end("go");
  await goneIn(page);
  await expect(page.getByTestId("career-create")).toBeVisible();
  pageErrors.length = 0;
});

test("typing a seed while it loads ends the wait, and the seed stays", async ({ page }) => {
  const script = await onTitle(page);
  const arrived = page.waitForResponse(SCRIPT).then((response) => response.finished());
  await tile(page).click();
  await expect(line(page)).toHaveText("One moment…");
  const seed = page.getByTestId("seed-input");
  // With the keys, so that nothing is clicked.
  await seed.focus();
  await page.keyboard.type("abc");
  await expect(line(page)).toHaveText("Start a new one");
  script.end("go");
  await arrived;
  await advance(page, 20);
  await expect(page.getByTestId("career-create")).toHaveCount(0);
  await expect(seed).toHaveValue("abc");
});

for (const [how, body] of [
  ["can't be read", "this isn't a script"],
  ["stops as it starts", 'throw new Error("too old")'],
] as const) {
  test(`doesn't blame the connection for a script that ${how}, and logs what it was`, async ({
    page,
    pageErrors,
  }) => {
    await page.route(SCRIPT, (route) => route.fulfill({ contentType: "text/javascript", body }));
    await page.goto("/?seed=loading");
    await waitForReady(page);
    await tile(page).click();
    await expect(failed(page).getByRole("alert")).toHaveText(
      "Try again, or load this page again. Nothing you have saved has changed.",
    );
    await expect
      .poll(() => pageErrors)
      .toEqual([expect.stringMatching(/the career couldn't be loaded.*(SyntaxError|too old)/s)]);
    pageErrors.length = 0;
  });
}

/** The title with the message over it. */
async function onFailed(page: Page): Promise<void> {
  const script = await onTitle(page);
  await tile(page).press("Enter");
  script.end("fail");
  await expect(failed(page)).toBeVisible();
}

test("the title behind the message takes no focus, and has it back afterwards", async ({
  page,
  pageErrors,
}) => {
  await onFailed(page);
  const title = page.getByTestId("title");
  const onTitleNow = () => title.evaluate((t) => t.contains(document.activeElement));
  for (const key of ["Tab", "Shift+Tab"]) {
    await page.getByTestId("career-again").focus();
    for (let i = 0; i < 6; i++) {
      await page.keyboard.press(key);
      expect(await onTitleNow(), `${key}, ${i + 1} times`).toBe(false);
    }
  }
  await page.getByTestId("career-failed-back").press("Enter");
  await expect(failed(page)).toBeHidden();
  expect(await focused(page)).toBe("open-career");
  await page.keyboard.press("Tab");
  expect(await onTitleNow()).toBe(true);
  pageErrors.length = 0;
});

test("the message has room for its writing in every size and window", async ({
  page,
  pageErrors,
}) => {
  await onFailed(page);
  const faults: string[] = [];
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    await drawFrame(page);
    const found = await textFaults(page);
    faults.push(...found.map((fault) => `${width}x${height}, ${fault}`));
  }
  expect(faults).toEqual([]);
  pageErrors.length = 0;
});

test("says what helps in the desktop game", async ({ page, pageErrors }) => {
  await page.addInitScript(() => {
    const state = {
      mode: "windowed",
      resolution: { width: 1280, height: 720 },
      resolutions: [{ width: 1280, height: 720 }],
      vsync: true,
      vsyncNow: true,
      kept: true,
    };
    Object.assign(window, {
      ocheDesktop: {
        storage: { read: () => null, write() {} },
        display: { get: () => state, set: () => state, onChange: () => () => {} },
        quit() {},
      },
    });
  });
  await page.route(SCRIPT, (route) => route.abort());
  await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
  await tile(page).click();
  await expect(failed(page).getByRole("alert")).toHaveText(
    "Try again, or start the game again. Nothing you have saved has changed.",
  );
  pageErrors.length = 0;
});
