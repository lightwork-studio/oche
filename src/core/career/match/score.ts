import type { MatchLength } from "../tour/types";

/** A player of a career match: 0 is the career's own player, 1 the opponent. */
export type Side = 0 | 1;
export const PLAYER: Side = 0;
export const OPPONENT: Side = 1;

export function other(side: Side): Side {
  return side === PLAYER ? OPPONENT : PLAYER;
}

export type Pair = readonly [player: number, opponent: number];

/**
 * How a career match stands, leg by leg. A match without sets is played as a single one, so both kinds
 * read the same.
 */
export interface MatchScore {
  /** Who started the first leg. */
  readonly firstStarter: Side;
  /** The legs won in each set so far. The last one is the set in play, or the last one played. */
  readonly sets: readonly Pair[];
  /** The sets each has won. */
  readonly setsWon: Pair;
  readonly winner: Side | null;
}

export function startScore(firstStarter: Side): MatchScore {
  return { firstStarter, sets: [[0, 0]], setsWon: [0, 0], winner: null };
}

/** The legs won in the set in play. */
export function legsWon(score: MatchScore): Pair {
  return score.sets.at(-1) ?? [0, 0];
}

/** Every leg won in the match, over all its sets. */
export function allLegsWon({ sets }: MatchScore): Pair {
  return sets.reduce<Pair>((sum, [a, b]) => [sum[0] + a, sum[1] + b], [0, 0]);
}

/** Who starts the next leg. The start goes back and forth from leg to leg, and from set to set. */
export function legStarter(score: MatchScore): Side {
  const [a, b] = legsWon(score);
  return ((score.firstStarter + score.sets.length - 1 + a + b) % 2) as Side;
}

/** The score once `side` has won the leg in play. */
export function winLeg(length: MatchLength, score: MatchScore, side: Side): MatchScore {
  if (score.winner !== null) throw new RangeError("the match is over");
  const legs = plusOne(legsWon(score), side);
  const sets = [...score.sets.slice(0, -1), legs];
  if (!winsSet(length, score, legs, side)) return { ...score, sets };
  const setsWon = plusOne(score.setsWon, side);
  if (setsWon[side] >= setsToWin(length)) return { ...score, sets, setsWon, winner: side };
  return { ...score, sets: [...sets, [0, 0]], setsWon };
}

/** Whether the leg in play wins the match for `side`, if they win it. */
export function playsForMatch(length: MatchLength, score: MatchScore, side: Side): boolean {
  return score.winner === null && winLeg(length, score, side).winner === side;
}

/** Whether the leg in play wins a set for `side`, if they win it. */
export function playsForSet(length: MatchLength, score: MatchScore, side: Side): boolean {
  if (score.winner !== null || length.sets === undefined) return false;
  return winLeg(length, score, side).setsWon[side] > score.setsWon[side];
}

/** Whether the leg in play decides the match, whoever wins it. */
export function isDecidingLeg(length: MatchLength, score: MatchScore): boolean {
  return playsForMatch(length, score, PLAYER) && playsForMatch(length, score, OPPONENT);
}

/** Whether the set in play is the last there can be. Without sets, the only one always is. */
export function isDecidingSet(length: MatchLength, score: MatchScore): boolean {
  const last = setsToWin(length) - 1;
  return score.winner === null && score.setsWon[0] === last && score.setsWon[1] === last;
}

/** The match's score from who won each leg. */
export function scoreOf(
  length: MatchLength,
  firstStarter: Side,
  winners: readonly Side[],
): MatchScore {
  return winners.reduce((s, side) => winLeg(length, s, side), startScore(firstStarter));
}

/** The sets that win the match: 1 for a match without sets. */
function setsToWin({ sets = 1 }: MatchLength): number {
  return sets;
}

function winsSet(length: MatchLength, score: MatchScore, legs: Pair, side: Side): boolean {
  const won = legs[side];
  if (won < length.legs) return false;
  // Two clear legs only count where the match ends: in the last possible set.
  if (length.clear === undefined || !isDecidingSet(length, score)) return true;
  return won - legs[other(side)] >= 2 || won >= length.legs + length.clear;
}

function plusOne([a, b]: Pair, side: Side): Pair {
  return side === PLAYER ? [a + 1, b] : [a, b + 1];
}
