import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { dailyRun, dailySeed } from "../run/daily";
import type { RunState } from "../run/run";
import type { LegRecord } from "../run/tally";
import { DAILY_DAYS, dailyDay } from "./daily";
import { legLost, legWon, runWith } from "./fixtures";
import { continuesProfile, isWithin, joinProfiles, resetSince } from "./merge";
import {
  COUNTED_RUNS,
  countedOf,
  countRun,
  NEW_PROFILE,
  nextRunNumber,
  numberTaken,
  ownNumber,
  type Profile,
  resetProfile,
  stillCounts,
} from "./profile";
import { decodeProfile, encodeProfile } from "./profile-save";
import { track } from "./track";

const DAY = "2026-12-24";
const NOW = "aaaaaaaa";
const BEFORE = "bbbbbbbb";
const W = legWon();
const L = legLost({ gold: 0, basePay: 0 });

/** The daily run of `day`, numbered `number`, with `score` as its run score before the night's factor. */
function daily(
  number: number,
  legs: readonly LegRecord[],
  { day = DAY, content = NOW, score = legs.length * 100, eased = false } = {},
): RunState {
  const run = runWith(legs, { ...dailyRun(day, content).start, number }, dailySeed(day));
  return { ...run, score, daily: { day, content, eased } };
}
/** Any other run. */
const other = (number: number, legs: readonly LegRecord[]): RunState =>
  runWith(legs, { number, style: "handful", tier: "tuesday", hints: false }, `run-${number}`);

/** `profile` with the runs counted in turn, checked to be one that can be saved. */
function count(profile: Profile, ...runs: RunState[]): Profile {
  const counted = runs.reduce((p, r) => countRun(p, r, GAME_CONTENT), profile);
  expect(decodeProfile(encodeProfile(counted))).toEqual(counted);
  return counted;
}
const today = (profile: Profile) => dailyDay(profile.daily.days, DAY, NOW);
/** The day `n` days into 2026, for as many as a month has. */
const dayAt = (n: number): string =>
  `2026-${String(1 + Math.floor(n / 28)).padStart(2, "0")}-${String(1 + (n % 28)).padStart(2, "0")}`;

describe("the score of a day", () => {
  it("counts a try as it starts, and its score with every leg won", () => {
    let profile = count(NEW_PROFILE, daily(1, []));
    expect(profile.daily.days).toEqual([{ day: DAY, content: NOW, tries: 1, best: null }]);
    profile = count(profile, daily(1, [W]));
    expect(today(profile)).toMatchObject({ tries: 1, best: { won: false, legs: 1, points: 150 } });
    profile = count(
      profile,
      daily(1, [W, W, L], { score: 200 }),
      daily(1, [W, W, L, L], { score: 200 }),
    );
    expect(today(profile)).toEqual({
      ...{ day: DAY, content: NOW, tries: 1 },
      best: { won: false, legs: 2, points: 300, eased: false },
    });
  });

  it("keeps the best of all tries, in whatever order they come", () => {
    const bad = daily(1, [W, L, L]);
    const good = daily(2, [W, W, W, L, L], { eased: true });
    const same = daily(3, [W, W, W, L, L]);
    for (const [runs, eased] of [
      [[bad, good], true],
      [[good, daily(3, [W, L, L])], true],
      [[good, same], false],
    ] as const) {
      const profile = count(NEW_PROFILE, ...runs);
      expect(today(profile)).toMatchObject({ tries: 2, best: { legs: 3, points: 750, eased } });
    }
  });

  it("neither loses nor doubles anything when a run is seen again, or from an older save", () => {
    const run = daily(1, [W, W, L]);
    const once = count(NEW_PROFILE, daily(1, [W]), run);
    expect(count(once, run, daily(1, [W]), daily(1, []), run)).toEqual(once);
    // Won from the older save this time, and on.
    const on = count(once, daily(1, [W]), daily(1, [W, W, W]));
    expect(today(on)).toMatchObject({ tries: 1, best: { legs: 3 } });
    expect(on.totals).toMatchObject({ runs: 1, legsWon: 3, legsLost: 0 });
  });

  it("keeps the day a run was started on, and each content version apart", () => {
    const profile = count(
      NEW_PROFILE,
      daily(1, [W, W], { content: BEFORE }),
      daily(2, [W]),
      // The first one goes on after the update.
      daily(1, [W, W, W], { content: BEFORE }),
    );
    expect(profile.daily.days).toMatchObject([
      { day: DAY, content: BEFORE, tries: 1, best: { legs: 3 } },
      { day: DAY, content: NOW, tries: 1, best: { legs: 1 } },
    ]);
  });

  it("lets go of the day played longest ago, and never of the one in play with the clock set back", () => {
    let profile = NEW_PROFILE;
    for (let i = 0; i < DAILY_DAYS; i++) {
      profile = count(profile, daily(i + 1, [W], { day: dayAt(i + 1) }));
    }
    expect(profile.daily.days).toHaveLength(DAILY_DAYS);
    // The clock is set back to before all of them.
    const early = { day: "2025-01-01" };
    profile = count(profile, daily(40, [], early), daily(40, [W, W], early));
    expect(profile.daily.days).toHaveLength(DAILY_DAYS);
    expect(profile.daily.days[0]?.day).toBe(dayAt(2));
    expect(profile.daily.days.at(-1)).toMatchObject({ ...early, tries: 1, best: { legs: 2 } });
    // Another try at a day makes it the last one played, and keeps its best.
    profile = count(profile, daily(41, [], { day: dayAt(2) }));
    expect(profile.daily.days.at(-1)).toMatchObject({ day: dayAt(2), tries: 2, best: { legs: 1 } });
    profile = count(profile, daily(42, [W], { day: "2026-12-31" }));
    expect(profile.daily.days.map((d) => d.day)).toContain(dayAt(2));
    expect(profile.daily.days.map((d) => d.day)).not.toContain(dayAt(3));
  });
});

