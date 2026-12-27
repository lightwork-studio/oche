import { readFile } from "node:fs/promises";
import type { Page } from "@playwright/test";
import { NAMED_EVENTS } from "../src/core/career/names/events";
import { decodeNames, encodeNames, writeNamesFile } from "../src/core/career/names/file";
import { firstNameKind } from "../src/core/career/world/names";
import { LONG_NAMES } from "../src/scenarios/career/names";
import { lookAt, openCareer } from "./career-script";
import { focused, focusShows, PAD, plugIn, tap } from "./gamepad";
import { advance, drawFrame, expect, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";
import { WINDOWS } from "./windows";

/** The player's own names for the people and events of a career (`src/core/career/names`). */

async function open(page: Page, scenario: string, seed = "career"): Promise<void> {
  await page.goto(scenarioUrl(scenario, seed));
  await waitForReady(page);
  await settle(page);
}

/** Has the page show what was done on it. */
async function settle(page: Page): Promise<void> {
  await advance(page, 20);
  await drawFrame(page);
}

const news = (page: Page) => page.getByTestId("career-names-news");
const card = (page: Page) => page.getByTestId("career-named");
const count = (page: Page) => page.getByTestId("career-names-count");
const rowOf = (page: Page, name: string) =>
  page.getByTestId("career-names-list").getByRole("option").filter({ hasText: name });

async function find(page: Page, words: string): Promise<void> {
  await page.getByTestId("career-names-search").fill(words);
  await settle(page);
}

/** Every page and way of the career, by the seed of "career-renamed" after its writing. */
const PLACES = [
  "tour",
  "pub",
  "match_messages",
  "tour_calendar",
  "tour_rankings",
  "match_draw_3:floor-07",
  "match_match",
  "result_match-result",
  "after_event-result",
  "tour_player_57",
  "tour_history",
  "tour_training",
  "tour_money",
  "tour_names",
  "board",
  "sets",
  "walk-on",
] as const;

for (const writing of ["words", "wide"] as const) {
  for (const place of PLACES) {
    test(`the longest names, ${writing}, have room in ${place}`, async ({ page }) => {
      test.setTimeout(240_000);
      await open(page, "career-renamed", `${writing}_${place}`);
      if (place === "walk-on") {
        await advance(page, 2000);
        await drawFrame(page);
        await expect(page.getByTestId("walk-on-name")).toBeVisible();
      }
      const faults: string[] = [];
      for (const [width, height] of WINDOWS) {
        await page.setViewportSize({ width, height });
        await drawFrame(page);
        const found = await textFaults(page);
        faults.push(...found.map((fault) => `${width}x${height}, ${fault}`));
      }
      expect(faults).toEqual([]);
    });
  }
}

/** What stands on the page, is read out or comes up over it, but for the names page's own column of old names. */
function shown(page: Page): Promise<readonly string[]> {
  return page.evaluate(() => {
    const all: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>('[data-testid="hud"] *')) {
      for (const n of e.childNodes) if (n.nodeType === 3) all.push(n.textContent ?? "");
      for (const name of ["aria-label", "title", "placeholder", "aria-description"]) {
        all.push(e.getAttribute(name) ?? "");
      }
    }
    return all.filter((words) => words.trim() !== "");
  });
}

test("no event goes by its old name anywhere, not even for a screen reader", async ({ page }) => {
  test.setTimeout(240_000);
  const old = NAMED_EVENTS.map(({ invented }) => invented.replace(/^The /, ""));
  for (const place of PLACES) {
    if (place === "tour_names") continue;
    await open(page, "career-renamed", `words_${place}`);
    if (place === "walk-on") await advance(page, 2000);
    await drawFrame(page);
    const words = await shown(page);
    expect(words.length, place).toBeGreaterThan(5);
    const left = words.filter((w) => old.some((name) => w.includes(name)));
    expect(left, place).toEqual([]);
  }
  // They are there without the names.
  await open(page, "career-office");
  expect((await shown(page)).some((w) => old.some((name) => w.includes(name)))).toBe(true);
});

