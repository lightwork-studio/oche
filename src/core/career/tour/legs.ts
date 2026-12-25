import type { Rng } from "../../rng";
import type { Person } from "../world/types";
import { HOLD, HOLD_DOUBLE_IN, LEG_GAP, LEG_SPREAD, LEVELS } from "./leg-table";
import type { MatchLength, MatchResult } from "./types";

/**
 * How a match is counted (legs, sets, two clear legs), and how the world rolls one leg by leg.
 */

export type Side = 0 | 1;
export type Pair = readonly [number, number];

/** A match between two legs. Plain data, so a match can be left and picked up again. */
export interface MatchScore {
  readonly sets: Pair;
  /** Legs of the set being played, or of the match where it has no sets. */
  readonly legs: Pair;
  /** Legs of the whole match. */
  readonly total: Pair;
  /** Who throws first in the next leg. They take turns, by leg and also by set. */
  readonly starter: Side;
  /** Who threw first in the first leg of this set. */
  readonly setStarter: Side;
  readonly winner: Side | null;
}

export function newMatch(starter: Side): MatchScore {
  const none: Pair = [0, 0];
  return {
    sets: none,
    legs: none,
    total: none,
    starter,
    setStarter: starter,
    winner: null,
  };
}

const other = (side: Side): Side => (side === 0 ? 1 : 0);
const plus = (pair: Pair, side: Side): Pair =>
  side === 0 ? [pair[0] + 1, pair[1]] : [pair[0], pair[1] + 1];

/** Whether `clear` applies to the legs being played now. */
function needsClear(length: MatchLength, sets: Pair): boolean {
  if (length.clear === undefined) return false;
  return length.sets === undefined || (sets[0] === length.sets - 1 && sets[1] === sets[0]);
}

function takesLegs(length: MatchLength, clear: boolean, own: number, theirs: number): boolean {
  if (own < length.legs) return false;
  return !clear || own - theirs >= 2 || own > length.legs - 1 + (length.clear ?? 0);
}

/** The score after `side` has won the next leg. */
export function winLeg(score: MatchScore, length: MatchLength, side: Side): MatchScore {
  if (score.winner !== null) throw new Error("the match is over");
  const legs = plus(score.legs, side);
  const total = plus(score.total, side);
  const next = { ...score, legs, total, starter: other(score.starter) };
  const clear = needsClear(length, score.sets);
  if (!takesLegs(length, clear, legs[side], legs[other(side)])) return next;
  if (length.sets === undefined) return { ...next, winner: side };
  const sets = plus(score.sets, side);
  if (sets[side] === length.sets) return { ...next, sets, winner: side };
  const setStarter = other(score.setStarter);
  return { ...next, sets, legs: [0, 0], setStarter, starter: setStarter };
}

/** Whether the next leg wins the match for whoever wins it. */
export function isDecidingLeg(score: MatchScore, length: MatchLength): boolean {
  if (length.sets !== undefined) {
    if (score.sets[0] !== length.sets - 1 || score.sets[1] !== score.sets[0]) return false;
  }
  const [a, b] = score.legs;
  return (
    a === b &&
    a >= length.legs - 1 &&
    (length.clear === undefined || a >= length.legs - 1 + length.clear)
  );
}

/** The most legs a match can take. */
export function mostLegs(length: MatchLength): number {
  const extra = 2 * (length.clear ?? 0);
  return (2 * (length.sets ?? 1) - 1) * (2 * length.legs - 1) + extra;
}

export function resultOf(score: MatchScore, length: MatchLength, averages: Pair): MatchResult {
  if (score.winner === null) throw new Error("the match isn't over");
  return {
    score: length.sets === undefined ? score.total : score.sets,
    legs: score.total,
    averages,
  };
}

/** Whether a result can be the end of a match of this length. */
export function isPossibleResult(result: MatchResult, length: MatchLength): boolean {
  const { score, legs } = result;
  if (![...score, ...legs].every((n) => Number.isSafeInteger(n) && n >= 0)) return false;
  const winner: Side = score[0] > score[1] ? 0 : 1;
  const won = score[winner];
  const lost = score[other(winner)];
  if (won === lost) return false;
  if (legs[0] + legs[1] > mostLegs(length)) return false;
  if (length.sets !== undefined) {
    return (
      won === length.sets &&
      legs[winner] >= won * length.legs &&
      legs[other(winner)] >= lost * length.legs
    );
  }
  if (legs[0] !== score[0] || legs[1] !== score[1]) return false;
  if (length.clear === undefined) return won === length.legs;
  if (won === length.legs) return won - lost >= 2;
  const cap = length.legs + length.clear;
  return won > length.legs && won <= cap && (won - lost === 2 || (won === cap && won - lost === 1));
}

