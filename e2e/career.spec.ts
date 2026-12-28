import type { Locator, Page } from "@playwright/test";
import { TEXT_SIZES } from "../src/platform/settings";
import { eventName } from "../src/ui/career/cuts";
import { lookAt, openCareer, pressOn } from "./career-script";
import { focused, focusShows, PAD, plugIn, tap } from "./gamepad";
import { drawNothing } from "./gpu-work";
import { advance, drawFrame, expect, scenarioUrl, test, waitForReady } from "./support";
import { textFaults } from "./text-fit";
import { WINDOWS } from "./windows";

/** The screens of the career. What the careers behind them have come to may change, so no test names a number. */

const SCREENS = [
  "career-new",
  "career-office",
  "career-pub",
  "career-break",
  "career-broke",
  "career-opens",
  "career-asks",
  "career-card",
  "career-calendar",
  "career-rankings",
  "career-draw",
  "career-draw-names",
  "career-match",
  "career-result",
  "career-week-over",
  "career-player",
  "career-history",
  "career-training",
  "career-money",
  "career-owing",
] as const;

/** What the calendar says of an event the player can enter: they do it, or it happens when its time comes. */
const CAN_ENTER = /Open to you|By itself/;

/** The events of the month that is on show in the calendar, by what is said of them. */
function eventsOn(page: Page, name: string | RegExp): Locator {
  return page.getByTestId("career-events").getByRole("option", { name });
}

/** Turns the calendar on, month by month, to the first with such an event. */
async function turnTo(page: Page, name: string | RegExp): Promise<Locator> {
  const tabs = page.getByTestId("career-month").getByRole("tab");
  const open = await tabs.evaluateAll((all) =>
    all.findIndex((tab) => tab.getAttribute("aria-selected") === "true"),
  );
  for (let month = open; month < 12; month++) {
    if (month !== open) await pressOn(tabs.nth(month));
    if ((await eventsOn(page, name).count()) > 0) return eventsOn(page, name);
  }
  throw new Error(`no ${name} is left in the calendar`);
}

/** Sets the size of the writing as the setting does. */
async function write(page: Page, size: (typeof TEXT_SIZES)[number]): Promise<void> {
  await page.locator("[data-text-size]").evaluate((root, size) => {
    (root as HTMLElement).dataset.textSize = size;
  }, size);
  await drawFrame(page);
}

