import { readFileSync, writeFileSync } from "node:fs";
import { scenarios, shotAtMs, shotSeeds } from "../src/scenarios/registry";
import { expectInBudget, expectScenarioInBudget, frameWork, mostWork } from "./frame-budget";
import { countGpuWork, gpuWork, onlyCount } from "./gpu-work";
import { SHOTS_DIR } from "./paths";
import {
  advance,
  collectPageErrors,
  countColours,
  expect,
  pixelDifference,
  readState,
  scenarioUrl,
  stableScreenshot,
  test,
  waitForReady,
} from "./support";

// Every registered scenario must boot cleanly, draw more than a flat fill and render the same
// pixels each time it loads with the same seed. Otherwise its screenshots can't be trusted.
//
// Its frames must also keep to the budget of draw calls and triangles: the frame of the screenshot,
// and one every tenth of a second for `AFTER_MS` after it. What a scenario draws on the way to its
// screenshot isn't counted. Both loads jump there in one go, because stopping on the way draws a
// slightly different picture in some scenarios. So a spike only in that time goes unnoticed here.
//
// The second load draws its picture once more on request, while the first draws it only if the scene
// finds that something changed. So a scene that wrongly leaves a frame out differs too.
//
// This is also the screenshot run: the first load of each scenario and seed is saved as one PNG
// in test-results/shots/, which global setup empties first. When the second load differs, its picture is
// there too (`--again.png`). `pnpm e2e` writes them as part of
// the suite, and `pnpm shots` runs only this file.

/** How long after the screenshot the frames are still counted, in milliseconds. */
const AFTER_MS = 1500;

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
      const drawn = await gpuWork(page, atMs);
      // A scenario whose save is refused shows another run instead, with a note that says so.
      await expect(page.getByTestId("save-notice")).toBeHidden();
      const shot = `${SHOTS_DIR}${scenario.name}--seed-${seed}.png`;
      const first = await stableScreenshot(page, shot);
      expect(readFileSync(shot).equals(first), "the screenshot was saved").toBe(true);
      expect(
        await countColours(page, first),
        "the scene drew more than a flat fill",
      ).toBeGreaterThan(1);

      // A scene that didn't move since it was ready left the frame out. It is only drawn for the count
      // now, after the screenshot, which would hide a frame that was left out wrongly.
      const frame = drawn.draws > 0 ? drawn : await frameWork(page);
      expectScenarioInBudget(frame, scenario.name);

      const context = await browser.newContext();
      const again = await context.newPage();
      collectPageErrors(again, pageErrors);
      await countGpuWork(again);
      await again.goto(scenarioUrl(scenario.name, seed));
      await waitForReady(again);
      await advance(again, atMs);
      await frameWork(again);
      const second = await stableScreenshot(again);
      await onlyCount(again, true);
      const most = await mostWork(again, AFTER_MS);
      await context.close();

      const same = second.equals(first);
      let how = "";
      if (!same) {
        // The first picture is a file already. The second goes beside it, to see what differs.
        writeFileSync(shot.replace(/\.png$/, "--again.png"), second);
        how = `: ${await pixelDifference(page, first, second)}`;
      }
      expect(same, `two loads with the same seed differ${how}`).toBe(true);
      expectInBudget(most, `a moment of ${scenario.name}`);
    });
  }
}
