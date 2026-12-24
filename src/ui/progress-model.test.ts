import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { FIRST_STYLE, hasStyle, STYLES, styleOf } from "../core/content/styles";
import { ACHIEVEMENTS } from "../core/meta/achievements";
import { legLost, legWon, runWith } from "../core/meta/fixtures";
import V1_PROFILE from "../core/meta/fixtures/profile-v1.save?raw";
import { NEW_PROFILE, type Profile } from "../core/meta/profile";
import { decodeProfile } from "../core/meta/profile-save";
import { track } from "../core/meta/track";
import { openStyles, UNLOCKS, withMetUnlocks } from "../core/meta/unlocks";
import { TALLY_DARTS } from "../core/run/tally";
import {
  bookOf,
  earnedInRun,
  type HudBook,
  type HudProgressInput,
  PROGRESS_NOT_SAVING,
  resetQuestion,
  SUMMARY_NAMES,
  toastsOf,
} from "./progress-model";

const input = (changed: Partial<HudProgressInput> = {}): HudProgressInput => ({
  profile: NEW_PROFILE,
  run: 1,
  counts: true,
  unsaved: null,
  toasts: [],
  ...changed,
});

/** A profile after three runs: two lost on their second leg, and one two legs in. */
function played(): Profile {
  const runs = [
    runWith([legWon({ checkout: 121 }), legLost({ opponent: "pool-shark" })], { number: 1 }),
    runWith([legWon({ darts: 21 }, { finish: "BULL" }), legLost()], { number: 2 }),
    runWith([legWon(), legWon({}, { maximums: 1, bestVisit: 180 })], { number: 3 }),
  ];
  return runs.reduce((p, run) => track(p, run, null, GAME_CONTENT).profile, NEW_PROFILE);
}

const rows = (book: HudBook): Record<string, string> =>
  Object.fromEntries(book.stats.flatMap((g) => g.rows.map((r) => [r.label, r.value])));

