import { describe, expect, it } from "vitest";
import type { DailyDay } from "../core/meta/daily";
import type { DailyScore } from "../core/run/daily";
import { count } from "./count";
import {
  DAILY_NOTICES,
  dailyAsk,
  dailyEntry,
  dailyLockedAsk,
  dailyNotice,
  dailyPage,
  dailyRows,
  dayName,
  type HudDailyInput,
  keepNumbers,
  pointsRows,
  scoreLine,
} from "./daily-model";
import { NOTICES } from "./hud-model";

const TODAY = "2026-12-24";
const score = (changes: Partial<DailyScore> = {}): DailyScore => ({
  ...{ won: false, legs: 5, points: 8100, eased: false },
  ...changes,
});
const day = (changes: Partial<DailyDay> = {}): DailyDay => ({
  ...{ day: TODAY, content: "now", tries: 2, best: score() },
  ...changes,
});
const input = (changes: Partial<HudDailyInput> = {}): HudDailyInput => ({
  ...{ day: TODAY, content: "now", today: null, days: [], inPlay: null, unsaved: null },
  ...{ notice: null, on: false, asked: TODAY, run: null },
  ...changes,
});

describe("a day and a score in words", () => {
  it("names the day, with its year when that is another one", () => {
    expect(dayName(TODAY, TODAY)).toBe("24 December");
    expect(dayName("2026-01-03", TODAY)).toBe("3 January");
    expect(dayName("2025-12-31", "2026-01-01")).toBe("31 December 2025");
  });

  it("says the legs, the run score, and quietly that the sway was eased", () => {
    expect(scoreLine(score())).toBe("5 legs, run score 8,100");
    expect(scoreLine(score({ legs: 1, points: 900 }))).toBe("1 leg, run score 900");
    expect(scoreLine(score({ won: true, legs: 13, points: 1234567 }))).toBe(
      "run won, run score 1,234,567",
    );
    expect(scoreLine(score({ eased: true }))).toBe("5 legs, run score 8,100, sway assist");
    expect([0, 999, 1000, 100000].map(count)).toEqual(["0", "999", "1,000", "100,000"]);
  });

  it("keeps a number on the line of what it counts", () => {
    expect(keepNumbers("24 December · best 5 legs, run score 8,100")).toBe(
      "24\u00a0December · best\u00a05\u00a0legs, run score\u00a08,100",
    );
  });
});

describe("the title's entry", () => {
  const line = (changes: Partial<HudDailyInput>) => dailyEntry(input(changes), false).line;

  it("has the date, the day's best and where an unfinished run stands", () => {
    const inPlay = { day: TODAY, leg: 3, legs: 13 };
    expect(line({})).toBe("24 December");
    expect(line({ today: day({ best: null }) })).toBe("24 December");
    expect(line({ today: day() })).toBe("24 December · best 5 legs");
    expect(line({ today: day({ best: score({ legs: 1, eased: true }) }) })).toBe(
      "24 December · best 1 leg, sway assist",
    );
    expect(line({ inPlay })).toBe("24 December · on leg 4 of 13");
    expect(line({ inPlay, today: day() })).toBe("24 December · on leg 4 of 13 · best 5 legs");
    expect(line({ inPlay: { ...inPlay, day: "2026-12-23" } })).toBe(
      "24 December · 23 December's isn't finished",
    );
  });

  it("says that the day was won", () => {
    const won = (changes: Partial<DailyScore> = {}) =>
      day({ best: score({ won: true, legs: 13, points: 52000, ...changes }) });
    expect(line({ today: won() })).toBe("24 December · won");
    expect(line({ today: won({ eased: true }) })).toBe("24 December · won, sway assist");
    expect(line({ today: won(), inPlay: { day: TODAY, leg: 3, legs: 13 } })).toBe(
      "24 December · on leg 4 of 13 · won",
    );
  });

  it("gives back the day that is on it, and says that a saved run is safe only where there is one", () => {
    expect(dailyEntry(input(), true)).toMatchObject({
      day: TODAY,
      safe: "Your saved run waits while you play it.",
    });
    expect(dailyEntry(input(), false).safe).toBeNull();
  });
});

describe("the question about an unfinished daily run", () => {
  const run = {
    day: "2026-12-23",
    score: score(),
    kept: day({ day: "2026-12-23" }),
    counts: "all",
  } as const;

  it("names the day it is of, and the day a new one is of", () => {
    expect(dailyAsk(input({ run }), "Leg 4 of 13.", true)).toEqual({
      kind: "daily",
      title: "Daily run",
      line: "23 December: Leg 4 of 13. The score it got to is kept either way.",
      uncounted: null,
      start: "Start 24 December's",
    });
    expect(dailyAsk(input({ run: { ...run, day: TODAY } }), "", true).start).toBe("Start again");
  });

  it("keeps to the day it was asked for as midnight passes", () => {
    const asked = input({ day: "2026-12-25", run });
    expect(dailyAsk(asked, "", true).start).toBe("Start 24 December's");
  });

  it("promises no score that isn't there or isn't kept", () => {
    const line = (changes: Partial<NonNullable<HudDailyInput["run"]>>, keeps = true) =>
      dailyAsk(input({ run: { ...run, ...changes } }), "Here.", keeps).line;
    const kept = "23 December: Here. The score it got to is kept either way.";
    expect(line({})).toBe(kept);
    expect(line({ kept: day({ best: score({ legs: 6 }) }) })).toBe(kept);
    // The record book isn't saved.
    expect(line({}, false)).toBe("23 December: Here.");
    // Before a leg has ended, though an earlier try has a score, and after a reset, when a later one may.
    expect(line({ score: null, kept: day() })).toBe("23 December: Here.");
    expect(dailyAsk(input({ run: { ...run, kept: null } }), "Here.", true).line).toBe(
      "23 December: Here.",
    );
    expect(line({ kept: day({ best: score({ legs: 4 }) }) })).toBe("23 December: Here.");
    expect(line({ counts: "nothing" })).toBe("23 December: Here.");
  });
});