const FIRST = LEVELS[0] as number;
const STEP = (LEVELS[1] as number) - FIRST;
const LAST = LEVELS.length - 1;

/** Where an average sits in the measured levels: the level below it, and how far to the next. */
function place(average: number): readonly [number, number] {
  const at = Math.min(Math.max((average - FIRST) / STEP, 0), LAST);
  const below = Math.min(Math.floor(at), LAST - 1);
  return [below, at - below];
}

/** How often average `a`, throwing first, wins a leg against average `b`. */
export function holdChance(a: number, b: number, doubleIn = false): number {
  const table = doubleIn ? HOLD_DOUBLE_IN : HOLD;
  const [i, x] = place(a);
  const [j, y] = place(b);
  const low = table[i] as readonly number[];
  const high = table[i + 1] as readonly number[];
  const mix = (row: readonly number[]) => (row[j] as number) * (1 - y) + (row[j + 1] as number) * y;
  return mix(low) * (1 - x) + mix(high) * x;
}

function byLevel(table: readonly number[], average: number): number {
  const [i, x] = place(average);
  return (table[i] as number) * (1 - x) + (table[i + 1] as number) * x;
}

/** What decides how somebody plays a match. */
export type Strength = Pick<Person, "average" | "nerve" | "form" | "style">;

/** Points of average that a point of form is worth. */
export const FORM_WEIGHT = 0.3;
const STAGE_NERVE = 0.03;
const DECIDER_NERVE = 0.05;
const STAGE_STYLE = 0.8;
/** How far a day can be from somebody's average, as a standard deviation. */
const DAY_SPREAD = { steady: 1.2, streaky: 3.2, other: 2.1 };

/** The average somebody plays on this day. */
function dayAverage(p: Strength, stage: boolean, rng: Rng): number {
  const spread =
    p.style === "steady" || p.style === "streaky" ? DAY_SPREAD[p.style] : DAY_SPREAD.other;
  let average = p.average + FORM_WEIGHT * p.form + rng.gaussian(0, spread);
  if (stage) average += STAGE_NERVE * (p.nerve - 50);
  if (p.style === "stage") average += stage ? STAGE_STYLE : -STAGE_STYLE;
  if (p.style === "floor") average += stage ? -STAGE_STYLE : STAGE_STYLE;
  return average;
}

/**
 * Rolls a match, or the rest of one from `from`, leg by leg from the measured table. `starter`
 * throws first. A match somebody joins later is rolled up to there with `until`, which is asked
 * before every leg.
 */
export function rollLegs(
  players: readonly [Strength, Strength],
  length: MatchLength,
  stage: boolean,
  rng: Rng,
  from: MatchScore,
  until: (score: MatchScore) => boolean = () => false,
): { readonly score: MatchScore; readonly days: Pair } {
  const [p, q] = players;
  const a = dayAverage(p, stage, rng);
  const b = dayAverage(q, stage, rng);
  const chances = (x: number, y: number): Pair => [
    holdChance(x, y, length.doubleIn),
    1 - holdChance(y, x, length.doubleIn),
  ];
  const usual = chances(a, b);
  let score = from;
  while (score.winner === null && !until(score)) {
    const chance = isDecidingLeg(score, length)
      ? chances(a + DECIDER_NERVE * (p.nerve - 50), b + DECIDER_NERVE * (q.nerve - 50))
      : usual;
    score = winLeg(score, length, rng.next() < chance[score.starter] ? 0 : 1);
  }
  return { score, days: [a, b] };
}

/** The averages a broadcast would show after legs like these. */
function shownAverages(days: Pair, total: Pair, rng: Rng): Pair {
  const legs = Math.max(1, total[0] + total[1]);
  const shown = (side: Side): number => {
    const day = days[side];
    const luck = byLevel(LEG_GAP, day) * (total[side] / legs - 0.5);
    const noise = rng.gaussian(0, byLevel(LEG_SPREAD, day) / Math.sqrt(legs));
    return Math.round(100 * Math.max(5, day + luck + noise)) / 100;
  };
  return [shown(0), shown(1)];
}

/** A whole match. Who throws first is rolled too, unless `starter` says it. */
export function rollMatch(
  players: readonly [Strength, Strength],
  length: MatchLength,
  stage: boolean,
  rng: Rng,
  starter: Side = rng.next() < 0.5 ? 0 : 1,
): MatchResult {
  const { score, days } = rollLegs(players, length, stage, rng, newMatch(starter));
  return resultOf(score, length, shownAverages(days, score.total, rng));
}