describe("the record book", () => {
  it("opens empty for a new player, with everything there is to earn and how", () => {
    const book = bookOf(input());
    expect(book.note).toBeNull();
    expect(rows(book)).toMatchObject({
      "Runs started": "0",
      "Best visit": "–",
      "Best leg of 501": "–",
      Average: "–",
      "Favourite double": "–",
      "Doubles won on": "0 of 21",
      "Beaten most": "–",
    });
    expect(book.unlocks.count).toBe(`0 of ${UNLOCKS.length}`);
    expect(book.achievements.count).toBe(`0 of ${ACHIEVEMENTS.length}`);
    for (const goal of [...book.unlocks.goals, ...book.achievements.goals]) {
      expect(goal, goal.id).toMatchObject({ done: false, fraction: 0 });
      expect(goal.how.length, goal.id).toBeGreaterThan(5);
    }
    expect(book.unlocks.goals[0]).toEqual({
      id: "old-pair",
      name: "The Old Pair",
      how: "Win legs on 3 different doubles",
      gives: expect.stringMatching(/^A starting style\. .*2 darts a visit\.$/),
      rarity: null,
      done: false,
      progress: "0 of 3",
      fraction: 0,
    });
    expect(book.unlocks.goals.find((g) => g.id === "prize-cheque")).toEqual({
      id: "prize-cheque",
      name: GAME_CONTENT.get("prize-cheque").name,
      how: "Win 2 legs",
      gives: GAME_CONTENT.get("prize-cheque").description,
      rarity: GAME_CONTENT.get("prize-cheque").rarity,
      done: false,
      progress: "0 of 2",
      fraction: 0,
    });
    expect(book.achievements.goals.find((g) => g.id === "leg-12")?.progress).toBe("Not yet");
  });

  it("tells the player's own story", () => {
    const book = bookOf(input({ profile: played() }));
    expect(rows(book)).toMatchObject({
      "Runs started": "3",
      "Legs won": "4",
      "Legs lost": "2",
      "Best visit": "180",
      "Highest checkout": "121",
      "Best leg of 501": "15 darts",
      "Visits of 180": "1",
      "Favourite double": "D16, 3 legs",
      "Doubles won on": "2 of 21",
      "Points scored": "2,804",
      "Beaten most": expect.stringMatching(/, 4 legs$/),
      "Lost to most": expect.stringMatching(/, 1 leg$/),
    });
    // The ones still to do come first, and both stay in the game's order.
    const { goals, count } = book.unlocks;
    expect(goals.filter((g) => g.done).map((g) => g.id)).toEqual([
      "prize-cheque",
      "gold-watch",
      "second-wind",
      // Two tons in each leg won and one in each lost: ten.
      "brass-barrels",
      "encore",
    ]);
    expect(goals.slice(-5).every((g) => g.done && g.progress === "Done")).toBe(true);
    const todo = goals.filter((g) => !g.done).map((g) => g.id);
    expect(goals.slice(0, todo.length).map((g) => g.id)).toEqual(todo);
    expect(todo).toEqual(UNLOCKS.map((u) => u.id).filter((id) => todo.includes(id)));
    expect(count).toBe(`5 of ${UNLOCKS.length}`);
    expect(goals.find((g) => g.id === "hot-hand")).toMatchObject({
      progress: "30 of 40",
      fraction: 0.75,
    });
    expect(book.achievements.goals.find((g) => g.id === "leg-12")?.progress).toBe("Best 15");
  });

  it("has a style as done as soon as it can be picked, also when no run earned it", () => {
    // Four runs of version 1, which had no styles, are enough for all three.
    const v1 = decodeProfile(V1_PROFILE);
    expect(v1.unlocks.filter((e) => hasStyle(e.id))).toEqual([]);
    const profile = withMetUnlocks(v1);
    const { goals } = bookOf(input({ profile })).unlocks;
    const done = goals.filter((g) => g.done && hasStyle(g.id)).map((g) => g.id);
    const open = openStyles(profile);
    expect(open).toHaveLength(STYLES.length);
    expect(done).toEqual(open.filter((id) => id !== FIRST_STYLE));
  });

  it("says that the visits count by their first three darts, whatever the style has", () => {
    expect(TALLY_DARTS).toBe(3);
    expect(bookOf(input()).statsLine).toContain("by their first three darts");
  });

  it("keeps the runs won with each style", () => {
    const styles = { "house-darts": { won: 2, lost: 9 }, handful: { won: 0, lost: 1 } };
    const book = bookOf(input({ profile: { ...NEW_PROFILE, styles } }));
    expect(book.stats.find((g) => g.title === "Runs won by style")?.rows).toEqual([
      { label: "House Darts", value: "2 of 11" },
      { label: "The Old Pair", value: "–" },
      { label: "The Handful", value: "0 of 1" },
      { label: "The All-Weathers", value: "–" },
    ]);
  });

  it("keeps the runs won on each night", () => {
    const tiers = { tuesday: { won: 3, lost: 4 }, saturday: { won: 0, lost: 2 } };
    const book = bookOf(input({ profile: { ...NEW_PROFILE, tiers } }));
    expect(book.stats.find((g) => g.title === "Runs won by night")?.rows).toEqual([
      { label: "Tuesday Night", value: "3 of 7" },
      { label: "Thursday Night", value: "–" },
      { label: "Saturday Night", value: "0 of 2" },
    ]);
  });

  it("says why what is earned now isn't kept", () => {
    for (const unsaved of ["newer", "locked", "storage"] as const) {
      expect(bookOf(input({ unsaved })).note).toBe(PROGRESS_NOT_SAVING[unsaved]);
    }
  });
});

