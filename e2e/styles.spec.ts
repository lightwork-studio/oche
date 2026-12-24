import { readFileSync } from "node:fs";
import type { Page } from "@playwright/test";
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
 * The starting styles in the page: the screen that asks which darts to play, with the keyboard and
 * with the mouse, in all four windows, and what a style changes once it is picked. The scenario
 * `style-choice` is a player with three styles open, the Handful the last one used, and the Old Pair
 * locked at two of its three doubles.
 */

const SIZES = [
  [1280, 720],
  [1024, 768],
  [800, 600],
  [600, 900],
] as const;

/** Longer than the screen holds a pick off for. */
const GUARD_MS = 310;

const RUN_KEY = "oche.save.run";

const screen = async (page: Page) => (await readState(page)).run?.screen ?? null;
const style = async (page: Page) => (await readState(page)).run?.style;

async function openChoice(page: Page, width: number, height: number): Promise<void> {
  await page.setViewportSize({ width, height });
  await page.goto(scenarioUrl("style-choice", "1"));
  await waitForReady(page);
  await expect(page.getByTestId("style-choice")).toBeVisible({ timeout: 30_000 });
}

/** What leaves its card, its panel or the window, lies over its neighbour or runs into it. */
async function misfits(page: Page): Promise<string[]> {
  return page.evaluate(() => {
    const found: string[] = [];
    const panel = document.querySelector(".hud-styles");
    if (panel === null) throw new Error("no style screen on the page");
    const inside = (e: Element, box: DOMRect, what: string): void => {
      const b = e.getBoundingClientRect();
      if (
        b.left < box.left - 1 ||
        b.top < box.top - 1 ||
        b.right > box.right + 1 ||
        b.bottom > box.bottom + 1
      ) {
        found.push(`${e.className} "${e.textContent?.slice(0, 30)}" leaves ${what}`);
      }
      if (e.clientWidth > 0 && e.scrollWidth > e.clientWidth + 1) {
        found.push(`${e.className} "${e.textContent?.slice(0, 30)}" is too wide`);
      }
    };
    inside(panel, new DOMRect(0, 0, innerWidth, innerHeight), "the window");
    for (const e of panel.children) inside(e, panel.getBoundingClientRect(), "the panel");
    const cards = [...panel.querySelectorAll(".hud-style")];
    for (const card of cards) {
      inside(card, panel.getBoundingClientRect(), "the panel");
      const box = card.getBoundingClientRect();
      for (const e of card.querySelectorAll("*")) inside(e, box, "its card");
      // Two lines side by side read as two: a gap wider than the spaces in them.
      const lines = [...card.querySelectorAll(".hud-style-line")].map((line) => {
        const words = document.createRange();
        words.selectNodeContents(line);
        return { text: line.textContent, box: words.getBoundingClientRect() };
      });
      for (const [i, left] of lines.entries()) {
        const right = lines[i + 1];
        if (right === undefined || right.box.top >= left.box.bottom) continue;
        if (right.box.left - left.box.right < 10) {
          found.push(`"${left.text}" runs into "${right.text}"`);
        }
      }
      for (const other of cards) {
        if (other === card) continue;
        const o = other.getBoundingClientRect();
        if (o.left < box.right && o.right > box.left && o.top < box.bottom && o.bottom > box.top) {
          found.push(`${card.textContent?.slice(0, 20)} lies over another card`);
        }
      }
    }
    return found;
  });
}