test("somebody is found, renamed and called that everywhere, until the old name is back", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, "career-names");
  await expect(count(page)).toHaveText("Every name is the game's own.");
  const first = page.getByTestId("career-names-list").getByRole("option").first();
  const was = (await first.locator("span").first().textContent()) ?? "";
  await find(page, was.toUpperCase());
  await rowOf(page, was).click();
  await expect(card(page)).toContainText("Original name");
  await expect(card(page).getByRole("heading")).toContainText(was);
  // As text, whatever it looks like.
  await page.getByTestId("career-name-first").fill("<b>Some</b>");
  await page.getByTestId("career-name-last").fill("  Body   Example ");
  await page.getByTestId("career-name-nickname").fill("");
  await page.getByTestId("career-name-last").press("Enter");
  await settle(page);
  await expect(news(page)).toHaveText("Renamed. The new name shows everywhere.");
  await expect(count(page)).toHaveText("1 person renamed.");
  await find(page, "body ex");
  await expect(rowOf(page, "<b>Some</b> Body Example")).toContainText(was);

  await page.getByTestId("career-nav-rankings").click();
  await settle(page);
  const row = page
    .getByTestId("career-ranking")
    .getByRole("option")
    .filter({ hasText: "Body Example" });
  await expect(row).toContainText("<b>Some</b> Body Example");
  await expect(row.locator("b")).toHaveCount(0);
  await row.dblclick();
  await settle(page);
  await expect(page.getByTestId("career-player-name")).toHaveText("<b>Some</b> Body Example");
  // From their own page it leads straight to the field.
  await page.getByTestId("career-rename").click();
  await settle(page);
  await expect(page.getByTestId("career-name-first")).toBeFocused();
  await page.getByTestId("career-name-back").click();
  await settle(page);
  await expect(news(page)).toHaveText("The original name is back.");
  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("career-player-name")).toHaveText(was);
});

test("an event is renamed from its own page, and its series on the way", async ({ page }) => {
  await open(page, "career-names");
  await page.getByTestId("career-nav-calendar").click();
  await settle(page);
  await page.getByTestId("career-filter-all").click();
  await settle(page);
  const event = page.getByRole("option").filter({ hasText: "Floor Event 7" }).first();
  await event.click();
  await settle(page);
  await page.getByTestId("career-rename").click();
  await settle(page);
  await expect(page.getByTestId("career-name-event")).toBeFocused();
  await expect(page.getByTestId("career-name-event")).toHaveValue("Floor Event 7");
  await page.getByTestId("career-name-series").click();
  await settle(page);
  await page.getByTestId("career-name-event").fill("Example Day");
  await page.getByTestId("career-name-keep").click();
  await settle(page);
  await expect(rowOf(page, "Example Day 7")).toContainText("Floor Event 7");
  await page.keyboard.press("Escape");
  await settle(page);
  await expect(page.getByTestId("career-event-title")).toHaveText("Example Day 7");
});

test("what can't be a name says why, and changes nothing", async ({ page }) => {
  await open(page, "career-names");
  const [first, last, nickname] = ["first", "last", "nickname"].map((f) =>
    page.getByTestId(`career-name-${f}`),
  );
  if (!first || !last || !nickname) throw new Error("a field is missing");
  await page.getByTestId("career-names-list").getByRole("option").first().click();
  await first.fill("");
  await last.fill("x".repeat(19));
  await nickname.fill("Turned \u202e round");
  await page.getByTestId("career-name-keep").click();
  await settle(page);
  await expect(first).toBeFocused();
  await expect(first).toHaveAttribute("aria-invalid", "true");
  await expect(page.getByTestId("career-name-first-problem")).toBeVisible();
  await expect(page.getByTestId("career-name-last-problem")).toHaveText("18 letters at the most.");
  await expect(page.getByTestId("career-name-nickname-problem")).toContainText("nobody can see");
  await expect(count(page)).toHaveText("Every name is the game's own.");
  // One of these letters isn't in the game's fonts. That is no fault.
  await last.fill("Example");
  await nickname.fill("");
  await first.fill("Ж");
  await expect(page.getByTestId("career-named-hint")).toContainText("has no “Ж”");
});

/** Gives the first two of the people and one event a name. */
async function giveSome(page: Page): Promise<void> {
  for (const [at, name] of ["One", "Two"].entries()) {
    await page.getByTestId("career-names-list").getByRole("option").nth(at).click();
    await page.getByTestId("career-name-first").fill("Example");
    await page.getByTestId("career-name-last").fill(name);
    await page.getByTestId("career-name-keep").click();
    await settle(page);
  }
  await page.getByTestId("career-names-tab-events").click();
  await settle(page);
  await rowOf(page, "Seaside Classic").click();
  await page.getByTestId("career-name-event").fill("Example Cup");
  await page.getByTestId("career-name-keep").click();
  await settle(page);
  await expect(count(page)).toHaveText("1 event and 2 people renamed.");
}

