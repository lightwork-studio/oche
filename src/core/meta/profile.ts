import type { ContentRegistry } from "../content/registry";
import { ID_PATTERN } from "../content/schema";
import { FIRST_STYLE } from "../content/styles";
import { FIRST_TIER } from "../content/tiers";
import {
  DataError,
  readBoolean,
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
import { finalScore, MAX_ATTEMPTS, sparesLeft } from "../run/terms";
import { countDaily, type DailyDay, dailyDay, readDays } from "./daily";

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
 * - a leg lost with a spare leg left and played again counts once for every time it was lost, and as won
 *   when it is. It is the same leg in all of them (`LegRecord.leg`), so going back to an older save
 *   before one of those takes that loss back too (`countLeg`);
 * - a run that comes back after later ones were counted, such as one whose file was held as they
 *   started, goes on counting where it was;
 * - a run from before the last `COUNTED_RUNS`, or from before a reset, isn't counted at all
 *   (`stillCounts`), and the title says so where the player would continue it.
 *
 * **Two runs with one number.** A run started while the saved one couldn't be read may have got the
 * number that one had. Their seeds tell them apart (`numberTaken`): the first one counted keeps the
 * number, nothing of the other is mistaken for it, and it gets a number of its own (`ownNumber`).
 *
 * **Daily runs** (`run/daily.ts`) are runs like any other here: they count for the stats, the unlocks and
 * the achievements, and are numbered with the others. But the last `COUNTED_RUNS` are kept apart for them
 * (`Profile.daily`). The game keeps one saved run of either kind, so however many daily runs are played,
 * the other run still counts when the player goes back to it, and the other way round. A daily run that
 * doesn't count any more can still improve its day's best, unless a reset came after it.
 *
 * **A leg that is never finished** counts for its darts once another run replaces the run
 * (`countLeft`). Should the run come back all the same, only what the leg adds to that counts. Its gold
 * counts too, but not while a spare leg is left: lost then, the leg would pay nothing.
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
  /** Which runs were counted, and how much of each. The daily runs have a list of their own (`daily`). */
  readonly counted: Counted;
  readonly totals: Totals;
  readonly bests: Bests;
  /** The legs won on each bed (`bedOf`): `D16`, `BULL`, and under some rules `T20` or `S5`. */
  readonly finishes: Readonly<Record<string, number>>;
  /** The legs won and lost against each opponent, by ID. */
  readonly opponents: Readonly<Record<string, Tally>>;
  /** The runs won and lost with each starting style, by ID. */
  readonly styles: Readonly<Record<string, Tally>>;
  /** The runs won and lost on each difficulty tier, by ID. */
  readonly tiers: Readonly<Record<string, Tally>>;
  /** The style of the last run started, by ID, which the next one is offered with (`lastStyle`). */
  readonly style: string;
  /** The tier of the last run started, by ID, and whether it had hints: the next one's too (`lastTier`). */
  readonly tier: string;
  readonly hints: boolean;
  /** What the player unlocked, in order (`unlocks.ts`). What is open from the start isn't in it. */
  readonly unlocks: readonly Earned[];
  /** What the player achieved, in order (`achievements.ts`). */
  readonly achievements: readonly Earned[];
  /** The daily runs: which were counted, and the last days played with the best score of each. */
  readonly daily: {
    /**
     * The number of the last run before the last reset, or 0. Nothing a daily run up to it reaches is kept,
     * its score included. One that is only under the floor can still improve its day's best. It can be
     * higher than that: a profile from version 3 starts with its floor, and joined ones keep the higher.
     */
    readonly since: number;
    readonly counted: Counted;
    /** In the order they were played (`daily.ts`). */
    readonly days: readonly DailyDay[];
  };
}

/** Runs counted, and how much of each. */
export interface Counted {
  /** No run up to this number counts any more: it was counted, or a reset came after it. */
  readonly floor: number;
  /** The last runs counted after it, by number, `COUNTED_RUNS` at most. */
  readonly runs: readonly CountedRun[];
}