/** A text as it stands, in a pattern. */
function escaped(words: string): string {
  return words.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

/** Only the frame in which what was drawn anew has the focus again: hardly any time goes by. */
async function next(page: Page): Promise<void> {
  await advance(page, 0);
  await drawFrame(page);
}

async function open(page: Page, scenario: string): Promise<void> {
  await page.goto(scenarioUrl(scenario, "career"));
  await waitForReady(page);
  await drawFrame(page);
}

/** The place in a text such as "125th" or "126th → 125th": the last one in it. */
async function lastPlace(page: Page, testId: string): Promise<string> {
  const words = (await page.getByTestId(testId).textContent()) ?? "";
  return words.match(/\d+(?:st|nd|rd|th)(?!.*\d(?:st|nd|rd|th))/)?.[0] ?? "no place";
}

/** The pages that scroll as a whole, or in columns of their own. */
const READ = [
  "career-pub",
  "career-break",
  "career-broke",
  "career-office",
  "career-match",
  "career-result",
  "career-week-over",
  "career-player",
  "career-history",
  "career-training",
  "career-money",
] as const;

/** What the player gets to on a screen, where it is laid out in another way. */
const DEEPER: readonly {
  readonly name: string;
  readonly scenario: string;
  readonly go: (page: Page) => Promise<void>;
}[] = [
  {
    name: "a round as a list",
    scenario: "career-draw",
    async go(page) {
      await pressOn(page.getByTestId("career-draw-mode-rounds"));
      await pressOn(page.getByTestId("career-round-0"));
    },
  },
  {
    name: "a group stage",
    scenario: "career-draw",
    async go(page) {
      await pickDraw(page, "The Group of Four");
      await pressOn(page.getByTestId("career-draw-mode-rounds"));
      await pressOn(page.getByTestId("career-round-0"));
      await expect(page.getByTestId("career-group").first()).toBeVisible();
    },
  },
  {
    name: "a league night",
    scenario: "career-pub",
    async go(page) {
      await pressOn(page.getByTestId("career-nav-draw"));
      await pickDraw(page, "Pub");
      await expect(page.locator(".career-team").first()).toBeVisible();
    },
  },
  {
    name: "the World Championship in the calendar",
    scenario: "career-calendar",
    async go(page) {
      await pressOn((await turnTo(page, /^The World Championship/)).first());
      await expect(page.getByTestId("career-event-title")).toHaveText("The World Championship");
    },
  },
  {
    name: "an event that is over, with the player's matches",
    scenario: "career-calendar",
    async go(page) {
      await pressOn(eventsOn(page, /^The Open Draw/));
      await expect(page.getByTestId("career-event-matches")).toBeVisible();
    },
  },
  {
    name: "an event of an earlier season",
    scenario: "career-calendar",
    async go(page) {
      await page.getByTestId("career-calendar-season").selectOption("2");
      await pressOn(eventsOn(page, /Over, out in/).first());
      await expect(page.getByTestId("career-event-unknown")).toBeVisible();
    },
  },
  {
    name: "the calendar of January, with the School and a major",
    scenario: "career-calendar",
    async go(page) {
      await pressOn(page.getByTestId("career-month-0"));
      await expect(eventsOn(page, /^The Winter Masters/)).toBeVisible();
    },
  },
  {
    name: "the office with the longest news",
    scenario: "career-draw-names",
    async go(page) {
      await pressOn(page.getByTestId("career-nav-office"));
      await expect(page.getByTestId("career-inbox")).toContainText("Last Night");
    },
  },
  {
    name: "a match between long names, and its result",
    scenario: "career-draw-names",
    async go(page) {
      await pressOn(page.getByTestId("career-nav-office"));
      await pressOn(page.getByTestId("career-go-on"));
      await expect(page.getByTestId("career-match")).toBeVisible();
      expect(await textFaults(page)).toEqual([]);
      await pressOn(page.getByTestId("career-take-simulate"));
      await expect(page.getByTestId("career-match-result")).toBeVisible();
    },
  },
  {
    name: "the question about an open",
    scenario: "career-break",
    async go(page) {
      await pressOn(page.getByTestId("career-skip"));
      await expect(page.getByTestId("career-question")).toBeVisible();
    },
  },
  {
    name: "an open just entered",
    scenario: "career-break",
    async go(page) {
      await pressOn(page.getByTestId("career-tip-enter"));
      await expect(page.getByTestId("career-tip-said")).toBeVisible();
    },
  },
  {
    name: "what is entered by itself",
    scenario: "career-calendar",
    async go(page) {
      await pressOn(page.getByTestId("career-automatic"));
      await expect(page.getByTestId("career-question")).toBeVisible();
    },
  },
  {
    name: "a career that can't be opened",
    scenario: "career-trouble",
    async go(page) {
      await openCareer(page);
      await expect(page.getByTestId("career-trouble")).toBeVisible();
    },
  },
];

/** Picks an event by a part of its name, the newest there is. */
async function pickDraw(page: Page, name: string): Promise<void> {
  const list = page.getByTestId("career-draw-event");
  const event = list.locator("option").filter({ hasText: name }).first();
  await list.selectOption((await event.getAttribute("value")) ?? "");
}

for (const { name, scenario, go } of [
  ...SCREENS.map((scenario) => ({ name: scenario, scenario, go: async () => {} })),
  ...DEEPER,
]) {
  test(`${name} has room for its writing in every size and window`, async ({ page }) => {
    test.setTimeout(120_000);
    await open(page, scenario);
    await go(page);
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

test("the title only has the way to the career where there is one, and it leads there and back", async ({
  page,
}) => {
  test.setTimeout(90_000);
  await open(page, "menu-title-new");
  await expect(page.getByTestId("new-run")).toBeVisible();
  await expect(page.getByTestId("open-career")).toHaveCount(0);

  await open(page, "career-title");
  await openCareer(page);
  // Nobody has a career yet, so it begins with making one.
  await expect(page.getByTestId("career-create")).toBeVisible();
  await expect(page.getByTestId("new-run")).toHaveCount(0);
  const first = await page.getByTestId("career-licence").textContent();
  await page.getByTestId("career-first").fill("Robin");
  await pressOn(page.getByTestId("career-start"));
  await expect(page.getByTestId("career-you-name")).toContainText("Robin");
  await lookAt(page, "career-office");
  await pressOn(page.getByTestId("career-go-on"));
  await pressOn(page.getByTestId("career-nav-office"));
  const week = await page.getByTestId("career-office").textContent();
  await pressOn(page.getByTestId("career-leave"));
  await advance(page, 20);
  await expect(page.getByTestId("new-run")).toBeVisible();
  await expect(page.getByTestId("career-office")).toHaveCount(0);

  // It was saved, and goes on where it was left.
  await openCareer(page);
  await expect(page.getByTestId("career-office")).toHaveText(week ?? "");
  await expect(page.getByTestId("career-note")).toBeHidden();

  // There is one career at a time, and somebody new takes its place only once they begin.
  await pressOn(page.getByTestId("career-nav-history"));
  await pressOn(page.getByTestId("career-anew"));
  await pressOn(page.getByTestId("career-answer-anew"));
  await expect(page.getByTestId("career-create")).toBeVisible();
  // It is somebody else, not the one from before again.
  expect(await page.getByTestId("career-licence").textContent()).not.toBe(first);
});

test("a career that can't be opened is tried again, and nobody new is made over it", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const files = (now: "locked" | "damaged" | "full" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  await open(page, "career-trouble");
  await expect(page.getByTestId("open-career-line")).toHaveText("It can't be read right now");
  await openCareer(page);
  await expect(page.getByTestId("career-trouble")).toBeVisible();
  await expect(page.getByTestId("career-create")).toHaveCount(0);
  await expect(page.getByTestId("career-trouble-anew")).toHaveCount(0);
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await expect(page.getByTestId("career-note")).toBeVisible();
  // Only a damaged one can be replaced, and not without a question.
  await files("damaged");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await pressOn(page.getByTestId("career-trouble-anew"));
  await expect(page.getByTestId("career-question")).toBeVisible();
  await lookAt(page, "hud");
  await page.keyboard.press("Escape");
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await expect(page.getByTestId("career-office")).toBeVisible();
  await expect(page.getByTestId("career-you-name")).toContainText("Ada");
  await expect(page.getByTestId("career-note")).toBeHidden();

  // What can't be saved isn't dropped without a word, and leaving tries again.
  await files("full");
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await expect(page.getByTestId("career-note")).toBeVisible();
  await pressOn(page.getByTestId("career-leave"));
  const question = page.getByTestId("career-question");
  await expect(question).toContainText("season 1, week 6");
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-again"));
  await expect(question).toBeVisible();
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-ask-close"));
  await expect(page.getByTestId("career-office")).toBeVisible();
  await files("");
  await pressOn(page.getByTestId("career-leave"));
  await advance(page, 20);
  await expect(page.getByTestId("new-run")).toBeVisible();
  await openCareer(page);
  await expect(page.getByTestId("career-slot-0")).toContainText("Pressure Practice");
});

test("a new career doesn't take the place of another window's without asking", async ({
  page,
  context,
}) => {
  test.setTimeout(120_000);
  const other = await context.newPage();
  const saved = (): Promise<string | null> =>
    page.evaluate(() => localStorage.getItem("oche.save.career"));
  // Nobody has a career yet, and both windows are about to make one.
  for (const [tab, name] of [
    [page, "Ada"],
    [other, "Bea"],
  ] as const) {
    await tab.goto("/?seed=two");
    await waitForReady(tab);
    await openCareer(tab);
    await tab.getByTestId("career-first").fill(name);
  }
  await pressOn(other.getByTestId("career-start"));
  await expect(other.getByTestId("career-office")).toBeVisible();
  await lookAt(other, "career-office");
  const theirs = await saved();

  await pressOn(page.getByTestId("career-start"));
  const question = page.getByTestId("career-question");
  await expect(question).toContainText("Bea");
  await expect(page.getByTestId("career-you-name")).toContainText("Bea");
  expect(await saved()).toBe(theirs);
  // A second press at once gives none of the two up. Without an answer the other one stays.
  await page.keyboard.press("Enter");
  await expect(question).toBeVisible();
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-ask-close"));
  await expect(page.getByTestId("career-office")).toBeVisible();
  expect(await saved()).toBe(theirs);

  // Somebody new is to follow Bea, whose week goes on in the other window meanwhile.
  await pressOn(page.getByTestId("career-nav-history"));
  await pressOn(page.getByTestId("career-anew"));
  await pressOn(page.getByTestId("career-answer-anew"));
  await page.getByTestId("career-first").fill("Cleo");
  await pressOn(other.getByTestId("career-slot-0"));
  await pressOn(other.getByTestId("career-answer-pressure"));
  expect(await saved()).not.toBe(theirs);
  // Making somebody takes a moment, and here a long one: the question comes up well after the press.
  await page.evaluate(() => {
    const { setTimeout } = window;
    Object.assign(window, {
      setTimeout: (what: () => void, ms = 0) => setTimeout(what, ms + 700),
    });
  });
  await lookAt(page, "career-create");
  await pressOn(page.getByTestId("career-start"));
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-replace"));
  await expect(page.getByTestId("career-you-name")).toContainText("Cleo");
  await page.reload();
  await waitForReady(page);
  await openCareer(page);
  await expect(page.getByTestId("career-you-name")).toContainText("Cleo");

  // What this window can't save, the other goes on with. On the way out the player sees that first.
  await page.evaluate(() => {
    const { setItem } = Storage.prototype;
    Storage.prototype.setItem = () => {
      throw new Error("there is no room");
    };
    window.addEventListener("room", () => {
      Storage.prototype.setItem = setItem;
    });
  });
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await expect(page.getByTestId("career-note")).toContainText("couldn't be saved");
  await other.reload();
  await waitForReady(other);
  await openCareer(other);
  await pressOn(other.getByTestId("career-slot-0"));
  await pressOn(other.getByTestId("career-answer-rest"));
  await page.evaluate(() => window.dispatchEvent(new Event("room")));
  await pressOn(page.getByTestId("career-leave"));
  await advance(page, 20);
  await expect(page.getByTestId("career-note")).toContainText("another window");
  await expect(question).toContainText("not all of that is saved");
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-ask-close"));
  await expect(page.getByTestId("career-office")).toBeVisible();
  await expect(page.getByTestId("career-slot-0")).toContainText("Rest");
  await pressOn(page.getByTestId("career-leave"));
  await advance(page, 20);
  await expect(page.getByTestId("new-run")).toBeVisible();
});

test("weeks that couldn't be saved don't make room for another window's without asking", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const files = (now: "full" | "other" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  await open(page, "career-trouble");
  await openCareer(page);
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await files("full");
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await expect(page.getByTestId("career-note")).toContainText("couldn't be saved");
  await files("other");
  await pressOn(page.getByTestId("career-slot-1"));
  await pressOn(page.getByTestId("career-answer-rest"));
  await expect(page.getByTestId("career-question")).toContainText("Which one goes on?");
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-replace"));
  await expect(page.getByTestId("career-note")).toBeHidden();
  await pressOn(page.getByTestId("career-leave"));
  await advance(page, 20);
  await openCareer(page);
  await expect(page.getByTestId("career-slot-0")).toContainText("Pressure Practice");
  await expect(page.getByTestId("career-slot-1")).toContainText("Rest");

  // Somebody new who couldn't be saved stays somebody new, whatever they do next.
  await pressOn(page.getByTestId("career-nav-history"));
  await pressOn(page.getByTestId("career-anew"));
  await pressOn(page.getByTestId("career-answer-anew"));
  await files("full");
  await page.getByTestId("career-first").fill("Cleo");
  await lookAt(page, "career-create");
  await pressOn(page.getByTestId("career-start"));
  await lookAt(page, "career-office");
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await pressOn(page.getByTestId("career-leave"));
  await expect(page.getByTestId("career-question")).toContainText("Nothing of it is.");
});

test("the question which career goes on stays up, whatever the player did as another window took over", async ({
  page,
}) => {
  test.setTimeout(240_000);
  const files = (now: "full" | "other" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  const press = (id: string): Promise<void> => pressOn(page.getByTestId(id));
  const question = page.getByTestId("career-question");
  const slot = async (): Promise<void> => {
    await press("career-slot-0");
    await press("career-answer-pressure");
  };
  /** Goes on, matches simulated, until this is on the page. */
  const until = async (wanted: string): Promise<void> => {
    const shown = (id: string): Promise<boolean> => page.getByTestId(id).isVisible();
    for (let i = 0; !(await shown(wanted)); i++) {
      expect(i, `steps to ${wanted}`).toBeLessThan(20);
      for (const id of ["career-result-on", "career-take-simulate", "career-go-on"]) {
        if (!(await shown(id))) continue;
        await press(id);
        await lookAt(page, "hud");
        break;
      }
    }
  };
  /** What is on show before, what can't be saved then, and what the player does as the other has the career. */
  const cases: readonly {
    readonly name: string;
    readonly before?: () => Promise<void>;
    readonly unsaved: () => Promise<unknown>;
    readonly act: () => Promise<void>;
  }[] = [
    { name: "the week goes on", unsaved: slot, act: () => press("career-go-on") },
    {
      name: "on to the next tournament",
      // It is offered once a week's match is over, and then only the weeks after it can still be planned.
      before: () => until("career-skip"),
      unsaved: async () => {
        await press("career-nav-training");
        await press("career-standing-0");
        await press("career-answer-pressure");
        await press("career-nav-office");
      },
      act: () => press("career-skip"),
    },
    {
      name: "a match is simulated",
      before: () => until("career-take-simulate"),
      unsaved: () => page.getByTestId("career-size").selectOption("real"),
      act: () => press("career-take-simulate"),
    },
    {
      name: "what is entered by itself",
      unsaved: async () => {
        await slot();
        await press("career-nav-calendar");
        await press("career-automatic");
      },
      act: () => press("career-answer-open"),
    },
    {
      name: "a message is read",
      unsaved: slot,
      act: () =>
        pressOn(page.locator('[data-testid^="career-message-"][data-read="false"]').first()),
    },
  ];
  for (const { name, before, unsaved, act } of cases) {
    await test.step(name, async () => {
      await open(page, "career-trouble");
      await openCareer(page);
      await files("");
      await press("career-again");
      await lookAt(page, "hud");
      await before?.();
      await files("full");
      await unsaved();
      await expect(page.getByTestId("career-note")).toContainText("couldn't be saved");
      await files("other");
      await act();
      await expect(question).toContainText("Which one goes on?");
      // A second press was meant for what was there before.
      await page.keyboard.press("Enter");
      await expect(question).toContainText("Which one goes on?");
      expect(await focused(page)).toBe("career-ask-close");
      // Under it is the office of the other one's career.
      await expect(page.getByTestId("career-office")).toBeVisible();
      await expect(page.getByTestId("career-nav-office")).toHaveAttribute("aria-current", "page");
      await expect(page.getByTestId("career-note")).toContainText("another window");
    });
  }

  // This window's can't take its place while the disk is full. The other one's is what is saved.
  await files("full");
  await lookAt(page, "career-question");
  await press("career-answer-replace");
  await expect(page.getByTestId("career-note")).toContainText("couldn't be saved");
  await press("career-leave");
  await expect(question).toContainText("What is saved is at season 1, week");
  await page.keyboard.press("Enter");
  await expect(question).toContainText("What is saved is at season 1, week");
  await expect(question).not.toContainText("Nothing of it is");
});

test("leaving never promises a way back to a career that a newer game's save has replaced", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const files = (now: "newer" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  const note = page.getByTestId("career-note");
  const question = page.getByTestId("career-question");
  await open(page, "career-trouble");
  await openCareer(page);
  // The newer save has gone again as the player tries once more, and from there on all is saved.
  await files("newer");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await expect(page.getByTestId("career-trouble")).toBeVisible();
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await expect(page.getByTestId("career-slot-0")).toContainText("Pressure Practice");
  await expect(note).toBeHidden();

  await files("newer");
  await pressOn(page.getByTestId("career-go-on"));
  await expect(note).toContainText("A newer version of the game has a career here.");
  await pressOn(page.getByTestId("career-leave"));
  await expect(question).toContainText("you can't come back to this one");
  await expect(question).not.toContainText("What is saved is at");

  // It has gone before they go, so all is saved after all.
  await files("");
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-again"));
  await advance(page, 20);
  await expect(page.getByTestId("new-run")).toBeVisible();
  await openCareer(page);
  await expect(page.getByTestId("career-office")).toBeVisible();
  await expect(note).toBeHidden();

  await files("newer");
  await pressOn(page.getByTestId("career-nav-training"));
  await pressOn(page.getByTestId("career-standing-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await expect(note).toContainText("A newer version of the game has a career here.");
  await pressOn(page.getByTestId("career-leave"));
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-drop"));
  await advance(page, 20);
  // And so it is.
  await openCareer(page);
  await expect(page.getByTestId("career-trouble").first()).toContainText("ahead of this game");
});

test("a second press on the title doesn't play a week of the career it opens", async ({ page }) => {
  test.setTimeout(60_000);
  await open(page, "career-title");
  await openCareer(page);
  await pressOn(page.getByTestId("career-start"));
  const office = page.getByTestId("career-office");
  await expect(office).toBeVisible();
  await pressOn(page.getByTestId("career-leave"));
  await advance(page, 20);
  await page.getByTestId("open-career").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("open-career-line")).not.toHaveText("One moment…");
  await advance(page, 20);
  await expect(office).toBeVisible();
  const week = await office.textContent();
  await page.keyboard.press("Enter");
  await advance(page, 20);
  await expect(office).toHaveText(week ?? "");
  await lookAt(page, "career-office");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-office")).not.toHaveText(week ?? "");
});

/** The ways to a week that can be played on in: what comes before each, and the button that leads there. */
const WAYS_IN: readonly {
  readonly name: string;
  readonly before: (page: Page) => Promise<void>;
  readonly id: string;
}[] = [
  { name: "a new career", before: (page) => open(page, "career-new"), id: "career-start" },
  { name: "a career that couldn't be opened", before: inTrouble, id: "career-again" },
  { name: "this window's career", before: asksWhich, id: "career-answer-replace" },
  { name: "the other window's career", before: asksWhich, id: "career-ask-close" },
  { name: "somebody else's career", before: findsAnother, id: "career-ask-close" },
  { name: "a career that isn't saved", before: leavesNobody, id: "career-ask-close" },
  { name: "a career that still isn't saved", before: triesToSave, id: "career-ask-close" },
  { name: "the week of an open", before: stopsInTheBreak, id: "career-answer-enter" },
  { name: "the week of an open entered in the office", before: inTheBreak, id: "career-tip-enter" },
  { name: "a week with an open turned down", before: inTheBreak, id: "career-tip-no" },
  { name: "a week like the one before", before: inTheLongBreak, id: "career-go-on" },
  { name: "the week after a tournament", before: endsAnEvent, id: "career-result-on" },
];

async function setFiles(page: Page, now: "full" | "other" | ""): Promise<void> {
  await page.evaluate((now) => {
    document.documentElement.dataset.files = now;
  }, now);
}

/** The page that says the career can't be opened, which it can by now. */
async function inTrouble(page: Page): Promise<void> {
  await open(page, "career-trouble");
  await openCareer(page);
  await setFiles(page, "");
}

/** Another window has gone on with the career while this one couldn't save its own. */
async function asksWhich(page: Page): Promise<void> {
  await inTrouble(page);
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "career-office");
  await setFiles(page, "full");
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await setFiles(page, "other");
  await pressOn(page.getByTestId("career-go-on"));
  await expect(page.getByTestId("career-question")).toContainText("Which one goes on?");
  await lookAt(page, "career-question");
}

/** Somebody new finds another window's career in the place they were to take. */
async function findsAnother(page: Page): Promise<void> {
  await inTrouble(page);
  await pressOn(page.getByTestId("career-again"));
  await pressOn(page.getByTestId("career-nav-history"));
  await pressOn(page.getByTestId("career-anew"));
  await pressOn(page.getByTestId("career-answer-anew"));
  await lookAt(page, "career-create");
  await setFiles(page, "other");
  await pressOn(page.getByTestId("career-start"));
  await expect(page.getByTestId("career-question")).toContainText("There is a career already");
  await lookAt(page, "career-question");
}

/** Back from making somebody new, to a career that couldn't be saved. */
async function leavesNobody(page: Page): Promise<void> {
  await inTrouble(page);
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "career-office");
  await setFiles(page, "full");
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await pressOn(page.getByTestId("career-nav-history"));
  await pressOn(page.getByTestId("career-anew"));
  await pressOn(page.getByTestId("career-answer-anew"));
  await lookAt(page, "career-create");
  await pressOn(page.getByTestId("career-back"));
  await expect(page.getByTestId("career-question")).toContainText("Your career isn't saved");
  await lookAt(page, "career-question");
}

/** The same, and it can't be saved the second time either. */
async function triesToSave(page: Page): Promise<void> {
  await leavesNobody(page);
  await pressOn(page.getByTestId("career-answer-again"));
  await lookAt(page, "career-question");
}

/** Weeks go by up to the pub league's break, where the question about an open comes up with the new week. */
async function stopsInTheBreak(page: Page): Promise<void> {
  await open(page, "career-broke");
  await pressOn(page.getByTestId("career-skip"));
  await expect(page.getByTestId("career-question")).toContainText("You could enter the");
  await lookAt(page, "career-question");
}

/** The office points to an open as the next thing to do. */
async function inTheBreak(page: Page): Promise<void> {
  await open(page, "career-break");
}

/** Nothing waits in the next weeks: the way on is the same button with the same words, before and after. */
async function inTheLongBreak(page: Page): Promise<void> {
  await inTheBreak(page);
  await pressOn(page.getByTestId("career-tip-no"));
  await lookAt(page, "career-office");
  await expect(page.getByTestId("career-go-on")).toHaveText(/^Play the week/);
}

/** Through every match of the week, to how it went. */
async function endsAnEvent(page: Page): Promise<void> {
  await open(page, "career-office");
  const over = page.getByTestId("career-event-result");
  for (let i = 0; i < 40 && !(await over.isVisible()); i++) {
    await lookAt(page, "hud");
    await page.keyboard.press("Enter");
  }
  await lookAt(page, "career-event-result");
}

for (const { name, before, id } of WAYS_IN) {
  test(`a second press doesn't play on in ${name}, which the first one led to`, async ({
    page,
  }) => {
    test.setTimeout(60_000);
    await before(page);
    await page.getByTestId(id).focus();
    await page.keyboard.press("Enter");
    await expect(page.getByTestId("career-office")).toBeVisible();
    await expect(page.getByTestId("career-question")).toBeHidden();
    const stage = page.locator(".career-stage");
    const stands = await stage.textContent();
    // Once for what has the focus, and once for the key that goes on without it.
    await page.keyboard.press("Enter");
    await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
    await page.keyboard.press("Enter");
    await advance(page, 20);
    expect(await stage.textContent()).toBe(stands);
    await lookAt(page, "career-office");
    await page.keyboard.press("Enter");
    await expect.poll(() => stage.textContent()).not.toBe(stands);
  });
}

/**
 * What the first of two quick presses can bring to where the second one goes. A third one, after the player
 * could look, does what stands there now, so the second would have.
 */
const UNDER_THE_PRESS: readonly {
  readonly name: string;
  readonly scenario: string;
  readonly before?: (page: Page) => Promise<void>;
  /** What is pressed, with the mouse or, where it says so, with Enter. */
  readonly on: string;
  readonly keys?: boolean;
}[] = [
  { name: "the way on, as the tip goes", scenario: "career-break", on: "career-tip-no" },
  {
    name: "the way out of an event just entered",
    scenario: "career-calendar",
    async before(page) {
      await pressOn((await turnTo(page, CAN_ENTER)).first());
    },
    on: "career-enter",
    keys: true,
  },
  {
    name: "the way into an event, from its row",
    scenario: "career-calendar",
    async before(page) {
      await pressOn((await turnTo(page, CAN_ENTER)).first());
    },
    on: "career-events",
    keys: true,
  },
  {
    name: "the way on, from the bar",
    scenario: "career-break",
    on: "career-nav-office",
    keys: true,
  },
];

for (const { name, scenario, before, on, keys } of UNDER_THE_PRESS) {
  test(`a second press doesn't take what the first one brought: ${name}`, async ({ page }) => {
    await open(page, scenario);
    const target = page.getByTestId(on);
    const at = await target.boundingBox();
    await before?.(page);
    const box = (await target.boundingBox()) ?? at;
    if (box === null) throw new Error(`${on} isn't there`);
    const press = keys
      ? () => page.keyboard.press("Enter")
      : () => page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    if (keys) await target.focus();
    const stage = page.locator(".career-stage");
    await lookAt(page, "hud");
    await press();
    await next(page);
    const stands = await stage.textContent();
    await press();
    expect(await stage.textContent()).toBe(stands);
    await lookAt(page, "hud");
    expect(await stage.textContent()).toBe(stands);
    await press();
    await expect.poll(() => stage.textContent()).not.toBe(stands);
  });
}

for (const keys of [true, false]) {
  test(`a second press doesn't enter what the first one withdrew from, with the ${keys ? "keys" : "mouse"}`, async ({
    page,
  }) => {
    await open(page, "career-calendar");
    await pressOn((await turnTo(page, /Entered$/)).first());
    const button = page.getByTestId("career-enter");
    await lookAt(page, "hud");
    await expect(button).toHaveAccessibleName(/^Withdraw: .+, \d/);
    const box = await button.boundingBox();
    if (box === null) throw new Error("there is nothing to withdraw from");
    if (keys) await button.focus();
    const press = async (): Promise<void> => {
      if (keys) await page.keyboard.press("Enter");
      else await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      await next(page);
    };
    await press();
    await expect(button).toHaveAccessibleName(/^Enter/);
    await press();
    await expect(button).toHaveAccessibleName(/^Enter/);
  });
}

test("a press beside the settings only closes them, and a second one doesn't play on", async ({
  page,
}) => {
  await open(page, "career-break");
  const stage = page.locator(".career-stage");
  const box = await page.getByTestId("career-go-on").boundingBox();
  if (box === null) throw new Error("there is no way on");
  const press = (): Promise<void> =>
    page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
  const stands = await stage.textContent();
  await page.getByTestId("settings-button").click();
  await lookAt(page, "settings-panel");
  await press();
  await expect(page.getByTestId("settings-panel")).toBeHidden();
  expect(await stage.textContent()).toBe(stands);
  await press();
  expect(await stage.textContent()).toBe(stands);
  await lookAt(page, "hud");
  await press();
  await expect.poll(() => stage.textContent()).not.toBe(stands);
});

test("a second press doesn't go on with another window's career that has just come up", async ({
  page,
}) => {
  test.setTimeout(60_000);
  const files = (now: "other" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  const goOn = page.getByTestId("career-go-on");
  await open(page, "career-trouble");
  await openCareer(page);
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await files("other");
  await pressOn(goOn);
  await expect(page.getByTestId("career-note")).toContainText("another window");
  // Theirs is before a match, which the next press leads to.
  await expect(goOn).toContainText("To the oche");
  await goOn.click();
  await expect(page.getByTestId("career-office")).toBeVisible();
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-office")).toBeVisible();
  await expect(page.getByTestId("career-match")).toBeHidden();
  await lookAt(page, "career-office");
  await pressOn(goOn);
  await expect(page.getByTestId("career-match")).toBeVisible();
});

test("an open is neither entered nor turned down in a career that another window has gone on with", async ({
  page,
}) => {
  test.setTimeout(120_000);
  const files = (now: "other" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  const tip = page.getByTestId("career-tip");
  const theirs = async (): Promise<void> => {
    await expect(page.getByTestId("career-note")).toContainText("another window");
    await expect(page.getByTestId("career-office")).toBeVisible();
    await expect(page.getByTestId("career-tip-said")).toBeHidden();
    await expect(page.getByTestId("career-question")).toBeHidden();
  };
  await open(page, "career-trouble");
  await openCareer(page);
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await files("other");
  await pressOn(page.getByTestId("career-tip-enter"));
  await theirs();
  // It points to an open for as long as none is entered.
  await expect(tip).toBeVisible();

  // On to the pub league's break, where the open can be turned down.
  const asks = page.locator('[data-testid="career-tip"][data-asks="true"]');
  const ways = ["career-result-on", "career-take-simulate", "career-skip", "career-go-on"];
  for (let i = 0; !(await asks.isVisible()); i++) {
    expect(i, "steps to the break").toBeLessThan(80);
    // The first of them that is on the page, as the player would go on there.
    for (const id of ways) {
      if (!(await page.getByTestId(id).isVisible())) continue;
      await pressOn(page.getByTestId(id));
      await lookAt(page, "hud");
      break;
    }
  }
  const question = page.getByTestId("career-question");
  if (await question.isVisible()) {
    await pressOn(page.getByTestId("career-ask-close"));
    await lookAt(page, "career-office");
  }
  await files("other");
  await pressOn(page.getByTestId("career-tip-no"));
  await theirs();
  await expect(asks).toBeVisible();
});

test("what couldn't be saved in the office is tried again as the page is left", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const files = (now: "full" | ""): Promise<void> =>
    page.evaluate((now) => {
      document.documentElement.dataset.files = now;
    }, now);
  await open(page, "career-trouble");
  await openCareer(page);
  await files("");
  await pressOn(page.getByTestId("career-again"));
  await lookAt(page, "hud");
  await files("full");
  await pressOn(page.getByTestId("career-slot-0"));
  await pressOn(page.getByTestId("career-answer-pressure"));
  await expect(page.getByTestId("career-note")).toContainText("couldn't be saved");
  await files("");
  await page.evaluate(() => window.dispatchEvent(new Event("pagehide")));
  await expect(page.getByTestId("career-note")).toBeHidden();
  // Nothing is left to ask about.
  await pressOn(page.getByTestId("career-leave"));
  await advance(page, 20);
  await expect(page.getByTestId("new-run")).toBeVisible();
});

test("a player is made with a name, a face and a level, and their career begins", async ({
  page,
}) => {
  await open(page, "career-new");
  const first = page.getByTestId("career-first");
  await first.fill("");
  await pressOn(page.getByTestId("career-start"));
  await expect(page.getByTestId("career-first-problem")).toBeVisible();
  await expect(first).toBeFocused();
  await first.fill("Robin");
  await page.getByTestId("career-last").fill("Oakes");
  await expect(page.getByTestId("career-licence-name")).toHaveText("Robin Oakes");

  const face = page.getByTestId("career-licence-face").locator("svg");
  const before = await face.innerHTML();
  await page.getByTestId("career-part-hair").selectOption({ label: "Curls" });
  await page.getByTestId("career-shirt").selectOption({ label: "Navy" });
  expect(await face.innerHTML()).not.toBe(before);
  await page.getByTestId("career-country").selectOption({ label: "Wales" });
  await page.getByTestId("career-age").selectOption("24");
  await expect(page.getByTestId("career-licence")).toContainText("Wales, 24");
  await page.getByTestId("career-difficulty").selectOption({ label: "Amateur" });
  await pressOn(page.getByTestId("career-start"));
  await expect(page.getByTestId("career-office")).toBeVisible();
});

test("the keys lead from the office through a match and the week to its result", async ({
  page,
}) => {
  // Every page it goes through is painted anew, which takes a software GPU a second or so each.
  await drawNothing(page);
  await open(page, "career-office");
  await expect(page.getByTestId("career-race")).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-go-on")).toContainText("To the oche");
  await lookAt(page, "hud");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-match")).toBeVisible();
  await expect(page.getByTestId("career-side-you-figures").locator("dt")).toHaveText(
    await page.getByTestId("career-side-them-figures").locator("dt").allTextContents(),
  );
  await expect(page.getByTestId("career-match-length")).toContainText("Best of");
  // Nobody plays at the board from here yet, so only one of the three ways is open.
  await expect(page.getByTestId("career-take-play")).toBeDisabled();
  await expect(page.locator(".career-way").filter({ hasText: "Not yet." })).toHaveCount(2);
  expect(await focused(page)).toBe("career-take-simulate");
  await lookAt(page, "hud");
  await page.keyboard.press("Enter");

  await expect(page.getByTestId("career-match-result")).toBeVisible();
  await expect(page.getByTestId("career-path").locator("tbody tr")).toHaveCount(1);
  await expect(page.getByTestId("career-compared").locator("tbody tr")).toHaveCount(5);
  // The same key goes on through every match of the week, to how it went.
  const over = page.getByTestId("career-event-result");
  for (let i = 0; i < 40 && !(await over.isVisible()); i++) {
    await lookAt(page, "hud");
    await page.keyboard.press("Enter");
  }
  await expect(over).toBeVisible();
  await lookAt(page, "career-event-result");
  // The page and the bar over it say the same place.
  const now = await lastPlace(page, "career-result-place");
  await expect(page.getByTestId("career-place")).toContainText(now);
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("career-office")).toBeVisible();
});

test("the second of two quick presses takes nothing away that has just come up", async ({
  page,
}) => {
  test.setTimeout(90_000);
  const [result, over, question] = [
    page.getByTestId("career-match-result"),
    page.getByTestId("career-event-result"),
    page.getByTestId("career-question"),
  ];
  /** Presses again at once and a little later: `shown` stays until it could have been seen. */
  const stays = async (shown: Locator): Promise<void> => {
    await expect(shown).toBeVisible();
    // Its buttons look off for as long as they take no press. Nothing else changes as they come on, so the
    // focus stays and a screen reader has nothing to say again.
    const button = page.locator("button:focus");
    await expect(button).toHaveCSS("opacity", "0.45");
    await button.evaluate((e) => {
      e.dataset.same = "yes";
    });
    const heard = await page.locator(".career").ariaSnapshot();
    // The first frame also counts what it took to work out what came up. Nobody has seen that yet.
    await advance(page, 100);
    await drawFrame(page);
    for (const key of ["Enter", "Escape", "Enter"]) {
      await page.keyboard.press(key);
      await expect(shown).toBeVisible();
      await advance(page, 80);
    }
    await expect(button).toHaveCSS("opacity", /^0\.[6-9]/);
    await advance(page, 100);
    await expect(button).toHaveCSS("opacity", "1");
    await expect(button).toHaveAttribute("data-same", "yes");
    expect(await page.locator(".career").ariaSnapshot()).toBe(heard);
  };
  // Dozens of pages again, and it only reads what they say, where the focus is and how much of a button shows.
  await drawNothing(page);
  await open(page, "career-office");
  await page.keyboard.press("Enter");
  await stays(page.getByTestId("career-office"));
  await page.keyboard.press("Enter");
  await stays(page.getByTestId("career-match"));
  await page.keyboard.press("Enter");
  await stays(result);
  await page.keyboard.press("Enter");
  await expect(result).toBeHidden();
  for (let i = 0; i < 40 && !(await over.isVisible()); i++) {
    await lookAt(page, "hud");
    await page.keyboard.press("Enter");
  }
  await stays(over);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-office")).toBeVisible();

  // A message that waits for an answer has the focus on the first one.
  await open(page, "career-asks");
  await pressOn(page.getByTestId("career-nav-office"));
  await lookAt(page, "hud");
  await page.getByTestId("career-go-on").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-choice-sign")).toBeFocused();
  await stays(page.getByTestId("career-choice-sign"));
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-choice-sign")).toHaveCount(0);

  await open(page, "career-break");
  await page.getByTestId("career-skip").focus();
  await page.keyboard.press("Enter");
  await stays(question);
  await page.keyboard.press("Enter");
  await expect(question).toBeHidden();

  // With reduced motion they come on at once, when they do.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, "career-break");
  await pressOn(page.getByTestId("career-skip"));
  await expect(question).toBeVisible();
  const close = page.getByTestId("career-ask-close");
  await advance(page, 0);
  await drawFrame(page);
  await advance(page, 240);
  await expect(close).toHaveCSS("opacity", "0.45");
  // The page behind the question was there before.
  await expect(page.getByTestId("career-skip")).toHaveCSS("opacity", "1");
  await advance(page, 100);
  await expect(close).toHaveCSS("opacity", "1");
});

test("a question gives the focus back to what opened it", async ({ page }) => {
  await open(page, "career-office");
  const question = page.getByTestId("career-question");
  const slot = page.getByTestId("career-slot-1");
  const ask = async (): Promise<void> => {
    await lookAt(page, "hud");
    await slot.focus();
    await page.keyboard.press("Enter");
    await expect(question).toBeVisible();
    await lookAt(page, "hud");
  };
  await ask();
  await page.keyboard.press("Escape");
  await expect(question).toBeHidden();
  await expect(slot).toBeFocused();
  await ask();
  await pressOn(page.getByTestId("career-answer-rest"));
  await expect(slot).toContainText("Feet up");
  await expect(slot).toBeFocused();
  await ask();
  await page.mouse.click(8, 300);
  await expect(question).toBeHidden();
  await expect(slot).toBeFocused();
});

test("a slot of the week is changed, with what each use would bring", async ({ page }) => {
  await open(page, "career-office");
  const slot = page.getByTestId("career-slot-0");
  await expect(slot).not.toContainText("Pressure Practice");
  await pressOn(slot);
  const answer = page.getByTestId("career-answer-pressure");
  await expect(answer).toContainText(/Nerve \+\d/);
  await expect(answer).toContainText(/Freshness −\d/);
  await pressOn(answer);
  await expect(slot).toContainText("Pressure Practice");
  // The standing plan stays as it was.
  await pressOn(page.getByTestId("career-nav-training"));
  await expect(page.getByTestId("career-standing-0")).not.toContainText("Pressure Practice");
  // No drill can be played at the board yet, so the table has nobody's best, and doesn't say what to do.
  await expect(page.getByTestId("career-drills").getByRole("columnheader")).toHaveText([
    "Drill",
    "What it is",
    "Brings",
  ]);
});

test("a long ranking goes by with the keys, and leads to the player and to anybody's page", async ({
  page,
}) => {
  await open(page, "career-rankings");
  const list = page.getByTestId("career-ranking");
  const cursor = (): Promise<string | null> => list.getAttribute("data-cursor");
  await list.focus();
  const you = await cursor();
  await expect(page.getByTestId("career-pick-name")).toHaveText("Ada Fernley");
  await page.keyboard.press("Home");
  expect(await cursor()).not.toBe(you);
  await expect(list.locator('[aria-selected="true"]')).toBeInViewport();
  await page.keyboard.press("PageDown");
  await page.keyboard.press("ArrowDown");
  await expect(list.locator('[aria-selected="true"]')).toBeInViewport();
  await expect(page.getByTestId("career-ranking-cut").first()).toBeAttached();
  await page.keyboard.press("r");
  expect(await cursor()).toBe(you);
  await expect(list.locator('[aria-selected="true"]')).toBeInViewport();
  await page.keyboard.press("ArrowUp");
  const name = await page.getByTestId("career-pick-name").textContent();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-player-name")).toHaveText(name ?? "");
  await lookAt(page, "hud");
  await page.keyboard.press("Escape");
  await expect(list).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(page.getByTestId("career-list-tour")).toHaveAttribute("aria-selected", "true");
});

test("a draw of 128 is followed by section, by round and by player", async ({ page }) => {
  await open(page, "career-draw");
  await expect(page.locator(".career-section")).toHaveCount(9);
  await expect(page.locator('.career-section[aria-current="true"][data-you="true"]')).toBeVisible();
  await pressOn(page.getByTestId("career-section-0"));
  await expect(page.getByTestId("career-match-0-0")).toBeVisible();
  await pressOn(page.getByTestId("career-match-0-0"));
  await expect(page.getByTestId("career-open-0")).toBeVisible();
  await lookAt(page, "hud");
  await page.keyboard.press("r");
  await expect(page.locator('.career-match[data-at="true"][data-you="true"]')).toBeFocused();
  // All eight first matches of a section are in the window.
  const board = await page.getByTestId("career-tree").boundingBox();
  const cells = await page.locator(".career-column:first-child .career-match").all();
  expect(cells).toHaveLength(8);
  for (const cell of cells) {
    const box = await cell.boundingBox();
    expect((box?.y ?? 0) + (box?.height ?? 0)).toBeLessThanOrEqual(
      (board?.y ?? 0) + (board?.height ?? 0),
    );
  }
  await pressOn(page.getByTestId("career-draw-mode-rounds"));
  await pressOn(page.getByTestId("career-round-0"));
  await expect(page.getByTestId("career-round-matches").locator(".career-result")).toHaveCount(64);
});

test("matches nobody is known in are nothing to press, and the rounds can be read to their end", async ({
  page,
}) => {
  await open(page, "career-draw");
  // The last section is the end of the event, which hasn't been played.
  await pressOn(page.locator(".career-section").last());
  const unknown = page.locator(".career-match").filter({ hasNotText: /[a-z]/i });
  expect(await unknown.count()).toBeGreaterThan(0);
  expect(await unknown.evaluateAll((all) => all.some((e) => e.tagName === "BUTTON"))).toBe(false);

  await pressOn(page.getByTestId("career-draw-mode-rounds"));
  await pressOn(page.getByTestId("career-round-0"));
  const list = page.getByTestId("career-round-matches");
  for (const [width, height] of WINDOWS) {
    await page.setViewportSize({ width, height });
    await drawFrame(page);
    await list.evaluate((e) => e.scrollTo(0, e.scrollHeight));
    await expect(list.locator(".career-result").last(), `${width}x${height}`).toBeInViewport({
      ratio: 1,
    });
  }
});

test("the lines of a draw meet at the largest writing too, where it is higher than its board", async ({
  page,
}) => {
  await open(page, "career-draw");
  for (const [width, height] of [
    [1280, 720],
    [1024, 768],
  ] as const) {
    await page.setViewportSize({ width, height });
    await write(page, "largest");
    const heights = await page
      .locator(".career-column-cells")
      .evaluateAll((columns) => columns.map((c) => Math.round(c.getBoundingClientRect().height)));
    expect(heights).toHaveLength(4);
    expect(new Set(heights).size, `${width}x${height}: ${heights}`).toBe(1);
  }
});

test("the calendar says what can be entered and why not, and enters it", async ({ page }) => {
  await open(page, "career-calendar");
  const list = page.getByTestId("career-events");
  await pressOn((await turnTo(page, CAN_ENTER)).first());
  await expect(page.getByTestId("career-event-cost")).toContainText("freshness");
  const row = list.locator('[aria-selected="true"]');
  await expect(row).toHaveAccessibleName(CAN_ENTER);
  await expect(row).toHaveAttribute("data-look", "open");
  await pressOn(page.getByTestId("career-enter"));
  await expect(row).toHaveAccessibleName(/Entered|In the qualifier/);
  await expect(row).toHaveAttribute("data-look", "entered");
  await pressOn(page.getByTestId("career-month-2"));
  await pressOn(eventsOn(page, new RegExp(`^${eventName("challenge")}`)).last());
  await expect(page.getByTestId("career-event-text")).toBeVisible();
  // Another of them that is still to come.
  await pressOn(
    (await turnTo(page, new RegExp(`^${eventName("challenge")}.*No card holders`))).last(),
  );
  await expect(page.getByTestId("career-event-text")).toContainText("without a Circuit Card");
});

test("the calendar opens on this month, and turns to the others", async ({ page }) => {
  await plugIn(page);
  await open(page, "career-pub");
  await page.getByTestId("career-nav-calendar").focus();
  await page.keyboard.press("Enter");
  const sheet = page.getByTestId("career-events");
  await expect(sheet).toBeFocused();
  const months = page.getByTestId("career-month").getByRole("tab");
  const picked = page.getByTestId("career-month").locator('[aria-selected="true"]');
  const month = await months.evaluateAll((all) =>
    all.findIndex((tab) => tab.getAttribute("aria-selected") === "true"),
  );
  // This week and today are marked, and say so.
  await expect(sheet.locator('.career-week[data-now="true"]')).toHaveAccessibleName(/, this week$/);
  await expect(sheet.locator('[data-today="true"]')).toHaveCount(1);
  await expect(sheet.locator(".career-week-number").first()).toHaveText(/^wk \d+$/);

  await page.keyboard.press("PageDown");
  await expect(months.nth(month + 1)).toHaveAttribute("aria-selected", "true");
  await expect(sheet.locator('[data-today="true"]')).toHaveCount(0);
  await expect(sheet).toBeFocused();
  await page.keyboard.press("PageUp");
  await expect(months.nth(month)).toHaveAttribute("aria-selected", "true");
  await lookAt(page, "hud");
  await tap(page, PAD.rightBumper);
  await expect(months.nth(month + 1)).toHaveAttribute("aria-selected", "true");
  await tap(page, PAD.leftBumper);
  await expect(months.nth(month)).toHaveAttribute("aria-selected", "true");
  await expect(picked).toHaveCount(1);
  await expect(months.nth(0)).toHaveAccessibleName("January, with a major");
  await expect(months.nth(1)).toHaveAccessibleName("February");
});

test("the arrows and the gamepad go through a month's events and over to the button", async ({
  page,
}) => {
  await plugIn(page);
  await open(page, "career-calendar");
  await pressOn(page.getByTestId("career-month-11"));
  const sheet = page.getByTestId("career-events");
  const cursor = sheet.locator('[aria-selected="true"]');
  const title = page.getByTestId("career-event-title");
  await sheet.focus();
  await page.keyboard.press("Home");
  await expect(title).toHaveText("Pub League");
  await page.keyboard.press("ArrowRight");
  await expect(title).toHaveText("The Floor Finals");
  await expect(cursor).toHaveCount(1);
  await expect(sheet).toHaveAttribute(
    "aria-activedescendant",
    (await cursor.getAttribute("id")) ?? "",
  );
  // The World Championship is one event on three weeks, and leads on from each.
  await page.keyboard.press("End");
  await expect(title).toHaveText("The World Championship");
  await expect(sheet.locator("[data-cursor]")).toHaveCount(3);
  await expect(eventsOn(page, /^The World Championship/)).toHaveCount(1);
  await expect(sheet).toBeFocused();
  await advance(page, 300);
  await page.waitForTimeout(250);
  await tap(page, PAD.right);
  expect(await focused(page)).toBe("career-enter");
  await tap(page, PAD.left);
  expect(await focused(page)).toBe("career-events");
  await page.waitForTimeout(250);
  await tap(page, PAD.up);
  await expect(title).not.toHaveText("The World Championship");
  // A press on one of its later weeks is a press on it.
  await pressOn(sheet.locator('[data-begins="false"]').last());
  await expect(title).toHaveText("The World Championship");
});

test("the calendar says how the events went that are over", async ({ page }) => {
  await open(page, "career-calendar");
  await pressOn(eventsOn(page, /^The Open Draw, .+, Over, out in the last 32$/));
  await expect(page.getByTestId("career-event-text")).toHaveText("Out in the last 32.");
  await expect(page.getByTestId("career-event-winner")).toHaveText(/^Won by .+ in the final\.$/);
  await expect(page.getByTestId("career-event-facts")).toContainText("Entry and trip");
  const matches = page.getByTestId("career-event-matches").locator("tbody tr");
  expect(await matches.count()).toBeGreaterThan(0);
  await expect(matches.last()).toContainText("Last 32: Lost");
  await pressOn(page.getByTestId("career-event-draw"));
  await expect(page.getByTestId("career-draw")).toBeVisible();

  await open(page, "career-calendar");
  const all = page.getByTestId("career-events").getByRole("option");
  const now = await all.count();
  const season = page.getByTestId("career-calendar-season");
  await season.selectOption("2");
  await expect(page.getByTestId("career-events-title")).toHaveText("Season 2, March");
  // The months stay in that season.
  await pressOn(page.getByTestId("career-month-9"));
  await expect(page.getByTestId("career-events-title")).toHaveText("Season 2, October");
  await pressOn(eventsOn(page, /Over, out in/).first());
  await expect(page.getByTestId("career-event-unknown")).toContainText("only how far you got");
  await expect(page.getByTestId("career-event-matches")).toHaveCount(0);
  await season.selectOption("3");
  await pressOn(page.getByTestId("career-month-2"));
  await expect(page.getByTestId("career-events-title")).toBeHidden();
  await expect(all).toHaveCount(now);

  // Its own draw, and not that of the qualifier the player went out in.
  await pressOn(page.getByTestId("career-month-1"));
  await pressOn(eventsOn(page, /^Passport Tour 1, .+, Over, out in qualifying round/));
  await pressOn(page.getByTestId("career-event-draw"));
  await expect(page.getByTestId("career-draw-event")).toHaveValue("3:continental-01");

  await open(page, "career-pub");
  await pressOn(page.getByTestId("career-nav-calendar"));
  await expect(page.getByTestId("career-events")).toBeVisible();
  await expect(season).toBeHidden();
});

test("a letter about an earlier season leads there, and there is a way back", async ({ page }) => {
  await open(page, "career-calendar");
  await pressOn(page.getByTestId("career-nav-office"));
  await pressOn(page.getByTestId("career-all-messages"));
  const about = page.getByTestId("career-letter-event");
  await pressOn(
    page.getByTestId("career-inbox-list").getByRole("option", { name: /Floor Event 32/ }),
  );
  await expect(about).toHaveText("See the event");
  await pressOn(about);
  await expect(page.getByTestId("career-event-title")).toHaveText("Floor Event 32");
  await expect(page.getByTestId("career-events-title")).toHaveText(/^Season 2, /);
  const season = page.getByTestId("career-calendar-season");
  await expect(season).toHaveValue("2");
  await season.selectOption("3");
  await expect(page.getByTestId("career-events-title")).toBeHidden();
});

test("what isn't for the player can be left out of the calendar", async ({ page }) => {
  await open(page, "career-calendar");
  const only = page.getByTestId("career-only-yours");
  const all = page.getByTestId("career-events").getByRole("option");
  const others = eventsOn(page, /Card only|No card holders|Up to 24/);
  const mine = await eventsOn(page, /Entered/).count();
  expect(mine).toBeGreaterThan(0);
  const before = await all.count();
  expect(await others.count()).toBeGreaterThan(0);
  await expect(only).toHaveAttribute("aria-checked", "false");
  await pressOn(only);
  await expect(only).toHaveAttribute("aria-checked", "true");
  await expect(others).toHaveCount(0);
  await expect(eventsOn(page, /Entered/)).toHaveCount(mine);
  await pressOn(only);
  await expect(all).toHaveCount(before);
});

test("the names on the calendar's bars are never cut off", async ({ page }) => {
  test.setTimeout(120_000);
  await open(page, "career-calendar");
  // The windows with the narrowest days, beside the card and over it, and the usual one.
  for (const [width, height] of [
    [1080, 720],
    [1280, 720],
    [800, 600],
    [768, 1366],
  ] as const) {
    await page.setViewportSize({ width, height });
    for (const size of TEXT_SIZES) {
      await write(page, size);
      const cut = await page.evaluate(() => {
        const found: string[] = [];
        const season = document.querySelector<HTMLSelectElement>(
          '[data-testid="career-calendar-season"]',
        );
        // The last season has a result on every bar, and this one has what is still to come.
        const sheets = [1, 2].flatMap((at) =>
          [...document.querySelectorAll<HTMLElement>('[data-testid^="career-month-"]')].map(
            (tab) => ({ at, tab }),
          ),
        );
        for (const { at, tab } of sheets) {
          if (season === null) return ["there are no seasons to pick"];
          if (season.selectedIndex !== at) {
            season.selectedIndex = at;
            season.dispatchEvent(new Event("change"));
          }
          tab.click();
          const bars = document.querySelectorAll<HTMLElement>(".career-week > .career-event-bar");
          if (bars.length === 0) found.push(`nothing in ${tab.textContent}`);
          for (const bar of bars) {
            if (bar.scrollWidth > bar.clientWidth) found.push(bar.title);
            const results = [...bar.querySelectorAll<HTMLElement>(".career-event-bar-result")];
            const isTold = results.some((result) => result.offsetWidth > 0);
            if (bar.dataset.yours === "true" && !isTold) found.push(`no result: ${bar.title}`);
          }
        }
        return found;
      });
      expect(cut, `${width}x${height}, ${size}`).toEqual([]);
    }
  }
});

test("the kinds entered by themselves are switched one by one", async ({ page }) => {
  await open(page, "career-pub");
  await pressOn(page.getByTestId("career-nav-calendar"));
  const itself = await turnTo(page, /By itself/);
  expect(await itself.count()).toBeGreaterThan(0);
  await pressOn(page.getByTestId("career-automatic"));
  const nights = page.getByTestId("career-answer-pub");
  const opens = page.getByTestId("career-answer-open");
  // A career begins with the league alone.
  for (const [kind, on] of [
    [nights, true],
    [opens, false],
    [opens, true],
  ] as const) {
    await expect(kind).toHaveAttribute("aria-checked", String(on));
    await pressOn(kind);
    // It stays open for the next one, at the one that was switched.
    await expect(kind).toHaveAttribute("aria-checked", String(!on));
    await expect(kind).toBeFocused();
  }
  await pressOn(page.getByTestId("career-ask-close"));
  await expect(page.getByTestId("career-automatic")).toBeFocused();
  await expect(itself).toHaveCount(0);
});

test("quick presses on the same switch, list or shop all count", async ({ page }) => {
  test.setTimeout(60_000);
  await plugIn(page);
  await open(page, "career-pub");
  await pressOn(page.getByTestId("career-nav-calendar"));
  await pressOn(page.getByTestId("career-automatic"));
  const nights = page.getByTestId("career-answer-pub");
  await lookAt(page, "hud");
  let on = true;
  for (const press of [
    () => nights.click(),
    () => page.keyboard.press("Enter"),
    () => tap(page, PAD.a),
  ]) {
    for (let i = 0; i < 4; i++) {
      await press();
      on = !on;
      expect(await nights.getAttribute("aria-checked"), `press ${i + 1}`).toBe(String(on));
      await next(page);
    }
  }

  await open(page, "career-training");
  for (const id of ["career-speed", "career-level"]) {
    const list = page.getByTestId(id);
    const at = (): Promise<number> => list.evaluate((e) => (e as HTMLSelectElement).selectedIndex);
    const last = (await list.locator("option").count()) - 1;
    await list.selectOption({ index: 0 });
    await list.focus();
    await next(page);
    for (let i = 1; i <= last; i++) {
      await page.keyboard.press("ArrowRight");
      expect(await at(), `${id} by key`).toBe(i);
      await next(page);
    }
    for (let i = last - 1; i >= 0; i--) {
      await tap(page, PAD.left);
      expect(await at(), `${id} by gamepad`).toBe(i);
      await next(page);
    }
  }

  // One thing after another, with the mouse.
  await open(page, "career-money");
  const account = page.getByTestId("career-account");
  const buys = page.locator('[data-testid^="career-buy-"]:not([aria-disabled])');
  await lookAt(page, "hud");
  for (const what of [1, 2]) {
    const before = await account.textContent();
    await buys.filter({ hasText: "Buy" }).first().click();
    expect(await account.textContent(), `buy ${what}`).not.toBe(before);
  }
});

/** Things to have, each under others, so that the list is scrolled when it is pressed. */
const BOUGHT_ONCE: readonly {
  readonly what: string;
  readonly scenario: string;
  readonly window: readonly [number, number];
  readonly size?: (typeof TEXT_SIZES)[number];
  /** It moves with the press, and this is what the button says that stands there then. */
  readonly moves?: "Hire" | "Buy";
  /** How far the list is pushed down once it is there. No career here moves something that can be paid for. */
  readonly pushed?: number;
}[] = [
  { what: "Buy: Short stems", scenario: "career-pub", window: [1280, 720] },
  { what: "Buy: Slim flights", scenario: "career-money", window: [1024, 768], size: "largest" },
  { what: "Say goodbye: No coach", scenario: "career-money", window: [1280, 720], moves: "Hire" },
  {
    what: "Buy: Long stems",
    scenario: "career-money",
    window: [1280, 720],
    moves: "Buy",
    pushed: 54,
  },
];

for (const { what, scenario, window: size, size: writing, moves, pushed } of BOUGHT_ONCE) {
  test(`a double click in a scrolled shop only does one thing: ${what}${pushed === undefined ? "" : ", which moves"}`, async ({
    page,
  }) => {
    const [width, height] = size;
    await page.setViewportSize({ width, height });
    const side = page.locator(".career-money-side");
    const offers = page.locator('[data-testid^="career-buy-"]');
    const scrolled = (): Promise<number> => side.evaluate((e) => e.scrollTop);
    /** Presses it so many times, and gives what there is to have after that, and the account. */
    const after = async (times: number): Promise<readonly (string | null)[]> => {
      await open(page, scenario);
      if (writing !== undefined) await write(page, writing);
      await pressOn(page.getByTestId("career-nav-money"));
      await lookAt(page, "hud");
      const button = page.getByRole("button", { name: what, exact: true });
      await button.evaluate((e) => e.scrollIntoView({ block: "center" }));
      await next(page);
      const before = await scrolled();
      expect(before).toBeGreaterThan(0);
      const box = await button.boundingBox();
      if (box === null) throw new Error(`${what} isn't there`);
      if (pushed !== undefined) {
        const there = what.replace("Buy", "In use");
        const down = `.career-offers:has([aria-label="${there}"]) { margin-top: ${pushed}px; }`;
        await page.addStyleTag({ content: down });
      }
      const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
      await page.mouse.click(x, y, { clickCount: times });
      if (moves === undefined) expect(await scrolled()).toBe(before);
      const under = await page.evaluate(
        ([x, y]) => document.elementFromPoint(x, y)?.closest("button")?.textContent,
        [x, y] as const,
      );
      if (moves === undefined) expect(under).not.toBe("Buy");
      else expect(under).toBe(moves);
      // Where it moved the whole page waits, and otherwise only the button.
      const career = page.locator(".career");
      await expect(career).toHaveAttribute("data-unread", String(moves !== undefined));
      return [
        await page.getByTestId("career-account").textContent(),
        ...(await offers.evaluateAll((all) => all.map((e) => e.getAttribute("aria-label")))),
      ];
    };
    const once = await after(1);
    expect(once).not.toContain(what);
    expect(await after(2)).toEqual(once);
  });
}

test("what scrolls stays where it is as the page is drawn anew", async ({ page }) => {
  const top = (of: Locator): Promise<number> => of.evaluate((e) => e.scrollTop);
  /** Scrolls half the way, since a list can get a little shorter. */
  const scroll = async (of: Locator): Promise<number> => {
    await of.evaluate((e) => e.scrollTo(0, Math.floor((e.scrollHeight - e.clientHeight) / 2)));
    const at = await top(of);
    expect(at).toBeGreaterThan(0);
    return at;
  };
  await page.setViewportSize({ width: 800, height: 600 });

  // The calendar, as an event is entered.
  await open(page, "career-calendar");
  const events = page.getByTestId("career-events");
  await pressOn((await turnTo(page, CAN_ENTER)).first());
  const rows = events.locator(".hud-scrolls");
  const row = await scroll(rows);
  await pressOn(page.getByTestId("career-enter"));
  await expect(page.getByTestId("career-enter")).toHaveText("Withdraw");
  expect(await top(rows)).toBe(row);

  await page.setViewportSize({ width: 1280, height: 720 });
  // The sections of a draw, as another one is opened, and its tree, as a match is picked.
  await open(page, "career-draw");
  await write(page, "largest");
  const rail = page.getByTestId("career-sections");
  const railAt = await scroll(rail);
  await pressOn(page.locator(".career-section").nth(4));
  expect(await top(rail)).toBe(railAt);
  const tree = page.getByTestId("career-tree");
  const treeAt = await scroll(tree);
  await pressOn(page.locator(".career-column:first-child button.career-match").nth(4));
  expect(await top(tree)).toBe(treeAt);
});

test("the way back leads to where a list was left", async ({ page }) => {
  const [events, inbox] = [
    page.getByTestId("career-events"),
    page.getByTestId("career-inbox-list"),
  ];
  const top = (of: Locator): Promise<number> =>
    of.locator(".hud-scrolls").evaluate((e) => e.scrollTop);
  const cursor = (of: Locator): Locator => of.locator('[aria-selected="true"]');
  const toDraw = async (): Promise<void> => {
    await pressOn(page.getByTestId("career-event-draw"));
    await expect(page.getByTestId("career-draw")).toBeVisible();
    await lookAt(page, "hud");
    await page.keyboard.press("Escape");
    await expect(events).toBeVisible();
  };
  // In a window where a month scrolls.
  await page.setViewportSize({ width: 800, height: 600 });
  await open(page, "career-calendar");
  await pressOn(eventsOn(page, /^Floor Event 6,/));
  // Not in the middle, where it would be put otherwise.
  await events.locator(".hud-scrolls").evaluate((e) => e.scrollTo(0, 8));
  const before = await top(events);
  expect(before).toBeGreaterThan(0);
  await toDraw();
  expect(await top(events)).toBe(before);
  await expect(cursor(events)).toHaveAccessibleName(/^Floor Event 6,/);
  await expect(cursor(events)).toBeInViewport({ ratio: 1 });
  // Where the player had scrolled away from it, it is in view again.
  await events.locator(".hud-scrolls").evaluate((e) => e.scrollTo(0, e.scrollHeight));
  await toDraw();
  await expect(cursor(events)).toBeInViewport({ ratio: 1 });
  await page.setViewportSize({ width: 1280, height: 720 });

  // The messages, though the career has changed since, and they are drawn anew. No career here has one about
  // an event that is still to come so far down that the list scrolls, so there is an empty part over it.
  await open(page, "career-opens");
  const over = "content: ''; display: block; height: 300px;";
  await page.addStyleTag({
    content: `.career .career-inbox-list { flex: none; height: 160px; }
      .career-inbox-list .career-list-scroll::before { ${over} }`,
  });
  await lookAt(page, "hud");
  await pressOn(inbox.getByRole("option").last());
  await pressOn(inbox.getByRole("option").first());
  await inbox.locator(".hud-scrolls").evaluate((e) => e.scrollTo(0, 280));
  const about = page.getByTestId("career-letter-event");
  await expect(about).toHaveText("See the event");
  const [at, letter] = [await top(inbox), await cursor(inbox).textContent()];
  expect(at).toBeGreaterThan(200);
  await pressOn(about);
  await pressOn((await turnTo(page, CAN_ENTER)).first());
  await pressOn(page.getByTestId("career-enter"));
  await expect(page.getByTestId("career-enter")).toHaveText("Withdraw");
  await lookAt(page, "hud");
  await page.keyboard.press("Escape");
  await expect(inbox).toBeVisible();
  expect(await top(inbox)).toBe(at);
  await expect(cursor(inbox)).toHaveText(letter ?? "");
  await expect(cursor(inbox)).toBeInViewport({ ratio: 1 });
});

test("a card beside a list starts at its top for another row, and stays for the same", async ({
  page,
}) => {
  const top = (of: Locator): Promise<number> => of.evaluate((e) => e.scrollTop);
  const scroll = async (of: Locator): Promise<number> => {
    await of.evaluate((e) => e.scrollTo(0, 40));
    expect(await top(of)).toBe(40);
    return 40;
  };
  await open(page, "career-calendar");
  await write(page, "largest");
  const events = page.getByTestId("career-events");
  await pressOn((await turnTo(page, CAN_ENTER)).first());
  const card = page.getByTestId("career-event");
  const at = await scroll(card);
  await pressOn(page.getByTestId("career-enter"));
  await expect(page.getByTestId("career-enter")).toHaveText("Withdraw");
  expect(await top(card)).toBe(at);
  await events.focus();
  await page.keyboard.press("ArrowDown");
  expect(await top(card)).toBe(0);
  await expect(page.getByTestId("career-event-title")).toBeInViewport({ ratio: 1 });

  // No letter is long enough to scroll in the windows the game has room in.
  await open(page, "career-asks");
  await page.addStyleTag({
    content: ".career .career-letter { align-self: start; min-height: 0; height: 90px; }",
  });
  const letter = page.getByTestId("career-letter");
  await scroll(letter);
  await page.getByTestId("career-inbox-list").focus();
  await page.keyboard.press("ArrowDown");
  expect(await top(letter)).toBe(0);
});

test("every page has the focus on something of its own", async ({ page }) => {
  test.setTimeout(60_000);
  const own = page.locator(".career-stage :focus");
  // At the start of a career a draw, a ranking or a message may still be missing.
  for (const scenario of ["career-pub", "career-office"]) {
    await open(page, scenario);
    for (const kind of ["calendar", "rankings", "draw", "training", "money", "history", "office"]) {
      await page.getByTestId(`career-nav-${kind}`).focus();
      await page.keyboard.press("Enter");
      await expect(own, `${kind} of ${scenario}`).toBeVisible();
    }
  }
  // What only has it to be read says what it is.
  await open(page, "career-money");
  await expect(page.getByRole("region", { name: "The account", exact: true })).toBeVisible();
  await open(page, "career-history");
  await expect(page.getByTestId("career-curve-place")).toHaveAccessibleName("World Ranking");
  // It is there before anything was pressed, and nothing moves on from it.
  await open(page, "career-result");
  await lookAt(page, "hud");
  await page.getByTestId("career-result-opponent").focus();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Enter");
    await next(page);
    await expect(page.getByTestId("career-player")).toBeVisible();
    await expect(own).toBeVisible();
  }
  await open(page, "career-history");
  await lookAt(page, "hud");
  await page.getByTestId("career-anew").focus();
  await page.keyboard.press("Enter");
  await lookAt(page, "career-question");
  await page.getByTestId("career-answer-anew").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-first")).toBeFocused();
});

test("quick presses of Enter on a list that was just found don't open anything", async ({
  page,
}) => {
  await open(page, "career-rankings");
  const list = page.getByTestId("career-ranking");
  await lookAt(page, "hud");
  await page.getByTestId("career-find-me").focus();
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press("Enter");
    await next(page);
    await expect(list).toBeVisible();
    await expect(list).toBeFocused();
  }
  await lookAt(page, "hud");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("career-player")).toBeVisible();
});

test("quick presses go all the way back to the office, and not out of the career", async ({
  page,
}) => {
  test.setTimeout(60_000);
  await plugIn(page);
  const office = page.getByTestId("career-office");
  for (const press of [() => page.keyboard.press("Escape"), () => tap(page, PAD.b)]) {
    await open(page, "career-title");
    await openCareer(page);
    await pressOn(page.getByTestId("career-start"));
    await pressOn(page.getByTestId("career-nav-history"));
    await pressOn(page.getByTestId("career-own-page"));
    await lookAt(page, "career-player");
    await press();
    await expect(page.getByTestId("career-history")).toBeVisible();
    await press();
    await expect(office).toBeVisible();
    await press();
    await advance(page, 20);
    await expect(office).toBeVisible();
    await lookAt(page, "career-office");
    await press();
    await advance(page, 20);
    await expect(page.getByTestId("new-run")).toBeVisible();
  }
});

test("an offer is answered, and money buys something", async ({ page }) => {
  await open(page, "career-asks");
  await pressOn(page.getByTestId("career-choice-sign"));
  await expect(page.getByTestId("career-letter")).toContainText("You said: Sign");
  await pressOn(page.getByTestId("career-nav-money"));
  await lookAt(page, "hud");
  const account = page.getByTestId("career-account");
  const before = await account.textContent();
  const buys = page.locator('[data-testid^="career-buy-"]:not([aria-disabled])');
  const offered = await buys.count();
  // One that is only there to be read does nothing.
  const off = page.locator('[data-testid^="career-buy-"][aria-disabled="true"]').first();
  await off.focus();
  await page.keyboard.press("Enter");
  await off.click({ force: true });
  await expect(account).toHaveText(before ?? "");
  await buys.first().focus();
  await advance(page, 20);
  const bought = (await focused(page)) ?? "";
  await page.keyboard.press("Enter");
  await expect(account).not.toHaveText(before ?? "");
  // The focus doesn't go on to the next thing to buy.
  await drawFrame(page);
  await advance(page, 20);
  await expect(page.getByTestId(bought)).toBeFocused();
  expect(offered).toBeGreaterThan(1);
});

for (const [scenario, answer] of [
  ["career-opens", "career-choice-go"],
  ["career-asks", "career-choice-sign"],
  ["career-card", "career-choice-tour"],
] as const) {
  test(`${scenario}: the focus stays with the messages once one is answered`, async ({ page }) => {
    for (const [width, height] of [
      [1280, 720],
      [1920, 1080],
    ] as const) {
      await page.setViewportSize({ width, height });
      await open(page, scenario);
      const choice = page.getByTestId(answer);
      await choice.focus();
      await page.keyboard.press("Enter");
      await expect(choice).toHaveCount(0);
      await drawFrame(page);
      await advance(page, 20);
      await expect(page.getByTestId("career-inbox-list"), `${width}x${height}`).toBeFocused();
      await page.keyboard.press("Enter");
      await advance(page, 20);
      await expect(page.getByTestId("career-letter")).toContainText("You said:");
    }
  });
}

test("up and down go through the form for a new player in its order", async ({ page }) => {
  await open(page, "career-new");
  const order = await page
    .getByTestId("career-create")
    .locator("input:enabled, select:enabled, button:enabled")
    .evaluateAll((all) => all.map((e) => e.getAttribute("data-testid")));
  expect(order.length).toBeGreaterThan(10);
  expect(order).not.toContain(null);
  await page.getByTestId(order[0] ?? "").focus();
  for (const id of order.slice(1)) {
    await page.keyboard.press("ArrowDown");
    expect(await focused(page)).toBe(id);
  }
  for (const id of order.slice(0, -1).reverse()) {
    await page.keyboard.press("ArrowUp");
    expect(await focused(page)).toBe(id);
  }
});

test("the office points to the next open from the start, and enters it with the keys", async ({
  page,
}) => {
  await open(page, "career-pub");
  const tip = page.getByTestId("career-tip");
  await expect(tip).toHaveAttribute("data-asks", "false");
  await expect(page.getByTestId("career-tip-no")).toHaveCount(0);
  const name = (await tip.locator(".career-tip-name").textContent()) ?? "";
  const enter = page.getByTestId("career-tip-enter");
  await expect(enter).toHaveAccessibleName(`Enter it ${name}`);
  await expect(enter).toHaveAccessibleDescription(/week.*£\d+ with the trip\. .+\.$/);
  // It isn't in the way of the way on.
  await page.keyboard.press("Tab");
  expect(await focused(page)).not.toBe("career-tip-enter");
  for (let i = 0; i < 30 && (await focused(page)) !== "career-tip-enter"; i++)
    await page.keyboard.press("ArrowDown");
  expect(await focused(page)).toBe("career-tip-enter");
  await page.keyboard.press("Enter");
  await expect(tip).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: name })).toHaveText(
    new RegExp(`^You're in the ${escaped(name)}\\. £\\d+ paid\\.$`),
  );
  expect(await focused(page)).toBe("career-go-on");
});

