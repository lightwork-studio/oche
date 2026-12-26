import { findCheckout } from "../../ai/checkout";
import { createBoardGeometry } from "../../board/geometry";
import type { Leg } from "../../match/match";
import { DataError, readNullable, readNumber, readObject } from "../../plain";
import { needsDouble } from "./double-in";

/**
 * What one player threw in one leg: everything the statistics are made of, small enough to keep for
 * every leg of a career.
 *
 * Averages are counted as a broadcast does: every dart of the leg counts, those that missed the starting
 * double included.
 */
export interface LegTally {
  readonly darts: number;
  /** Points taken off the start score. */
  readonly points: number;
  /** The first nine darts of the leg, or as many as there were. */
  readonly firstDarts: number;
  readonly firstPoints: number;
  /** Darts at a double or the bull that would have won the leg, and whether one did. */
  readonly doubles: number;
  readonly doublesHit: number;
  /** Darts at the starting double, where the leg has one. */
  readonly starts: number;
  readonly s180: number;
  /** Visits of 140 to 179, and of 100 to 139. */
  readonly s140: number;
  readonly s100: number;
  /** The score they checked out from, or null when they didn't win the leg. */
  readonly checkout: number | null;
}

/** More than this no three darts finish. */
const HIGHEST_FINISH = 170;
const BOARD = createBoardGeometry();

const known = new WeakMap<Leg, Map<string, LegTally>>();

/** What `player` has thrown in `leg` so far, the visit in play included. */
export function tallyOf(
  leg: Leg,
  player: number,
  rules: { readonly startScore: number; readonly doubleIn: boolean },
): LegTally {
  let byPlayer = known.get(leg);
  if (byPlayer === undefined) {
    byPlayer = new Map();
    known.set(leg, byPlayer);
  }
  const key = `${player}:${rules.startScore}:${rules.doubleIn}`;
  let tally = byPlayer.get(key);
  if (tally === undefined) {
    tally = count(leg, player, rules);
    byPlayer.set(key, tally);
  }
  return tally;
}

function count(
  leg: Leg,
  player: number,
  { startScore, doubleIn }: { readonly startScore: number; readonly doubleIn: boolean },
): LegTally {
  const t: Mutable<LegTally> = { ...NO_TALLY };
  const own = leg.visits.filter((v) => v.player === player);
  const open = leg.current?.player === player ? [leg.current] : [];
  for (const { darts, dartsAllowed } of [...own, ...open]) {
    const bust = darts.some((d) => d.outcome === "bust");
    darts.forEach((dart, i) => {
      // A bust takes back the darts before it too.
      const points = bust ? 0 : dart.scoreBefore - dart.scoreAfter;
      const waiting = doubleIn && needsDouble(dart.scoreBefore, startScore);
      if (t.darts < 9) {
        t.firstDarts++;
        t.firstPoints += points;
      }
      if (waiting) t.starts++;
      // With darts left the way out may lead over another bed, but the dart that won went for it.
      const goesOut =
        !waiting && findCheckout(dart.scoreBefore, dartsAllowed - i, BOARD)?.darts.length === 1;
      if (goesOut || dart.outcome === "checkout") t.doubles++;
      t.darts++;
    });
  }
  for (const { scored, checkout, scoreBefore } of own) {
    if (scored >= 180) t.s180++;
    else if (scored >= 140) t.s140++;
    else if (scored >= 100) t.s100++;
    if (checkout) {
      t.checkout = scoreBefore;
      t.doublesHit = 1;
    }
  }
  t.points = startScore - (leg.scores[player] ?? startScore);
  return t;
}

type Mutable<T> = { -readonly [K in keyof T]: T[K] };

/** A leg in which a player threw nothing. */
export const NO_TALLY: Readonly<Mutable<LegTally>> = Object.freeze({
  darts: 0,
  points: 0,
  firstDarts: 0,
  firstPoints: 0,
  doubles: 0,
  doublesHit: 0,
  starts: 0,
  s180: 0,
  s140: 0,
  s100: 0,
  checkout: null,
});

