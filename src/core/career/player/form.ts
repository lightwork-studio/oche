import type { LegTally } from "../match/tally";
import { ATTRIBUTES, type Attributes, MAX_ATTRIBUTE } from "./attributes";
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
  /** Points per three darts over whole matches against somebody as good, the legs they lose too. */
  readonly average: number;
  /** Share of darts at a finishing double that hit it, from 0 to 1. */
  readonly finishing: number;
  /** From 0 to 100, where 50 changes nothing. */
  readonly nerve: number;
}

/** Only this many of the last whole legs count, and what was thrown in legs left since then. */
export const COUNTED_LEGS = 30;
/** No list `trimPlayedLegs` gives is longer, however many legs were left. */
export const MOST_PLAYED_LEGS = 120;
/** How far below what was thrown a simulated match is played: simulating never beats playing. */
const HONEST = 0.97;
/**
 * What the hand is expected to throw counts as this many legs, and as this many darts at a double, at
 * first. The legs count less with every one played, but a tenth stays, so that no run of bad luck makes a
 * player who can't throw at all.
 */
const GUESS_LEGS = 2;
const GUESS_DOUBLES = 12;
const LEAST_GUESS = 0.1;
/** Whoever scores better hits doubles better by this power of it, as the test bots of any skill do. */
const DOUBLES_FOLLOW = 1.5;
/**
 * The share of the darts at a double a leg of a match has, against a leg thrown to its end: whoever
 * loses it hardly gets to them. Measured with the test bots against somebody as good.
 */
const DOUBLES_IN_A_MATCH = 0.6;
/** Nobody is simulated worse than this. The opponent AI can't throw much worse either. */
const LEAST = { average: 8, finishing: 0.01 } as const;

/**
 * How a lead over an average player, or a lag behind one, carries over to a better or a worse hand
 * (`carried`). The test bots' matches show it, in points a visit on the way down to a double, against an
 * average player's with the same hand (professional, every attribute at the level):
 *
 *     skill          1      2      3      4      5   an average player's
 *     all at 40   0.62   0.81   1.00   1.13   1.20    59.7
 *     all at 60   0.60   0.80   0.99   1.22   1.27    77.5
 *     all at 75   0.59   0.82   0.99   1.09   1.11    96.1
 *     all at 90   0.62   0.85   0.99   1.07   1.10   104.3
 *     all at 99   0.61   0.86   0.99   1.05   1.08   109.3
 *
 * Far below the best a hand can do, a player stays as much better or worse as they are. Close to it
 * there is hardly room to be better, and the others catch up a little. The same goes for doubles.
 * These are the points a visit and the rate at which it turns from one into the other, and how
 * sharply. They fit the bots to about 5 % on the way down and 15 % at the doubles.
 */
const ROOM = { down: 105, finishing: 0.4 } as const;
const ROOM_ENDS = 8;

const START_SCORE = 501;

/**
 * The legs `strengthOf` needs, for the career to keep: the last `COUNTED_LEGS` that were played to
 * their end, and all that were left since. A leg that was left never pushes out a whole one, so nobody
 * loses what they have shown by leaving matches. Of more than `MOST_PLAYED_LEGS` the left ones with the
 * fewest darts go first, the oldest of them before the others.
 */
export function trimPlayedLegs(legs: readonly PlayedLeg[]): readonly PlayedLeg[] {
  const whole = legs.flatMap(({ leftAt }, i) => (leftAt === null ? [i] : []));
  const recent = legs.slice(
    whole.at(-COUNTED_LEGS - 1) === undefined ? 0 : whole.at(-COUNTED_LEGS),
  );
  const over = recent.length - MOST_PLAYED_LEGS;
  if (over <= 0) return recent;
  const gone = new Set(
    recent
      .filter((leg) => leg.leftAt !== null)
      .sort((a, b) => a.tally.darts - b.tally.darts)
      .slice(0, over),
  );
  return recent.filter((leg) => !gone.has(leg));
}

