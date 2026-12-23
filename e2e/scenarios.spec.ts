import { readFileSync } from "node:fs";
import { scenarios, shotAtMs, shotSeeds } from "../src/scenarios/registry";
import { advanceAndCount, expectInBudget } from "./frame-budget";
import { countGpuWork } from "./gpu-work";
import { SHOTS_DIR } from "./paths";
import {
  advance,
  collectPageErrors,
  countColours,
  expect,
  readState,
  scenarioUrl,
  stableScreenshot,
  test,
  waitForReady,
} from "./support";

// Every registered scenario must boot cleanly, draw more than a flat fill and render the same
// pixels each time it loads with the same seed. Otherwise its screenshots can't be trusted.
//
// The frame of the screenshot must also keep to the budget of draw calls and triangles.
//
// This is also the screenshot run: the first load of each scenario and seed is saved as one PNG
// in test-results/shots/, which global setup empties first. `pnpm e2e` writes them as part of
// the suite, and `pnpm shots` runs only this file.
for (const scenario of scenarios) {
  const atMs = shotAtMs(scenario);
  for (const seed of shotSeeds(scenario)) {
    test(`${scenario.name} (seed ${seed}) renders the same pixels on every load`, async ({
      browser,
      page,
      pageErrors,
    }) => {
      // Two page loads, each drawing a whole room for the first time. On a cold CI runner, whose
      // software GPU draws about a frame a second, that takes 24 to 26 s, and more than 30 s at times.
      test.setTimeout(90_000);
      await countGpuWork(page);
      await page.goto(scenarioUrl(scenario.name, seed));
      await waitForReady(page);
      expect(await readState(page)).toMatchObject({ scenario: scenario.name, seed });
      expectInBudget(await advanceAndCount(page, atMs), scenario.name);
      const shot = `${SHOTS_DIR}${scenario.name}--seed-${seed}.png`;
      const first = await stableScreenshot(page, shot);
      expect(readFileSync(shot).equals(first), "the screenshot was saved").toBe(true);
      expect(
        await countColours(page, first),
        "the scene drew more than a flat fill",
      ).toBeGreaterThan(1);

      const context = await browser.newContext();
      const again = await context.newPage();
      collectPageErrors(again, pageErrors);
      await again.goto(scenarioUrl(scenario.name, seed));
      await waitForReady(again);
      await advance(again, atMs);
      const second = await stableScreenshot(again);
      await context.close();

      expect(second.equals(first), "two loads with the same seed differ").toBe(true);
    });
  }
}
