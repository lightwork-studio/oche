import type { Page } from "@playwright/test";
import { scoreFactor, termsOf } from "../src/core/run/terms";
import { count } from "../src/ui/count";
import { nightFactor } from "./content";
import {
  advance,
  drawFrame,
  expect,
  pickStyle,
  readState,
  scenarioUrl,
  test,
  waitForReady,
} from "./support";

/**
 * The night of a run and its hints: picked with the keyboard or the mouse on the screen before it,
 * kept in the save and offered again, and what they do on screen.
 */

const RUN_KEY = "oche.save.run";
/** Longer than the screen holds a pick off for. */
const GUARD_MS = 310;

/** The terms of the saved run. */
async function savedTerms(page: Page): Promise<unknown> {
  const text = await page.evaluate((key) => localStorage.getItem(key), RUN_KEY);
  return JSON.parse(text ?? "{}")?.data?.run?.terms;
}

async function openStyles(page: Page, seed: string): Promise<void> {
  await page.goto(`/?seed=${seed}`);
  await waitForReady(page);
  await page.getByTestId("new-run").click();
  await advance(page, 20);
  await expect(page.getByTestId("night")).toBeVisible({ timeout: 30_000 });
}

const SATURDAY_BARE = {
  ...termsOf("saturday", false),
  ...{ tier: "saturday", hints: false, spares: 0 },
};

test.describe("the night of a run", () => {
  test.describe.configure({ timeout: 120_000 });

  test("is picked with the keyboard, saved with the run, and offered again", async ({ page }) => {
    await openStyles(page, "night-keys");
    await expect(page.getByTestId("night-tuesday")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("night-lines")).toContainText("2 spare legs");
    await expect(page.getByTestId("night-factor")).toHaveText(nightFactor("tuesday"));
    await expect(page.getByTestId("style-house-darts")).toBeFocused();
    await advance(page, GUARD_MS);
    for (const [key, id] of [
      ["ArrowUp", "night-tuesday"],
      ["ArrowRight", "night-thursday"],
      ["ArrowRight", "night-saturday"],
    ] as const) {
      await page.keyboard.press(key);
      await expect(page.getByTestId(id)).toBeFocused();
    }
    // Enter on a night picks the night, and starts nothing.
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await drawFrame(page);
    expect((await readState(page)).run?.screen).toBe("style");
    await expect(page.getByTestId("night-saturday")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("night-tuesday")).toHaveAttribute("aria-pressed", "false");
    await expect(page.getByTestId("night-lines")).toContainText("No spare legs");
    await page.keyboard.press("ArrowRight");
    await expect(page.getByTestId("hints")).toBeFocused();
    await page.keyboard.press("Space");
    await advance(page, 20);
    await drawFrame(page);
    await expect(page.getByTestId("night-factor")).toHaveText(nightFactor("saturday", false));
    await page.keyboard.press("1");
    await advance(page, 20);
    await drawFrame(page);
    expect((await readState(page)).run).toMatchObject({ screen: null, leg: 0 });
    await expect(page.getByTestId("run-night")).toHaveText("Saturday Night");
    await expect(page.getByTestId("run-rules")).toHaveText("No hints");
    expect(await savedTerms(page)).toEqual(SATURDAY_BARE);

    // After a reload it is the same run, and the next one is offered the same night.
    await page.reload();
    await waitForReady(page);
    await page.getByTestId("continue-run").click();
    await advance(page, 20);
    await drawFrame(page);
    await expect(page.getByTestId("run-night")).toHaveText("Saturday Night");
    await expect(page.getByTestId("run-rules")).toHaveText("No hints");
    expect(await savedTerms(page)).toEqual(SATURDAY_BARE);
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await page.getByTestId("quit-to-menu").click();
    await advance(page, 20);
    await page.getByTestId("new-run").click();
    await advance(page, GUARD_MS);
    await page.getByTestId("confirm-new-run").click();
    await advance(page, 20);
    await expect(page.getByTestId("night-saturday")).toHaveAttribute("aria-pressed", "true");
    await expect(page.getByTestId("hints")).not.toBeChecked();
  });

  test("is picked with the mouse, and Enter then starts the run", async ({ page }) => {
    await openStyles(page, "night-mouse");
    await page.getByTestId("night-thursday").click();
    await advance(page, GUARD_MS);
    await expect(page.getByTestId("night-factor")).toHaveText(nightFactor("thursday"));
    await page.keyboard.press("Enter");
    await advance(page, 20);
    await drawFrame(page);
    await expect(page.getByTestId("run-night")).toHaveText("Thursday Night");
    await expect(page.getByTestId("run-rules")).toHaveText("1 spare leg");
    expect(await savedTerms(page)).toMatchObject({ tier: "thursday", hints: true, spares: 1 });
  });

  test("a new player's first Enter plays the first night with hints", async ({ page }) => {
    await openStyles(page, "night-new");
    await pickStyle(page);
    await advance(page, 20);
    expect(await savedTerms(page)).toMatchObject({ tier: "tuesday", hints: true, spares: 2 });
  });
});

