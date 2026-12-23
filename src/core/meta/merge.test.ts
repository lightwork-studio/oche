import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import type { RunState } from "../run/run";
import { legLost, legWon, runWith } from "./fixtures";
import { areStrangers, continuesProfile, descendsFrom, mergeProfiles } from "./merge";
import {
  COUNTED_RUNS,
  countedOf,
  countRun,
  type Earned,
  NEW_PROFILE,
  type Profile,
  resetProfile,
} from "./profile";
import { decodeProfile, encodeProfile } from "./profile-save";

/** A run numbered `number`, on a seed of its own, with `legs` won. */
const run = (number: number, legs: number, seed = `run-${number}`): RunState => ({
  ...runWith(
    Array.from({ length: legs }, () => legWon()),
    {},
    seed,
  ),
  number,
});
const lost = (r: RunState): RunState => ({
  ...r,
  results: [...r.results, legLost()],
  status: "lost",
  leg: r.results.length,
});
const count = (profile: Profile, ...runs: RunState[]): Profile =>
  runs.reduce((p, r) => countRun(p, r, GAME_CONTENT), profile);
const earned = (...ids: string[]): Earned[] => ids.map((id) => ({ id, run: 1 }));

/** Merges, and has the profile's own reader check what comes out. */
function merge(...args: Parameters<typeof mergeProfiles>): ReturnType<typeof mergeProfiles> {
  const merged = mergeProfiles(...args);
  expect(decodeProfile(encodeProfile(merged.profile))).toEqual(merged.profile);
  return merged;
}

describe("two profiles that parted from one", () => {
  const base = count(NEW_PROFILE, lost(run(1, 2)));

  it("counts what each added, and what they share once", () => {
    const ours = count(base, lost(run(2, 1)));
    const theirs = count(base, lost(run(3, 3)));
    const { profile } = merge(base, ours, theirs);
    expect(profile).toEqual(count(base, lost(run(2, 1)), lost(run(3, 3))));
    expect(profile.totals).toMatchObject({ runs: 3, runsLost: 3, legsWon: 6, legsLost: 3 });
  });

  it("is the side that played on when the other didn't", () => {
    const on = count(base, lost(run(2, 1)));
    expect(merge(base, on, base).profile).toEqual(on);
    expect(merge(base, base, on).profile).toEqual(on);
  });

  it("takes the better best, and everything either earned", () => {
    const ours: Profile = {
      ...base,
      bests: { ...base.bests, visit: 180, leg: 9 },
      achievements: earned("a", "b"),
      unlocks: earned("x"),
    };
    const theirs: Profile = {
      ...base,
      bests: { ...base.bests, visit: 160, leg: 12, checkout: 170 },
      achievements: earned("a", "c"),
    };
    const { profile } = merge(base, ours, theirs);
    expect(profile.bests).toMatchObject({ visit: 180, leg: 9, checkout: 170 });
    expect(profile.achievements.map((e) => e.id).sort()).toEqual(["a", "b", "c"]);
    expect(profile.unlocks).toEqual(earned("x"));
  });

  it("keeps a reset, and what the other side earned after they parted", () => {
    const before: Profile = { ...base, achievements: earned("old") };
    const reset = resetProfile(before);
    const on: Profile = { ...count(before, lost(run(2, 1))), achievements: earned("old", "new") };
    for (const { profile } of [merge(before, reset, on), merge(before, on, reset)]) {
      expect(profile.totals).toMatchObject({ runs: 1, legsWon: 1, legsLost: 1 });
      expect(profile.achievements).toEqual(earned("new"));
      expect(profile.finishes).toEqual({ D16: 1 });
    }
  });

  it("never goes below nothing", () => {
    const reset = resetProfile(base);
    const { totals } = merge(base, reset, reset).profile;
    expect(Object.values(totals)).toEqual(Object.values(totals).map(() => 0));
  });
});

describe("two profiles nobody knows the common part of", () => {
  it("takes the higher of each, so nothing counts twice or gets less", () => {
    const shared = count(NEW_PROFILE, lost(run(1, 2)));
    const ours = count(shared, lost(run(2, 1)));
    const theirs = count(shared, lost(run(3, 3)));
    const { profile } = merge(null, ours, theirs);
    expect(profile.totals).toMatchObject({ runs: 2, legsWon: 5, legsLost: 2 });
    expect(profile.opponents.regular).toEqual({ won: 5, lost: 2 });
    expect(profile.counted.runs.map((r) => r.run)).toEqual([1, 2, 3]);
  });
});

