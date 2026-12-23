import { BULL_SCORE, OUTER_BULL_SCORE } from "../board/geometry";
import type { Dart, Visit } from "./match";

/**
 * What darts are worth on a board without upgrades, whatever a build makes of them: for the visits
 * the profile counts (`run/tally.ts`) and for the base pay (`run/base-pay.ts`).
 */

/** The plain value of the bed `hit` counted for. */
export function plainValue({ ring, segment }: Dart["hit"]): number {
  switch (ring) {
    case "single":
      return segment ?? 0;
    case "double":
      return 2 * (segment ?? 0);
    case "treble":
      return 3 * (segment ?? 0);
    case "outer-bull":
      return OUTER_BULL_SCORE;
    case "bull":
      return BULL_SCORE;
    case "miss":
      return 0;
  }
}

/**
 * What `visit` is worth on a board without upgrades: its first `darts` darts (a visit's own number,
 * without any that upgrades add), each at the plain value of the bed it counted for. A visit that
 * bust is worth nothing, nor is a dart whose bust was forgiven, as in the match.
 */
export function plainVisit(visit: Visit, darts: number): number {
  if (visit.bust !== null) return 0;
  return visit.darts
    .slice(0, darts)
    .reduce((sum, d) => sum + (d.forgiven === null ? plainValue(d.hit) : 0), 0);
}