describe("daily runs beside the other runs", () => {
  it("count for the stats, the unlocks and the achievements, and choose nothing for the next run", () => {
    const before = count(NEW_PROFILE, other(1, [W, L, L, L]));
    const { profile, earned } = track(before, daily(2, [W, W, W, L, L]), null, GAME_CONTENT);
    expect(profile.totals).toMatchObject({ runs: 2, runsLost: 2, legsWon: 4, legsLost: 5 });
    expect(profile.tiers).toMatchObject({ thursday: { won: 0, lost: 1 } });
    expect(profile.styles).toMatchObject({ "all-weathers": { won: 0, lost: 1 } });
    expect(earned.length).toBeGreaterThan(0);
    expect(profile.unlocks).toContainEqual({ id: "sea-legs", run: 2 });
    expect(profile).toMatchObject({ style: "handful", tier: "tuesday", hints: false });
  });

  it("never keep the other run from counting, however many are played, or the other way round", () => {
    const many = Array.from({ length: COUNTED_RUNS + 3 }, (_, i) => i + 2);
    const parked = other(1, [W]);
    let profile = count(NEW_PROFILE, parked, ...many.map((n) => daily(n, [W, L, L])));
    expect(today(profile)?.tries).toBe(many.length);
    expect(stillCounts(profile, parked)).toBe(true);
    profile = count(profile, other(1, [W, W]));
    expect(countedOf(profile, parked)?.legs).toBe(2);
    expect(profile.totals.legsWon).toBe(many.length + 2);

    const first = daily(1, [W]);
    profile = count(NEW_PROFILE, first, ...many.map((n) => other(n, [W, L, L, L])));
    expect(stillCounts(profile, first)).toBe(true);
    profile = count(profile, daily(1, [W, W]));
    expect(today(profile)).toMatchObject({ tries: 1, best: { legs: 2 } });
  });

  it("have numbers of their own, whatever their seed", () => {
    const profile = count(NEW_PROFILE, other(1, []), daily(2, []), daily(3, []));
    expect(nextRunNumber(profile)).toBe(4);
    // A run on the seed of a day that the player typed in.
    const typed = runWith([W], { number: 3 }, dailySeed(DAY));
    expect(numberTaken(profile, typed)).toBe(true);
    expect(countedOf(profile, typed)).toBeNull();
    expect(ownNumber(profile, typed)).toBe(4);
    expect(count(profile, typed)).toEqual(profile);
    expect(numberTaken(profile, daily(1, []))).toBe(true);
    expect(ownNumber(profile, daily(3, []))).toBe(3);
  });

  it("are gone with a reset, those in play too", () => {
    const profile = count(NEW_PROFILE, daily(1, [W]), other(2, [W]));
    const reset = resetProfile(profile, 2);
    expect(reset.daily).toEqual({ since: 2, counted: { floor: 2, runs: [] }, days: [] });
    expect(count(reset, daily(1, [W, W]), other(2, [W, W]))).toEqual(reset);
    expect(count(reset, daily(3, [W])).daily.days).toMatchObject([{ tries: 1, best: { legs: 1 } }]);
    expect(resetSince(profile, reset)).toBe(true);
    expect(resetSince(profile, count(profile, daily(3, [W])))).toBe(false);
  });
});