test.describe("the choice of a starting style", () => {
  test.describe.configure({ timeout: 120_000 });

  for (const [width, height] of SIZES) {
    test(`works with the keyboard at ${width}×${height}`, async ({ page }) => {
      await openChoice(page, width, height);
      expect(await misfits(page)).toEqual([]);

      // The last style used is the one Enter starts with.
      const cards = page.getByTestId("style-cards").locator("button");
      await expect(cards).toHaveCount(4);
      await expect(page.getByTestId("style-handful")).toBeFocused();
      await advance(page, GUARD_MS);

      // The locked one can be reached to be read. Its key and Enter on it do nothing.
      await page.keyboard.press("ArrowLeft");
      await expect(page.getByTestId("style-old-pair")).toBeFocused();
      await expect(page.getByTestId("style-lock-old-pair")).toContainText(
        "Win legs on 3 different doubles",
      );
      await expect(page.getByTestId("style-lock-old-pair")).toContainText("2 of 3");
      await page.keyboard.press("Enter");
      await page.keyboard.press("2");
      await advance(page, 20);
      expect(await screen(page)).toBe("style");

      // The arrows reach every card, and up and down go where the cards stand.
      await page.keyboard.press("ArrowLeft");
      await expect(page.getByTestId("style-house-darts")).toBeFocused();
      const place = (id: string) => page.getByTestId(id).boundingBox();
      const house = await place("style-house-darts");
      await page.keyboard.press("ArrowDown");
      const below = await page.evaluate(
        () => document.activeElement?.getAttribute("data-testid") ?? "",
      );
      const next = await place(below);
      const oneRow = house?.y === (await place("style-all-weathers"))?.y;
      if (oneRow) expect(next?.x).toBeGreaterThan(house?.x ?? 0);
      else expect(next).toMatchObject({ x: house?.x });

      // Enter on an open one starts the run with it.
      await page.getByTestId("style-handful").focus();
      await page.keyboard.press("Enter");
      await advance(page, 20);
      await expect(page.getByTestId("style-choice")).toBeHidden();
      expect((await readState(page)).run).toMatchObject({ style: "handful", screen: null, leg: 0 });
      expect((await readState(page)).game?.dartsLeft).toBe(4);
    });

    test(`works with the mouse at ${width}×${height}`, async ({ page }) => {
      await openChoice(page, width, height);

      // A click that lands as the screen comes up, such as a double click's second, picks nothing.
      await page.getByTestId("style-house-darts").click();
      await advance(page, 20);
      expect(await screen(page)).toBe("style");
      await advance(page, GUARD_MS);

      // Neither does one on the locked style.
      const box = await page.getByTestId("style-old-pair").boundingBox();
      if (box === null) throw new Error("the Old Pair isn't on screen");
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await advance(page, 20);
      expect(await screen(page)).toBe("style");

      await page.getByTestId("style-all-weathers").click();
      await advance(page, 20);
      await expect(page.getByTestId("style-choice")).toBeHidden();
      expect(await style(page)).toBe("all-weathers");
      expect((await readState(page)).game).toMatchObject({ dartsLeft: 3, darts: [] });
    });
  }

  test("a new player finds one style open, and sees what opens the others", async ({ page }) => {
    for (const [width, height] of SIZES) {
      await page.setViewportSize({ width, height });
      await page.goto("/?seed=styles-new");
      await waitForReady(page);
      // New run is right under the lesson.
      await expect(page.getByTestId("start-lesson")).toBeFocused();
      await page.keyboard.press("ArrowDown");
      await expect(page.getByTestId("new-run")).toBeFocused();
      await page.keyboard.press("Enter");
      await advance(page, GUARD_MS + 20);
      await expect(page.getByTestId("style-house-darts")).toBeFocused();
      for (const [id, how, progress] of [
        ["old-pair", "Win legs on 3 different doubles", "0 of 3"],
        ["handful", "Throw 300 darts", "0 of 300"],
        ["all-weathers", "Finish 3 runs, won or lost", "0 of 3"],
      ] as const) {
        const lock = page.getByTestId(`style-lock-${id}`);
        await expect(lock).toContainText(how);
        await expect(lock).toContainText(progress);
        await expect(page.getByTestId(`style-${id}`)).toHaveAttribute("aria-disabled", "true");
      }
      // Three locks are the tallest the screen gets.
      expect(await misfits(page), `${width}×${height}`).toEqual([]);
    }
    await page.keyboard.press("Enter");
    await advance(page, 20);
    expect((await readState(page)).run).toMatchObject({
      seed: "styles-new",
      style: "house-darts",
      screen: null,
    });
    expect((await readState(page)).game?.dartsLeft).toBe(3);
  });

  test("Escape and Back leave it for the title, with the typed seed kept and no run begun", async ({
    page,
  }) => {
    await page.goto("/?seed=styles-back");
    await waitForReady(page);
    await page.getByTestId("seed-input").fill("Fish and Chips");
    for (const leave of ["escape", "button"]) {
      await page.getByTestId("new-run").click();
      await advance(page, GUARD_MS + 20);
      expect(await screen(page), leave).toBe("style");
      if (leave === "escape") await page.keyboard.press("Escape");
      else await page.getByTestId("style-back").click();
      await advance(page, 20);
      expect(await screen(page), leave).toBe("title");
      await expect(page.getByTestId("new-run")).toBeFocused();
      await expect(page.getByTestId("seed-input")).toHaveValue("Fish and Chips");
      expect(await page.evaluate((key) => localStorage.getItem(key), RUN_KEY)).toBeNull();
    }
    await page.getByTestId("new-run").click();
    await pickStyle(page);
    await advance(page, 20);
    expect((await readState(page)).run).toMatchObject({ seed: "Fish and Chips", screen: null });
  });

  test("the settings over it take the keys", async ({ page }) => {
    await openChoice(page, 1280, 720);
    await advance(page, GUARD_MS);
    await page.getByTestId("settings-button").click();
    await expect(page.getByTestId("settings-panel")).toBeVisible();
    await page.keyboard.press("1");
    await advance(page, 20);
    expect(await screen(page)).toBe("style");
    await page.keyboard.press("Escape");
    await expect(page.getByTestId("settings-panel")).toBeHidden();
    await page.keyboard.press("1");
    await advance(page, 20);
    expect(await style(page)).toBe("house-darts");
  });

  test("a picked style is in the save, comes back after a reload, and is the next one offered", async ({
    page,
  }) => {
    // A player who has every style and played the Handful last.
    const profile = readFileSync("src/core/meta/fixtures/profile-v2.save", "utf8");
    await page.addInitScript((text) => {
      if (localStorage.getItem("oche.save.profile") === null) {
        localStorage.setItem("oche.save.profile", text);
      }
    }, profile);
    await page.goto("/?seed=styles-kept");
    await waitForReady(page);
    await page.getByTestId("new-run").click();
    await advance(page, 20);
    await expect(page.getByTestId("style-handful")).toBeFocused({ timeout: 30_000 });
    await pickStyle(page, "all-weathers");
    await advance(page, 20);
    const saved = await page.evaluate((key) => localStorage.getItem(key), RUN_KEY);
    expect(JSON.parse(saved ?? "{}")).toMatchObject({ data: { run: { style: "all-weathers" } } });
    await page.reload();
    await waitForReady(page);
    await page.getByTestId("continue-run").click();
    await advance(page, 20);
    expect(await style(page)).toBe("all-weathers");
    await page.keyboard.press("Escape");
    await advance(page, 20);
    await page.getByTestId("quit-to-menu").click();
    await advance(page, 20);
    await page.getByTestId("new-run").click();
    await advance(page, GUARD_MS);
    await page.getByTestId("confirm-new-run").click();
    await advance(page, 20);
    await expect(page.getByTestId("style-all-weathers")).toBeFocused();
    await expect(page.getByTestId("style-all-weathers")).toContainText("Last used");
  });
});

