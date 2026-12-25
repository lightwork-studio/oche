import type { LegTally } from "../match/tally";
import { type Attributes, MAX_ATTRIBUTE, overallOf } from "./attributes";

/**
 * What the player can be expected to throw when they don't throw: the average and the finishing rate
 * for their simulated matches.
 */
export interface PlayedLeg {
  readonly tally: LegTally;
  /** The player's attributes when they threw it, so later training can move the expectation on. */
  readonly attributes: Attributes;
}

/** The player as the simulated tour takes them (`Person`, `PlayerChange`). */
export interface PlayerStrength {
  /** Points per three darts over whole legs. */
  readonly average: number;
  /** Share of darts at a finishing double that hit it, from 0 to 1. */
  readonly finishing: number;
  /** From 0 to 100, where 50 changes nothing. */
  readonly nerve: number;
}

/** Only this many of the last played legs count. */
export const COUNTED_LEGS = 30;
/** How far below what was thrown a simulated match is played: simulating never beats playing. */
const HONEST = 0.97;
/** What the hand is expected to throw counts as this many legs at first, and as none once 30 are played. */
const GUESS_LEGS = 2;
const GUESS_DOUBLES = 12;

/**
 * How the player throws in simulated matches: what they really threw in their last played legs, a
 * little lower. `legs` are their played legs, oldest first, and only the last 30 count.
 *
 * Training moves it on until the next played leg: every leg counts as it would have gone with today's
 * attributes, by how much more a hand like today's is expected to throw (`expectedOf`). So does a
 * hand that gets worse. With few legs played or none, the expectation itself fills in.
 */
export function strengthOf(
  attributes: Attributes,
  legs: readonly PlayedLeg[] = [],
): PlayerStrength {
  const now = expectedOf(attributes);
  const counted = legs.slice(-COUNTED_LEGS);
  const guess = 1 - counted.length / COUNTED_LEGS;
  let points = GUESS_LEGS * guess * 501;
  let darts = (points * 3) / now.average;
  let doubles = GUESS_DOUBLES * guess;
  let hit = doubles * now.finishing;
  for (const { tally, attributes: then } of counted) {
    const before = expectedOf(then);
    points += tally.points;
    darts += (tally.darts * before.average) / now.average;
    doubles += (tally.doubles * before.finishing) / now.finishing;
    hit += tally.doublesHit;
  }
  return {
    average: HONEST * (darts === 0 ? now.average : (points * 3) / darts),
    finishing: Math.min(0.95, HONEST * (doubles === 0 ? now.finishing : hit / doubles)),
    nerve: nerveOf(attributes),
  };
}

/** A nerve as the tour counts it, where 50 changes nothing. */
export function nerveOf({ nerve }: Attributes): number {
  return 30 + 0.5 * nerve;
}

/**
 * What an average player at the mouse throws with these attributes, without pressure: a curve through
 * the column of skill 3 on professional in the table over `HAND_TABLE`, within about 2 points.
 */
export function expectedOf(attributes: Attributes): Pick<PlayerStrength, "average" | "finishing"> {
  const overall = overallOf(attributes);
  const left = 1 - overall / MAX_ATTRIBUTE;
  return { average: 62 - 34.5 * left ** 1.25, finishing: 0.05 + 0.0021 * overall };
}