test("playing on stops at the pub league's break and offers an open, until it is turned down", async ({
  page,
}) => {
  await open(page, "career-last-night");
  // The last match before it is still to be played, so nothing asks yet.
  await expect(page.getByTestId("career-tip")).toHaveAttribute("data-asks", "false");
  await pressOn(page.getByTestId("career-go-on"));
  await pressOn(page.getByTestId("career-take-simulate"));
  await lookAt(page, "career-match-result");
  await pressOn(page.getByTestId("career-result-on"));
  const tip = page.getByTestId("career-tip");
  await expect(tip).toHaveAttribute("data-asks", "false");
  // The week ends with a page about the night. The break begins with the next one.
  await expect(page.locator(".career-skip")).toContainText("The pub league's break, in 1 week");
  await pressOn(page.getByTestId("career-skip"));
  await expect(page.getByTestId("career-question")).toBeHidden();
  await pressOn(page.getByTestId("career-nav-office"));
  await expect(tip).toHaveAttribute("data-asks", "true");
  await expect(tip).toContainText("The pub league rests until");
  await expect(page.getByTestId("career-go-on")).toHaveAccessibleDescription(/with the trip/);
  const week = await page.locator(".career-sheet-date").textContent();

  // Put away, it asks again. Turned down, it plays on and leaves it at that.
  const question = page.getByTestId("career-question");
  await pressOn(page.getByTestId("career-skip"));
  await expect(question).toContainText("The pub league rests until");
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-ask-close"));
  expect(await focused(page)).toBe("career-skip");
  expect(await page.locator(".career-sheet-date").textContent()).toBe(week);
  await lookAt(page, "career-office");
  await pressOn(page.getByTestId("career-skip"));
  await lookAt(page, "career-question");
  await pressOn(page.getByTestId("career-answer-no"));
  await expect(question).toBeHidden();
  await pressOn(page.getByTestId("career-nav-office"));
  await expect(page.locator(".career-sheet-date")).not.toHaveText(week ?? "");
  await expect(page.locator('[data-testid="career-tip"][data-asks="true"]')).toHaveCount(0);
});