test.describe("what a style changes on screen", () => {
  test.describe.configure({ timeout: 90_000 });

  for (const [width, height] of SIZES) {
    test(`four darts have their places in the visit at ${width}×${height}`, async ({ page }) => {
      await page.setViewportSize({ width, height });
      await page.goto(scenarioUrl("leg-four-darts", "1"));
      await waitForReady(page);
      await expect(page.getByTestId("visit-slots").locator("> *")).toHaveCount(4);
      const out = await page.evaluate(() => {
        const visit = document.querySelector('[data-testid="visit"]');
        if (visit === null) throw new Error("no visit on the page");
        const box = visit.getBoundingClientRect();
        return [...visit.querySelectorAll("*")]
          .filter((e) => e.getClientRects().length > 0)
          .filter((e) => {
            const b = e.getBoundingClientRect();
            return b.left < box.left - 1 || b.right > box.right + 1 || b.bottom > box.bottom + 1;
          })
          .map((e) => `${e.className}: ${e.textContent}`);
      });
      expect(out).toEqual([]);
      await drawFrame(page);
    });
  }

  test("the run's summary names it", async ({ page }) => {
    await page.goto(scenarioUrl("run-summary", "1"));
    await waitForReady(page);
    const row = page.getByTestId("run-summary").locator("tr").first();
    await expect(row).toContainText("Style");
    await expect(row).toContainText("House Darts");
  });
});