/** Presses `button`, which hands out a file, and gives what is in it. */
async function saved(page: Page, button: string): Promise<{ name: string; text: string }> {
  const download = page.waitForEvent("download");
  await page.getByTestId(button).click();
  const file = await download;
  return { name: file.suggestedFilename(), text: await readFile(await file.path(), "utf8") };
}

async function load(page: Page, text: string, name = "names.json"): Promise<void> {
  const chooser = page.waitForEvent("filechooser");
  await page.getByTestId("career-names-load").click();
  const buffer = Buffer.from(text, "utf8");
  await (await chooser).setFiles({ name, mimeType: "application/json", buffer });
  await settle(page);
}

/** Lets the player see a question that has come up without their asking. */
const look = (page: Page) => lookAt(page, "career-question");

const question = (page: Page) => page.getByTestId("career-question");

test("the names go into a file and come back from it, and nothing is lost without asking", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, "career-names");
  await expect(page.getByTestId("career-names-save")).toBeDisabled();
  await expect(page.getByTestId("career-names-reset")).toBeDisabled();
  await giveSome(page);
  const file = await saved(page, "career-names-save");
  expect(file.name).toBe("career-names.json");
  expect(JSON.parse(file.text)).toMatchObject({
    format: "oche-names",
    version: 1,
    events: [{ event: "seaside", name: "Example Cup" }],
    careers: [{ people: [{ last: "One" }, { last: "Two" }] }],
  });

  // All of them back: it says how many, and hands them out first for who wants that.
  await page.getByTestId("career-names-reset").click();
  await look(page);
  await expect(question(page)).toContainText("1 event and 2 people renamed.");
  await expect(question(page)).not.toContainText("Look whether");
  expect((await saved(page, "career-answer-save-first")).text).toBe(file.text);
  // Nobody can tell the game whether the file was written.
  await expect(question(page)).toContainText("Look whether the file is there.");
  expect(await textFaults(page)).toEqual([]);
  // The second of two quick presses isn't an answer to it.
  await page.getByTestId("career-answer-reset").click();
  await expect(question(page)).toBeVisible();
  await look(page);
  await page.getByTestId("career-answer-reset").click();
  await settle(page);
  await expect(news(page)).toHaveText("All original names are back.");
  await expect(count(page)).toHaveText("Every name is the game's own.");

  // Nothing is taken before the player has said so.
  await load(page, file.text);
  await expect(question(page)).toContainText("Names for 1 event and 2 people.");
  await look(page);
  await page.getByTestId("career-ask-close").click();
  await expect(count(page)).toHaveText("Every name is the game's own.");
  await load(page, file.text);
  await look(page);
  await page.getByTestId("career-answer-events").click();
  await settle(page);
  await expect(count(page)).toHaveText("1 event renamed.");
  await load(page, file.text);
  await look(page);
  await page.getByTestId("career-answer-take").click();
  await settle(page);
  await expect(count(page)).toHaveText("1 event and 2 people renamed.");

  // One that takes the place of a name says so, and offers the file first.
  await load(page, file.text.replace('"name": "Example Cup"', '"name": "Another Cup"'));
  await expect(question(page)).toContainText(
    "1 of your 3 names will be replaced. All others stay.",
  );
  await expect(page.getByTestId("career-answer-save-first")).toBeVisible();
  await look(page);
  expect(await textFaults(page)).toEqual([]);
  await page.getByTestId("career-answer-take").click();
  await settle(page);
  await expect(rowOf(page, "Another Cup")).toHaveCount(1);
});