test("without money the break's office says so, and playing on asks once there is some", async ({
  page,
}) => {
  await open(page, "career-broke");
  await expect(page.getByTestId("career-tip")).toHaveCount(0);
  await expect(page.getByTestId("career-too-dear")).toContainText(/costs £\d+ with the trip/);
  await expect(page.locator(".career-skip")).toContainText("The next open you can pay for, in ");
  // Nothing to ask before. Where it stops, the question is there without another press.
  await pressOn(page.getByTestId("career-skip"));
  const question = page.getByTestId("career-question");
  await expect(question).toContainText("The pub league rests until");
  await expect(question).toContainText("You could enter the");
  await expect(page.getByTestId("career-too-dear")).toHaveCount(0);
});

test("a gamepad answers the question about the open, and enters it", async ({ page }) => {
  await plugIn(page);
  await open(page, "career-break");
  await tap(page, PAD.down);
  await page.getByTestId("career-skip").focus();
  await tap(page, PAD.a);
  await expect(page.getByTestId("career-question")).toBeVisible();
  for (let i = 0; i < 6 && (await focused(page)) !== "career-answer-enter"; i++)
    await tap(page, PAD.up);
  expect(await focused(page)).toBe("career-answer-enter");
  await lookAt(page, "career-question");
  await tap(page, PAD.a);
  await expect(page.getByTestId("career-question")).toBeHidden();
  await expect(page.getByTestId("career-tip")).toHaveCount(0);
  // It is in this very week, so there is nothing to play on to, and the way on has the focus.
  await expect(page.getByTestId("career-week")).toContainText(/Play.* Open/);
  await expect(page.locator(".career-skip")).toHaveCount(0);
  expect(await focused(page)).toBe("career-go-on");
});