describe("the summary's rows", () => {
  it("have the day's best and the tries, and say when this is the best", () => {
    const rows = (now: DailyScore, best: DailyScore, tries: number) =>
      dailyRows(
        input({ run: { day: TODAY, score: now, kept: day({ best, tries }), counts: "all" } }),
      ).map((r) => r.value);
    expect(rows(score({ legs: 4 }), score(), 3)).toEqual(["5 legs, run score 8,100", "3"]);
    expect(rows(score(), score(), 1)).toEqual(["This one", "1"]);
    // The same again without the assist is the better one.
    expect(rows(score({ eased: true }), score(), 2)).toEqual(["5 legs, run score 8,100", "2"]);
  });

  it("don't call a run the best that counts for nothing", () => {
    const run = {
      day: TODAY,
      score: score(),
      kept: day({ best: score() }),
      counts: "nothing" as const,
    };
    expect(dailyRows(input({ run }))[0]?.value).toBe("5 legs, run score 8,100");
    // Under the floor alone, its score still counts for the day.
    expect(dailyRows(input({ run: { ...run, counts: "day" } }))[0]?.value).toBe("This one");
  });

  it("leave out what isn't kept", () => {
    expect(dailyRows(input())).toEqual([]);
    expect(
      dailyRows(input({ run: { day: TODAY, score: score(), kept: null, counts: "nothing" } })),
    ).toEqual([]);
  });

  it("write the points as the best is written, with the assist by the run score", () => {
    const rows = [
      { label: "Points", value: "6,240, Thursday ×1.5" },
      { label: "Run score", value: "9,360" },
    ];
    const values = (eased: boolean) => pointsRows(rows, score({ eased })).map((r) => r.value);
    expect(values(false)).toEqual(["6,240, Thursday ×1.5", "9,360"]);
    expect(values(true)).toEqual(["6,240, Thursday ×1.5", "9,360, sway assist"]);
  });
});

describe("the record book's days", () => {
  it("come the latest first, with those of an earlier version marked", () => {
    const days = [
      day({ day: "2025-12-30", content: "old", tries: 1 }),
      day({ day: "2026-12-24", best: score({ eased: true }) }),
      day({ day: "2026-12-23", tries: 1, best: null }),
    ];
    expect(dailyPage(input({ days })).rows).toEqual(
      [
        ...[{ day: "24 December", best: "5 legs, run score 8,100, sway assist", tries: "2 tries" }],
        ...[{ day: "23 December", best: "–", tries: "1 try" }],
        { day: "30 December 2025", best: "5 legs, run score 8,100", tries: "1 try" },
      ].map((row, i) => ({ ...row, note: i === 2 ? "Earlier version of the game" : null })),
    );
  });

  it("have the same day under two versions with the later one first", () => {
    const days = [day({ content: "old" }), day()];
    expect(dailyPage(input({ days })).rows.map((r) => r.note)).toEqual([
      null,
      "Earlier version of the game",
    ]);
  });

  it("say where to find the first one", () => {
    expect(dailyPage(input())).toMatchObject({ rows: [], line: expect.stringContaining("title") });
  });
});

it("tells of the daily run's file in no more words than of the others", () => {
  // `text-size.spec.ts` checks that the longest of those fits.
  const longest = Math.max(...Object.values(NOTICES).map((text) => text.length));
  const kinds = Object.keys(DAILY_NOTICES) as (keyof typeof DAILY_NOTICES)[];
  for (const text of kinds.flatMap((k) => [
    dailyNotice(k, false, true),
    dailyNotice(k, true, true),
  ])) {
    expect(text.length, text).toBeLessThanOrEqual(longest);
  }
});

describe("what is said of a daily run's file", () => {
  it("promises that scores are kept only while they are", () => {
    const both = (say: (keeps: boolean) => string) => [say(true), say(false)];
    for (const kind of ["unreadable", "unreadable-lost"] as const) {
      const [kept, not] = both((keeps) => dailyNotice(kind, false, keeps));
      expect(kept).toMatch(/^Your daily run couldn't be read\..* Your scores are kept( too)?\.$/);
      expect(kept?.startsWith(DAILY_NOTICES[kind])).toBe(true);
      expect(not).toBe(DAILY_NOTICES[kind]);
    }
    const inRun =
      "This daily run can't be gone on with later. The one before it couldn't be read, so Oche leaves that as it is.";
    expect(both((keeps) => dailyNotice("locked", true, keeps))).toEqual([
      `${inRun} Your score still counts.`,
      inRun,
    ]);
    const ask =
      "Your daily run can't be read right now. It is kept as it is, and a new one can't be gone on with later.";
    expect(both(dailyLockedAsk)).toEqual([`${ask} Its score still counts.`, ask]);
    // The others promise nothing of the kind.
    expect(dailyNotice("locked", false, true)).toBe(DAILY_NOTICES.locked);
    expect(dailyNotice("backup", true, true)).toBe(DAILY_NOTICES.backup);
  });
});