test("a file that is damaged, newer or no file of names changes nothing and says so", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, "career-names");
  await giveSome(page);
  const { text } = await saved(page, "career-names-save");
  const cases = [
    ["not JSON", text.slice(0, -20), "damaged"],
    ["a newer game's", text.replace('"version": 1', '"version": 2'), "newer version"],
    ["another file", JSON.stringify({ hello: "world" }), "no names in it"],
    ["a name with more to it", text.replace("Example Cup", "Example\\u202e Cup"), "nobody can see"],
    ["a list without end", " ".repeat(1_000_001), "far too long"],
    // A megabyte of somebody else's text, as a value and as the name of a field.
    ["a long world", text.replace(/"world": "/, `$&${"W".repeat(990_000)}`), "at most 8"],
    ["a long name", text.replace("Example Cup", "W".repeat(990_000)), "at most 200"],
    ["a long field", text.replace('"careers"', `"${"W".repeat(990_000)}": 1, $&`), "known field"],
    [
      "a long line",
      text.replace('"careers"', `"${"w w\\n".repeat(150_000)}": 1, $&`),
      "known field",
    ],
  ] as const;
  for (const [what, file, says] of cases) {
    await load(page, file);
    await expect(news(page), what).toContainText(says);
    await expect(news(page), what).toContainText("Nothing has changed.");
    await expect(question(page)).toBeHidden();
    await expect(count(page)).toHaveText("1 event and 2 people renamed.");
    expect(await textFaults(page), what).toEqual([]);
    expect((await news(page).boundingBox())?.height, what).toBeLessThan(120);
    // The list and the ways out of it are still there.
    await expect(rowOf(page, "Example Cup")).toBeInViewport();
    await expect(page.getByTestId("career-names-load")).toBeInViewport({ ratio: 1 });
  }
});

test("what is written stays while the player looks elsewhere, until it is saved", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await open(page, "career-names");
  const list = page.getByTestId("career-names-list").getByRole("option");
  const last = page.getByTestId("career-name-last");
  const hint = page.getByTestId("career-named-hint");
  await list.nth(0).click();
  const was = await last.inputValue();
  await last.fill("Unfinished");
  await expect(hint).toBeHidden();
  // Somebody else, another tab, a search and another page.
  await list.nth(1).click();
  await expect(last).not.toHaveValue("Unfinished");
  await list.nth(0).click();
  await expect(last).toHaveValue("Unfinished");
  await expect(hint).toHaveText("This isn't saved yet.");
  await page.getByTestId("career-names-tab-events").click();
  await settle(page);
  await page.getByTestId("career-names-tab-people").click();
  await find(page, "nobody at all");
  await find(page, "");
  await list.nth(0).click();
  await expect(last).toHaveValue("Unfinished");
  await list.nth(0).press("Escape");
  await settle(page);
  await expect(page.getByTestId("career-office")).toBeVisible();
  await page.getByTestId("career-nav-history").click();
  await settle(page);
  await page.getByTestId("career-to-names").click();
  await settle(page);
  await list.nth(0).click();
  await expect(last).toHaveValue("Unfinished");
  await expect(count(page)).toHaveText("Every name is the game's own.");
  // Saved or put back, there is nothing left of it.
  await page.getByTestId("career-name-keep").click();
  await settle(page);
  await expect(count(page)).toHaveText("1 person renamed.");
  await expect(hint).toBeHidden();
  await last.fill("Something else");
  await page.getByTestId("career-name-back").click();
  await settle(page);
  await expect(last).toHaveValue(was);
});

test("a random name is of the kind that goes with the face", async ({ page }) => {
  await open(page, "career-names");
  const list = page.getByTestId("career-names-list").getByRole("option");
  const first = page.getByTestId("career-name-first");
  const names = await list.locator("span:first-child").allTextContents();
  for (const kind of ["man", "woman"] as const) {
    const at = names.findIndex((name) => firstNameKind(name.split(" ")[0] ?? "") === kind);
    expect(at, kind).toBeGreaterThanOrEqual(0);
    await list.nth(at).click();
    for (let i = 0; i < 4; i++) {
      await page.getByTestId("career-name-any").click();
      expect(firstNameKind(await first.inputValue()), await first.inputValue()).toBe(kind);
    }
  }
});

/** The game itself, with a career that is saved, open at its names. */
async function openSaved(page: Page): Promise<void> {
  await page.goto("/?seed=names");
  await waitForReady(page);
  await toNames(page);
}

async function toNames(page: Page): Promise<void> {
  await openCareer(page);
  await expect(page.getByTestId("career-office")).toBeVisible();
  await page.getByTestId("career-nav-history").click();
  await settle(page);
  await page.getByTestId("career-to-names").click();
  await settle(page);
}