describe("what was just earned", () => {
  it("says what it is, and leaves out what the game doesn't know", () => {
    const toasts = [
      { key: 4, kind: "unlock", id: "encore" },
      { key: 5, kind: "achievement", id: "first-leg" },
      { key: 6, kind: "unlock", id: "from-another-game" },
      { key: 7, kind: "achievement", id: "from-another-game" },
      { key: 8, kind: "unlock", id: "handful" },
    ] as const;
    expect(toastsOf(input({ toasts }))).toEqual([
      {
        key: 4,
        kind: "unlock",
        id: "encore",
        tag: "Unlocked",
        name: GAME_CONTENT.get("encore").name,
        detail: "In the shop from your next run",
      },
      {
        key: 5,
        kind: "achievement",
        id: "first-leg",
        tag: "Achievement",
        name: "First Round's on Them",
        detail: "Win a leg",
      },
      {
        key: 8,
        kind: "unlock",
        id: "handful",
        tag: "Unlocked",
        name: "The Handful",
        detail: "To start your next run with",
      },
    ]);
  });

  it("is summed up at the end of its own run, a few names of each kind", () => {
    const profile = played();
    const name = (id: string): string =>
      hasStyle(id) ? styleOf(id).name : GAME_CONTENT.get(id).name;
    expect(earnedInRun(input({ profile, run: 2 }))).toEqual([
      { label: "Unlocked", value: `${name("prize-cheque")} · ${name("second-wind")}` },
    ]);
    expect(earnedInRun(input({ profile, run: 9 }))).toEqual([]);

    const many = { ...profile, unlocks: UNLOCKS.map(({ id }) => ({ id, run: 3 })) };
    const [unlocked] = earnedInRun(input({ profile: many, run: 3 }));
    const shown = UNLOCKS.slice(0, SUMMARY_NAMES).map((u) => name(u.id));
    expect(unlocked?.value).toBe(
      `${shown.join(" · ")} · and ${UNLOCKS.length - SUMMARY_NAMES} more`,
    );
  });

  it("shows where a name with a comma ends in the summary", () => {
    const names = ["New Lampshade, Please", "They Heard It Next Door", "My Double, That One"];
    const achievements = names.map((n) => {
      const id = ACHIEVEMENTS.find((a) => a.name === n)?.id;
      if (id === undefined) throw new Error(`no achievement called ${n}`);
      return { id, run: 2 };
    });
    const [achieved] = earnedInRun(
      input({ profile: { ...played(), unlocks: [], achievements }, run: 2 }),
    );
    expect(achieved?.value.split(" · ")).toEqual(names);
  });

  it("leaves out of the last run's summary what was met before the game had it", () => {
    // Version 1's last run, still in play, really earned one. The three styles came later.
    const v1 = decodeProfile(V1_PROFILE);
    const run = v1.counted.runs.at(-1)?.run ?? 0;
    expect(run).toBeGreaterThan(0);
    const before = { ...v1, unlocks: [...v1.unlocks, { id: "wild-double", run }] };
    const profile = withMetUnlocks(before);
    expect(profile.unlocks.length).toBeGreaterThan(before.unlocks.length);
    const summary = earnedInRun(input({ profile, run }));
    expect(summary).toEqual(earnedInRun(input({ profile: before, run })));
    expect(summary[0]?.value).toContain(GAME_CONTENT.get("wild-double").name);
  });
});

describe("the question before a reset", () => {
  it("names all it clears, and only the runs there are", () => {
    const clears = "Clear your stats, unlocks, achievements and daily scores for good?";
    expect(resetQuestion({ inRun: false, saved: 0 })).toBe(clears);
    expect(resetQuestion({ inRun: false, saved: 1 })).toBe(
      `${clears} Your saved run can be played on, but won't count.`,
    );
    expect(resetQuestion({ inRun: false, saved: 2 })).toBe(
      `${clears} Your saved runs can be played on, but won't count.`,
    );
    expect(resetQuestion({ inRun: true, saved: 0 })).toBe(
      `${clears} The run you're in goes on, but won't count.`,
    );
    expect(resetQuestion({ inRun: true, saved: 1 })).toBe(
      `${clears} The run you're in and your saved one go on, but won't count.`,
    );
  });
});
