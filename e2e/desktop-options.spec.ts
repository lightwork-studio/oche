import { expect, test, waitForReady } from "./support";

/** The desktop build's options, which `electron/e2e/` tests, have no place in a browser. */
test("a browser shows no display options and no Quit game", async ({ page }) => {
  await page.goto("/");
  await waitForReady(page);
  await expect(page.getByTestId("title-settings")).toBeVisible();
  await expect(page.getByTestId("quit-game")).toHaveCount(0);
  await page.getByTestId("title-settings").click();
  await expect(page.getByTestId("settings-panel")).toBeVisible();
  for (const id of ["fullscreen", "resolution", "vsync", "vsync-note"]) {
    await expect(page.getByTestId(id), id).toHaveCount(0);
  }
});
