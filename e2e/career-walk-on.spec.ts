import type { Page } from "@playwright/test";
import { advance, drawFrame, expect, readState, scenarioUrl, test, waitForReady } from "./support";

/** The player's walk-on before a match on the big stage (`src/render/walk-on.ts`). */

async function open(page: Page): Promise<void> {
  await page.goto(scenarioUrl("career-walk-on", "world"));
  await waitForReady(page);
  await drawFrame(page);
}

const BULL = "One dart at the bull. The nearer one starts.";

test("walks on with a name and a nickname, and then the match begins by itself", async ({
  page,
}) => {
  await open(page);
  expect((await readState(page)).venue).toBe("stage-world");
  await advance(page, 2000);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on-name")).toHaveText("Ada Fernley");
  await expect(page.getByTestId("walk-on-nickname")).toHaveText("“The Chalk”");
  await expect(page.getByTestId("scoreboard")).toBeHidden();
  await expect(page.getByTestId("career-board-line")).toBeHidden();
  await advance(page, 3500);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
  await expect(page.getByTestId("scoreboard")).toBeVisible();
  await expect(page.getByTestId("career-board-line")).toHaveText(BULL);
});

test("ends with one press, which throws nothing", async ({ page }) => {
  await open(page);
  await advance(page, 1200);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeVisible();
  await page.mouse.click(640, 360);
  await advance(page, 100);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
  await expect(page.getByTestId("career-board-line")).toHaveText(BULL);
  await advance(page, 600);
  expect((await readState(page)).game?.darts).toHaveLength(0);
});

test("is left out with reduced motion", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await advance(page, 100);
  await drawFrame(page);
  await expect(page.getByTestId("walk-on")).toBeHidden();
  await expect(page.getByTestId("career-board-line")).toHaveText(BULL);
});
