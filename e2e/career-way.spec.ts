import type { Page } from "@playwright/test";
import { SETTINGS_VERSION } from "../src/platform/settings";
import { holdScript, lookAt, openCareer } from "./career-script";
import { drawNothing } from "./gpu-work";
import { advance, expect, pickStyle, readState, test, waitForReady } from "./support";

/** The way from the title to the career and back, which makes the title anew. */

/**
 * The title, with a run in it that has moved on since there was no room for a save any more. The event `room`
 * makes room again. Says how the leg stood as the player left it.
 */
async function unsavedAtTitle(page: Page) {
  await page.getByTestId("new-run").click();
  await pickStyle(page);
  await advance(page, 600);
  await page.evaluate(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = () => {
      const { dataset } = document.documentElement;
      dataset.tries = String(Number(dataset.tries ?? 0) + 1);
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
  return played;
}
const makeRoom = (page: Page) => page.evaluate(() => window.dispatchEvent(new Event("room")));
/** How often something couldn't be saved. */
const tries = (page: Page) =>
  page.evaluate(() => Number(document.documentElement.dataset.tries ?? 0));

/** In the career, back to the title and on with the run: the time spent aiming isn't given back. */
async function goesOnFrom(page: Page, played: Awaited<ReturnType<typeof unsavedAtTitle>>) {
  await advance(page, 20);
  await expect(page.getByTestId("career-create")).toBeVisible();
  await lookAt(page, "career-create");
  await page.keyboard.press("Escape");
  await advance(page, 400);
  await page.getByTestId("continue-run").click();
  await advance(page, 20);
  const now = (await readState(page)).game;
  expect(now?.phase).toBe("aiming");
  expect(now?.timer?.leftMs).toBeLessThanOrEqual(played?.timer?.leftMs ?? 0);
}

test("a run that couldn't be saved is saved on the way to the career", async ({ page }) => {
  await drawNothing(page);
  await page.goto("/?seed=way");
  await waitForReady(page);
  const played = await unsavedAtTitle(page);
  await makeRoom(page);
  await openCareer(page);
  await goesOnFrom(page, played);
});

test("the last save waits until the career is there, and isn't made for one that can't be loaded", async ({
  page,
  pageErrors,
}) => {
  const script = await holdScript(page);
  await drawNothing(page);
  await page.goto("/?seed=way");
  await waitForReady(page);
  await expect.poll(script.asked).toBe(1);
  const played = await unsavedAtTitle(page);

  const before = await tries(page);
  expect(before).toBeGreaterThan(0);
  await page.getByTestId("open-career").click();
  script.end("fail");
  await expect(page.getByTestId("career-failed")).toBeVisible();
  // The title is still there with the run, and nothing was given up for it.
  expect(await tries(page)).toBe(before);
  expect((await readState(page)).run).toMatchObject({ screen: "title", canContinue: true });

  await page.getByTestId("career-again").click();
  await expect.poll(script.asked).toBe(2);
  expect(await tries(page)).toBe(before);
  // There is room by the time the player really goes.
  await makeRoom(page);
  script.end("go");
  await expect(page.getByTestId("career-failed")).toBeHidden();
  await goesOnFrom(page, played);
  pageErrors.length = 0;
});

test("the title says once in a page that the settings are a newer version's", async ({ page }) => {
  const newer = JSON.stringify({ version: SETTINGS_VERSION + 1 });
  await page.addInitScript((text) => localStorage.setItem("oche.settings", text), newer);
  await drawNothing(page);
  await page.goto("/?seed=way");
  await waitForReady(page);
  await expect(page.getByTestId("save-notice-text")).toContainText("from a newer version");
  await page.getByTestId("save-notice-dismiss").click();
  await openCareer(page);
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
