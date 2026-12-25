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

/**
 * Whether an upgrade won the leg with `visit`, whatever was left, as a Shanghai does
 * (`content/visit-factories.ts`). What the visit took off then says nothing about its darts.
 */
export function wonOutright(visit: Visit): boolean {
  return visit.darts.at(-1)?.outright === true;
}

/** The highest score three darts finish on a board without upgrades. */
const MOST_PLAIN = 170;

/**
 * The score `visit` checked out from, for what a checkout pays and the best one on record. A leg won
 * outright can be won from 501, which nobody checks out from, so it counts as the highest checkout there is
 * at most.
 */
export function checkoutScore(visit: Visit): number {
  return wonOutright(visit) ? Math.min(MOST_PLAIN, visit.scoreBefore) : visit.scoreBefore;
}
