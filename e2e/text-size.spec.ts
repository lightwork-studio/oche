import type { Page } from "@playwright/test";
import { TEXT_SIZES } from "../src/platform/settings";
import { expect as expectSoon, resizeTo, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";

/** CI's software GPU can hold a new frame up for longer than the default 5 s. */
const expect = expectSoon.configure({ timeout: 30_000 });

const WINDOWS = [
  [800, 600],
  [1024, 768],
  [1280, 720],
  [1920, 1080],
  [3440, 1440],
] as const;

/**
 * The screens with the most to say, each with the tabs to look at. Every other screen has the same parts
 * with less in them.
 */
const SCREENS: Readonly<Record<string, readonly string[]>> = {
  "leg-earned-twist": [],
  "leg-first-hazard": [],
  "leg-four-darts": [],
  "leg-lost": [],
  "run-paused": [],
  "run-shop-full": [],
  "run-choice": [],
  "boss-league-final": [],
  "run-summary-earned": [],
  "style-choice": [],
  "record-book": ["book-tab-stats", "book-tab-unlocks", "book-tab-achievements"],
  "menu-title": [
    "",
    "settings-tab-sound",
    "settings-tab-picture",
    "settings-tab-game",
    "settings-tab-controls",
  ],
};

/** What is wrong with the writing on show, in every size of it. */
async function faults(page: Page): Promise<string[]> {
  const found: string[] = [];
  for (const size of TEXT_SIZES) {
    // What the setting does (`options.spec.ts` changes it), without a trip through the settings.
    await page.evaluate((size) => {
      const root = document.querySelector<HTMLElement>("[data-text-size]");
      if (root === null) throw new Error("no text size on the page");
      root.dataset.textSize = size;
    }, size);
    const here = await page.evaluate(textFaults);
    found.push(...here.map((fault) => `${size}: ${fault}`));
  }
  return found;
}

for (const [scenario, tabs] of Object.entries(SCREENS)) {
  test(`${scenario} fits its writing in every size and window`, async ({ page }) => {
    // Every window is a new frame of the scene, and the widest one takes CI's software GPU a while.
    test.setTimeout(300_000);
    await page.goto(scenarioUrl(scenario, "1"));
    await waitForReady(page);
    for (const [width, height] of WINDOWS) {
      await resizeTo(page, { width, height });
      for (const tab of tabs.length === 0 ? [""] : tabs) {
        if (tab === "settings-tab-sound") await page.getByTestId("title-settings").click();
        if (tab !== "") await page.getByTestId(tab).click();
        expect.soft(await faults(page), `${tab} at ${width}x${height}`).toEqual([]);
      }
      // The title is the next window's first look again.
      if (scenario === "menu-title") await page.keyboard.press("Escape");
    }
  });
}

test("the arrow keys get to all of a shop that the largest writing makes too long", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await page.addInitScript(() =>
    localStorage.setItem("oche.settings", JSON.stringify({ version: 1, textSize: "largest" })),
  );
  await page.setViewportSize({ width: 800, height: 600 });
  await page.goto(scenarioUrl("run-shop-full", "1"));
  await waitForReady(page);
  const sets = page.getByTestId("shop-sets");
  const lastSet = sets.locator("li").last();
  const lastOwned = page.getByTestId("shop-owned").locator("li").last();
  await expect(lastSet).not.toBeInViewport({ ratio: 0.9 });
  await expect(lastOwned).not.toBeInViewport({ ratio: 0.9 });
  // Down the counter to the last of the player's upgrades, all of which comes into view.
  for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowDown");
  await page.getByTestId("shop-owned").locator("button").last().focus();
  await page.keyboard.press("ArrowUp");
  await page.keyboard.press("ArrowDown");
  await expect(lastOwned).toBeInViewport({ ratio: 0.9 });
  // The sets take the focus to be scrolled, and let it go at their end.
  await sets.focus();
  await expect(sets).toBeFocused();
  for (let i = 0; i < 6; i++) await page.keyboard.press("ArrowDown");
  await expect(lastSet).toBeInViewport({ ratio: 0.9 });
  await expect(sets).not.toBeFocused();
});
