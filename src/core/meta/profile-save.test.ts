import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { STYLES } from "../content/styles";
import { encodeRunSave, v14ToV15 } from "../run/save";
import { MAX_ATTEMPTS, TERM_LIMITS } from "../run/terms";
import { checksumOf, type Migration, NewerSaveError, SaveError } from "../save-file";
import { legLost, legWon, runWith } from "./fixtures";
import { countRun, NEW_PROFILE, nextRunNumber } from "./profile";
import {
  decodeProfile,
  encodeProfile,
  PROFILE_FORMAT,
  PROFILE_MIGRATIONS,
  PROFILE_VERSION,
  v1ToV2,
  v2ToV3,
  v3ToV4,
  v4ToV5,
} from "./profile-save";
import { track } from "./track";
import { openStyles, openUpgrades } from "./unlocks";

/**
 * A profile file from each version of the format, as a player who updates has it. They are never
 * written again: whatever version comes, each of them keeps loading with everything in it.
 *
 * - `profile-v1.save` was written by version 1. Its player reset their progress after two runs. Since
 *   then they have won three runs and lost one, left another in the middle of its third leg, and are
 *   four legs into run 8: 37 legs won and 1 lost, 475 darts, 13 unlocks and 14 achievements. They
 *   bought upgrades, one of them up to level 3 and three of one set, so their gold is more than their
 *   base pay. A simple bot played the runs, the dart game and all.
 * - `profile-v2.save` was written by version 2. Its player lost a run with the House Darts, two with
 *   the Old Pair and one with the All-Weathers, left one with the Handful after four legs, and is three
 *   legs into another with it: 41 legs won and 4 lost, 641 darts, 17 unlocks, the three styles among
 *   them, and 13 achievements. A simple bot played these too.
 * - `profile-v3.save` was written by version 3. Its player lost a run on each tier: on Tuesday Night with
 *   both spare legs gone, on Thursday Night without hints, and on Saturday Night with the Old Pair. They
 *   left another in the middle of a leg played again, and are in run 5 on Tuesday Night (`run-v13.save`),
 *   without hints, playing their fourth leg again: 15 legs won and 8 lost, 506 darts, 13 unlocks and 8
 *   achievements. A simple bot played these too, and lost legs on purpose.
 * - `profile-v4.save` was written by version 4. Its player lost a run on Tuesday Night, and then the daily
 *   runs of the 23rd and the 24th of December 2026, the second with the sway eased. They left a run without
 *   hints in its second leg, and are three legs into another try at the daily run of the 24th
 *   (`daily/daily-v1.save` of the runs): 30 legs won and 7 lost, 835 darts, 17 unlocks and 11 achievements.
 *   The simulator's bot played these.
 * - `profile-v5.save` was written by version 5, the first that knows the runs by their IDs. Its player lost
 *   a run on the seed `friends` and typed the same seed in again, for a run they left in its second leg.
 *   They have two tries at the daily run of the 25th of December 2026, and are in the third leg of run 5
 *   (`run-v15.save`): 13 legs won and 2 lost, 235 darts, 12 unlocks and 10 achievements. The test player
 *   (`autoplay`) played these.
 */
const FIXTURES = import.meta.glob<string>("./fixtures/*.save", {
  query: "?raw",
  import: "default",
  eager: true,
});

/** What is in `profile-v5.save`, as far as it is new. */
const V5 = {
  counted: {
    floor: 0,
    runs: [
      { run: 1, id: "3f9a1c0b7d5e42688e21f04ac6b793d5", legs: 9, over: "lost", lostOn: 9 },
      { run: 2, id: "c81e07f25ba94d3690f7ae12d4586b3c", legs: 1, over: null, left: { darts: 9 } },
      { run: 5, id: "0b96fe4318d74ac5927be03c6fa58d71", legs: 2, over: null },
    ],
  },
  daily: {
    counted: {
      floor: 0,
      runs: [
        { run: 3, id: "62d4b9e80f1a4c75a3560e9bd7c12f48", legs: 1 },
        { run: 4, id: "e5703ad61c9f4b82b6d8470f9e2a15bc", legs: 0 },
      ],
    },
    days: [{ day: "2026-12-25", tries: 2, best: { legs: 1, points: 1695 } }],
  },
  totals: { runs: 5, runsLost: 1, legsWon: 13, legsLost: 2, darts: 235 },
};