describe("the runs of both", () => {
  it("gives one of two runs with the same number a new one", () => {
    const ours = count(NEW_PROFILE, run(1, 2, "ours"));
    const theirs = count(NEW_PROFILE, run(1, 1, "theirs"));
    const kept = { number: 1, seed: "ours", from: "ours" } as const;
    const { profile, number } = merge(NEW_PROFILE, ours, theirs, kept);
    expect(number).toBe(2);
    expect(profile.counted.runs.map((r) => [r.run, r.seed])).toEqual([
      [1, "theirs"],
      [2, "ours"],
    ]);
    // It goes on counting where it was.
    const on = count(profile, { ...run(1, 3, "ours"), number: 2 });
    expect(on.totals).toMatchObject({ runs: 2, legsWon: 4 });
  });

  it("goes on with a run played on both sides from the one it is kept from", () => {
    const base = count(NEW_PROFILE, run(1, 1));
    const ours = count(base, run(1, 2));
    const theirs = count(base, run(1, 4));
    for (const [from, legs] of [
      ["ours", 2],
      ["theirs", 4],
    ] as const) {
      const { profile, number } = merge(base, ours, theirs, { number: 1, seed: "run-1", from });
      expect(number).toBe(1);
      expect(countedOf(profile, run(1, 0))?.legs).toBe(legs);
      // One leg together, one on this side, three on the other.
      expect(profile.totals).toMatchObject({ runs: 1, legsWon: 5 });
    }
    expect(countedOf(merge(base, ours, theirs).profile, run(1, 0))?.legs).toBe(4);
  });

  it("lets the oldest runs go when there are too many, but never the kept one", () => {
    const many = (first: number, name: string): Profile =>
      count(
        NEW_PROFILE,
        ...Array.from({ length: COUNTED_RUNS }, (_, i) => run(first + i, 1, `${name}-${i}`)),
      );
    const ours = many(1, "ours");
    const theirs = many(20, "theirs");
    const kept = { number: 1, seed: "ours-0", from: "ours" } as const;
    const { profile, number } = merge(null, ours, theirs, kept);
    expect(profile.counted.runs).toHaveLength(COUNTED_RUNS);
    expect(number).toBe(28);
    expect(profile.counted.runs.at(-1)).toMatchObject({ run: 28, seed: "ours-0", legs: 1 });
    expect(profile.counted.floor).toBeLessThan(28);
  });

  it("gives a run that was never counted a number that is free", () => {
    const theirs = count(NEW_PROFILE, run(1, 1, "theirs"));
    const kept = { number: 1, seed: "fresh", from: "ours" } as const;
    expect(merge(NEW_PROFILE, NEW_PROFILE, theirs, kept).number).toBe(2);
    expect(merge(NEW_PROFILE, NEW_PROFILE, theirs).number).toBeNull();
  });
});

describe("telling two profiles' ages", () => {
  const older = count(NEW_PROFILE, lost(run(1, 2)));
  const newer = count(older, run(2, 1));

  it("knows one that was played on, also when a lost leg was won after all", () => {
    expect(continuesProfile(older, newer)).toBe(true);
    expect(continuesProfile(newer, older)).toBe(false);
    const won = count(older, run(1, 3));
    expect(won.totals.runsLost).toBe(0);
    expect(continuesProfile(older, won)).toBe(true);
    expect(continuesProfile({ ...older, achievements: earned("a") }, newer)).toBe(false);
  });

  it("takes a reset for newer, but not a profile that lost its past", () => {
    expect(descendsFrom(newer, resetProfile(newer))).toBe(true);
    expect(descendsFrom(newer, NEW_PROFILE)).toBe(false);
    expect(descendsFrom(newer, older)).toBe(false);
  });

  it("knows strangers only while both know all of their runs", () => {
    const other = count(NEW_PROFILE, run(1, 1, "other"));
    expect(areStrangers(older, other)).toBe(true);
    // The same run, also under another number.
    expect(areStrangers(older, count(NEW_PROFILE, run(7, 1, "run-1")))).toBe(false);
    expect(areStrangers(resetProfile(older), other)).toBe(false);
  });
});
