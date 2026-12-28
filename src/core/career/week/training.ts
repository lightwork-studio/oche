import { DRILL_LENGTH, HOLD } from "../drills/count";
import type { LegTally } from "../match/tally";
import { ATTRIBUTES, type Attribute, type Attributes, attributesOf } from "../player/attributes";
import type { Activity, Belongings, DrillKind, Gains, TrainingSpeed } from "../types";

/**
 * How a player gets better, tired and fresh again.
 *
 * A training slot is worth a number of points that shrinks the better the player already is: a point at
 * 90 takes six to seven times what it takes at the start. It goes by age, by the options, by the room and
 * the coach, by how fresh the player is, and by how well a drill went if it was played. Matches teach by
 * the same rule, in what they asked for.
 */

/** What each drill trains. The shares add up to 1, so no drill is better than another as such. */
export const DRILL_TRAINS: Readonly<Record<DrillKind, Gains>> = Object.freeze({
  clock: { steadiness: 1 },
  "hundred-at-twenty": { grouping: 0.65, rhythm: 0.35 },
  "doubles-ladder": { finishing: 1 },
  "one-two-one": { finishing: 0.5, grouping: 0.25, rhythm: 0.25 },
  pressure: { nerve: 1 },
  "long-breath": { breath: 1 },
  "practice-match": {
    steadiness: 0.17,
    rhythm: 0.16,
    grouping: 0.17,
    breath: 0.16,
    finishing: 0.17,
    nerve: 0.17,
  },
});

/** What a practice match is, against `who`. */
export function practiceText(who: string): string {
  return `One leg from ${DRILL_LENGTH.startScore} against ${who}. A bit of everything, and good for your form.`;
}

export const DRILL_TEXTS: Readonly<
  Record<DrillKind, { readonly name: string; readonly text: string }>
> = Object.freeze({
  clock: {
    name: "Round the Clock",
    text: `1 to 20 in order, any part of a number, in as few darts as you can. It ends after ${DRILL_LENGTH.clockDarts} darts, and every number still missing then counts as one more.`,
  },
  "hundred-at-twenty": {
    name: "Thirty at Twenty",
    text: "30 darts at the treble 20. Only the 20 counts.",
  },
  "doubles-ladder": {
    name: "The Doubles Ladder",
    text: "Up the even doubles from 2 to 20, three darts at each. You start with 30 points, a hit brings 10 and a miss costs one.",
  },
  "one-two-one": {
    name: "121",
    text: "Finish from 121 in nine darts, in four goes. After a finish the next go starts one higher, after a miss from the same number again.",
  },
  pressure: {
    name: "Pressure Practice",
    text: "15 doubles, one dart each. Every dart is worth more than the last, and it gets louder.",
  },
  "long-breath": {
    name: "Long Breath",
    text: `Hold ${DRILL_LENGTH.breaths} breaths on the bull, and the dart goes by itself as each runs out. A tenth of a second counts ${HOLD.bull} points in the bull and ${HOLD.outerBull} in the ring around it.`,
  },
  "practice-match": {
    name: "Practice Match",
    text: practiceText("somebody of your choice"),
  },
});

/**
 * Points for one slot at 0, before anything else counts. The two numbers here set the pace of a career.
 *
 * This is what comes of them, and of `DIFFICULTY_TABLE`, from
 * `pnpm sim:careers table 10 <difficulty> <seed>` with the seeds one to six: the first season that ended
 * with the card, in the top 64, 32 and 8 and as number 1, and the first with a big title and the World
 * Championship. Two numbers are the earliest and the latest of the six careers. Where not all six got
 * there within ten seasons, the brackets say how many did, and a dash is none. "Plain" is skill 3 as
 * well, but keeps the first plan, adds the weekend opens and the Card School when the game points to
 * them, and gives every message its first answer. The others plan well.
 *
 *     skill       card    top 64    top 32     top 8  number 1 big title     world
 *
 * Amateur:
 *
 *     2            3-5       4-5       4-5       5-6  6-10 (5)       4-8  5-10 (3)
 *     plain          4         4         4         4       4-5         4       4-5
 *     3              2         3         3         3       3-4         3         3
 *     4              2       2-3       2-3       2-3       2-3       2-3       2-3
 *     5            1-2         2         2         2       2-3         2         2
 *
 * Semi-pro:
 *
 *     2        4-7 (4)         -         -         -         -         -         -
 *     plain        4-7       4-7       5-8  6-10 (5)         -  5-10 (5)     6 (1)
 *     3            3-4       4-5       4-6       5-9   6-9 (2)       6-9  6-10 (3)
 *     4            2-3         3       3-4       3-4       4-8       3-4      4-10
 *     5              2       2-3         3         3       3-4       3-4       3-5
 *
 * Professional:
 *
 *     2          6 (1)         -         -         -         -         -         -
 *     plain        5-7       6-8  7-10 (5)         -         -         -         -
 *     3            3-6       5-8   6-8 (4)         -         -         -         -
 *     4            3-4       3-4       4-5       4-6  5-10 (4)      4-10  5-10 (3)
 *     5            2-3       3-4       3-4       4-5       5-9       4-5      5-10
 *
 * World class:
 *
 *     2              -         -         -         -         -         -         -
 *     plain    7-9 (5)         -         -         -         -         -         -
 *     3       5-10 (4)         -         -         -         -         -         -
 *     4            3-6       4-6       7-8    10 (2)         -  9-10 (2)         -
 *     5            3-4       3-5       4-6      5-10         -   4-8 (4)         -
 */