describe("a daily run that doesn't count any more", () => {
  /** The run left on one PC, and all the tries since on another. */
  const parked = daily(1, [W, W]);
  const tries = Array.from({ length: COUNTED_RUNS + 1 }, (_, i) => daily(i + 2, [W]));
  const profile = count(NEW_PROFILE, daily(1, [W]), ...tries);

  it("still improves its day's best, and is no other try", () => {
    expect(stillCounts(profile, parked)).toBe(false);
    const now = count(profile, parked);
    expect(today(now)).toMatchObject({ tries: COUNTED_RUNS + 2, best: { legs: 2 } });
    expect(now).toEqual({ ...profile, daily: { ...profile.daily, days: now.daily.days } });
    expect(count(now, parked, daily(1, [W]))).toEqual(now);
  });

  it("brings no day back that made way, and nothing from before a reset", () => {
    const gone = { ...profile, daily: { ...profile.daily, days: [] } };
    expect(count(gone, parked)).toEqual(gone);
    // Today's run was played again since, and has a day of its own.
    const again = count(resetProfile(profile), daily(20, [W]));
    expect(count(again, parked)).toEqual(again);
    const many = count(again, ...tries.map((r) => ({ ...r, number: r.number + 20 })));
    expect(many.daily.counted.floor).toBeGreaterThan(many.daily.since);
    expect(count(many, parked)).toEqual(many);
    expect(today(count(many, daily(20, [W, W])))).toMatchObject({ best: { legs: 2 } });
  });
});