/**
 * How the player throws fresh and without pressure, over whole matches against somebody as good: what
 * they really threw in their last legs, a little lower. `legs` are their played legs (`playedLegsOf`),
 * oldest first (`trimPlayedLegs`).
 *
 * Every dart is held against what an average player's hand like theirs was expected to do with it: the
 * darts on the way down by the points they took off, those at a double by how many hit. So the two say
 * how much better or worse this player is than an average one, whether a leg was played to its end or
 * left after a dart. That is carried over to what today's hand is expected to throw (`carried`), so
 * training counts at once, and so does a hand that gets worse. With few legs or none, the expectation
 * fills in.
 */
export function strengthOf(
  attributes: Attributes,
  legs: readonly PlayedLeg[] = [],
  difficulty: Difficulty = FRESH.difficulty,
): PlayerStrength {
  const now = paceOf(expectedOf(attributes, { ...FRESH, difficulty }));
  let [expected, darts, hits, expectedHits, worth] = [0, 0, 0, 0, 0];
  /**
   * What an average player throws with the hands of those legs, fresh and calm, and what the difficulties
   * they were thrown on make of the best a hand can do (`helpOf`): their sums.
   */
  const hands = { down: 0, finishing: 0, help: 0 };
  for (const { tally, leftAt, attributes: with_, shape, pressure } of trimPlayedLegs(legs)) {
    if (tally.darts === 0) continue;
    const then = paceOf(expectedOf(with_, shape, pressure, tally.doubles / tally.darts));
    const share = tally.points / START_SCORE;
    const counts = leftAt === null ? 1 : share;
    const hand = paceOf(expectedOf(with_, { ...FRESH, difficulty: shape.difficulty }));
    worth += counts;
    hands.down += counts * hand.down;
    hands.finishing += counts * hand.finishing;
    hands.help += counts * helpOf(shape.difficulty, MAX_ATTRIBUTE);
    expected += share * then.down;
    darts += Math.max(0, tally.darts - tally.doubles - tally.starts);
    expectedHits += tally.doubles * then.finishing;
    hits += tally.doublesHit;
  }
  const guess = GUESS_LEGS * Math.max(LEAST_GUESS, 1 - worth / COUNTED_LEGS) * now.down;
  const scores = Math.max(0.05, (expected + guess) / (darts + guess));
  const guessed = GUESS_DOUBLES * now.finishing;
  const finishes = (hits + guessed * scores ** DOUBLES_FOLLOW) / (expectedHits + guessed);
  const today = { ...now, help: helpOf(difficulty, MAX_ATTRIBUTE) };
  const then =
    worth === 0
      ? today
      : {
          down: hands.down / worth,
          finishing: hands.finishing / worth,
          help: hands.help / worth,
        };
  const rate = carried(
    finishes,
    { throws: then.finishing, room: ROOM.finishing * then.help },
    { throws: today.finishing, room: ROOM.finishing * today.help },
  );
  const finishing = Math.min(0.95, Math.max(LEAST.finishing, rate));
  const visits = 3 * START_SCORE;
  const pace = carried(
    scores,
    { throws: visits / then.down, room: ROOM.down * then.help },
    { throws: visits / today.down, room: ROOM.down * today.help },
  );
  const down = visits / pace;
  const atDoubles = DOUBLES_IN_A_MATCH * Math.min(1 / finishing, down);
  return {
    average: Math.max(LEAST.average, (HONEST * 3 * START_SCORE) / (down + atDoubles)),
    finishing: Math.max(LEAST.finishing, HONEST * finishing),
    nerve: nerveOf(attributes),
  };
}

/**
 * What somebody throws today who threw `lead` times what an average player did, when that one throws
 * `then` with the hand of that time and `now` with today's. With the same hand that is the same lead,
 * and it always grows with what `now` throws.
 *
 * All throws are put on a scale that runs like their logarithm far below `room`, where a lead stays a
 * share, and is ever longer above it, where the same lead comes to fewer points. On it the lead stays
 * what it was. The room is that of the difficulty, so each hand has its own.
 */
