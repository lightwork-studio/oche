import type { ContentRegistry } from "../content/registry";
import { ID_PATTERN } from "../content/schema";
import {
  DataError,
  readBoolean,
  readList,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../plain";
import { MAX_RUN_NUMBER, type RunState } from "../run/run";
import { setProgress } from "../run/sets";
import { ownedLevel } from "../run/shop";
import { BED_PATTERN, type LegRecord } from "../run/tally";

/**
 * The profile: what outlives the player's runs. It holds their lifetime stats, what they have
 * unlocked and what they have achieved. A run is saved in a file of its own (`run/save.ts`), and so
 * is the profile (`profile-save.ts`).
 *
 * **Counting a run once.** The two files are written one after the other, so either can be behind:
 * the game may stop between them, or one of them may fall back to its backup. So the profile never
 * counts what it sees happen, but what the run holds: its finished legs (`RunState.results`), and
 * how it ended. `counted` says how far it has come: the last run it counted, by its number, and how
 * many of its legs. `countRun` counts the rest, so:
 * - counting the same run again changes nothing;
 * - a profile that is behind its run catches up when the run is loaded;
 * - a run that is behind the profile (the player went back to an older save, and plays a leg again)
 *   doesn't count that leg twice;
 * - a run from before the last one, such as a backup, isn't counted at all: it was.
 *
 * **Totals and bests.** `totals` add up, leg by leg. `bests` only ever get better, so they may be
 * taken from a run at any time.
 *
 * **What counts as a visit.** Tons, 180s and the best visit are the board's own values, before
 * upgrades change what a dart is worth: a strong build doesn't hand them out.
 *
 * **Growing it.** What the game sells for good later (a bank, permanent ranks, a wage for them) is one
 * more field here and a new profile version with a migration. What it can start from is here already:
 * all gold ever earned (`totals.gold`), what of it a run without upgrades would have earned
 * (`totals.basePay`, which a wage goes by, so that gold upgrades don't pay twice), the number of runs
 * (`totals.runs`), and each run's own number,
 * which goes on after a reset (`counted.run`, `Earned.run`). Unlocks and achievements are data (`unlocks.ts`,
 * `achievements.ts`), and an ID in the profile that the game doesn't know is kept, so adding or
 * removing one needs no new version. A new stat needs one.
 *
 * The profile is plain, JSON-safe data, and everything here is pure.
 */
export interface Profile {
  /** The last run that was counted, and how much of it. */
  readonly counted: {
    /** Its number (`RunState.number`), or 0 before the first. */
    readonly run: number;
    /** How many of its finished legs. */
    readonly legs: number;
    /** Whether its end was counted. */
    readonly over: boolean;
  };
  readonly totals: Totals;
  readonly bests: Bests;
  /** The legs won on each bed (`bedOf`): `D16`, `BULL`, and under some rules `T20` or `S5`. */
  readonly finishes: Readonly<Record<string, number>>;
  /** The legs won and lost against each opponent, by ID. */
  readonly opponents: Readonly<Record<string, Tally>>;
  /** What the player unlocked, in order (`unlocks.ts`). What is open from the start isn't in it. */
  readonly unlocks: readonly Earned[];
  /** What the player achieved, in order (`achievements.ts`). */
  readonly achievements: readonly Earned[];
}

/** Legs won and lost. */
export interface Tally {
  readonly won: number;
  readonly lost: number;
}

/** Something the player earned, and in which run. */
export interface Earned {
  readonly id: string;
  /** The number of the run it was earned in. */
  readonly run: number;
}

/** What adds up over every leg and run. */
export interface Totals {
  /** Runs started. */
  readonly runs: number;
  readonly runsWon: number;
  readonly runsLost: number;
  readonly legsWon: number;
  readonly legsLost: number;
  /** Legs won against the riskier card. */
  readonly riskyWins: number;
  readonly darts: number;
  /** Points taken off the start scores. */
  readonly scored: number;
  /** Visits of 100 or more at the board's plain values (`LegTally`), those of 180 included. */
  readonly tons: number;
  /** Visits of 180, at the plain values too. */
  readonly maximums: number;
  readonly trebles: number;
  readonly doubles: number;
  /** Darts in the bull or the outer bull. */
  readonly bulls: number;
  readonly misses: number;
  /** Visits that bust. */
  readonly busts: number;
  /** All the gold ever earned, leg by leg, whatever was spent. */
  readonly gold: number;
  /**
   * The base pay of the same legs: what they would have paid without upgrades and set bonuses
   * (`run/base-pay.ts`).
   */
  readonly basePay: number;
}

/** What only gets better. */
export interface Bests {
  /** The highest-scoring visit at the board's plain values, so at most 180. */
  readonly visit: number;
  /** The highest checkout. */
  readonly checkout: number;
  /** The fewest darts a leg of 501 or more was won in, or null before the first. */
  readonly leg: number | null;
  /** The most legs won in one run. */
  readonly run: number;
  /** The highest run score. */
  readonly score: number;
  /** The most gold held at once. */
  readonly purse: number;
  /** The highest level of an upgrade. */
  readonly level: number;
  /** The most upgrades of one set trait held at once. */
  readonly set: number;
}

const NO_TOTALS: Totals = Object.freeze({
  runs: 0,
  runsWon: 0,
  runsLost: 0,
  legsWon: 0,
  legsLost: 0,
  riskyWins: 0,
  darts: 0,
  scored: 0,
  tons: 0,
  maximums: 0,
  trebles: 0,
  doubles: 0,
  bulls: 0,
  misses: 0,
  busts: 0,
  gold: 0,
  basePay: 0,
});

const NO_BESTS: Bests = Object.freeze({
  visit: 0,
  checkout: 0,
  leg: null,
  run: 0,
  score: 0,
  purse: 0,
  level: 0,
  set: 0,
});

/** The profile of a player who hasn't played yet. */
export const NEW_PROFILE: Profile = Object.freeze({
  counted: Object.freeze({ run: 0, legs: 0, over: false }),
  totals: NO_TOTALS,
  bests: NO_BESTS,
  finishes: Object.freeze({}),
  opponents: Object.freeze({}),
  unlocks: Object.freeze([]),
  achievements: Object.freeze([]),
});

/**
 * `profile` with every stat, unlock and achievement gone. The number of a run that never was is
 * marked as counted, after the last one that was: the run the player is in goes on, but nothing of it
 * counts any more, so nothing the reset took away comes back from it.
 */
export function resetProfile(profile: Profile): Profile {
  const run = Math.min(profile.counted.run + 1, MAX_RUN_NUMBER);
  return { ...NEW_PROFILE, counted: { run, legs: 0, over: true } };
}

/** The shortest leg `Bests.leg` counts, in points: a Short Leg is no feat. */
export const FULL_LEG = 501;

/**
 * `profile` with what it hasn't counted of `run` yet (see above). The run's upgrades are read from
 * `content`.
 */
export function countRun(profile: Profile, run: RunState, content: ContentRegistry): Profile {
  if (run.number < profile.counted.run) return profile;
  let next = profile;
  if (run.number > profile.counted.run) {
    next = {
      ...profile,
      counted: { run: run.number, legs: 0, over: false },
      totals: { ...profile.totals, runs: profile.totals.runs + 1 },
    };
  }
  for (const record of run.results.slice(next.counted.legs)) next = countLeg(next, record);
  const over = run.status !== "playing";
  const { totals, counted, bests } = next;
  return {
    ...next,
    counted: {
      ...counted,
      legs: Math.max(counted.legs, run.results.length),
      over: counted.over || over,
    },
    totals:
      over && !counted.over
        ? {
            ...totals,
            runsWon: totals.runsWon + (run.status === "won" ? 1 : 0),
            runsLost: totals.runsLost + (run.status === "lost" ? 1 : 0),
          }
        : totals,
    bests: {
      ...bests,
      run: Math.max(bests.run, run.results.filter((r) => r.won).length),
      score: Math.max(bests.score, run.score),
      purse: Math.max(bests.purse, run.gold),
      level: Math.max(bests.level, ...run.upgrades.map((id) => ownedLevel(run, id))),
      set: Math.max(bests.set, ...setProgress(run.upgrades, content).map((s) => s.owned)),
    },
  };
}

/**
 * `profile` as it would be with the visits of the leg in play counted as well, for what is earned in
 * the middle of a leg. It is only to look at: the leg is counted once it is over.
 */
export function withLegInPlay(profile: Profile, record: LegRecord): Profile {
  return countDarts(profile, record);
}

function countLeg(profile: Profile, record: LegRecord): Profile {
  const next = countDarts(profile, record);
  const { won, tally } = record;
  const { totals, finishes, opponents, bests } = next;
  const against = tally === null ? null : (own(opponents, tally.opponent) ?? { won: 0, lost: 0 });
  const finish = tally?.finish ?? null;
  return {
    ...next,
    totals: {
      ...totals,
      legsWon: totals.legsWon + (won ? 1 : 0),
      legsLost: totals.legsLost + (won ? 0 : 1),
      riskyWins: totals.riskyWins + (won && tally?.risk === "riskier" ? 1 : 0),
    },
    bests: {
      ...bests,
      checkout: Math.max(bests.checkout, record.checkout ?? 0),
      leg:
        won && record.scored >= FULL_LEG
          ? Math.min(bests.leg ?? record.darts, record.darts)
          : bests.leg,
    },
    finishes:
      finish === null ? finishes : { ...finishes, [finish]: (own(finishes, finish) ?? 0) + 1 },
    opponents:
      tally === null || against === null
        ? opponents
        : {
            ...opponents,
            [tally.opponent]: {
              won: against.won + (won ? 1 : 0),
              lost: against.lost + (won ? 0 : 1),
            },
          },
  };
}

/** The part of a leg that adds up visit by visit. */
function countDarts(profile: Profile, record: LegRecord): Profile {
  const { totals, bests } = profile;
  const { tally } = record;
  // A leg from before the tally (`v9ToV10`) says this much of its visits, and no more.
  const visits = tally ?? { bestVisit: 0, tons: 0, maximums: 0 };
  return {
    ...profile,
    totals: {
      ...totals,
      darts: totals.darts + record.darts,
      scored: totals.scored + Math.max(0, Math.round(record.scored)),
      tons: totals.tons + visits.tons,
      maximums: totals.maximums + visits.maximums,
      trebles: totals.trebles + (tally?.trebles ?? 0),
      doubles: totals.doubles + (tally?.doubles ?? 0),
      bulls: totals.bulls + (tally?.bulls ?? 0),
      misses: totals.misses + (tally?.misses ?? 0),
      busts: totals.busts + (tally?.busts ?? 0),
      gold: totals.gold + (tally?.gold ?? 0),
      basePay: totals.basePay + (tally?.basePay ?? 0),
    },
    bests: { ...bests, visit: Math.max(bests.visit, visits.bestVisit) },
  };
}

function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

/** The most of anything a profile counts, far past what a lifetime of darts makes. */
const MAX_COUNT = Number.MAX_SAFE_INTEGER;
/** The most entries of a list or a table in a profile. */
const MAX_ENTRIES = 1000;

/**
 * Reads a `Profile` from data of unknown shape, such as a parsed save. Checks the shape and the
 * ranges. IDs only have to look like IDs: one the game doesn't know is kept, since it may come from
 * content that is gone, or from a game with more. Throws a `DataError` naming the problem.
 */
export function readProfile(value: unknown, path: string): Profile {
  const p = readObject(value, path, [
    "counted",
    "totals",
    "bests",
    "finishes",
    "opponents",
    "unlocks",
    "achievements",
  ]);
  const counted = readObject(p.counted, `${path}.counted`, ["run", "legs", "over"]);
  const { leg, ...bests } = NO_BESTS;
  const best = readObject(p.bests, `${path}.bests`, Object.keys(NO_BESTS));
  return {
    counted: {
      run: readNumber(counted.run, `${path}.counted.run`, {
        min: 0,
        max: MAX_RUN_NUMBER,
        integer: true,
      }),
      legs: readCount(counted.legs, `${path}.counted.legs`),
      over: readBoolean(counted.over, `${path}.counted.over`),
    },
    totals: readCounts(p.totals, `${path}.totals`, NO_TOTALS),
    // The defaults come first so the fields keep their order: a profile reads back as it was written.
    bests: {
      ...NO_BESTS,
      ...readCounts(without(best, "leg"), `${path}.bests`, bests),
      leg: readNullable(best.leg, `${path}.bests.leg`, (v, at) =>
        readNumber(v, at, { min: 1, max: MAX_COUNT, integer: true }),
      ),
    },
    finishes: readTable(p.finishes, `${path}.finishes`, BED_PATTERN, readCount),
    opponents: readTable(p.opponents, `${path}.opponents`, ID_PATTERN, (v, at) => {
      const r = readObject(v, at, ["won", "lost"]);
      return { won: readCount(r.won, `${at}.won`), lost: readCount(r.lost, `${at}.lost`) };
    }),
    unlocks: readEarned(p.unlocks, `${path}.unlocks`),
    achievements: readEarned(p.achievements, `${path}.achievements`),
  };
}

function readCount(value: unknown, path: string): number {
  return readNumber(value, path, { min: 0, max: MAX_COUNT, integer: true });
}

/** A whole number from 0 for each field of `shape`, and no other field. */
function readCounts<T extends object>(value: unknown, path: string, shape: T): T {
  const fields = Object.keys(shape);
  const record = readObject(value, path, fields);
  return Object.fromEntries(fields.map((f) => [f, readCount(record[f], `${path}.${f}`)])) as T;
}

function without(record: Record<string, unknown>, field: string): Record<string, unknown> {
  return Object.fromEntries(Object.entries(record).filter(([key]) => key !== field));
}

function readTable<T>(
  value: unknown,
  path: string,
  keys: RegExp,
  read: (value: unknown, path: string) => T,
): Readonly<Record<string, T>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DataError(`${path} must be an object`);
  }
  const names = Object.keys(value);
  if (names.length > MAX_ENTRIES)
    throw new DataError(`${path} has more than ${MAX_ENTRIES} entries`);
  const record = readObject(value, path, names);
  return Object.fromEntries(
    names.map((name) => [
      readString(name, `${path}: a name`, { pattern: keys }),
      read(record[name], `${path}.${name}`),
    ]),
  );
}

function readEarned(value: unknown, path: string): Earned[] {
  const list = readList(
    value,
    path,
    (v, at) => {
      const e = readObject(v, at, ["id", "run"]);
      return {
        id: readString(e.id, `${at}.id`, { pattern: ID_PATTERN }),
        run: readCount(e.run, `${at}.run`),
      };
    },
    MAX_ENTRIES,
  );
  const twice = list.find((e, i) => list.findIndex((other) => other.id === e.id) !== i);
  if (twice !== undefined) throw new DataError(`${path} has ${twice.id} twice`);
  return list;
}