/** Puts a career into the browser's storage before the game starts. */
async function putCareer(page: Page): Promise<void> {
  const save = await readFile(
    new URL("../src/scenarios/career/saved/pub.txt", import.meta.url),
    "utf8",
  );
  await page.context().addInitScript((text) => {
    if (localStorage.getItem("oche.save.career") === null) {
      localStorage.setItem("oche.save.career", text);
    }
  }, save);
}

async function rename(page: Page, at: number, last: string): Promise<void> {
  await page.getByTestId("career-names-list").getByRole("option").nth(at).click();
  await page.getByTestId("career-name-last").fill(last);
  await page.getByTestId("career-name-keep").click();
  await settle(page);
}

test("names that can't be saved last until the game is closed, also by way of the title", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await putCareer(page);
  await page.addInitScript(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = function (key: string, value: string) {
      if (key.includes("career-names") && document.documentElement.dataset.room !== "yes") {
        throw new Error("the disk is full");
      }
      setItem.call(this, key, value);
    };
  });
  await openSaved(page);
  await rename(page, 0, "Unkept");
  await expect(news(page)).toContainText("They last until you close the game.");
  await page.getByTestId("career-nav-office").click();
  await settle(page);
  await page.getByTestId("career-leave").click();
  await settle(page);
  await expect(page.getByTestId("open-career")).toBeVisible();
  await toNames(page);
  await expect(count(page)).toHaveText("1 person renamed.");
  await expect(rowOf(page, "Unkept")).toHaveCount(1);
  // Once there is room they are saved without another word.
  await page.evaluate(() => {
    document.documentElement.dataset.room = "yes";
  });
  await page.getByTestId("career-nav-office").click();
  await settle(page);
  await page.getByTestId("career-nav-history").click();
  await settle(page);
  await page.getByTestId("career-to-names").click();
  await settle(page);
  await expect(news(page)).toBeHidden();
  const kept = await page.evaluate(() => localStorage.getItem("oche.save.career-names"));
  expect(kept).toContain("Unkept");
});

test("a file that is damaged in the meantime stops a change, which is still written there", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await putCareer(page);
  await openSaved(page);
  await rename(page, 0, "Before");
  await page.evaluate(() => localStorage.setItem("oche.save.career-names", "{ damaged"));
  await rename(page, 1, "After");
  await expect(news(page)).toContainText("was damaged");
  await expect(count(page)).toHaveText("1 person renamed.");
  await expect(rowOf(page, "Before")).toHaveCount(1);
  await expect(page.getByTestId("career-name-last")).toHaveValue("After");
  expect(await textFaults(page)).toEqual([]);
  await page.getByTestId("career-name-keep").click();
  await settle(page);
  await expect(news(page)).toHaveText("Renamed. The new name shows everywhere.");
  await expect(count(page)).toHaveText("2 people renamed.");
});

