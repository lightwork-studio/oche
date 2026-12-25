import type { Effect } from "../../effects/effect";
import { PRIORITY } from "../../effects/effect";
import { isFinishingRing } from "../../match/rules";

/**
 * Starting on a double: until a player has hit a double or the bull in the leg, their darts score
 * nothing. The first one that does counts, and opens the leg for them.
 *
 * It needs no state. Whoever is still on the start score hasn't started: every opening double takes
 * something off, and from 501 no visit can bust them back up to it.
 */
export function needsDouble(remaining: number, startScore: number): boolean {
  return remaining === startScore;
}

/** The rule as an effect, so the match, the checkout helper and the AI all count by it. */
export function doubleInEffect(startScore: number): Effect {
  return {
    id: "career-double-in",
    priority: PRIORITY.set,
    scope: "everyone",
    initialState: null,
    slotless: true,
    scoreSteps: [startScore - 1],
    scoreHit: (s, { dart }) =>
      needsDouble(dart.remaining, startScore) && !isFinishingRing(s.hit.ring)
        ? { ...s, hit: { ...s.hit, score: 0 } }
        : s,
  };
}