test("the open is turned down in the office for the whole break", async ({ page }) => {
  await open(page, "career-break");
  await pressOn(page.getByTestId("career-tip-no"));
  const tip = page.getByTestId("career-tip");
  await expect(tip).toHaveAttribute("data-asks", "false");
  await expect(page.getByTestId("career-tip-said")).toContainText("Nobody asks again");
  expect(await focused(page)).toBe("career-go-on");
  // The next week begins without the question.
  await pressOn(page.getByTestId("career-go-on"));
  await expect(page.getByTestId("career-tip-said")).toBeHidden();
  await expect(page.locator('[data-testid="career-tip"][data-asks="true"]')).toHaveCount(0);
});

/** The buttons of a part of the page as the browser tells a screen reader of them, all at once. */
async function heardButtons(
  page: Page,
  testId: string,
): Promise<{ readonly name: string; readonly description: string; readonly off: boolean }[]> {
  const cdp = await page.context().newCDPSession(page);
  const { result } = await cdp.send("Runtime.evaluate", {
    expression: `document.querySelector('[data-testid="${testId}"]')`,
  });
  const { nodes } = await cdp.send("Accessibility.queryAXTree", {
    objectId: result.objectId ?? "",
    role: "button",
  });
  await cdp.detach();
  return nodes.map(({ name, description, properties = [] }) => ({
    name: String(name?.value ?? ""),
    description: String(description?.value ?? ""),
    off: properties.some((p) => p.name === "disabled" && p.value.value === true),
  }));
}