test("two windows lose no name over a damaged file, and one says what else is gone", async ({
  page,
  context,
}) => {
  test.setTimeout(240_000);
  await putCareer(page);
  await openSaved(page);
  await rename(page, 0, "One");
  await page.getByTestId("career-name-back").click();
  await settle(page);
  const other = await context.newPage();
  await openSaved(other);
  await rename(other, 1, "Two");
  await page.evaluate(() => localStorage.setItem("oche.save.career-names", "{ damaged"));
  // This one has no names to put in again, and has never seen the other's.
  await rename(page, 2, "Three");
  await expect(news(page)).toContainText("is damaged");
  await expect(count(page)).toHaveText("Every name is the game's own.");
  await page.getByTestId("career-name-keep").click();
  await settle(page);
  await expect(news(page)).toHaveText("Renamed. The new name shows everywhere.");
  await expect(count(page)).toHaveText("1 person renamed.");
  // The other one still has its own, so nothing is gone.
  await rename(other, 3, "Four");
  await expect(news(other)).toHaveText("Renamed. The new name shows everywhere.");
  await expect(count(other)).toHaveText("3 people renamed.");
  await rename(page, 0, "One");
  await expect(count(page)).toHaveText("4 people renamed.");

  // The most there can be to say at once: a damaged file, a later name for one that couldn't be saved, more
  // careers than are kept, and still no room to save.
  await other.getByTestId("career-names-list").getByRole("option").nth(0).click();
  await other.getByTestId("career-name-first").fill(LONG_NAMES.words.first);
  await other.getByTestId("career-name-last").fill(LONG_NAMES.words.last);
  await other.getByTestId("career-name-keep").click();
  await settle(other);
  await other.evaluate(() => {
    Storage.prototype.setItem = () => {
      throw new Error("the disk is full");
    };
  });
  await other.getByTestId("career-names-tab-events").click();
  await settle(other);
  await rowOf(other, "Seaside Classic").click();
  await other.getByTestId("career-name-event").fill("Example Cup");
  await other.getByTestId("career-name-keep").click();
  await settle(other);
  await expect(news(other)).toContainText("can't be saved");
  const { careers } = decodeNames(
    await page.evaluate(() => localStorage.getItem("oche.save.career-names") ?? ""),
  );
  const [somebody] = careers[0]?.people ?? [];
  if (somebody === undefined) throw new Error("nobody has a name");
  const later = encodeNames(
    {
      events: new Map([["seaside", "Later Cup"]]),
      careers: [1, 2, 3, 4].map((n) => ({ world: `0000000${n}`, people: [somebody] })),
    },
    Math.floor(Date.now() / 1000) + 1000,
  );
  await page.evaluate((text) => {
    localStorage.setItem("oche.save.career-names", "{ damaged again");
    localStorage.setItem("oche.save.career-names.backup", text);
  }, later);
  await other.getByTestId("career-name-event").fill("Not Yet");
  await other.getByTestId("career-name-keep").click();
  await settle(other);
  for (const words of [
    "was damaged",
    "That one counts",
    `Montgomery-Wimbles” and 3 other names are gone, from this career`,
    "can't be saved",
  ]) {
    await expect(news(other)).toContainText(words);
  }
  await expect(news(other)).not.toContainText("still here");
  for (const [width, height] of WINDOWS) {
    await other.setViewportSize({ width, height });
    await drawFrame(other);
    expect(await textFaults(other), `${width}x${height}`).toEqual([]);
  }
});

test("the second of two quick presses is no answer to any question about names", async ({
  page,
}) => {
  test.setTimeout(120_000);
  await putCareer(page);
  await page.addInitScript(() =>
    localStorage.setItem("oche.settings", JSON.stringify({ version: 1, textSize: "large" })),
  );
  // Here the answers lie right under what is pressed for the questions.
  await page.setViewportSize({ width: 768, height: 1024 });
  await openSaved(page);
  await rename(page, 0, "One");
  const kept = () => page.evaluate(() => localStorage.getItem("oche.save.career-names") ?? "");
  const { events, careers } = decodeNames(await kept());
  const [first] = careers[0]?.people ?? [];
  if (first === undefined) throw new Error("nobody has a name");
  const people = Array.from({ length: 40 }, (_, i) => ({
    ...{ ...first, id: 5000 + i, was: "Somebody Else", last: "Waiting" },
  }));
  const more = encodeNames(
    { events, careers: [...careers, { world: "00000000", people }] },
    Math.floor(Date.now() / 1000) + 1000,
  );
  await page.evaluate((text) => localStorage.setItem("oche.save.career-names", text), more);
  await page.getByTestId("career-nav-office").click();
  await settle(page);
  await page.getByTestId("career-nav-history").click();
  await settle(page);
  await page.getByTestId("career-to-names").click();
  await settle(page);
  for (const link of ["career-names-reset", "career-names-others"]) {
    await page.getByTestId(link).dblclick();
    await settle(page);
    await expect(question(page), link).toBeVisible();
    expect(await kept(), link).toBe(more);
    await look(page);
    await page.getByTestId("career-ask-close").click();
    await settle(page);
  }
  await expect(count(page)).toHaveText("1 person renamed.");

  // The press after a file has been picked is none either, nor the one that comes through the system's window
  // for a file that is saved, which can stand there for longer than the question takes no press.
  const file = writeNamesFile({ events: new Map([["seaside", "Example Cup"]]), careers: [] });
  await load(page, file);
  await page.getByTestId("career-answer-take").click();
  await settle(page);
  await expect(question(page)).toBeVisible();
  await look(page);
  await page.getByTestId("career-ask-close").click();
  await settle(page);
  await page.getByTestId("career-names-reset").click();
  await look(page);
  await saved(page, "career-answer-save-first");
  await look(page);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await page.getByTestId("career-answer-reset-others").click();
  await settle(page);
  await expect(question(page)).toContainText("Look whether the file is there.");
  expect(await kept()).toBe(more);
  await look(page);
  await page.getByTestId("career-answer-reset-others").click();
  await settle(page);
  await expect(count(page)).toHaveText("Every name is the game's own.");
});

