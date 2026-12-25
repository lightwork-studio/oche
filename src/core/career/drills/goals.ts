import { type Attributes, overallOf } from "../player/attributes";
import type { DrillKind } from "../types";

export interface Goal {
  /** As good as the training brings by itself. Anything up to here counts the same. */
  readonly par: number;
  /** As good as it gets: from here on the drill brings the most it can. */
  readonly full: number;
}

/** The overall of the hands the goals are measured with: a new player's, all at 60, all at 90. */
export const GOAL_HANDS = [26.75, 60, 90] as const;

type Goals = readonly [start: Goal, middle: Goal, best: Goal];

const goals = (...all: readonly (readonly [par: number, full: number])[]): Goals =>
  all.map(([par, full]) => ({ par, full })) as unknown as Goals;

/**
 * Measured with `pnpm sim:drills`: a test player of skill 1 scores about par, one of skill 3 comes a bit over
 * half way, and one of skill 5 close to full. Measure again whenever the hand or its weights change, and then
 * change only these numbers.
 */
export const DRILL_GOALS: Readonly<Record<DrillKind, Goals>> = Object.freeze({
  clock: goals([50, 25], [36, 20], [25, 20]),
  "hundred-at-twenty": goals([200, 560], [360, 1100], [600, 1240]),
  "doubles-ladder": goals([5, 45], [22, 130], [66, 180]),
  "one-two-one": goals([121, 122], [121, 125], [122, 125]),
  pressure: goals([0, 16], [5, 50], [18, 70]),
  "long-breath": goals([70, 130], [305, 410], [460, 590]),
  "practice-match": goals([25, 45], [40, 85], [58, 110]),
});

/** What a drill asks of a player with these attributes: more, the better they are. */
export function goalFor(kind: DrillKind, attributes: Attributes): Goal {
  const overall = overallOf(attributes);
  const [low, mid, high] = GOAL_HANDS;
  const [start, middle, best] = DRILL_GOALS[kind];
  const [from, to, share] =
    overall <= mid
      ? [start, middle, (overall - low) / (mid - low)]
      : [middle, best, (overall - mid) / (high - mid)];
  const at = Math.min(1, Math.max(0, share));
  const between = (a: number, b: number): number => Math.round((a + (b - a) * at) * 10) / 10;
  return { par: between(from.par, to.par), full: between(from.full, to.full) };
}

/** How well a score went for this player, from 0 to 1 (`DrillResult.quality`). */
export function qualityOf(kind: DrillKind, score: number, attributes: Attributes): number {
  const { par, full } = goalFor(kind, attributes);
  return Math.min(1, Math.max(0, (score - par) / (full - par)));
}
