import type { EventKind, MatchLength } from "./types";

/**
 * How long matches are, by event and round, as the world plays them. The shorter sizes for the
 * player's own matches are made from these (`match/format.ts`).
 */

const legs = (n: number, clear?: number): MatchLength =>
  clear === undefined ? { legs: n } : { legs: n, clear };
/** Sets of best of five legs, or of best of three with `each` 2. */
const sets = (n: number, each = 3): MatchLength => ({ legs: each, sets: n });
/** The last set of a World Championship match, from round two on, has to be won by two legs. */
const clearSets = (n: number): MatchLength => ({ legs: 3, sets: n, clear: 3 });
const doubleIn = (n: number): MatchLength => ({ legs: 3, sets: n, doubleIn: true });

/**
 * By kind, the lengths of its rounds. A list that is too short goes on with its last one, but for
 * the kinds in `TO_THE_FINAL`.
 */
const LENGTHS: Readonly<Record<EventKind, readonly MatchLength[]>> = {
  pub: [legs(3)],
  open: [legs(4)],
  challenge: [legs(5)],
  next: [legs(5)],
  "school-first": [legs(5)],
  "school-final": [legs(6)],
  qualifier: [legs(6)],
  floor: [legs(6), legs(7), legs(8)],
  continental: [legs(6), legs(7), legs(8)],
  "winter-masters": [sets(3, 2), sets(4, 2), sets(5, 2), sets(5, 2), sets(6, 2)],
  "open-draw": [6, 6, 6, 10, 10, 10, 10, 11, 11].map((n) => legs(n)),
  seaside: [legs(10, 3), legs(11, 3), legs(16, 3), legs(17, 3), legs(18, 3)],
  "double-in": [doubleIn(2), doubleIn(3), doubleIn(3), doubleIn(5), doubleIn(6)],
  "continental-finals": [legs(6), legs(10), legs(10), legs(11), legs(11)],
  groups: [legs(5), legs(5), legs(5), legs(10), legs(16), legs(16), legs(16)],
  "floor-finals": [legs(6), legs(6), legs(10), legs(10), legs(11), legs(11)],
  world: [
    sets(3),
    clearSets(3),
    clearSets(4),
    clearSets(4),
    clearSets(5),
    clearSets(6),
    clearSets(7),
  ],
  thursday: [legs(6)],
  "thursday-final": [legs(10), legs(11)],
};

/** Kinds whose list ends at the final. The rounds before it are as long as its first one. */
const TO_THE_FINAL: ReadonlySet<EventKind> = new Set(["floor", "continental"]);

/** How long the matches of round `round` (from 0) of `rounds` are. */
export function matchLength(kind: EventKind, round: number, rounds: number): MatchLength {
  const lengths = LENGTHS[kind];
  const at = TO_THE_FINAL.has(kind)
    ? Math.max(0, lengths.length - rounds + round)
    : Math.min(round, lengths.length - 1);
  return lengths[at] as MatchLength;
}