test("the question about another career's names that comes up again takes no quick press", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await putCareer(page);
  await openSaved(page);
  await rename(page, 0, "One");
  const kept = () => page.evaluate(() => localStorage.getItem("oche.save.career-names") ?? "");
  const { events, careers } = decodeNames(await kept());
  const [first] = careers[0]?.people ?? [];
  if (first === undefined) throw new Error("nobody has a name");
  const waiting = { ...first, id: 5000, was: "Somebody Else", last: "Waiting" };
  const more = encodeNames(
    {
      events,
      careers: [...careers, { world: "00000000", people: [waiting] }],
    },
    Math.floor(Date.now() / 1000) + 1000,
  );
  await page.evaluate((text) => localStorage.setItem("oche.save.career-names", text), more);
  const other = await context.newPage();
  await openSaved(other);
  await rename(page, 1, "Two");
  await page.getByTestId("career-names-others").click();
  await look(page);
  await rename(other, 2, "Three");
  await page.getByTestId("career-answer-hand-out").click();
  await settle(page);
  await page.getByTestId("career-answer-hand-out").click();
  await settle(page);
  await expect(question(page)).toBeVisible();
  await expect(count(page)).toHaveText("3 people renamed.");
  await look(page);
  await page.getByTestId("career-answer-hand-out").click();
  await settle(page);
  await expect(count(page)).toHaveText("4 people renamed.");
});

test("a question is about the names as they are now, whatever another window does", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  await putCareer(page);
  await openSaved(page);
  await rename(page, 0, "One");
  const other = await context.newPage();
  await openSaved(other);
  await rename(other, 1, "Two");
  await page.getByTestId("career-names-reset").click();
  await look(page);
  await expect(question(page)).toContainText("2 people renamed.");
  expect((await saved(page, "career-answer-save-first")).text).toContain('"last": "Two"');
  await look(page);
  // One more while the question is open: it isn't among those the player has said yes to.
  await rename(other, 2, "Three");
  await page.getByTestId("career-answer-reset").click();
  await settle(page);
  await expect(question(page)).toContainText("3 people renamed.");
  // A second quick press was meant for the question before, with two of them.
  await page.getByTestId("career-answer-reset").click();
  await settle(page);
  await expect(question(page)).toContainText("3 people renamed.");
  await look(page);
  await page.getByTestId("career-answer-reset").click();
  await settle(page);
  await expect(news(page)).toHaveText("All original names are back.");
  await expect(count(page)).toHaveText("Every name is the game's own.");
});

test("another career's names are handed out only when the player says so", async ({ page }) => {
  await open(page, "career-names");
  await giveSome(page);
  const { text } = await saved(page, "career-names-save");
  await load(page, text.replace(/"world": "[0-9a-f]{8}"/, '"world": "00000000"'));
  await expect(question(page)).toContainText("from another career");
  await expect(question(page)).toContainText("2 names go to somebody from the same country");
  // There are others without a name yet, so those the player has given people stay.
  await expect(question(page)).not.toContainText("will be replaced");
  await look(page);
  expect(await textFaults(page)).toEqual([]);
  await page.getByTestId("career-ask-close").click();
  await expect(count(page)).toHaveText("1 event and 2 people renamed.");
});

