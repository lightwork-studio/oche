import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";

// Two of the rule twists as the player meets them: what the HUD says is in force, and that the leg
// is played that way. `scenarios.spec.ts` draws one of each, and the unit tests cover the rules.
test.describe("a leg's rule twist", () => {
  // A page load and a leg's AI fitted, which can take a while on CI's software WebGL.
  test.describe.configure({ timeout: 90_000 });

  test("Winner Stays On is named in the HUD, and a big visit throws again", async ({ page }) => {
    await page.goto(scenarioUrl("twist-stay-on", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("twist")).toBeVisible();
    await expect(page.getByTestId("twist-name")).toHaveText("Winner Stays On");
    await expect(page.getByTestId("twist-detail")).toHaveText("Score 100 or more to throw again");
    await expect(page.getByTestId("twist").locator("svg")).toHaveAttribute("data-icon", "stay-on");
    // The player's visit is over, and the HUD says that the next one is theirs as well.
    const over = (await readState(page)).game;
    expect(over).toMatchObject({ phase: "visit-over", turn: 0 });
    await expect(page.getByTestId("visit-status")).toHaveText("Throws again", { timeout: 30_000 });
    await advance(page, 1600);
    const next = (await readState(page)).game;
    expect(next).toMatchObject({ phase: "aiming", turn: 0, darts: [] });
    expect(next?.scores).toEqual(over?.scores);
  });

  test("Quiet Night plays a Harbour Bar leg with no hazards on show", async ({ page }) => {
    await page.goto(scenarioUrl("twist-quiet-night", "1"));
    await waitForReady(page);
    await expect(page.getByTestId("twist-name")).toHaveText("Quiet Night");
    await expect(page.getByTestId("twist-detail")).toHaveText("No hazards, rings 25% narrower");
    await expect(page.getByTestId("hazards")).toBeHidden();
    const { game } = await readState(page);
    expect(game).toMatchObject({ phase: "aiming", spinDeg: 0 });
  });
});
