import { SETTINGS_VERSION } from "../src/platform/settings";
import { drawNothing } from "./gpu-work";
import { advance, expect, pickStyle, readState, test, waitForReady } from "./support";

/** The way from the title to the career and back, which makes the title anew. */

test("a run that couldn't be saved is saved on the way to the career", async ({ page }) => {
  await drawNothing(page);
  await page.goto("/?seed=way");
  await waitForReady(page);
  await page.getByTestId("new-run").click();
  await pickStyle(page);
  await advance(page, 600);
  // From here on there is no room for a save, until the player is back at the title.
  await page.evaluate(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = () => {
      throw new Error("there is no room");
    };
    window.addEventListener("room", () => {
      Storage.prototype.setItem = setItem;
    });
  });
  await advance(page, 5000);
  const played = (await readState(page)).game;
  expect(played).toMatchObject({ phase: "aiming", turn: 0 });
  await page.keyboard.press("Escape");
  await advance(page, 20);
  await page.getByTestId("quit-to-menu").click();
  await advance(page, 20);
  expect((await readState(page)).run).toMatchObject({ screen: "title", saved: { ok: false } });

  await page.evaluate(() => window.dispatchEvent(new Event("room")));
  await page.getByTestId("open-career").click();
  await advance(page, 20);
  await expect(page.getByTestId("career-create")).toBeVisible();
  await page.keyboard.press("Escape");
  await advance(page, 400);
  await page.getByTestId("continue-run").click();
  await advance(page, 20);
  const now = (await readState(page)).game;
  expect(now?.phase).toBe("aiming");
  // The time spent aiming isn't given back.
  expect(now?.timer?.leftMs).toBeLessThanOrEqual(played?.timer?.leftMs ?? 0);
});

test("the title says once in a page that the settings are a newer version's", async ({ page }) => {
  const newer = JSON.stringify({ version: SETTINGS_VERSION + 1 });
  await page.addInitScript((text) => localStorage.setItem("oche.settings", text), newer);
  await drawNothing(page);
  await page.goto("/?seed=way");
  await waitForReady(page);
  await expect(page.getByTestId("save-notice-text")).toContainText("from a newer version");
  await page.getByTestId("save-notice-dismiss").click();
  await page.getByTestId("open-career").click();
  await advance(page, 20);
  await expect(page.getByTestId("career-create")).toBeVisible();
  await page.keyboard.press("Escape");
  await advance(page, 400);
  await expect(page.getByTestId("title")).toBeVisible();
  await expect(page.getByTestId("save-notice")).toBeHidden();
  // A new page says it again.
  await page.reload();
  await waitForReady(page);
  await expect(page.getByTestId("save-notice-text")).toContainText("from a newer version");
});
