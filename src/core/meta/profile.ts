import type { ContentRegistry } from "../content/registry";
import { ID_PATTERN } from "../content/schema";
import { FIRST_STYLE } from "../content/styles";
import {
  DataError,
  readChoice,
  readList,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../plain";
import { MAX_RUN_NUMBER, MAX_SEED_LENGTH, type RunState } from "../run/run";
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
 * how it ended. `counted` says how far it has come with each of the last runs, by number, and
 * `countRun` counts the rest, so:
 * - counting the same run again changes nothing;
 * - a profile that is behind its run catches up when the run is loaded;
 * - a run that is behind the profile (the player went back to an older save, and plays a leg again)
 *   doesn't count that leg twice. A leg that was lost and is won the second time counts as won, and
 *   the run goes on counting. The other way round, what was won stays won;
 * - a run that comes back after later ones were counted, such as one whose file was held as they
 *   started, goes on counting where it was;
 * - a run from before the last `COUNTED_RUNS`, or from before a reset, isn't counted at all
 *   (`stillCounts`), and the title says so where the player would continue it.
 *
 * **Two runs with one number.** A run started while the saved one couldn't be read may have got the
 * number that one had. Their seeds tell them apart (`numberTaken`): the first one counted keeps the
 * number, nothing of the other is mistaken for it, and it gets a number of its own (`ownNumber`).
 *
 * **A leg that is never finished** counts for its darts once another run replaces the run
 * (`countLeft`). Should the run come back all the same, only what the leg adds to that counts.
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
 * (`totals.runs`), and each run's own number, which goes on after a reset (`nextRunNumber`,
 * `Earned.run`). Unlocks and achievements are data (`unlocks.ts`,
 * `achievements.ts`), and an ID in the profile that the game doesn't know is kept, so adding or
 * removing one needs no new version. A new stat needs one.
 *
 * The profile is plain, JSON-safe data, and everything here is pure.
 */
export interface Profile {
  /** Which runs were counted, and how much of each. */
  readonly counted: {
    /** No run up to this number counts any more: it was counted, or a reset came after it. */
    readonly floor: number;
    /** The last runs counted after it, by number, `COUNTED_RUNS` at most. */
    readonly runs: readonly CountedRun[];
  };
  readonly totals: Totals;
  readonly bests: Bests;
  /** The legs won on each bed (`bedOf`): `D16`, `BULL`, and under some rules `T20` or `S5`. */
  readonly finishes: Readonly<Record<string, number>>;
  /** The legs won and lost against each opponent, by ID. */
  readonly opponents: Readonly<Record<string, Tally>>;
  /** The runs won and lost with each starting style, by ID. */
  readonly styles: Readonly<Record<string, Tally>>;
  /** The style of the last run started, by ID, which the next one is offered with (`lastStyle`). */
  readonly style: string;
  /** What the player unlocked, in order (`unlocks.ts`). What is open from the start isn't in it. */
  readonly unlocks: readonly Earned[];
  /** What the player achieved, in order (`achievements.ts`). */
  readonly achievements: readonly Earned[];
}

/** How much of a run was counted. */
export interface CountedRun {
  /** Its number (`RunState.number`). */
  readonly run: number;
  /** Its seed, which tells it from another run that got the same number. */
  readonly seed: string;
  /** How many of its finished legs. */
  readonly legs: number;
  /** The end that was counted, or null while there was none. */
  readonly over: "won" | "lost" | null;
  /**
   * What was counted of a leg the run may play on or again: of the leg after `legs` when the run was
   * left in the middle of it, or of the last one when it was counted as lost. Null for none.
   */
  readonly left: DartTotals | null;
  /**
   * Who the last leg was lost to, by ID, while that loss may still be taken back: the leg may be won
   * against another opponent when it is played again. Null otherwise.
   */
  readonly lostTo: string | null;
}