test("another career's names stay with all original names back, unless the player deletes them", async ({
  page,
}) => {
  test.setTimeout(240_000);
  await putCareer(page);
  await openSaved(page);
  await rename(page, 0, "One");
  const kept = () => page.evaluate(() => localStorage.getItem("oche.save.career-names") ?? "");
  // Forty more that wait from the career before.
  const { events, careers } = decodeNames(await kept());
  const [first] = careers[0]?.people ?? [];
  if (first === undefined) throw new Error("nobody has a name");
  const people = Array.from({ length: 40 }, (_, i) => ({
    ...first,
    id: 5000 + i,
    was: "Somebody Else",
    last: "Waiting",
  }));
  const more = encodeNames({ events, careers: [...careers, { world: "00000000", people }] });
  await page.evaluate((text) => localStorage.setItem("oche.save.career-names", text), more);
  const reset = page.getByTestId("career-names-reset");
  /** The question has room in every window, and all of it can be read. */
  const fits = async () => {
    const size = page.viewportSize();
    for (const [width, height] of WINDOWS) {
      await page.setViewportSize({ width, height });
      await drawFrame(page);
      expect(await textFaults(page), `${width}x${height}`).toEqual([]);
    }
    if (size) await page.setViewportSize(size);
  };

  await reset.click();
  await look(page);
  await expect(question(page)).toContainText("40 names from another career stay");
  const { text } = await saved(page, "career-answer-save-first");
  expect(text).not.toContain("Waiting");
  await expect(question(page)).toContainText("Look whether the file is there.");
  await look(page);
  await fits();
  await page.getByTestId("career-answer-reset").click();
  await settle(page);
  await expect(news(page)).toContainText("All original names are back. 40 names");
  await expect(count(page)).toHaveText("Every name is the game's own.");
  await expect(page.getByTestId("career-names-others")).toContainText("from another career");
  expect((await kept()).match(/Waiting/g)).toHaveLength(40);

  // Now the question is only about them, and nothing offers a file that wouldn't have them.
  await reset.click();
  await look(page);
  await expect(question(page)).toContainText("Delete the names from another career?");
  await expect(question(page)).toContainText("They aren't in the file you can save here");
  await expect(page.getByTestId("career-answer-save-first")).toHaveCount(0);
  await expect(page.getByTestId("career-answer-reset")).toHaveCount(0);
  await fits();
  await page.getByTestId("career-ask-close").click();
  expect((await kept()).match(/Waiting/g)).toHaveLength(40);

  // Both at once is an answer of its own.
  await rename(page, 0, "Again");
  await reset.click();
  await look(page);
  await expect(page.getByTestId("career-answer-reset-others")).toContainText("delete the 40");
  await page.getByTestId("career-answer-reset-others").click();
  await settle(page);
  await expect(news(page)).toContainText("The names from another career are deleted.");
  expect(await kept()).not.toMatch(/Waiting|Again/);
  await expect(reset).toBeDisabled();
});

test("everything on the page is there for the gamepad, which draws a name", async ({ page }) => {
  test.setTimeout(120_000);
  await plugIn(page);
  // A gamepad's press is none to the browser. The test's own way of pressing would pass for one.
  await page.addInitScript(() =>
    Object.defineProperty(navigator, "userActivation", { value: { isActive: false } }),
  );
  await open(page, "career-names");
  await tap(page, PAD.down);
  expect(await focused(page)).toBe("career-names-list");
  await tap(page, PAD.a);
  expect(await focused(page)).toBe("career-name-first");
  const reached = new Set<string | null>();
  for (let i = 0; i < 8; i++) {
    reached.add(await focused(page));
    expect(await focusShows(page)).toBe(true);
    await tap(page, PAD.down);
  }
  expect([...reached]).toEqual(
    expect.arrayContaining(["career-name-last", "career-name-nickname", "career-name-keep"]),
  );
  await page.getByTestId("career-name-keep").focus();
  await tap(page, PAD.right);
  if ((await focused(page)) !== "career-name-any") await tap(page, PAD.down);
  expect(await focused(page)).toBe("career-name-any");
  const before = await page.getByTestId("career-name-last").inputValue();
  await tap(page, PAD.a);
  await expect(page.getByTestId("career-name-last")).not.toHaveValue(before);
  await page.getByTestId("career-name-keep").focus();
  await tap(page, PAD.a);
  await expect(count(page)).toHaveText("1 person renamed.");
  // The bumpers turn the tabs, and the way out is where it always is.
  await tap(page, PAD.rightBumper);
  await expect(page.getByTestId("career-names-tab-events")).toHaveAttribute(
    "aria-selected",
    "true",
  );
  // The browser opens its window for a file for a key or the mouse only.
  await page.getByTestId("career-names-load").focus();
  await tap(page, PAD.a);
  await expect(news(page)).toContainText("mouse and the keyboard");
  await tap(page, PAD.b);
  await expect(page.getByTestId("career-office")).toBeVisible();
});