describe("the days of two profiles that were both played on", () => {
  const shared = count(NEW_PROFILE, daily(1, [W], { day: "2026-12-20" }));
  const ours = count(shared, daily(2, [W, W]), daily(3, [W]));
  const theirs = count(
    shared,
    daily(2, [W, W, W], { eased: true }),
    daily(3, [W], { day: "2026-12-22" }),
  );

  it("give the better score of each day, and no more tries than either had", () => {
    for (const [stays, from] of [
      [ours, theirs],
      [theirs, ours],
    ] as const) {
      const joined = joinProfiles(stays, from);
      expect(decodeProfile(encodeProfile(joined))).toEqual(joined);
      const byDay = [...joined.daily.days].sort((a, b) => a.day.localeCompare(b.day));
      expect(byDay).toMatchObject([
        { day: "2026-12-20", tries: 1, best: { legs: 1 } },
        { day: "2026-12-22", tries: 1, best: { legs: 1 } },
        { day: DAY, tries: 2, best: { legs: 3, eased: true } },
      ]);
      expect(isWithin(from, stays)).toBe(false);
      expect(isWithin(from, joined)).toBe(true);
      expect(isWithin(stays, joined)).toBe(true);
    }
    expect(continuesProfile(shared, ours)).toBe(true);
    expect(isWithin(shared, ours)).toBe(true);
  });

  it("count no daily run of either on, whose files are still on their PCs", () => {
    for (const [stays, from] of [
      [ours, theirs],
      [theirs, ours],
    ] as const) {
      const joined = joinProfiles(stays, from);
      expect(joined.daily.counted).toEqual({ floor: 3, runs: [] });
      // The same numbers and, on one day, the same seed: nobody can tell which run is whose.
      for (const run of [daily(2, [W, W]), daily(2, [W, W, W, W]), daily(3, [W])]) {
        expect(stillCounts(joined, run)).toBe(false);
        expect(count(joined, run)).toMatchObject({
          totals: joined.totals,
          bests: joined.bests,
          daily: { counted: joined.daily.counted },
        });
      }
      // The next one does.
      expect(count(joined, daily(nextRunNumber(joined), [])).totals.runs).toBe(
        joined.totals.runs + 1,
      );
    }
    // With another run's number, it still doesn't get one that counts.
    const joined = joinProfiles(count(shared, other(2, [W])), ours);
    expect(numberTaken(joined, daily(2, [W]))).toBe(false);
    expect(ownNumber(joined, daily(2, [W]))).toBe(2);
  });

  it("go on counting the daily run that both have counted alike", () => {
    const joined = joinProfiles(count(ours, other(4, [W])), count(ours, other(4, [W, W])));
    expect(joined.daily).toEqual(ours.daily);
    const { totals } = count(joined, daily(3, [W, W]));
    expect(totals.legsWon).toBe(joined.totals.legsWon + 1);
  });

  it("keep the last reset of either", () => {
    const [a, b] = [resetProfile(ours), count(resetProfile(shared), daily(2, [W]))];
    for (const joined of [joinProfiles(a, b), joinProfiles(b, a)]) {
      expect(joined.daily).toMatchObject({ since: 3, counted: { floor: 3 } });
      expect(count(joined, daily(3, [W, W, W, W]))).toEqual(joined);
    }
  });

  it("tells a better score alone from one it has", () => {
    const [first, last] = shared.daily.days.concat({
      ...{ day: DAY, content: NOW, tries: 1 },
      best: { won: false, legs: 2, points: 5, eased: false },
    });
    if (first === undefined || last?.best == null) throw new Error("there are two days");
    const withDays = (...days: Profile["daily"]["days"]): Profile => ({
      ...shared,
      daily: { ...shared.daily, days },
    });
    const better = { ...last, best: { ...last.best, points: 6 } };
    expect(isWithin(withDays(first, better), withDays(first, last))).toBe(false);
    expect(isWithin(withDays(first, last), withDays(first, better))).toBe(true);
    expect(isWithin(withDays(first, { ...last, tries: 2 }), withDays(first, last))).toBe(false);
  });

  it("keep the latest when there are too many, and agree on that", () => {
    const from = (first: number) =>
      Array.from({ length: DAILY_DAYS }, (_, i) =>
        daily(i + 1, [W], { day: dayAt(first + i) }),
      ).reduce((p, r) => countRun(p, r, GAME_CONTENT), NEW_PROFILE);
    const [early, late] = [from(0), from(10)];
    const joined = joinProfiles(early, late);
    expect(joined.daily.days.map((d) => d.day)).toEqual(late.daily.days.map((d) => d.day));
    expect(isWithin(early, joined)).toBe(true);
    expect(isWithin(late, joined)).toBe(true);
  });

  it("agree on the version that stays when the oldest day has two", () => {
    // Played on one PC before an update and on the other after it, with no room for both.
    const from = (content: string) =>
      Array.from({ length: DAILY_DAYS }, (_, i) =>
        daily(i + 1, [W], { day: dayAt(i), content: i === 0 ? content : NOW }),
      ).reduce((p, r) => countRun(p, r, GAME_CONTENT), NEW_PROFILE);
    const [a, b] = [from(NOW), from(BEFORE)];
    const joined = joinProfiles(a, b);
    for (const again of [
      joinProfiles(b, a),
      joinProfiles(joined, a),
      joinProfiles(joined, b),
      joinProfiles(a, joined),
      joinProfiles(b, joined),
    ]) {
      expect(again.daily.days).toEqual(joined.daily.days);
      for (const one of [a, b, joined]) expect(isWithin(one, again)).toBe(true);
    }
  });
});
