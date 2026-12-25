import type { LegTally } from "../match/tally";
import { type Attributes, MAX_ATTRIBUTE, overallOf } from "./attributes";
import {
  DIFFICULTY_TABLE,
  type Difficulty,
  FRESH,
  handOf,
  inShape,
  type Shape,
  tiredness,
} from "./hand";

/**
 * What the player can be expected to throw when they don't throw: the average and the finishing rate
 * for their simulated matches.
 *
 * Everything is told apart from what it was thrown under. A tired or nervous leg says less about the
 * player than its average, so every leg is first taken back to a fresh and calm one (`strengthOf`), and
 * a simulated leg then loses what today's shape and pressure cost (`spreadOf`). Both go by the same
 * `expectedOf`, so nothing counts twice.
 */
export interface PlayedLeg {
  /** What the player threw themselves: the whole leg, or as far as they played it. */
  readonly tally: LegTally;
  /** The score they left the leg at, or null for a leg played to its end. */
  readonly leftAt: number | null;
  /** The player's attributes and shape when they threw it. */
  readonly attributes: Attributes;
  readonly shape: Shape;
  readonly pressure: Pressures;
}

/** The pressure of a leg, before anybody's nerve: with a dart that can't win it, and with one that can. */
export interface Pressures {
  readonly scoring: number;
  readonly finishing: number;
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
/**
 * What the hand is expected to throw counts as this many legs, and as this many darts at a double, at
 * first. It counts less with every leg played, but a tenth of it stays, so that no run of bad luck makes
 * a player who can't throw at all.
 */
const GUESS_LEGS = 2;
const GUESS_DOUBLES = 12;
const LEAST_GUESS = 0.1;
/** Nobody is simulated worse than this. The opponent AI can't throw much worse either. */
const LEAST = { average: 8, finishing: 0.01 } as const;

const START_SCORE = 501;

/**
 * How the player throws fresh and without pressure: what they really threw in their last played legs, a
 * little lower. `legs` are their played legs (`playedLegsOf`), oldest first, and the last 30 count.
 *
 * Training moves it on until the next played leg: every leg counts as it would have gone with today's
 * attributes, by how much more a hand like today's is expected to throw (`expectedOf`). So does a
 * hand that gets worse. With few legs played or none, the expectation itself fills in.
 *
 * A leg the player left counts by its darts, as the part of a whole leg they are: the first darts score
 * more than the last, so their points alone would say too much.
 */
export function strengthOf(
  attributes: Attributes,
  legs: readonly PlayedLeg[] = [],
  difficulty: Difficulty = FRESH.difficulty,
): PlayerStrength {
  const now = expectedOf(attributes, { ...FRESH, difficulty });
  let room = COUNTED_LEGS;
  let [points, darts, doubles, hit] = [0, 0, 0, 0];
  for (let i = legs.length - 1; i >= 0 && room > 0; i--) {
    const { tally, leftAt, attributes: with_, shape, pressure } = legs[i] as PlayedLeg;
    if (tally.darts === 0) continue;
    const then = expectedOf(with_, shape, pressure, tally.doubles / tally.darts);
    const share = leftAt === null ? 1 : tally.darts / (tally.darts + dartsFrom(leftAt, then));
    room -= share;
    points += leftAt === null ? tally.points : share * START_SCORE;
    darts += (tally.darts * then.average) / now.average;
    doubles += (tally.doubles * then.finishing) / now.finishing;
    hit += tally.doublesHit;
  }
  const guess = Math.max(LEAST_GUESS, room / COUNTED_LEGS);
  const guessed = GUESS_LEGS * guess * START_SCORE;
  points += guessed;
  darts += (guessed * 3) / now.average;
  doubles += GUESS_DOUBLES * guess;
  hit += GUESS_DOUBLES * guess * now.finishing;
  return {
    average: Math.max(LEAST.average, (HONEST * points * 3) / darts),
    finishing: Math.min(0.95, Math.max(LEAST.finishing, (HONEST * hit) / doubles)),
    nerve: nerveOf(attributes),
  };
}

/** A nerve as the tour counts it, where 50 changes nothing. */
export function nerveOf({ nerve }: Attributes): number {
  return 30 + 0.5 * nerve;
}

/**
 * `strength` in this shape, for matches the tour only works out. `simulateLegs` does this by itself, so
 * it takes the strength as it is.
 */
export function strengthIn(
  strength: PlayerStrength,
  attributes: Attributes,
  shape: Shape,
): PlayerStrength {
  const fresh = expectedOf(attributes, { ...FRESH, difficulty: shape.difficulty });
  const now = expectedOf(attributes, shape);
  return {
    average: Math.max(LEAST.average, (strength.average * now.average) / fresh.average),
    finishing: Math.min(
      0.95,
      Math.max(LEAST.finishing, (strength.finishing * now.finishing) / fresh.finishing),
    ),
    nerve: strength.nerve,
  };
}

const CALM: Pressures = Object.freeze({ scoring: 0, finishing: 0 });

/**
 * What an average player at the mouse throws with these attributes in this shape and under this
 * pressure, `atDoubles` of the darts being at a double: the column of skill 3 on
 * professional in the table over `HAND_TABLE`, and what a wider sway takes away from it.
 */
export function expectedOf(
  attributes: Attributes,
  shape: Shape = FRESH,
  { scoring, finishing }: Pressures = CALM,
  atDoubles = 0,
): Pick<PlayerStrength, "average" | "finishing"> {
  const overall = overallOf(inShape(attributes, shape));
  const { feels } = handOf(attributes, shape);
  const still = DIFFICULTY_TABLE[shape.difficulty].sway * tiredness(shape.freshness);
  const wider = (pressure: number): number => still * (1 + HEART * pressure * feels);
  const [average, atRate] = plainly(overall);
  const pressure = scoring + (finishing - scoring) * atDoubles;
  // The steadier the hand, the less it minds.
  const minds = 1 - (overall / MAX_ATTRIBUTE) ** 2;
  return {
    average: average / wider(pressure) ** (COSTS.average * minds),
    finishing: atRate / wider(finishing) ** (COSTS.finishing * minds),
  };
}

/** Average and finishing rate of skill 3 on professional with every attribute at 0, 10, 20 and so on. */
const PLAINLY: readonly (readonly [average: number, finishing: number])[] = [
  [19.3, 0.02],
  [25.6, 0.04],
  [31.5, 0.06],
  [37.1, 0.08],
  [46.6, 0.12],
  [53.8, 0.17],
  [61.2, 0.21],
  [75.4, 0.29],
  [83.3, 0.35],
  [89.9, 0.4],
  [94.3, 0.43],
];

function plainly(overall: number): readonly [average: number, finishing: number] {
  const at = Math.min(PLAINLY.length - 2, Math.floor(overall / 10));
  const [a, b] = [PLAINLY[at], PLAINLY[at + 1]];
  if (a === undefined || b === undefined) throw new RangeError(`no overall of ${overall}`);
  const on = overall / 10 - at;
  return [a[0] + (b[0] - a[0]) * on, a[1] + (b[1] - a[1]) * on];
}

/**
 * How much wider a racing heart makes the sway on average, and what a wider sway costs: the average and
 * the finishing rate fall with this power of it at 0, and less the better the hand. Measured with the
 * test bots at 30, 60 and 90, fresh against dead tired and calm against a decider on the biggest stage.
 */
const HEART = 1.1;
const COSTS = { average: 0.45, finishing: 0.75 } as const;
/** The opponent AI's average falls with about this power of its scatter, at any level. */
const SCATTER_COSTS = 0.85;

/**
 * How much wider a simulated player scatters in this shape and at this pressure than fresh and calm: 1
 * is no wider (`opponentThrow`).
 */
export function spreadOf(attributes: Attributes, shape: Shape, pressure: number): number {
  const fresh = expectedOf(attributes, { ...FRESH, difficulty: shape.difficulty });
  const now = expectedOf(attributes, shape, { scoring: pressure, finishing: pressure });
  return (fresh.average / now.average) ** (1 / SCATTER_COSTS);
}

/** The darts it takes on from `score`: first down to a double, then at it. */
function dartsFrom(
  score: number,
  { average, finishing }: Pick<PlayerStrength, "average" | "finishing">,
): number {
  const whole = (START_SCORE * 3) / average;
  const atDouble = Math.min(1 / finishing, whole / 2);
  return atDouble + ((whole - atDouble) * score) / START_SCORE;
}