/** How much of a run was counted. */
export interface CountedRun {
  /** Its number (`RunState.number`). */
  readonly run: number;
  /** Its seed, which tells it from another run that got the same number. */
  readonly seed: string;
  /** How many legs of the ladder were counted as won. */
  readonly legs: number;
  /** The end that was counted, or null while there was none. */
  readonly over: "won" | "lost" | null;
  /**
   * The ladder index of the leg a counted loss ended the run on, or null for none. The loss is taken back
   * if that leg is won after all.
   */
  readonly lostOn: number | null;
  /**
   * The darts counted of the leg after `legs`, which the run may play on or again: of all the times it was
   * lost, and of the visits before the player left the run in the middle of it. Null for none.
   */
  readonly left: DartTotals | null;
  /**
   * The losses counted of that leg, as who it was lost to each time, by ID, or null for nobody known. They
   * may be taken back: the leg may be won against another opponent when it is played again.
   */
  readonly losses: readonly (string | null)[];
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

const NONE_COUNTED: Counted = Object.freeze({ floor: 0, runs: Object.freeze([]) });

/** The profile of a player who hasn't played yet. */
export const NEW_PROFILE: Profile = Object.freeze({
  counted: NONE_COUNTED,
  totals: NO_TOTALS,
  bests: NO_BESTS,
  finishes: Object.freeze({}),
  opponents: Object.freeze({}),
  styles: Object.freeze({}),
  tiers: Object.freeze({}),
  style: FIRST_STYLE,
  tier: FIRST_TIER,
  hints: true,
  unlocks: Object.freeze([]),
  achievements: Object.freeze([]),
  daily: Object.freeze({ since: 0, counted: NONE_COUNTED, days: Object.freeze([]) }),
});

/**
 * How many of the last runs a profile knows how much it counted of. Part of the format, as
 * `MAX_ENTRIES` is: any other number needs a new version (`docs/plan.md`, "Changing them").
 */
export const COUNTED_RUNS = 8;

/** What of a run says which it is. */
type RunId = Pick<RunState, "number" | "seed" | "daily">;

/** The runs counted of `run`'s kind: the daily runs, or all others. */
export function countedLike(profile: Profile, run: Pick<RunId, "daily">): Counted {
  return run.daily === undefined ? profile.counted : profile.daily.counted;
}

/** The number of the last run counted, or the floor without one. */
export function lastOf({ floor, runs }: Counted): number {
  return runs.at(-1)?.run ?? floor;
}

/** The number of the last run the profile has seen, or 0 before the first. */
function lastRunNumber({ counted, daily }: Profile): number {
  return Math.max(lastOf(counted), lastOf(daily.counted));
}

/** The number of the player's next run: after `after`, and after every run the profile has seen. */
export function nextRunNumber(profile: Profile, after = 0): number {
  return Math.min(Math.max(after, lastRunNumber(profile)) + 1, MAX_RUN_NUMBER);
}

/** What the profile counted of `run`, or null for a run it hasn't seen or has let go of. */
export function countedOf(profile: Profile, run: RunId): CountedRun | null {
  return (
    countedLike(profile, run).runs.find((r) => r.run === run.number && r.seed === run.seed) ?? null
  );
}

/**
 * Whether another run was counted under `run`'s number. That is no matter to a run that doesn't count any
 * more (`stillCounts`): with a new number it would count again.
 */
export function numberTaken(profile: Profile, run: RunId): boolean {
  if (!stillCounts(profile, run)) return false;
  const own = countedLike(profile, run);
  // A player may type in a daily run's seed, so the seed alone doesn't tell the two kinds apart.
  return [profile.counted, profile.daily.counted].some((counted) =>
    counted.runs.some((r) => r.run === run.number && (counted !== own || r.seed !== run.seed)),
  );
}

/**
 * The number `run` counts under: its own, or a new one when another run has that. If the game stopped
 * after counting it under a new number and before the run was saved with it, a later run with the same
 * seed is the one it was counted as.
 */
export function ownNumber(profile: Profile, run: RunId): number {
  if (!numberTaken(profile, run)) return run.number;
  const later = countedLike(profile, run).runs.find(
    (r) => r.seed === run.seed && r.run > run.number,
  );
  return later?.run ?? nextRunNumber(profile, run.number);
}

/**
 * Whether anything `run` does from now on is counted: not when it is from before a reset, or from
 * before the last `COUNTED_RUNS`.
 */
export function stillCounts(profile: Profile, run: Pick<RunId, "number" | "daily">): boolean {
  return run.number > countedLike(profile, run).floor;
}

/**
 * `profile` with every stat, unlock and achievement gone. `run` is the number of the run the player
 * is in, 0 for none. That run goes on, but nothing of it counts any more, nor of any before it, so
 * nothing the reset took away comes back from them.
 */
export function resetProfile(profile: Profile, run = 0): Profile {
  const floor = Math.min(Math.max(run, lastRunNumber(profile)), MAX_RUN_NUMBER);
  const counted: Counted = { floor, runs: [] };
  return { ...NEW_PROFILE, counted, daily: { since: floor, counted, days: [] } };
}

/** The shortest leg `Bests.leg` counts, in points: a Short Leg is no feat. */
export const FULL_LEG = 501;

/**
 * `profile` with what it hasn't counted of `run` yet (see above). The run's upgrades are read from
 * `content`. A run whose number another one has isn't counted: it needs its own first (`ownNumber`).
 */
export function countRun(profile: Profile, run: RunState, content: ContentRegistry): Profile {
  if (!stillCounts(profile, run)) return withLateScore(profile, run);
  if (numberTaken(profile, run)) return profile;
  let next = profile;
  let counted = countedOf(profile, run);
  const first = counted === null;
  if (counted === null) {
    const { number, seed, style, terms } = run;
    counted = { run: number, seed, legs: 0, over: null, lostOn: null, left: null, losses: [] };
    // A run from before the last one may be counted late, and wasn't the last one played. And nobody
    // picked what a daily run is played with.
    const isLast = run.daily === undefined && number > lastOf(profile.counted);
    const played = isLast ? { style, tier: terms.tier, hints: terms.hints } : {};
    next = { ...addTo(next, { runs: 1 }), ...played };
  }
  const { lostOn } = counted;
  if (lostOn !== null && run.results.some((r) => r.leg === lostOn && r.won)) {
    // The player went back to before the loss that ended the run, and won that leg this time.
    next = addRun(next, run, { lost: -1 });
    counted = { ...counted, over: null, lostOn: null };
  }
  for (;;) {
    const at = counted.legs;
    const attempts = run.results.filter((r) => r.leg === at);
    if (attempts.length === 0) break;
    const leg = countLeg(next, counted, attempts);
    next = leg.profile;
    counted = leg.counted;
    if (counted.legs === at) break;
  }
  if (run.status !== "playing" && counted.over === null) {
    const lost = run.status === "lost";
    counted = { ...counted, over: run.status, lostOn: lost ? run.leg : null };
    next = addRun(next, run, lost ? { lost: 1 } : { won: 1 });
  }
  const { bests } = next;
  next = withCounted(next, run, counted);
  return {
    ...next,
    daily: { ...next.daily, days: countDaily(next.daily.days, run, first) },
    bests: {
      ...bests,
      run: best(bests.run, run.results.filter((r) => r.won).length),
      score: best(bests.score, finalScore(run)),
      purse: best(bests.purse, run.gold),
      level: best(bests.level, ...run.upgrades.map((id) => ownedLevel(run, id))),
      set: best(bests.set, ...setProgress(run.upgrades, content).map((s) => s.owned)),
    },
  };
}

/**
 * `profile` with the score of `run`, a daily run that doesn't count any more, if it is better than its day's
 * best. Its try was counted long ago. Nothing changes for one from before a reset.
 */
function withLateScore(profile: Profile, run: RunState): Profile {
  const { since, days } = profile.daily;
  if (run.daily === undefined || run.number <= since) return profile;
  if (dailyDay(days, run.daily.day, run.daily.content) === null) return profile;
  return { ...profile, daily: { ...profile.daily, days: countDaily(days, run, false) } };
}

/**
 * `profile`, which has counted `run`, with the visits of the leg the run was left in counted as well.
 * Counting them again, or the whole leg should the run come back, adds only what is new.
 */
export function countLeft(profile: Profile, run: RunState, record: LegRecord): Profile {
  const counted = countedOf(profile, run);
  if (!playsOn(counted, run)) return profile;
  const thrown = thrownSoFar(run, record);
  const next = countDarts(profile, thrown, [record], counted.left);
  const left = most(thrown, counted.left);
  return withCounted(next, run, { ...counted, left });
}

/**
 * `profile`, which has counted `run`, as it would be with the visits of its leg in play counted as
 * well, for what is earned in the middle of a leg. It is only to look at: the leg is counted once it
 * is over. A leg the profile has counted, since the player went back to an older save, adds nothing.
 */
export function withLegInPlay(profile: Profile, run: RunState, record: LegRecord): Profile {
  const counted = countedOf(profile, run);
  if (!playsOn(counted, run)) return profile;
  return countDarts(profile, thrownSoFar(run, record), [record], counted.left);
}

/**
 * The darts of the leg `run` is in: of `record`, and of every time it was lost before that. Its gold is
 * among them only if the leg would pay it lost as well (`finishLeg`). Nothing it counts for could be taken
 * back: totals never go down, and what is earned stays.
 */
function thrownSoFar(run: RunState, record: LegRecord): DartTotals {
  const thrown = dartsOf([...run.results.filter((r) => r.leg === run.leg), record]);
  return sparesLeft(run) > 0 ? { ...thrown, gold: 0, basePay: 0 } : thrown;
}

/** Whether the leg `run` is in is the one after those counted as won. */
function playsOn(counted: CountedRun | null, run: RunState): counted is CountedRun {
  return (
    counted !== null &&
    counted.over === null &&
    run.status === "playing" &&
    counted.legs === run.leg
  );
}

/**
 * `profile` with `now` as what was counted of `run`, and of the runs of its kind those before the last
 * `COUNTED_RUNS` let go of.
 */
function withCounted(profile: Profile, run: RunState, now: CountedRun): Profile {
  const { floor, runs } = countedLike(profile, run);
  const all = [...runs.filter((r) => r.run !== now.run), now].sort((a, b) => a.run - b.run);
  const gone = all.slice(0, -COUNTED_RUNS);
  const counted: Counted = { floor: gone.at(-1)?.run ?? floor, runs: all.slice(-COUNTED_RUNS) };
  return run.daily === undefined
    ? { ...profile, counted }
    : { ...profile, daily: { ...profile.daily, counted } };
}

/** `profile` with a leg more, or fewer, lost to `id`, or to nobody known. */
function addLoss(profile: Profile, id: string | null, more: 1 | -1): Profile {
  const next = addTo(profile, { legsLost: more });
  const against = id === null ? undefined : own(next.opponents, id);
  // Taking one back from somebody the table had no room for changes nothing.
  if (id === null || (against === undefined && more < 0)) return next;
  const { won, lost } = against ?? { won: 0, lost: 0 };
  return { ...next, opponents: withEntry(next.opponents, id, { won, lost: sum(lost, more) }) };
}

/**
 * Counts the leg after those `counted`, which `attempts` played: lost any number of times, and then
 * perhaps won. What was counted of it before stays, and only the rest is added:
 * - the darts of all attempts together, beyond the most that were counted of the leg (`left`);
 * - its losses, once there are more of them than were counted, or once the leg is won. They then take the
 *   place of those counted before. So a loss the player went back on is taken back, from whoever it was
 *   lost to.
 */
function countLeg(
  profile: Profile,
  counted: CountedRun,
  attempts: readonly LegRecord[],
): { readonly profile: Profile; readonly counted: CountedRun } {
  const thrown = dartsOf(attempts);
  let next = countDarts(profile, thrown, attempts, counted.left);
  const win = attempts.find((r) => r.won);
  const losses = attempts.filter((r) => !r.won).map((r) => r.tally?.opponent ?? null);
  const settled = win !== undefined || losses.length > counted.losses.length;
  if (settled) {
    for (const id of counted.losses) next = addLoss(next, id, -1);
    for (const id of losses) next = addLoss(next, id, 1);
  }
  if (win !== undefined) {
    next = countWin(next, win);
    return {
      profile: next,
      counted: { ...counted, legs: counted.legs + 1, left: null, losses: [] },
    };
  }
  const left = most(thrown, counted.left);
  return {
    profile: next,
    counted: { ...counted, left, losses: settled ? losses : counted.losses },
  };
}

/** Counts a leg as won, but for its darts. */
function countWin(profile: Profile, { tally, checkout, scored, darts }: LegRecord): Profile {
  const next = addTo(profile, { legsWon: 1, riskyWins: tally?.risk === "riskier" ? 1 : 0 });
  const { finishes, opponents, bests } = next;
  const against = tally === null ? undefined : own(opponents, tally.opponent);
  const finish = tally?.finish ?? null;
  const thrown = Math.max(1, whole(darts));
  return {
    ...next,
    bests: {
      ...bests,
      checkout: best(bests.checkout, checkout ?? 0),
      leg: scored >= FULL_LEG ? Math.min(bests.leg ?? thrown, thrown) : bests.leg,
    },
    finishes:
      finish === null ? finishes : withEntry(finishes, finish, sum(own(finishes, finish) ?? 0, 1)),
    opponents:
      tally === null
        ? opponents
        : withEntry(opponents, tally.opponent, {
            won: sum(against?.won ?? 0, 1),
            lost: against?.lost ?? 0,
          }),
  };
}

/** Counts what adds up visit by visit, `thrown` in `attempts`, beyond what `left` says was counted. */
function countDarts(
  profile: Profile,
  thrown: DartTotals,
  attempts: readonly LegRecord[],
  left: DartTotals | null,
): Profile {
  const { bests } = profile;
  const visit = best(bests.visit, ...attempts.map((r) => r.tally?.bestVisit ?? 0));
  return {
    ...addTo(profile, left === null ? thrown : dartTotals((f) => Math.max(0, thrown[f] - left[f]))),
    bests: { ...bests, visit },
  };
}

/** The darts of `records` together, as they add up. */
function dartsOf(records: readonly LegRecord[]): DartTotals {
  // A leg from before the tally (`v9ToV10`) says this much of its visits, and no more.
  return dartTotals((f) =>
    records.reduce(
      (total, { darts, scored, tally }) =>
        sum(total, whole(f === "darts" ? darts : f === "scored" ? scored : (tally?.[f] ?? 0))),
      0,
    ),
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

/** `profile` with a run like `run` more, or fewer, won or lost: with its style, on its tier. */
function addRun(profile: Profile, run: RunState, more: Partial<Tally>): Profile {
  const { won = 0, lost = 0 } = more;
  const added = (table: Profile["styles"], id: string): Profile["styles"] => {
    const before = own(table, id) ?? { won: 0, lost: 0 };
    return withEntry(table, id, { won: sum(before.won, won), lost: sum(before.lost, lost) });
  };
  return {
    ...addTo(profile, { runsWon: won, runsLost: lost }),
    styles: added(profile.styles, run.style),
    tiers: added(profile.tiers, run.terms.tier),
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
    "tiers",
    "style",
    "tier",
    "hints",
    "unlocks",
    "achievements",
    "daily",
  ]);
  const daily = readObject(p.daily, `${path}.daily`, ["since", "counted", "days"]);
  const dailyCounted = readCounted(daily.counted, `${path}.daily.counted`);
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
    tiers: readTable(p.tiers, `${path}.tiers`, ID_PATTERN, readTally),
    style: readString(p.style, `${path}.style`, { pattern: ID_PATTERN }),
    tier: readString(p.tier, `${path}.tier`, { pattern: ID_PATTERN }),
    hints: readBoolean(p.hints, `${path}.hints`),
    unlocks: readEarned(p.unlocks, `${path}.unlocks`),
    achievements: readEarned(p.achievements, `${path}.achievements`),
    daily: {
      since: readNumber(daily.since, `${path}.daily.since`, {
        min: 0,
        max: dailyCounted.floor,
        integer: true,
      }),
      counted: dailyCounted,
      days: readDays(daily.days, `${path}.daily.days`),
    },
  };
}

function readTally(value: unknown, path: string): Tally {
  const r = readObject(value, path, ["won", "lost"]);
  return { won: readCount(r.won, `${path}.won`), lost: readCount(r.lost, `${path}.lost`) };
}

function readCounted(value: unknown, path: string): Counted {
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
      const r = readObject(v, at, ["run", "seed", "legs", "over", "lostOn", "left", "losses"]);
      return {
        run: readNumber(r.run, `${at}.run`, { min: 1, max: MAX_RUN_NUMBER, integer: true }),
        seed: readString(r.seed, `${at}.seed`, { maxLength: MAX_SEED_LENGTH }),
        legs: readCount(r.legs, `${at}.legs`),
        over: readNullable(r.over, `${at}.over`, (v2, p) =>
          readChoice(v2, p, ["won", "lost"] as const),
        ),
        lostOn: readNullable(r.lostOn, `${at}.lostOn`, readCount),
        left: readNullable(r.left, `${at}.left`, (v2, p) =>
          readCounts(
            v2,
            p,
            dartTotals(() => 0),
          ),
        ),
        losses: readList(
          r.losses,
          `${at}.losses`,
          (v2, p) => readNullable(v2, p, (id, q) => readString(id, q, { pattern: ID_PATTERN })),
          MAX_ATTEMPTS,
        ),
      };
    },
    COUNTED_RUNS,
  );
  runs.forEach((r, i) => {
    const before = runs[i - 1]?.run ?? floor;
    if (r.run <= before) throw new DataError(`${path}.runs[${i}].run comes after ${before}`);
    if ((r.over === "lost") !== (r.lostOn !== null)) {
      throw new DataError(`${path}.runs[${i}].lostOn is the leg of a lost run, and only of one`);
    }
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
