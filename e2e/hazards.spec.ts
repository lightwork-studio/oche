import { advance, expect, readState, scenarioUrl, test, waitForReady } from "./support";

test.describe("hazards", () => {
  test("the HUD lists the leg's hazards with an icon, a name and a level", async ({ page }) => {
    await page.goto(scenarioUrl("hazards-board", "1"));
    await waitForReady(page);
    await advance(page, 2600);
    const { game, hud } = await readState(page);
    if (game === null || hud === null) throw new Error("the page shows no game");
    // The board has turned under the darts, and play says how far each hazard has built up.
    expect(game.spinDeg).toBeGreaterThan(0);
    expect(game.hazards).toEqual([
      { id: "spinning-board", name: "Merry-Go-Round", level: 3, cap: 3 },
      { id: "shuffled-numbers", name: "Wrong Numbers", level: 3, cap: 3 },
      { id: "shrinking-bull", name: "Worn-Down Bull", level: 2, cap: 3 },
    ]);
    const panel = page.getByTestId("hazards");
    await expect(panel).toBeVisible();
    await expect(page.getByTestId("hazard-list").locator("li")).toHaveCount(3);
    for (const hazard of game.hazards) {
      const item = page.getByTestId(`hazard-${hazard.id}`);
      await expect(item).toBeVisible();
      await expect(item).toContainText(hazard.name);
      await expect(item).toHaveAttribute("data-level", String(hazard.level));
      await expect(item).toHaveAttribute("data-active", "true");
      await expect(item.locator("svg")).toHaveCount(1);
      await expect(item.locator('[data-full="true"]')).toHaveCount(hazard.level);
      await expect(item.locator(".hud-hazard-pip")).toHaveCount(hazard.cap);
    }
  });

  test("a run's first leg has its venue's hazard, building from nothing", async ({ page }) => {
    await page.goto(scenarioUrl("run-start", "hazards-e2e"));
    await waitForReady(page);
    const { game, run } = await readState(page);
    if (game === null || run === null) throw new Error("the page shows no run");
    expect(run.leg).toBe(0);
    expect(game.hazards).toHaveLength(1);
    const [hazard] = game.hazards;
    if (hazard === undefined) throw new Error("no hazard");
    expect(["last-call", "sticky-floor", "power-cut"]).toContain(hazard.id);
    expect(hazard).toMatchObject({ level: 0, cap: 2 });
    const item = page.getByTestId(`hazard-${hazard.id}`);
    await expect(item).toBeVisible();
    await expect(item).toContainText(hazard.name);
    await expect(item).toHaveAttribute("data-active", "false");
    await expect(item).toHaveAttribute("title", "Building");
  });
});