test("a screen reader hears what each button of the shop is for, and why it can't be had", async ({
  page,
}) => {
  for (const scenario of ["career-pub", "career-money"]) {
    await open(page, scenario);
    await pressOn(page.getByTestId("career-nav-money"));
    // All at once: with a few steps for each of so many buttons, a busy computer ran out of time.
    const offers = await page.locator(".career-offer").evaluateAll((all) =>
      all.map((offer) => {
        const of = (part: string): string => offer.querySelector(part)?.textContent ?? "";
        return {
          what: of(".career-offer-name"),
          says: of(".career-offer-text"),
          act: of("button"),
        };
      }),
    );
    const buttons = await heardButtons(page, "career-offers");
    expect(buttons.length).toBe(offers.length);
    let barred = 0;
    for (const [i, { what, says, act }] of offers.entries()) {
      const heard = buttons[i];
      expect(what).not.toBe("");
      expect(heard?.name).toMatch(new RegExp(`^${escaped(`${act}: ${what}`)}(, for \\w+)?$`));
      expect(heard?.description).toMatch(new RegExp(`${escaped(says)}$`));
      if (/More than you have\.|Only for/.test(says)) {
        expect(heard?.off, heard?.name).toBe(true);
        barred++;
      }
    }
    expect(new Set(buttons.map((b) => b.name)).size).toBe(buttons.length);
    expect(barred, scenario).toBeGreaterThan(0);
  }
});