/** The totals that add up dart by dart, whether the leg is finished or not. */
export type DartTotals = Pick<Totals, (typeof DART_TOTALS)[number]>;

/** Legs, or runs, won and lost. */
export interface Tally {
  readonly won: number;
  readonly lost: number;
}

/** Something the player earned, and in which run. */
export interface Earned {
  readonly id: string;
  /** The number of the run it was earned in, or `EARNED_BEFORE`. */
  readonly run: number;
}

/** `Earned.run` of what was earned before the game had it to earn. Runs are numbered from 1. */
export const EARNED_BEFORE = 0;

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

const DART_TOTALS = [
  "darts",
  "scored",
  "tons",
  "maximums",
  "trebles",
  "doubles",
  "bulls",
  "misses",
  "busts",
  "gold",
  "basePay",
] as const satisfies readonly (keyof Totals)[];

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
  counted: Object.freeze({ floor: 0, runs: Object.freeze([]) }),
  totals: NO_TOTALS,
  bests: NO_BESTS,
  finishes: Object.freeze({}),
  opponents: Object.freeze({}),
  styles: Object.freeze({}),
  style: FIRST_STYLE,
  unlocks: Object.freeze([]),
  achievements: Object.freeze([]),
});

/**
 * How many of the last runs a profile knows how much it counted of. Part of the format, as
 * `MAX_ENTRIES` is: any other number needs a new version (`docs/plan.md`, "Changing them").
 */
export const COUNTED_RUNS = 8;

/** The number of the last run the profile has seen, or 0 before the first. */
function lastRunNumber({ counted }: Profile): number {
  return counted.runs.at(-1)?.run ?? counted.floor;
}

/** The number of the player's next run: after `after`, and after every run the profile has seen. */
export function nextRunNumber(profile: Profile, after = 0): number {
  return Math.min(Math.max(after, lastRunNumber(profile)) + 1, MAX_RUN_NUMBER);
}

/** What the profile counted of `run`, or null for a run it hasn't seen or has let go of. */
export function countedOf(
  profile: Profile,
  run: Pick<RunState, "number" | "seed">,
): CountedRun | null {
  return profile.counted.runs.find((r) => r.run === run.number && r.seed === run.seed) ?? null;
}

/** Whether another run was counted under `run`'s number. */
export function numberTaken(profile: Profile, run: Pick<RunState, "number" | "seed">): boolean {
  return profile.counted.runs.some((r) => r.run === run.number && r.seed !== run.seed);
}

/**
 * The number `run` counts under: its own, or a new one when another run has that. If the game stopped
 * after counting it under a new number and before the run was saved with it, a later run with the same
 * seed is the one it was counted as.
 */
export function ownNumber(profile: Profile, run: Pick<RunState, "number" | "seed">): number {
  if (!numberTaken(profile, run)) return run.number;
  const later = profile.counted.runs.find((r) => r.seed === run.seed && r.run > run.number);
  return later?.run ?? nextRunNumber(profile, run.number);
}

/**
 * Whether anything `run` does from now on is counted: not when it is from before a reset, or from
 * before the last `COUNTED_RUNS`.
 */
export function stillCounts(profile: Profile, run: Pick<RunState, "number">): boolean {
  return run.number > profile.counted.floor;
}

/**
 * `profile` with every stat, unlock and achievement gone. `run` is the number of the run the player
 * is in, 0 for none. That run goes on, but nothing of it counts any more, nor of any before it, so
 * nothing the reset took away comes back from them.
 */
export function resetProfile(profile: Profile, run = 0): Profile {
  const floor = Math.min(Math.max(run, lastRunNumber(profile)), MAX_RUN_NUMBER);
  return { ...NEW_PROFILE, counted: { floor, runs: [] } };
}

/** The shortest leg `Bests.leg` counts, in points: a Short Leg is no feat. */
export const FULL_LEG = 501;

/**
 * `profile` with what it hasn't counted of `run` yet (see above). The run's upgrades are read from
 * `content`. A run whose number another one has isn't counted: it needs its own first (`ownNumber`).
 */
