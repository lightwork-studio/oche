import { ATTRIBUTES, type Attribute, MAX_ATTRIBUTE } from "../player/attributes";
import { HAND_TABLE, handOf, inShape } from "../player/hand";
import type { DrillKind } from "../types";
import { DRILL_LENGTH, HOLD } from "./count";
import type { DrillSetup } from "./drill";

export interface Goal {
  /** As good as the training brings by itself. Anything up to here counts the same. */
  readonly par: number;
  /** As good as it gets: from here on the drill brings the most it can. */
  readonly full: number;
}

/** The player a goal is for: their attributes, and the shape they throw the drill in. */
export type Thrower = Pick<DrillSetup, "attributes" | "shape">;

/**
 * What the score of a drill hangs on, in shares that add up to 1. It isn't what the drill trains: every
 * drill needs a hand that keeps still, whatever else it is good for. Fitted to what test players of skill 1,
 * 3 and 5 scored with some 85 uneven hands. The mean of the attributes in these shares says the score of any
 * hand about as well as chance allows.
 */
export const DRILL_ASKS: Readonly<Record<DrillKind, Readonly<Partial<Record<Attribute, number>>>>> =
  Object.freeze({
    clock: { steadiness: 0.6, rhythm: 0.1, breath: 0.3 },
    "hundred-at-twenty": { steadiness: 0.45, rhythm: 0.1, grouping: 0.1, breath: 0.35 },
    "doubles-ladder": {
      steadiness: 0.3,
      rhythm: 0.1,
      grouping: 0.15,
      breath: 0.3,
      finishing: 0.15,
    },
    "one-two-one": { steadiness: 0.4, rhythm: 0.1, grouping: 0.1, breath: 0.3, finishing: 0.1 },
    pressure: {
      steadiness: 0.35,
      rhythm: 0.1,
      grouping: 0.1,
      breath: 0.2,
      finishing: 0.15,
      nerve: 0.1,
    },
    "long-breath": { steadiness: 0.8, breath: 0.2 },
    "practice-match": {
      steadiness: 0.35,
      rhythm: 0.1,
      grouping: 0.15,
      breath: 0.35,
      finishing: 0.05,
    },
  });

/** The levels the goals are measured at: hands with all six attributes at this. */
export const GOAL_LEVELS = [20, 40, 60, 80, 95] as const;

/** For each of the levels: as good as by itself, and as good as it gets. */
type Goals = readonly (readonly [par: number, full: number])[];

/**
 * Measured with `pnpm sim:drills`: a test player of skill 1 scores about par, one of skill 3 comes about half
 * way, and one of skill 5 close to full. Measure again whenever the hand changes, and then change only these
 * numbers. Long Breath's are percent of the most this player's breath allows (`mostHeld`).
 */
export const DRILL_GOALS: Readonly<Record<DrillKind, Goals>> = Object.freeze({
  clock: [
    [53, 27],
    [47, 21.5],
    [38, 20],
    [30, 20],
    [26, 20],
  ],
  "hundred-at-twenty": [
    [170, 520],
    [250, 770],
    [380, 1040],
    [520, 1200],
    [600, 1220],
  ],
  "doubles-ladder": [
    [7, 37],
    [13, 70],
    [28, 125],
    [53, 170],
    [78, 178],
  ],
  "one-two-one": [
    [121, 122.5],
    [121, 123.5],
    [121.3, 124.7],
    [122, 125],
    [122.5, 125],
  ],
  pressure: [
    [1.5, 13],
    [3, 23],
    [6.5, 42],
    [15, 63],
    [26, 75],
  ],
  "long-breath": [
    [20, 32],
    [44, 62],
    [66, 86],
    [78, 97],
    [78, 97],
  ],
  "practice-match": [
    [31, 46],
    [36, 61],
    [42, 85],
    [51, 102],
    [58, 106],
  ],
});

/** What a drill asks of this player: more, the better they are at what it needs. */
export function goalFor(kind: DrillKind, thrower: Thrower): Goal {
  const level = levelAt(kind, thrower);
  const goals = DRILL_GOALS[kind];
  const above = GOAL_LEVELS.findIndex((l) => l >= level);
  const to = above < 0 ? GOAL_LEVELS.length - 1 : above;
  const from = Math.max(0, to - 1);
  const [low, high] = [GOAL_LEVELS[from] ?? 0, GOAL_LEVELS[to] ?? 0];
  const share = high === low ? 1 : Math.min(1, Math.max(0, (level - low) / (high - low)));
  const unit = kind === "long-breath" ? mostHeld(thrower) / 100 : 1;
  const at = (i: 0 | 1): number => {
    const [a, b] = [goals[from]?.[i] ?? 0, goals[to]?.[i] ?? 0];
    return Math.round((a + (b - a) * share) * unit * 10) / 10;
  };
  return { par: at(0), full: at(1) };
}

/** How well a score went for this player, from 0 to 1 (`DrillResult.quality`). */
export function qualityOf(kind: DrillKind, score: number, thrower: Thrower): number {
  const { par, full } = goalFor(kind, thrower);
  return Math.min(1, Math.max(0, (score - par) / (full - par)));
}

/** The most Long Breath can bring this player: every breath to its end in the bull. */
export function mostHeld({ attributes, shape }: Thrower): number {
  const { budgetMs } = handOf(attributes, shape).throw.breathe;
  return (DRILL_LENGTH.breaths * budgetMs * HOLD.bull) / HOLD.perPoint;
}

/** How good this player is today at what a drill needs, from 0 to 99. */
export function levelAt(kind: DrillKind, { attributes, shape }: Thrower): number {
  const now = { ...inShape(attributes, shape), steadiness: steadyAs(attributes, shape) };
  return ATTRIBUTES.reduce((sum, a) => sum + (DRILL_ASKS[kind][a] ?? 0) * now[a], 0);
}

/** The steadiness of a fresh hand that sways as far as this one does, on the difficulty and tired as it is. */
function steadyAs(attributes: Thrower["attributes"], shape: Thrower["shape"]): number {
  const { from, to, bend } = HAND_TABLE.swayMm;
  const { amplitudeMm } = handOf(attributes, shape).throw.sway;
  const left = Math.min(1, Math.max(0, (amplitudeMm - to) / (from - to)));
  return MAX_ATTRIBUTE * (1 - left ** (1 / bend));
}