function fixture(version: number): string {
  const text = FIXTURES[`./fixtures/profile-v${version}.save`];
  if (text === undefined) throw new Error(`there is no profile fixture for version ${version}`);
  return text;
}

/** The text of a profile file of any version and data, with a checksum that is right for it. */
function file(version: number, data: unknown, format = PROFILE_FORMAT): string {
  const checksum = checksumOf(format, version, JSON.stringify(data));
  return JSON.stringify({ format, version, checksum, data });
}

describe("the profile's file", () => {
  it("reads back what it wrote, to the letter", () => {
    const played = track(NEW_PROFILE, runWith([legWon()]), null, GAME_CONTENT).profile;
    for (const profile of [NEW_PROFILE, played]) {
      const text = encodeProfile(profile);
      expect(decodeProfile(text)).toEqual(profile);
      expect(encodeProfile(decodeProfile(text))).toBe(text);
    }
  });

  it("keeps a leg that was lost as often as any terms allow", () => {
    const L = legLost({ gold: 0, basePay: 0 });
    const run = runWith([], { tier: "tuesday" });
    const terms = { ...run.terms, spares: TERM_LIMITS.spares.max };
    const results = Array.from({ length: MAX_ATTEMPTS }, () => L);
    const lost = countRun(NEW_PROFILE, { ...run, terms, results, status: "lost" }, GAME_CONTENT);
    expect(lost.counted.runs[0]?.losses).toHaveLength(10);
    expect(decodeProfile(encodeProfile(lost))).toEqual(lost);
  });

  it("keeps loading a profile from every version, with all of its progress", () => {
    expect(Object.keys(FIXTURES)).toHaveLength(PROFILE_VERSION);
    const v1 = decodeProfile(fixture(1));
    expect(v1).toMatchObject({
      // Every run before version 2 was played with the first style.
      styles: { "house-darts": { won: 3, lost: 1 } },
      style: "house-darts",
      counted: {
        floor: 2,
        runs: [
          { run: 3, legs: 9, over: "won", lostOn: null, left: null, losses: [] },
          {
            run: 4,
            // The fifth, which it lost, was in version 1's count.
            legs: 4,
            over: "lost",
            lostOn: 4,
            left: { darts: 14, busts: 5 },
            losses: ["ferry-captain"],
          },
          { run: 5, legs: 2, over: null, left: { darts: 9, busts: 0 }, losses: [] },
          { run: 6, legs: 9, over: "won", lostOn: null, left: null, losses: [] },
          { run: 7, legs: 9, over: "won", lostOn: null, left: null, losses: [] },
          { run: 8, legs: 4, over: null, lostOn: null, left: null, losses: [] },
        ],
      },
      totals: {
        runs: 6,
        runsWon: 3,
        runsLost: 1,
        legsWon: 37,
        legsLost: 1,
        riskyWins: 12,
        darts: 475,
        gold: 5142,
        basePay: 4887,
      },
      bests: { visit: 180, checkout: 161, leg: 9, run: 9, score: 13328, level: 3, set: 3 },
      opponents: { "ferry-captain": { won: 1, lost: 1 }, "avalanche-warden": { won: 2, lost: 0 } },
    });
    expect(v1.counted.runs.map((r) => r.id)).toEqual(
      [3, 4, 5, 6, 7, 8].map((n) => `${n} fixture-profile-${n}`),
    );
    expect(v1.finishes).toMatchObject({ D8: 8, BULL: 2 });
    expect(v1.unlocks).toHaveLength(13);
    expect(v1.unlocks[0]).toEqual({ id: "encore", run: 3 });
    expect(v1.achievements).toHaveLength(14);
    expect(v1.achievements.at(-1)).toEqual({ id: "maximums-25", run: 7 });
    // All but the three it hasn't earned.
    const open = openUpgrades(v1, GAME_CONTENT);
    const locked = GAME_CONTENT.ofKind("upgrade").filter((d) => !open.includes(d.id));
    expect(locked.map((d) => d.id).sort()).toEqual(["cannonballs", "crowd-pleaser", "second-wind"]);

    const v2 = decodeProfile(fixture(2));
    expect(v2).toMatchObject({
      styles: {
        "house-darts": { won: 0, lost: 1 },
        "old-pair": { won: 0, lost: 2 },
        "all-weathers": { won: 0, lost: 1 },
      },
      style: "handful",
      totals: { runs: 6, runsWon: 0, runsLost: 4, legsWon: 41, legsLost: 4, darts: 641 },
    });
    expect(v2.unlocks).toHaveLength(17);
    expect(v2.achievements).toHaveLength(13);
    expect(openStyles(v2)).toEqual(STYLES.map((s) => s.id));
    // Every run before version 3 was played on the tier that leaves the ladder as it is, with hints.
    expect(v2).toMatchObject({
      tiers: { thursday: { won: 0, lost: 4 } },
      tier: "thursday",
      hints: true,
    });

    const v3 = decodeProfile(fixture(3));
    expect(v3).toMatchObject({
      tiers: {
        tuesday: { won: 0, lost: 1 },
        thursday: { won: 0, lost: 1 },
        saturday: { won: 0, lost: 1 },
      },
      tier: "tuesday",
      hints: false,
      style: "handful",
      counted: {
        floor: 0,
        runs: [
          { run: 1, legs: 4, over: "lost", lostOn: 4, losses: ["tide-caller", "tide-caller"] },
          { run: 2, legs: 3, over: "lost", lostOn: 3, losses: ["lamp-keeper"] },
          { run: 3, legs: 2, over: null, lostOn: null, left: { darts: 51 }, losses: ["landlady"] },
          { run: 4, legs: 3, over: "lost", lostOn: 3, losses: ["tide-caller"] },
          {
            run: 5,
            legs: 3,
            over: null,
            lostOn: null,
            left: { darts: 32 },
            losses: ["tide-caller"],
          },
        ],
      },
      totals: { runs: 5, runsWon: 0, runsLost: 3, legsWon: 15, legsLost: 8, darts: 506 },
    });
    expect(v3.unlocks).toHaveLength(13);
    expect(v3.achievements).toHaveLength(8);
    // Nobody had played a daily run, and its numbers go on from the other runs'.
    expect(v3.daily).toEqual({ since: 0, counted: { floor: 0, runs: [] }, days: [] });
    expect(v1.daily).toEqual({ since: 2, counted: { floor: 2, runs: [] }, days: [] });
    expect(nextRunNumber(v1)).toBe(9);

    const v4 = decodeProfile(fixture(4));
    expect(v4).toMatchObject({
      counted: { runs: [{ run: 1 }, { run: 4, legs: 1, over: null }] },
      daily: {
        since: 0,
        counted: {
          floor: 0,
          runs: [
            { run: 2, id: "2 daily-2026-12-23", legs: 8, over: "lost" },
            { run: 3, id: "3 daily-2026-12-24", legs: 10, over: "lost" },
            { run: 5, id: "5 daily-2026-12-24", legs: 3, over: null },
          ],
        },
        days: [
          {
            ...{ day: "2026-12-23", content: "5a04554b", tries: 1 },
            best: { won: false, legs: 8, points: 14969, eased: false },
          },
          {
            ...{ day: "2026-12-24", content: "5a04554b", tries: 2 },
            best: { won: false, legs: 10, points: 18047, eased: true },
          },
        ],
      },
      totals: { runs: 5, runsLost: 3, legsWon: 30, legsLost: 7, darts: 835 },
      // Those of the last run whose player picked them.
      ...{ style: "house-darts", tier: "tuesday", hints: false },
    });
    expect(v4.unlocks).toHaveLength(17);
    expect(v4.achievements).toHaveLength(11);

    const v5 = decodeProfile(fixture(5));
    expect(v5).toMatchObject(V5);
    expect(encodeProfile(v5)).toBe(fixture(5));
  });

  it("brings version 4 to version 5: what was counted of a run is kept under its ID", () => {
    const { data } = JSON.parse(fixture(4));
    const before = JSON.stringify(data);
    const v5 = v4ToV5(data) as typeof data;
    expect(JSON.stringify(data)).toBe(before);
    const ids = (counted: { runs: { run: number; seed?: string }[] }) => ({
      ...counted,
      runs: counted.runs.map(({ seed, ...r }) => ({ ...r, id: `${r.run} ${seed}` })),
    });
    expect(v5).toEqual({
      ...data,
      counted: ids(data.counted),
      daily: { ...data.daily, counted: ids(data.daily.counted) },
    });
    // The run's own file gets the same ID, so what comes after the update counts on.
    const [first] = data.counted.runs;
    const run = runWith([], { number: first.run }, first.seed);
    const save = encodeRunSave({ run, leg: null });
    const { id: _, ...old } = JSON.parse(save).data.run;
    expect(v14ToV15({ run: old, leg: null })).toMatchObject({ run: { id: v5.counted.runs[0].id } });
    // What version 4 never wrote is refused, for either kind of run.
    const odd = { ...data.counted, runs: [{ ...first, id: "x" }] };
    expect(() => decodeProfile(file(4, { ...data, counted: odd }))).toThrow(
      /counted\.runs\[0\]\.id: version 4 has no such field/,
    );
    const daily = { ...data.daily, counted: odd };
    expect(() => decodeProfile(file(4, { ...data, daily }))).toThrow(
      /daily\.counted\.runs\[0\]\.id: version 4 has no such field/,
    );
    // What isn't version 4's shape passes on as it is, for the reader to reject.
    expect(v4ToV5([4])).toEqual([4]);
    expect(v4ToV5({ daily: null })).toEqual({ daily: null });
    for (const runs of ["none", [4], [{ run: 1 }]]) {
      const counted = { ...data.counted, runs };
      expect(v4ToV5({ ...data, counted })).toMatchObject({ counted });
      expect(() => decodeProfile(file(4, { ...data, counted }))).toThrow(SaveError);
    }
  });

  it("brings version 3 to version 4: no daily run yet, and nothing else changes", () => {
    const { data } = JSON.parse(fixture(3));
    const none = (floor: number) => ({ since: floor, counted: { floor, runs: [] }, days: [] });
    expect(v3ToV4(data)).toEqual({ ...data, daily: none(0) });
    // After a reset, no daily run from before it counts either.
    const reset = { ...data, counted: { floor: 12, runs: [] } };
    expect(decodeProfile(file(3, reset)).daily).toEqual(none(12));
    expect(() => decodeProfile(file(3, { ...data, daily: none(0) }))).toThrow(
      /daily: version 3 has no such field/,
    );
    // What isn't version 3's shape passes on as it is, for the reader to reject.
    expect(v3ToV4([3])).toEqual([3]);
    expect(v3ToV4({ counted: null })).toEqual({ counted: null });
  });

  it("refuses daily runs that nobody can have played", () => {
    const { data } = JSON.parse(fixture(4));
    const [first, second] = data.daily.days;
    const refuse = (days: unknown, message: RegExp) =>
      expect(() => decodeProfile(file(4, { ...data, daily: { ...data.daily, days } }))).toThrow(
        message,
      );
    refuse([{ ...first, day: "2026-02-30" }], /days\[0\]\.day isn't a day/);
    refuse([{ ...first, content: "today" }], /content has the wrong form/);
    refuse([{ ...first, tries: 0 }], /tries must be at least 1/);
    refuse([{ ...first, best: { ...first.best, legs: -1 } }], /legs must be at least 0/);
    refuse([{ ...first, best: { ...first.best, luck: 1 } }], /luck isn't a known field/);
    refuse([first, second, first], /has 2026-12-23 twice/);
    refuse(
      Array.from({ length: 31 }, (_, i) => ({ ...first, content: `0000000${i % 10}` })),
      /at most 30 items/,
    );
    const { days: _, ...without } = data.daily;
    expect(() => decodeProfile(file(4, { ...data, daily: without }))).toThrow(/days is missing/);
    const late = file(4, { ...data, daily: { ...data.daily, since: 1 } });
    expect(() => decodeProfile(late)).toThrow(/since must be at most 0/);
    // Two versions of the content on one day are two entries.
    const twice = [first, { ...first, content: "00000000" }];
    const both = file(4, { ...data, daily: { ...data.daily, days: twice } });
    expect(decodeProfile(both).daily.days).toEqual(twice);
  });

  it("brings version 1 to version 2: every run that ended was played with the first style", () => {
    const { data } = JSON.parse(fixture(1));
    const styles = { "house-darts": { won: 3, lost: 1 } };
    expect(v1ToV2(data)).toEqual({ ...data, styles, style: "house-darts" });
    // Without a finished run there is nothing to credit.
    const none = { ...data, totals: { ...data.totals, runsWon: 0, runsLost: 0 } };
    expect(v1ToV2(none)).toEqual({ ...none, styles: {}, style: "house-darts" });
    for (const [field, value] of [
      ["styles", {}],
      ["style", "handful"],
    ] as const) {
      expect(() => decodeProfile(file(1, { ...data, [field]: value })), field).toThrow(
        `${field}: version 1 has no such field`,
      );
    }
    // What isn't version 1's shape passes on as it is, for the reader to reject.
    expect(v1ToV2([1])).toEqual([1]);
    expect(v1ToV2({ counted: null })).toEqual({ counted: null });
  });

  it("brings version 2 to version 3: the tier every run was on, and what was counted in its new form", () => {
    const { data } = JSON.parse(fixture(2));
    const v3 = v2ToV3(data) as typeof data;
    const { counted: _, ...rest } = data;
    expect(v3).toMatchObject({
      ...rest,
      tiers: { thursday: { won: 0, lost: 4 } },
      tier: "thursday",
      hints: true,
    });
    const run = { run: 1, seed: "one", legs: 3, over: null, left: null, lostTo: null };
    const left = data.counted.runs.find((r: { left: unknown }) => r.left !== null).left;
    const up = (change: object) => {
      const counted = { floor: 0, runs: [{ ...run, ...change }] };
      return decodeProfile(file(2, { ...data, counted })).counted.runs[0];
    };
    const same = { run: 1, id: "1 one", legs: 3 };
    expect(up({})).toEqual({ ...same, over: null, lostOn: null, left: null, losses: [] });
    expect(up({ left })).toEqual({ ...same, over: null, lostOn: null, left, losses: [] });
    expect(up({ over: "won" })).toEqual({
      ...same,
      over: "won",
      lostOn: null,
      left: null,
      losses: [],
    });
    // Its third leg was lost, and may still be won.
    expect(up({ over: "lost", left, lostTo: "regular" })).toEqual({
      ...same,
      legs: 2,
      over: "lost",
      lostOn: 2,
      left,
      losses: ["regular"],
    });
    // Its third leg had been won before the run was lost, from an older save.
    expect(up({ over: "lost" })).toEqual({
      ...same,
      over: "lost",
      lostOn: 2,
      left: null,
      losses: [],
    });
    const none = { ...data, totals: { ...data.totals, runsWon: 0, runsLost: 0 } };
    expect(v2ToV3(none)).toMatchObject({ tiers: {} });
    for (const field of ["tiers", "tier", "hints"]) {
      expect(() => decodeProfile(file(2, { ...data, [field]: true })), field).toThrow(
        `${field}: version 2 has no such field`,
      );
    }
    for (const field of ["lostOn", "losses"]) {
      expect(() => up({ [field]: null }), field).toThrow(`${field}: version 2 has no such field`);
    }
    // What isn't version 2's shape passes on as it is, for the reader to reject.
    expect(v2ToV3([2])).toEqual([2]);
    expect(v2ToV3({ counted: null })).toEqual({ counted: null });
  });

  it("goes on with a run version 2 counted as lost, should its last leg be won after all", () => {
    const { data } = JSON.parse(fixture(1));
    const v1 = decodeProfile(fixture(1));
    // Run 4 lost its fifth leg to the ferry captain.
    const four = data.counted.runs[1];
    expect(four).toMatchObject({ run: 4, legs: 5, over: "lost" });
    const won = runWith(Array(5).fill(legWon()), { number: 4 }, four.seed);
    const next = track(v1, won, null, GAME_CONTENT).profile;
    expect(next.totals).toMatchObject({
      runsLost: 0,
      legsLost: 0,
      legsWon: v1.totals.legsWon + 1,
    });
    expect(next.opponents["ferry-captain"]).toEqual({ won: 1, lost: 0 });
    expect(next.tiers).toEqual({ thursday: { won: 3, lost: 0 } });
    // The same loss again adds nothing.
    const legs = [...Array(4).fill(legWon()), legLost({ opponent: "ferry-captain" })];
    const again = track(v1, runWith(legs, { number: 4 }, four.seed), null, GAME_CONTENT).profile;
    expect(again.totals).toMatchObject({ legsLost: 1, runsLost: 1, legsWon: v1.totals.legsWon });
  });

  it("has a step from every version before its own to the next", () => {
    const from = Object.keys(PROFILE_MIGRATIONS).map(Number);
    expect(from).toEqual(Array.from({ length: PROFILE_VERSION - 1 }, (_, i) => i + 1));
  });

  it("is brought up to date one version at a time, when there are more", () => {
    // Two versions that never were, each filling in a field the one before lacked.
    const { totals, bests, ...early } = JSON.parse(fixture(5)).data;
    const migrations: Record<number, Migration> = {
      1: (data) => ({ ...(data as object), bests }),
      2: (data) => {
        expect(data).toHaveProperty("bests", bests);
        return { ...(data as object), totals };
      },
    };
    const three = { version: 3, migrations };
    expect(decodeProfile(file(1, early), three)).toEqual(decodeProfile(fixture(5)));
    expect(decodeProfile(file(2, { ...early, bests }), three)).toEqual(decodeProfile(fixture(5)));
    // Without a step it says so, and doesn't guess.
    expect(() => decodeProfile(file(0, early))).toThrow(/no way to read a version 0 save/);
  });

  it("tells a newer game's file from a damaged one", () => {
    const newer = file(PROFILE_VERSION + 1, { bank: 500 });
    expect(() => decodeProfile(newer)).toThrow(NewerSaveError);
    // A damaged version number isn't a newer game.
    const damaged = fixture(1).replace('"version":1', '"version":7');
    expect(() => decodeProfile(damaged)).toThrow(/checksum/);
    expect(() => decodeProfile(damaged)).not.toThrow(NewerSaveError);
  });

  it("refuses what isn't a whole profile, with a reason", () => {
    const text = fixture(1);
    const cases: [string, string, RegExp][] = [
      ["nothing", "", /valid JSON/],
      ["half a file", text.slice(0, text.length / 2), /valid JSON/],
      ["another number of darts", text.replace('"darts":475', '"darts":999'), /checksum/],
      ["a run's save", file(1, {}, "oche-run"), /format/],
      ["another shape", file(1, { counted: null }), /save\.data/],
    ];
    for (const [what, broken, message] of cases) {
      expect(() => decodeProfile(broken), what).toThrow(SaveError);
      expect(() => decodeProfile(broken), what).toThrow(message);
    }
  });
});
