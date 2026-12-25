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
 * Whether `visit` won the leg as a Shanghai rather than by what was left: a single, a double and a treble
 * of one number, from a score those darts don't add up to (the upgrade in `content/visit-factories.ts`).
 * Without that upgrade no checkout is one: 120 on the 20s takes off 120.
 */
export function isShanghai({ checkout, darts, scoreBefore }: Visit): boolean {
  const last = darts.at(-1)?.hit;
  if (!checkout || last === undefined || last.segment === null) return false;
  const rings = darts.filter((d) => d.hit.segment === last.segment).map((d) => d.hit.ring);
  return (
    (["single", "double", "treble"] as const).every((ring) => rings.includes(ring)) &&
    // What the winning dart took off is far more than its bed is worth, however a build scores it.
    last.score > 2 * plainValue(last) &&
    scoreBefore > MOST_PLAIN
  );
}

/** The highest score three darts finish on a board without upgrades. */
const MOST_PLAIN = 170;

/**
 * The score `visit` checked out from, for what a checkout pays and the best one on record. A Shanghai can
 * win from 501, which nobody checks out from, so it counts as the highest checkout there is.
 */
export function checkoutScore(visit: Visit): number {
  return isShanghai(visit) ? MOST_PLAIN : visit.scoreBefore;
}