test.describe("what a night does on screen", () => {
  test.describe.configure({ timeout: 90_000 });

  test("a lost leg with a spare says so, and is played again with one fewer", async ({ page }) => {
    await page.goto(scenarioUrl("run-spare-leg", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("run-night")).toHaveText("Tuesday Night");
    await expect(page.getByTestId("run-rules")).toHaveText("2 spare legs");
    await advance(page, 4000);
    await drawFrame(page);
    await expect(page.getByTestId("result-spare")).toHaveText(
      "A spare leg covers it: you play this leg again. You have 1 left.",
    );
    await expect(page.getByTestId("result-action")).toHaveText("Play it again");
    // The card ignores a press in its first moment.
    await advance(page, 400);
    await page.getByTestId("result-action").click();
    await advance(page, 20);
    await drawFrame(page);
    expect((await readState(page)).game).toMatchObject({ phase: "aiming", scores: [501, 501] });
    expect((await readState(page)).run).toMatchObject({ screen: null, leg: 0 });
    await expect(page.getByTestId("run-night")).toHaveText("Tuesday Night");
    await expect(page.getByTestId("run-rules")).toHaveText("1 spare leg");
  });

  test("without hints no checkout route shows, on a score that has one", async ({ page }) => {
    await page.goto(scenarioUrl("run-no-hints", "1"));
    await waitForReady(page);
    await advance(page, 600);
    await drawFrame(page);
    expect((await readState(page)).game?.scores[0]).toBe(100);
    await expect(page.getByTestId("checkout-hint")).toBeHidden();
    // With the hints on, the same score shows one.
    await page.goto(scenarioUrl("leg-hud", "1"));
    await waitForReady(page);
    await advance(page, 600);
    await drawFrame(page);
    await expect(page.getByTestId("checkout-hint")).toBeVisible();
  });

  test("a leg counts points, by the name the summary has for them", async ({ page }) => {
    await page.goto(scenarioUrl("run-no-hints", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("score-row")).toHaveText(/^Points\s*[\d,]+$/);
    await expect(page.getByTestId("score-row")).not.toContainText("Run score");
  });

  test("the summary tells the points, the factors and what they come to", async ({ page }) => {
    await page.goto(scenarioUrl("run-summary-earned", "1"));
    await waitForReady(page);
    const rows = page.getByTestId("run-summary").locator("tr");
    await expect(rows.filter({ hasText: "Night" })).toContainText("Saturday Night · no hints");
    const points = await rows.filter({ hasText: "Points" }).textContent();
    await expect(page.getByTestId("run-bar")).toBeHidden();
    const { tierScore, hintsScore } = termsOf("saturday", false);
    expect(points).toContain(`Saturday ×${tierScore}, no hints ×${hintsScore}`);
    const plain = Number(/[\d,]*\d/.exec(points ?? "")?.[0].replaceAll(",", ""));
    await expect(rows.filter({ hasText: "Run score" })).toContainText(
      count(Math.round(plain * scoreFactor(termsOf("saturday", false)))),
    );
  });
});