const POINTS_PER_SLOT = 2.2;
/** How fast the points shrink on the way to 100. */
const STEEPNESS = 0.9;

export const TRAINING_SPEED: Readonly<Record<TrainingSpeed, number>> = Object.freeze({
  slow: 0.6,
  normal: 1,
  fast: 1.6,
});

/** What the room and a coach for this attribute add to a slot. */
export const ROOM_FACTOR = Object.freeze({ pub: 1, home: 1.1, own: 1.25 });
export const COACH_FACTOR = Object.freeze({ 1: 1.2, 2: 1.35, 3: 1.5 });

/** Freshness, from 0 to 100. */
export const FRESHNESS = Object.freeze({
  train: -7,
  work: -5,
  rest: 20,
  /** What every week at home gives back by itself, and what a physio adds. */
  week: 15,
  physio: 8,
  match: -2.5,
  /** One trip. */
  travel: { cheap: -5, comfortable: -2 },
});

/** How fast somebody of this age learns: best up to 24, two thirds of it at 35, half from 45 on. */
export function learningAt(age: number): number {
  if (age <= 24) return 1;
  if (age <= 35) return 1 - ((age - 24) / 11) * 0.33;
  return Math.max(0.5, 0.67 - ((age - 35) / 10) * 0.17);
}

/** A tired player trains to little use: everything from 50 up, half of it with nothing left. */
export function trainingWhen(freshness: number): number {
  return 0.5 + 0.5 * Math.min(1, freshness / 50);
}

/** The most a played drill brings, against 1 for one that goes by itself. */
export const BEST_FACTOR = 1.5;

/** The factor of a played drill: never less than by itself, and up to `BEST_FACTOR` the better it went. */
export function drillFactor(quality: number): number {
  return 1 + (BEST_FACTOR - 1) * Math.min(1, Math.max(0, quality));
}

export interface Learner {
  readonly attributes: Attributes;
  readonly age: number;
  readonly freshness: number;
  readonly speed: TrainingSpeed;
  readonly belongings: Pick<Belongings, "room" | "coach">;
}

/** What `slots` worth of training spread as `shares` says brings this player. */
export function gainsFrom(learner: Learner, shares: Gains, slots: number, atHome = true): Gains {
  const { attributes, belongings } = learner;
  const pace =
    POINTS_PER_SLOT *
    slots *
    learningAt(learner.age) *
    TRAINING_SPEED[learner.speed] *
    (atHome ? ROOM_FACTOR[belongings.room] * trainingWhen(learner.freshness) : 1);
  const gains: Partial<Record<Attribute, number>> = {};
  for (const a of ATTRIBUTES) {
    const share = shares[a] ?? 0;
    if (share <= 0) continue;
    const { coach } = belongings;
    const coached = atHome && coach?.attribute === a ? COACH_FACTOR[coach.level] : 1;
    const gain = pace * share * coached * (1 - attributes[a] / 100) ** STEEPNESS;
    const reached = Math.min(99, attributes[a] + gain);
    const rounded = round(reached - attributes[a]);
    if (rounded > 0) gains[a] = rounded;
  }
  return gains;
}

/** What a match asked for, in slots of training per attribute. A long match is worth about a third. */
export function lessonOf(tallies: readonly LegTally[], decidingLegs: number, crowd: number): Gains {
  const sum = (of: (t: LegTally) => number): number => tallies.reduce((n, t) => n + of(t), 0);
  const darts =
    Math.min(
      400,
      sum((t) => t.darts),
    ) / 100;
  const doubles =
    Math.min(
      60,
      sum((t) => t.doubles + t.starts),
    ) / 10;
  return {
    steadiness: 0.025 * darts,
    rhythm: 0.015 * darts,
    grouping: 0.03 * darts,
    breath: 0.015 * darts,
    finishing: 0.04 * doubles,
    nerve: 0.08 * decidingLegs + 0.08 * crowd,
  };
}

export function addGains(attributes: Attributes, gains: Gains): Attributes {
  return attributesOf((a) => round(attributes[a] + (gains[a] ?? 0)));
}

export function sumGains(...all: readonly Gains[]): Gains {
  const sum: Partial<Record<Attribute, number>> = {};
  for (const gains of all) {
    for (const a of ATTRIBUTES) {
      const gain = gains[a];
      if (gain !== undefined) sum[a] = round((sum[a] ?? 0) + gain);
    }
  }
  return sum;
}

/** The gains between two sets of attributes. */
export function gainsBetween(before: Attributes, after: Attributes): Gains {
  const gains: Partial<Record<Attribute, number>> = {};
  for (const a of ATTRIBUTES) {
    const gain = round(after[a] - before[a]);
    if (gain !== 0) gains[a] = gain;
  }
  return gains;
}

export function freshnessOf(activity: Activity): number {
  return FRESHNESS[activity.do];
}

export function clampFreshness(value: number): number {
  return Math.min(100, Math.max(0, Math.round(value * 10) / 10));
}

/** To a thousandth: more than anybody sees, and short in the save. */
function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
