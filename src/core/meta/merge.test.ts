import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import type { RunState } from "../run/run";
import { legLost, legWon, runWith } from "./fixtures";
import { continuesProfile, isWithin, joinProfiles, resetSince } from "./merge";
import {
  countRun,
  type Earned,
  MAX_ENTRIES,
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
const earned = (number: number, ...ids: string[]): Earned[] =>
  ids.map((id) => ({ id, run: number }));

/** Joins them, and has the profile's own reader check what comes out. */
function join(stays: Profile, other: Profile): Profile {
  const joined = joinProfiles(stays, other);
  expect(decodeProfile(encodeProfile(joined))).toEqual(joined);
  return joined;
}

const shared = count(NEW_PROFILE, lost(run(1, 2)));

describe("two profiles that were both played on", () => {
  const ours = count(shared, lost(run(2, 1)));
  const theirs = count(shared, lost(run(2, 3, "theirs")), lost(run(3, 1)));

  it("adds nothing up: each total is the higher of the two", () => {
    for (const joined of [join(ours, theirs), join(theirs, ours)]) {
      expect(joined.totals).toEqual(theirs.totals);
      expect(joined.finishes).toEqual(theirs.finishes);
      expect(joined.opponents).toEqual(theirs.opponents);
    }
  });

  it("keeps the counted runs of the one that stays, so nothing of its own counts again", () => {
    const joined = join(ours, theirs);
    expect(joined.counted).toEqual(ours.counted);
    expect(count(joined, lost(run(2, 1)))).toEqual(joined);
  });

  it("takes the better best, with the shortest leg", () => {
    const a: Profile = { ...ours, bests: { ...ours.bests, visit: 180, leg: 12 } };
    const b: Profile = { ...theirs, bests: { ...theirs.bests, visit: 160, leg: 9, checkout: 170 } };
    expect(join(a, b).bests).toMatchObject({ visit: 180, leg: 9, checkout: 170 });
    const none: Profile = { ...b, bests: { ...b.bests, leg: null } };
    expect(join(a, none).bests.leg).toBe(12);
    expect(join(none, a).bests.leg).toBe(12);
  });

  it("loses no unlock and no achievement, and keeps the run it was first earned in", () => {
    const a = { ...ours, achievements: earned(2, "both", "ours"), unlocks: earned(2, "x") };
    const b = { ...theirs, achievements: earned(1, "both", "theirs"), unlocks: earned(3, "y") };
    const joined = join(a, b);
    expect(joined.achievements).toEqual([
      ...earned(1, "both"),
      ...earned(2, "ours"),
      ...earned(1, "theirs"),
    ]);
    expect(joined.unlocks).toEqual([...earned(2, "x"), ...earned(3, "y")]);
  });

  it("stays small enough for the profile's file", () => {
    const table = (name: string) =>
      Object.fromEntries(
        Array.from({ length: MAX_ENTRIES }, (_, i) => [`${name}-${i}`, { won: 1, lost: 0 }]),
      );
    const joined = join({ ...ours, opponents: table("a") }, { ...theirs, opponents: table("b") });
    expect(joined.opponents).toEqual(table("a"));
  });

  it("keeps the runs of each style, the higher of the two, and the last style of the one that stays", () => {
    const a: Profile = {
      ...ours,
      styles: { "house-darts": { won: 1, lost: 4 }, handful: { won: 0, lost: 1 } },
      style: "handful",
    };
    const b: Profile = {
      ...theirs,
      styles: { "house-darts": { won: 2, lost: 3 }, "old-pair": { won: 1, lost: 0 } },
      style: "old-pair",
    };
    const joined = join(a, b);
    expect(joined.styles).toEqual({
      "house-darts": { won: 2, lost: 4 },
      handful: { won: 0, lost: 1 },
      "old-pair": { won: 1, lost: 0 },
    });
    expect(joined.style).toBe("handful");
    expect(join(b, a).style).toBe("old-pair");
  });

  it("keeps the runs of each tier, the higher of the two, and the last tier of the one that stays", () => {
    const a: Profile = ours;
    const one: Profile = {
      ...a,
      tiers: { tuesday: { won: 2, lost: 1 } },
      tier: "tuesday",
      hints: false,
    };
    const two: Profile = {
      ...theirs,
      tiers: { tuesday: { won: 1, lost: 4 }, saturday: { won: 1, lost: 0 } },
      tier: "saturday",
      hints: true,
    };
    const joined = join(one, two);
    expect(joined).toMatchObject({
      tiers: { tuesday: { won: 2, lost: 4 }, saturday: { won: 1, lost: 0 } },
      tier: "tuesday",
      hints: false,
    });
    // Runs on another tier are something the one that stays may lack.
    expect(isWithin({ ...a, tiers: { saturday: { won: 1, lost: 0 } } }, a)).toBe(false);
    expect(isWithin({ ...a, tier: "saturday" }, a)).toBe(true);
  });

  it("takes an opponent for one, whatever its name means in the language", () => {
    const odd: Profile = { ...theirs, opponents: { constructor: { won: 3, lost: 1 } } };
    expect(join({ ...ours, opponents: {} }, odd).opponents).toEqual(odd.opponents);
  });
});

describe("what one profile has and the other lacks", () => {
  it("is nothing for a profile that was played on", () => {
    const on = count(shared, lost(run(2, 1)));
    expect(isWithin(shared, on)).toBe(true);
    expect(isWithin(on, shared)).toBe(false);
  });

  it("is anything earned, any better best and any higher total", () => {
    const more: Partial<Profile>[] = [
      { achievements: earned(1, "a") },
      { unlocks: earned(1, "u") },
      { bests: { ...shared.bests, leg: 9 } },
      { totals: { ...shared.totals, bulls: shared.totals.bulls + 1 } },
      { finishes: { ...shared.finishes, D1: 1 } },
      { opponents: { ...shared.opponents, new: { won: 0, lost: 1 } } },
      { styles: { ...shared.styles, handful: { won: 1, lost: 0 } } },
    ];
    for (const part of more) {
      expect(isWithin({ ...shared, ...part }, shared), JSON.stringify(part)).toBe(false);
    }
    // The run something was earned in is nothing to lose.
    const [early, late] = [earned(1, "a"), earned(2, "a")];
    expect(isWithin({ ...shared, unlocks: early }, { ...shared, unlocks: late })).toBe(true);
  });
});

describe("telling two profiles' ages", () => {
  const older = shared;
  const newer = count(older, run(2, 1));

  it("knows one that was played on, also when a lost leg was won after all", () => {
    expect(continuesProfile(older, newer)).toBe(true);
    expect(continuesProfile(newer, older)).toBe(false);
    const won = count(older, run(1, 3));
    expect(won.totals.runsLost).toBe(0);
    expect(continuesProfile(older, won)).toBe(true);
    expect(continuesProfile({ ...older, achievements: earned(1, "a") }, newer)).toBe(false);
  });

  it("knows a reset, also once there was play after it", () => {
    const reset = resetProfile(newer);
    expect(resetSince(newer, reset)).toBe(true);
    expect(resetSince(newer, count(reset, lost(run(3, 4))))).toBe(true);
    expect(resetSince(reset, resetProfile(count(reset, run(3, 1))))).toBe(true);
  });

  it("takes neither play nor a lost past for a reset", () => {
    expect(resetSince(older, newer)).toBe(false);
    expect(resetSince(newer, older)).toBe(false);
    expect(resetSince(newer, NEW_PROFILE)).toBe(false);
    const long = Array.from({ length: 30 }, (_, i) => lost(run(3 + i, 1)));
    expect(resetSince(newer, count(newer, ...long))).toBe(false);
    const reset = resetProfile(newer);
    expect(resetSince(reset, count(reset, ...long))).toBe(false);
    expect(resetSince(NEW_PROFILE, NEW_PROFILE)).toBe(false);
  });
});