export function countRun(profile: Profile, run: RunState, content: ContentRegistry): Profile {
  if (!stillCounts(profile, run) || numberTaken(profile, run)) return profile;
  let next = profile;
  let counted = countedOf(profile, run);
  if (counted === null) {
    const { number, seed } = run;
    counted = { run: number, seed, legs: 0, over: null, left: null, lostTo: null };
    // A run from before the last one may be counted late, and wasn't the last one played.
    const style = number > lastRunNumber(profile) ? run.style : next.style;
    next = { ...addTo(next, { runs: 1 }), style };
  }
  const again = run.results[counted.legs - 1];
  if (counted.over === "lost" && again?.won === true) {
    // The player went back to before the leg that ended the run, and won it this time. The leg itself
    // may have been won before that, and then it is counted already.
    next = addRun(next, run.style, { lost: -1 });
    const lost = counted.left !== null;
    if (lost) next = takeBackLoss(next, counted.lostTo);
    counted = { ...counted, legs: counted.legs - (lost ? 1 : 0), over: null, lostTo: null };
  }
  const legs = counted.legs;
  for (const record of run.results.slice(counted.legs)) {
    next = countLeg(next, record, counted.left);
    counted = {
      ...counted,
      legs: counted.legs + 1,
      left: record.won ? null : most(dartsOf(record), counted.left),
      lostTo: record.won ? null : (record.tally?.opponent ?? null),
    };
  }
  if (run.status !== "playing" && counted.over === null) {
    // A loss of a leg that was won before leaves that as it was.
    const lostAgain = run.status === "lost" && counted.legs === legs;
    counted = { ...counted, over: run.status, left: lostAgain ? null : counted.left };
    next = addRun(next, run.style, run.status === "won" ? { won: 1 } : { lost: 1 });
  }
  const { bests } = next;
  return {
    ...next,
    counted: withCounted(next.counted, counted),
    bests: {
      ...bests,
      run: best(bests.run, run.results.filter((r) => r.won).length),
      score: best(bests.score, run.score),
      purse: best(bests.purse, run.gold),
      level: best(bests.level, ...run.upgrades.map((id) => ownedLevel(run, id))),
      set: best(bests.set, ...setProgress(run.upgrades, content).map((s) => s.owned)),
    },
  };
}

/**
 * `profile`, which has counted `run`, with the visits of the leg the run was left in counted as well.
 * Counting them again, or the whole leg should the run come back, adds only what is new.
 */
export function countLeft(profile: Profile, run: RunState, record: LegRecord): Profile {
  const counted = countedOf(profile, run);
  if (!playsOn(counted, run)) return profile;
  const next = countDarts(profile, record, counted.left);
  const left = most(dartsOf(record), counted.left);
  return { ...next, counted: withCounted(next.counted, { ...counted, left }) };
}

/**
 * `profile`, which has counted `run`, as it would be with the visits of its leg in play counted as
 * well, for what is earned in the middle of a leg. It is only to look at: the leg is counted once it
 * is over. A leg the profile has counted, since the player went back to an older save, adds nothing.
 */
export function withLegInPlay(profile: Profile, run: RunState, record: LegRecord): Profile {
  const counted = countedOf(profile, run);
  return playsOn(counted, run) ? countDarts(profile, record, counted.left) : profile;
}

/** Whether the leg `run` is in is the one after those counted. */
function playsOn(counted: CountedRun | null, run: RunState): counted is CountedRun {
  return counted !== null && counted.over === null && counted.legs === run.results.length;
}

/** `counted` with `run` in its place, and the runs before the last `COUNTED_RUNS` let go of. */
function withCounted(counted: Profile["counted"], run: CountedRun): Profile["counted"] {
  const all = [...counted.runs.filter((r) => r.run !== run.run), run].sort((a, b) => a.run - b.run);
  const gone = all.slice(0, -COUNTED_RUNS);
  return { floor: gone.at(-1)?.run ?? counted.floor, runs: all.slice(-COUNTED_RUNS) };
}

