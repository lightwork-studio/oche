import type { Hit, Ring } from "../board/hit-test";

/**
 * The scoring rules of one dart in a double-out leg (301, 501, 701 and so on).
 *
 * A dart takes its `score` off the player's remaining score. The dart busts when the remaining
 * score would
 * - go below 0 (`below-zero`),
 * - land on exactly 1 (`one-left`), which no dart can finish, or
 * - reach 0 on a dart that isn't a double (`no-double`).
 *
 * A dart that reaches exactly 0 on a double or the bull (50) is a checkout and wins the leg. The
 * outer bull (25) is not a double.
 *
 * What counts as a double is the ring the dart landed in, not its score. On a board whose segment
 * values are modified (`setSegmentValue`), a double scores twice the segment's modified value,
 * which is what `hitTest` returns, and finishing on it checks out from that score. So with 20 set
 * to 7, double 20 scores 14 and checks out from 14, not from 40.
 *
 * Effects can bend these rules for one dart through `DartRules` (see `src/core/effects`): let a
 * dart in another ring finish, forgive a bust, or add darts to the visit. Without effects every
 * dart follows `scoredHit(hit)`: only a double or the bull finishes, and nothing is forgiven or
 * added.
 *
 * **Leaving 1.** The rule against it exists because 1 can't be finished. Where effects let a single
 * finish, a single 1 can, so a dart may leave 1 (`canLeaveOne`) as long as some bed of the player's
 * board scores exactly 1 for them and may finish. A player whose singles score nothing, or whose 1
 * is worth more, still busts on 1, because they could never get off it. `finishesFromOne`
 * (`src/core/ai/checkout.ts`) is that check, for play and for the solver alike. The way out can shut
 * while a player is on 1. A dart that scores nothing then leaves them where they are and doesn't bust
 * (`staysOnOne`): the pipeline, which scores the dart, lets it leave 1, and the AI aims by the same
 * rule. The solver needs none of it, because there is no route from a 1 that nothing finishes.
 *
 * The rules compare remaining scores exactly. With regulation or other whole-number values every
 * score is a whole number. A board with fractional values can leave a fractional remaining score:
 * only exactly 1 is a bust then (unless it may be left), and the leg can only be won by reaching
 * exactly 0. A negative score raises the remaining score and never busts by itself. In play, the
 * effect pipeline rounds every dart's score to a whole number before the match counts it
 * (`src/core/effects/pipeline.ts`), so a multiplier such as ×1.5 or a fractional segment value
 * never leaves a score nobody can finish.
 */
export type BustReason = "below-zero" | "one-left" | "no-double";

export type DartOutcome =
  | { readonly kind: "scored"; readonly remaining: number }
  | { readonly kind: "checkout" }
  | { readonly kind: "bust"; readonly reason: BustReason };

const RINGS: ReadonlySet<Ring> = new Set<Ring>([
  "miss",
  "single",
  "double",
  "treble",
  "outer-bull",
  "bull",
]);

/** Whether a dart in this ring may finish a leg: the double ring or the bull. */
export function isFinishingRing(ring: Ring): boolean {
  return ring === "double" || ring === "bull";
}

/** How the rules treat one dart beyond its score. Effects change these through `scoreHit`. */
export interface DartRules {
  /**
   * Whether reaching exactly 0 with this dart checks out. Without effects, only a dart in a
   * finishing ring (`isFinishingRing`) does. When it is false, reaching 0 busts (`no-double`).
   */
  readonly canFinish: boolean;
  /**
   * Whether a bust on this dart is forgiven: the dart then counts as scoring nothing, the score
   * stays where it was before the dart, and the visit goes on if it has darts left.
   */
  readonly forgiveBust: boolean;
  /**
   * Darts added to the visit after this dart, a whole number from 0. They are only added when the
   * dart leaves the visit going (it scored, or its bust was forgiven), so a dart that busts or
   * checks out adds none.
   */
  readonly extraDarts: number;
  /**
   * Whether the dart may leave exactly 1, because 1 can be finished (see "Leaving 1" above). When it
   * is false, leaving 1 busts (`one-left`). True as well for a dart that stays on 1 (`staysOnOne`).
   */
  readonly canLeaveOne: boolean;
  /**
   * Set when an effect wins the leg with this dart, whatever was left: the dart's score is then what was
   * left, and not what its bed is worth. The match records it with a dart that checks out (`Dart.outright`),
   * for what a checkout pays and what it is called.
   */
  readonly outright?: true;
}

/** A dart as the rules count it: the hit, with its score after effects, and its rules. */
export interface ScoredHit extends DartRules {
  readonly hit: Hit;
}

/** Turns a hit into the dart the rules count, with nothing changed: the plain rules. */
export type HitScorer = (hit: Hit) => ScoredHit;

/** A hit under the plain rules: it finishes in a finishing ring, and forgives and adds nothing. */
export function scoredHit(hit: Hit): ScoredHit {
  return {
    hit,
    canFinish: isFinishingRing(hit.ring),
    forgiveBust: false,
    extraDarts: 0,
    canLeaveOne: false,
  };
}

/** Whether a dart worth `score` leaves a player on 1 who is there already, so that it can't bust. */
export function staysOnOne(remaining: number, score: number): boolean {
  return remaining === 1 && score === 0;
}

/**
 * Applies one dart to a remaining score. `canFinish` says whether reaching 0 checks out, by default
 * when the dart is in a finishing ring, and `canLeaveOne` whether it may leave 1. A saved leg replays
 * through here with the rules its darts were counted by, so a rule that changes belongs in those and
 * not in here. Throws a `RangeError` for a malformed hit or score.
 */
export function scoreDart(
  remaining: number,
  hit: Hit,
  canFinish: boolean = isFinishingRing(hit.ring),
  canLeaveOne = false,
): DartOutcome {
  assertFinite(remaining, "remaining score");
  assertHit(hit);
  const after = remaining - hit.score;
  if (after < 0) return { kind: "bust", reason: "below-zero" };
  if (after === 0) {
    return canFinish ? { kind: "checkout" } : { kind: "bust", reason: "no-double" };
  }
  if (after === 1 && !canLeaveOne) return { kind: "bust", reason: "one-left" };
  return { kind: "scored", remaining: after };
}

/** Throws a `RangeError` unless the rules are well formed. */
export function assertDartRules(rules: DartRules): void {
  if (typeof rules.canFinish !== "boolean") {
    throw new RangeError(`canFinish must be true or false: ${String(rules.canFinish)}`);
  }
  if (typeof rules.forgiveBust !== "boolean") {
    throw new RangeError(`forgiveBust must be true or false: ${String(rules.forgiveBust)}`);
  }
  if (typeof rules.canLeaveOne !== "boolean") {
    throw new RangeError(`canLeaveOne must be true or false: ${String(rules.canLeaveOne)}`);
  }
  if (rules.outright !== undefined && rules.outright !== true) {
    throw new RangeError(`outright is true or left out: ${String(rules.outright)}`);
  }
  if (!Number.isSafeInteger(rules.extraDarts) || rules.extraDarts < 0) {
    throw new RangeError(`extra darts must be a whole number from 0: ${rules.extraDarts}`);
  }
}

/** Checks that a hit is well formed: a known ring and a finite score. */
export function assertHit(hit: Hit): void {
  if (!RINGS.has(hit.ring)) throw new RangeError(`unknown ring: ${String(hit.ring)}`);
  assertFinite(hit.score, "dart score");
}

function assertFinite(value: number, what: string): void {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new RangeError(`${what} must be a finite number: ${value}`);
  }
}