test("everything written on paper can be read", async ({ page }) => {
  test.setTimeout(90_000);
  for (const scenario of [
    "career-new",
    "career-pub",
    "career-office",
    "career-opens",
    "career-asks",
    "career-match",
    "career-training",
    "career-money",
    "career-owing",
  ]) {
    await open(page, scenario);
    const { seen, faint } = await page.evaluate(() => {
      const paint = document.createElement("canvas").getContext("2d", { willReadFrequently: true });
      if (paint === null) throw new Error("nothing to paint on");
      /** The colours painted over each other, as the browser mixes them. */
      const mix = (...colours: string[]): number[] => {
        for (const colour of colours) {
          paint.fillStyle = colour;
          paint.fillRect(0, 0, 1, 1);
        }
        return [...paint.getImageData(0, 0, 1, 1).data].slice(0, 3);
      };
      const light = (rgb: number[]): number =>
        rgb
          .map((c) => c / 255)
          .map((c) => (c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4))
          .reduce((sum, c, i) => sum + c * ([0.2126, 0.7152, 0.0722][i] ?? 0), 0);
      const texts = [...document.querySelectorAll<HTMLElement>(".hud-cardstock *")].filter((e) => {
        if (e.getClientRects().length === 0) return false;
        if (![...e.childNodes].some((n) => n.nodeType === 3 && n.textContent?.trim())) return false;
        // What has a ground of its own, such as a button, doesn't stand on the paper.
        for (let at: HTMLElement | null = e; at !== null; at = at.parentElement) {
          if (at.matches(".hud-cardstock")) return true;
          const { backgroundColor, backgroundImage } = getComputedStyle(at);
          if (backgroundImage !== "none" || !/, 0\)$/.test(backgroundColor)) return false;
        }
        return false;
      });
      const faint = texts.flatMap((e) => {
        const style = getComputedStyle(e);
        const paper = mix(style.getPropertyValue("--kit-card"));
        const ink = mix(style.getPropertyValue("--kit-card"), style.color);
        const [a = 0, b = 0] = [light(paper), light(ink)].sort((x, y) => y - x);
        const ratio = (a + 0.05) / (b + 0.05);
        return ratio >= 4.5 ? [] : [`${e.className}, ${ratio.toFixed(1)}: ${e.textContent}`];
      });
      return { seen: texts.length, faint };
    });
    expect(seen, scenario).toBeGreaterThan(3);
    expect(faint, scenario).toEqual([]);
  }
});