/** `profile` without a leg that was lost to `id`, or to nobody known, and is won now. */
function takeBackLoss(profile: Profile, id: string | null): Profile {
  const { opponents } = profile;
  const against = id === null ? undefined : own(opponents, id);
  return {
    ...addTo(profile, { legsLost: -1 }),
    opponents:
      id === null || against === undefined
        ? opponents
        : { ...opponents, [id]: { ...against, lost: Math.max(0, against.lost - 1) } },
  };
}

/** Counts a finished leg, of which `left` was counted before. */
function countLeg(profile: Profile, record: LegRecord, left: DartTotals | null): Profile {
  const { won, tally } = record;
  const next = addTo(countDarts(profile, record, left), {
    legsWon: won ? 1 : 0,
    legsLost: won ? 0 : 1,
    riskyWins: won && tally?.risk === "riskier" ? 1 : 0,
  });
  const { finishes, opponents, bests } = next;
  const against = tally === null ? null : (own(opponents, tally.opponent) ?? { won: 0, lost: 0 });
  const finish = tally?.finish ?? null;
  const darts = Math.max(1, whole(record.darts));
  return {
    ...next,
    bests: {
      ...bests,
      checkout: best(bests.checkout, record.checkout ?? 0),
      leg: won && record.scored >= FULL_LEG ? Math.min(bests.leg ?? darts, darts) : bests.leg,
    },
    finishes:
      finish === null ? finishes : withEntry(finishes, finish, sum(own(finishes, finish) ?? 0, 1)),
    opponents:
      tally === null || against === null
        ? opponents
        : withEntry(opponents, tally.opponent, {
            won: sum(against.won, won ? 1 : 0),
            lost: sum(against.lost, won ? 0 : 1),
          }),
  };
}

/** Counts the part of a leg that adds up visit by visit, beyond what `left` says was counted. */
function countDarts(profile: Profile, record: LegRecord, left: DartTotals | null): Profile {
  const darts = dartsOf(record);
  const { bests } = profile;
  return {
    ...addTo(profile, left === null ? darts : dartTotals((f) => Math.max(0, darts[f] - left[f]))),
    bests: { ...bests, visit: best(bests.visit, record.tally?.bestVisit ?? 0) },
  };
}

/** A leg's darts, as they add up. */
function dartsOf({ darts, scored, tally }: LegRecord): DartTotals {
  // A leg from before the tally (`v9ToV10`) says this much of its visits, and no more.
  return dartTotals((f) =>
    whole(f === "darts" ? darts : f === "scored" ? scored : (tally?.[f] ?? 0)),
  );
}

/** The higher of each. */
function most(a: DartTotals, b: DartTotals | null): DartTotals {
  return b === null ? a : dartTotals((f) => Math.max(a[f], b[f]));
}

function dartTotals(of: (field: keyof DartTotals) => number): DartTotals {
  return Object.fromEntries(DART_TOTALS.map((f) => [f, of(f)])) as Record<keyof DartTotals, number>;
}

/** The most of anything a profile counts, far past what a lifetime of darts makes. */
const MAX_COUNT = Number.MAX_SAFE_INTEGER;
/** The most entries of a list or a table in a profile. Part of the format, as `COUNTED_RUNS` is. */
export const MAX_ENTRIES = 1000;

/**
 * A number from a run as a profile counts it: whole, from 0 to `MAX_COUNT`. A run's reader lets
 * through more than a game makes, and a profile that can't be read back can't be saved.
 */
function whole(value: number): number {
  return Number.isNaN(value) ? 0 : Math.min(MAX_COUNT, Math.max(0, Math.round(value)));
}

function sum(a: number, b: number): number {
  return Math.min(MAX_COUNT, Math.max(0, a + b));
}