/** A player's numbers over any number of legs. */
export interface MatchStats {
  readonly legs: number;
  readonly darts: number;
  /** Points a visit of three darts, 0 before the first dart. */
  readonly average: number;
  /** The same over the first nine darts of every leg. */
  readonly firstNine: number;
  readonly doubles: number;
  readonly doublesHit: number;
  /** `doublesHit` of `doubles`, or null without a dart at one. */
  readonly finishing: number | null;
  readonly s180: number;
  readonly s140: number;
  readonly s100: number;
  /** The highest finish, and the fewest darts a won leg took, or null without a won leg. */
  readonly highestFinish: number | null;
  readonly bestLeg: number | null;
}

/** The statistics of `tallies`, a match's or a season's. */
export function statsOf(tallies: readonly LegTally[]): MatchStats {
  const sum = (of: (t: LegTally) => number): number => tallies.reduce((n, t) => n + of(t), 0);
  const perVisit = (points: number, darts: number): number =>
    darts === 0 ? 0 : (points / darts) * 3;
  const won = tallies.filter((t) => t.checkout !== null);
  const doubles = sum((t) => t.doubles);
  const doublesHit = sum((t) => t.doublesHit);
  const darts = sum((t) => t.darts);
  return {
    legs: tallies.length,
    darts,
    average: perVisit(
      sum((t) => t.points),
      darts,
    ),
    firstNine: perVisit(
      sum((t) => t.firstPoints),
      sum((t) => t.firstDarts),
    ),
    doubles,
    doublesHit,
    finishing: doubles === 0 ? null : doublesHit / doubles,
    s180: sum((t) => t.s180),
    s140: sum((t) => t.s140),
    s100: sum((t) => t.s100),
    highestFinish: won.length === 0 ? null : Math.max(...won.map((t) => t.checkout ?? 0)),
    bestLeg: won.length === 0 ? null : Math.min(...won.map((t) => t.darts)),
  };
}

const COUNTS = [
  "darts",
  "points",
  "firstDarts",
  "firstPoints",
  "doubles",
  "doublesHit",
  "starts",
  "s180",
  "s140",
  "s100",
] as const satisfies readonly (keyof LegTally)[];

/** Reads a tally from a save: one that a leg can have. */
export function readTally(value: unknown, path: string): LegTally {
  const o = readObject(value, path, [...COUNTS, "checkout"]);
  const t: Mutable<LegTally> = { ...NO_TALLY };
  for (const k of COUNTS) {
    t[k] = readNumber(o[k], `${path}.${k}`, { min: 0, max: 1_000_000, integer: true });
  }
  t.checkout = readNullable(o.checkout, `${path}.checkout`, (v, p) =>
    readNumber(v, p, { min: 2, max: HIGHEST_FINISH, integer: true }),
  );
  const big = t.s180 + t.s140 + t.s100;
  // A big visit takes three darts, but the one that wins can do with two: 100 is T20, D20.
  const spared = (t.checkout ?? 0) >= 100 ? 1 : 0;
  const possible =
    t.points <= BEST_DART * t.darts &&
    t.firstDarts === Math.min(9, t.darts) &&
    t.firstPoints <= Math.min(t.points, BEST_DART * t.firstDarts) &&
    t.doubles + t.starts <= t.darts + 1 &&
    t.doublesHit === (t.checkout === null ? 0 : 1) &&
    t.doublesHit <= t.doubles &&
    3 * big <= t.darts + spared &&
    180 * t.s180 + 140 * t.s140 + 100 * t.s100 <= t.points &&
    (t.checkout ?? 0) <= t.points;
  if (!possible) throw new DataError(`${path} isn't what anybody can throw in a leg`);
  return t;
}

/** The treble 20. */
const BEST_DART = 60;
