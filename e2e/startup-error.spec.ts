import { PRODUCTION_PORT } from "./ports";
import { expect, test } from "./support";

// A browser without WebGL, so the renderer can't start. This has to be set for the whole file,
// because it changes how the browser launches.
test.use({ launchOptions: { args: ["--disable-webgl", "--disable-3d-apis"] } });

test.describe("production build without WebGL", () => {
  test("says the game couldn't start instead of showing a blank page", async ({
    page,
    pageErrors,
  }) => {
    await page.goto(`http://localhost:${PRODUCTION_PORT}/`);
    await expect(page.getByTestId("startup-error")).toContainText("Oche couldn't start.");
    await expect(page.getByTestId("startup-error")).toContainText(
      "Oche needs WebGL 2. Switch on hardware acceleration in your browser, or try another one.",
    );
    // The library's own words come after that.
    await expect(page.getByTestId("startup-error")).toContainText("Error creating WebGL context");
    await expect(page.locator("#loading")).toHaveCount(0);
    await expect(page.locator("#app canvas")).toHaveCount(0);

    // Three.js and the game log the reason on the console too. Those are the expected errors
    // here, and nothing else may be among them.
    await expect.poll(() => pageErrors).toContainEqual(expect.stringMatching(/^oche: .*WebGL/));
    for (const error of pageErrors) {
      expect(error).toContain("WebGL");
    }
    pageErrors.length = 0;
  });
});