function carried(lead: number, then: HandInRoom, now: HandInRoom): number {
  const scale = (log: number, { room }: HandInRoom): number =>
    log + Math.exp(ROOM_ENDS * (log - Math.log(room))) / ROOM_ENDS;
  const was = Math.log(then.throws);
  const ahead = scale(was + Math.log(lead), then) - scale(was, then);
  const mine = scale(Math.log(now.throws), now) + ahead;
  // The scale has no inverse to write down, so halve the way to it: the logarithm is never above it.
  let [low, high] = [Math.log(1e-6), mine];
  for (let i = 0; i < 50; i++) {
    const middle = (low + high) / 2;
    if (scale(middle, now) < mine) low = middle;
    else high = middle;
  }
  return Math.exp(high);
}

/** What an average player throws with a hand, and the room to be better on its difficulty (`ROOM`). */
interface HandInRoom {
  readonly throws: number;
  readonly room: number;
}

/** A whole leg in darts: those on the way down from 501 to a double, and the rate at the double. */
function paceOf({ average, finishing }: Expected): {
  readonly down: number;
  readonly finishing: number;
} {
  const whole = (3 * START_SCORE) / average;
  return { down: whole - Math.min(1 / finishing, whole / 2), finishing };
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

type Expected = Pick<PlayerStrength, "average" | "finishing">;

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
): Expected {
  const now = inShape(attributes, shape);
  const level = levelOf(now, WORTH.average);
  const { feels } = handOf(attributes, shape);
  const still = DIFFICULTY_TABLE[shape.difficulty].sway * tiredness(shape.freshness);
  const wider = (pressure: number): number => still * (1 + HEART * pressure * feels);
  const [average] = plainly(level);
  const [, atRate] = plainly(levelOf(now, WORTH.finishing));
  const pressure = scoring + (finishing - scoring) * atDoubles;
  // The steadier the hand, the less it minds.
  const minds = 1 - (level / MAX_ATTRIBUTE) ** 2;
  const help = helpOf(shape.difficulty, level);
  return {
    average: (help * average) / wider(pressure) ** (COSTS.average * minds),
    finishing: (help * atRate) / wider(finishing) ** (COSTS.finishing * minds),
  };
}

/**
 * What a difficulty's help with near misses (`DIFFICULTY_TABLE.gather`) makes of an average and a
 * finishing rate, against professional's. It comes with the hand: on world class, without any, skill 3
 * makes 4 % fewer points a visit at 40 than with professional's, 8 % at 60 and 18 % at 99.
 */
function helpOf(difficulty: Difficulty, level: number): number {
  const more = DIFFICULTY_TABLE[difficulty].gather - DIFFICULTY_TABLE.professional.gather;
  return 1 + HELP * more * (level / MAX_ATTRIBUTE);
}
const HELP = 0.6;

/**
 * How much each attribute counts towards the average and the finishing rate: what it changes by itself for
 * the test bots, as a share of what all six do. The overall (`OVERALL_WEIGHTS`) is for the player to
 * see, and Nerve counts there although it does nothing without pressure.
 */
const WORTH: Readonly<Record<"average" | "finishing", Attributes>> = {
  average: {
    steadiness: 0.39,
    rhythm: 0.08,
    grouping: 0.15,
    breath: 0.29,
    finishing: 0.09,
    nerve: 0,
  },
  finishing: {
    steadiness: 0.38,
    rhythm: 0.06,
    grouping: 0.145,
    breath: 0.25,
    finishing: 0.165,
    nerve: 0,
  },
};

function levelOf(attributes: Attributes, weights: Attributes): number {
  return ATTRIBUTES.reduce((sum, a) => sum + attributes[a] * weights[a], 0);
}

/**
 * Average and finishing rate of skill 3 on professional with every attribute at 0, 10, 20 and so on. The
 * first two come from 60,000 darts each, because they are so close together.
 */
const PLAINLY: readonly (readonly [average: number, finishing: number])[] = [
  [24.2, 0.047],
  [26.7, 0.052],
  [30.6, 0.07],
  [37.1, 0.09],
  [45.7, 0.13],
  [53.2, 0.16],
  [62.8, 0.22],
  [77.3, 0.31],
  [85.2, 0.39],
  [88.9, 0.4],
  [93.9, 0.43],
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
const HEART = 0.5;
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