/**
 * Notes which writing on the page has been on show in full. Gives where the player is, and what they haven't
 * read yet. What is fading out at the edge of what scrolls counts: it is all there.
 */
function lookAround(page: Page): Promise<{ readonly at: string; readonly unread: string[] }> {
  return page.evaluate(() => {
    const places: number[] = [];
    const unread: string[] = [];
    for (const e of document.querySelectorAll<HTMLElement>(".career-stage *")) {
      if (e.scrollTop > 0) places.push(Math.round(e.scrollTop));
      if (e.dataset.read !== undefined || e.getClientRects().length === 0) continue;
      const own = [...e.childNodes].filter((n) => n.nodeType === 3 && n.textContent?.trim());
      if (own.length === 0) continue;
      const box = e.getBoundingClientRect();
      let [top, bottom] = [0, window.innerHeight];
      for (let at = e.parentElement; at !== null; at = at.parentElement) {
        if (!/auto|scroll|hidden/.test(getComputedStyle(at).overflowY)) continue;
        top = Math.max(top, at.getBoundingClientRect().top);
        bottom = Math.min(bottom, at.getBoundingClientRect().bottom);
      }
      if (box.top >= top - 2 && box.bottom <= bottom + 2) e.dataset.read = "";
      else unread.push(e.textContent ?? "");
    }
    const { activeElement } = document;
    const at = [...document.querySelectorAll("*")].indexOf(activeElement ?? document.body);
    return { at: `${at} ${places.join(" ")}`, unread };
  });
}

for (const { scenario, device } of [
  ...READ.map((scenario) => ({ scenario, device: "keyboard" }) as const),
  // It goes the same ways, but every press takes the game a few frames.
  ...(["career-pub", "career-office"] as const).map(
    (scenario) => ({ scenario, device: "gamepad" }) as const,
  ),
]) {
  test(`${scenario} can be read to its end with nothing but the ${device}`, async ({ page }) => {
    test.setTimeout(180_000);
    if (device === "gamepad") await plugIn(page);
    const press = async (to: "Up" | "Down" | "Right"): Promise<void> => {
      if (device === "keyboard") await page.keyboard.press(`Arrow${to}`);
      else await tap(page, { Up: PAD.up, Down: PAD.down, Right: PAD.right }[to]);
    };
    /** Goes one way until all is read, or it comes back to where it has been. Gives what is left. */
    const goAll = async (to: "Up" | "Down"): Promise<string[]> => {
      const been = new Set<string>();
      for (;;) {
        const { at, unread } = await lookAround(page);
        if (been.has(at) || been.size > 80 || unread.length === 0) return unread;
        been.add(at);
        await press(to);
      }
    };
    for (const [width, height] of [
      [1280, 720],
      [1920, 1080],
    ] as const) {
      for (const size of ["large", "largest"] as const) {
        if (device === "gamepad" && size === "large") continue;
        await page.setViewportSize({ width, height });
        await open(page, scenario);
        await write(page, size);
        await press("Down");
        let unread = ["everything"];
        for (let column = 0; column < 3 && unread.length > 0; column++) {
          await goAll("Down");
          unread = await goAll("Up");
          await press("Right");
        }
        expect(unread, `${width}x${height}, ${size}`).toEqual([]);
      }
    }
  });
}

test("a gamepad goes through all of it, with the focus always on show", async ({ page }) => {
  test.setTimeout(90_000);
  await plugIn(page);
  await open(page, "career-office");
  await tap(page, PAD.down);
  expect(await focusShows(page)).toBe(true);
  // The way on has a button of its own.
  await tap(page, PAD.y);
  await expect(page.getByTestId("career-go-on")).toContainText("To the oche");
  await lookAt(page, "hud");
  await tap(page, PAD.y);
  await expect(page.getByTestId("career-match")).toBeVisible();
  expect(await focused(page)).toBe("career-take-simulate");
  await lookAt(page, "hud");
  await tap(page, PAD.b);
  await expect(page.getByTestId("career-office")).toBeVisible();

  for (const kind of ["calendar", "rankings", "draw", "training", "money", "history"]) {
    await page.getByTestId(`career-nav-${kind}`).focus();
    await tap(page, PAD.a);
    await expect(page.getByTestId(`career-nav-${kind}`)).toHaveAttribute("aria-current", "page");
    for (const button of [PAD.down, PAD.down, PAD.right, PAD.up]) {
      await tap(page, button);
      expect(await focusShows(page), `the focus on ${kind}: ${await focused(page)}`).toBe(true);
    }
    await lookAt(page, "hud");
    await tap(page, PAD.b);
    await expect(page.getByTestId("career-office")).toBeVisible();
  }

  await page.getByTestId("career-nav-rankings").focus();
  await tap(page, PAD.a);
  await tap(page, PAD.rightBumper);
  await expect(page.getByTestId("career-list-tour")).toHaveAttribute("aria-selected", "true");
  await tap(page, PAD.x);
  await expect(page.getByTestId("career-pick-name")).toHaveText("Ada Fernley");
});

for (const scenario of [
  "career-new",
  "career-office",
  "career-pub",
  "career-break",
  "career-broke",
  "career-money",
] as const) {
  test(`a gamepad reaches every control of ${scenario}, and the settings`, async ({ page }) => {
    test.setTimeout(240_000);
    await plugIn(page);
    // The last one is tried first.
    const PRESSES = [PAD.left, PAD.right, PAD.up, PAD.down] as const;
    await open(page, scenario);
    await tap(page, PAD.down);
    // Each control has a number, since not all have a test ID.
    const wanted = await page.evaluate(() =>
      [...document.querySelectorAll<HTMLElement>('button, input, select, [tabindex="0"]')]
        .filter((e) => e.getClientRects().length > 0 && !e.hasAttribute("disabled"))
        .map((e, i) => {
          e.dataset.reach = String(i);
          return `${i} ${e.dataset.testid ?? e.className}`;
        }),
    );
    const now = (): Promise<string | null> =>
      page.evaluate(() => (document.activeElement as HTMLElement | null)?.dataset.reach ?? null);
    // From everything that was reached, every way is tried until all of it was, down first: jumps to the
    // other end of a long list take the longest to draw. Lists and fields keep left and right.
    const reached = new Set<string>();
    const ahead: { readonly from: string; readonly press: number }[] = [];
    const arrive = (id: string | null): void => {
      if (id === null || reached.has(id)) return;
      reached.add(id);
      ahead.push(...PRESSES.map((press) => ({ from: id, press })));
    };
    const isLeft = (): boolean => wanted.some((id) => !reached.has(id.split(" ")[0] ?? ""));
    arrive(await now());
    for (let next = ahead.pop(); next !== undefined && isLeft(); next = ahead.pop()) {
      const { from, press } = next;
      const tag = await page.locator(`[data-reach="${from}"]`).evaluate((e) => {
        (e as HTMLElement).focus();
        // A list that scrolls is left at its end.
        e.scrollTop = 0;
        return e.tagName;
      });
      if (/INPUT|SELECT/.test(tag) && (press === PAD.left || press === PAD.right)) continue;
      await tap(page, press);
      arrive(await now());
    }
    expect(
      wanted.filter((id) => !reached.has(id.split(" ")[0] ?? "")),
      scenario,
    ).toEqual([]);
  });
}