function best(...values: readonly number[]): number {
  return Math.max(...values.map(whole));
}

function addTo(profile: Profile, more: Partial<Totals>): Profile {
  const totals = { ...profile.totals };
  for (const [field, n] of Object.entries(more) as [keyof Totals, number][]) {
    (totals as Record<keyof Totals, number>)[field] = sum(totals[field], n);
  }
  return { ...profile, totals };
}

/** `profile` with a run with `style` more, or fewer, won or lost. */
function addRun(profile: Profile, style: string, more: Partial<Tally>): Profile {
  const { won = 0, lost = 0 } = more;
  const before = own(profile.styles, style) ?? { won: 0, lost: 0 };
  return {
    ...addTo(profile, { runsWon: won, runsLost: lost }),
    styles: withEntry(profile.styles, style, {
      won: sum(before.won, won),
      lost: sum(before.lost, lost),
    }),
  };
}

/** `table` with `entry` under `key`, unless it is full and has none yet. */
function withEntry<T>(
  table: Readonly<Record<string, T>>,
  key: string,
  entry: T,
): Readonly<Record<string, T>> {
  if (!Object.hasOwn(table, key) && Object.keys(table).length >= MAX_ENTRIES) return table;
  return { ...table, [key]: entry };
}

function own<T>(record: Readonly<Record<string, T>>, key: string): T | undefined {
  return Object.hasOwn(record, key) ? record[key] : undefined;
}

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
    "styles",
    "style",
    "unlocks",
    "achievements",
  ]);
  const { leg, ...bests } = NO_BESTS;
  const best = readObject(p.bests, `${path}.bests`, Object.keys(NO_BESTS));
  return {
    counted: readCounted(p.counted, `${path}.counted`),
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
    opponents: readTable(p.opponents, `${path}.opponents`, ID_PATTERN, readTally),
    styles: readTable(p.styles, `${path}.styles`, ID_PATTERN, readTally),
    style: readString(p.style, `${path}.style`, { pattern: ID_PATTERN }),
    unlocks: readEarned(p.unlocks, `${path}.unlocks`),
    achievements: readEarned(p.achievements, `${path}.achievements`),
  };
}

function readTally(value: unknown, path: string): Tally {
  const r = readObject(value, path, ["won", "lost"]);
  return { won: readCount(r.won, `${path}.won`), lost: readCount(r.lost, `${path}.lost`) };
}

function readCounted(value: unknown, path: string): Profile["counted"] {
  const c = readObject(value, path, ["floor", "runs"]);
  const floor = readNumber(c.floor, `${path}.floor`, {
    min: 0,
    max: MAX_RUN_NUMBER,
    integer: true,
  });
  const runs = readList(
    c.runs,
    `${path}.runs`,
    (v, at): CountedRun => {
      const r = readObject(v, at, ["run", "seed", "legs", "over", "left", "lostTo"]);
      return {
        run: readNumber(r.run, `${at}.run`, { min: 1, max: MAX_RUN_NUMBER, integer: true }),
        seed: readString(r.seed, `${at}.seed`, { maxLength: MAX_SEED_LENGTH }),
        legs: readCount(r.legs, `${at}.legs`),
        over: readNullable(r.over, `${at}.over`, (v2, p) =>
          readChoice(v2, p, ["won", "lost"] as const),
        ),
        left: readNullable(r.left, `${at}.left`, (v2, p) =>
          readCounts(
            v2,
            p,
            dartTotals(() => 0),
          ),
        ),
        lostTo: readNullable(r.lostTo, `${at}.lostTo`, (v2, p) =>
          readString(v2, p, { pattern: ID_PATTERN }),
        ),
      };
    },
    COUNTED_RUNS,
  );
  runs.forEach((r, i) => {
    const before = runs[i - 1]?.run ?? floor;
    if (r.run <= before) throw new DataError(`${path}.runs[${i}].run comes after ${before}`);
  });
  return { floor, runs };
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
