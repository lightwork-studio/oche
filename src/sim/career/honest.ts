import {
  type CareerMatch,
  type LegRecord,
  matchStats,
  playedLegsOf,
  scoreAfter,
  startCareerMatch,
} from "../../core/career/match/match";
import { QUIET_STAGE, type Stage } from "../../core/career/match/pressure";
import type { MatchSetup } from "../../core/career/match/setup";
import { simulateLegs, simulateRest } from "../../core/career/match/simulate";
import { statsOf } from "../../core/career/match/tally";
import { type Attributes, evenAttributes } from "../../core/career/player/attributes";
import {
  COUNTED_LEGS,
  expectedOf,
  type PlayedLeg,
  type PlayerStrength,
  strengthOf,
  trimPlayedLegs,
} from "../../core/career/player/form";
import { type Difficulty, FRESH, type Shape } from "../../core/career/player/hand";
import { opponentProfile } from "../../core/career/world/strength";
import { createRng } from "../../core/rng";
import { botStep, careerBot, playMatch, type Thrower } from "./practise";

/**
 * Whether simulating is honest: what a test bot throws in matches it plays, against what the career
 * simulates for it after the bot has shown what it can do.
 */
export interface Honesty {
  /** Averages over the legs of both kinds, and the share of legs won. */
  readonly played: { readonly average: number; readonly won: number; readonly legs: number };
  readonly simulated: { readonly average: number; readonly won: number };
}

export interface HonestCase {
  readonly skill: Thrower;
  readonly attributes: Attributes;
  readonly shape?: Partial<Shape>;
  /** Every leg decides a match on this stage. Without it, first to 9 legs on a quiet one. */
  readonly decidersOn?: Stage;
  /** Darts of the bot, once to show itself and once to play. */
  readonly darts: number;
  readonly seed: string;
}

/** Matches against somebody with these numbers, first to 9 legs on a quiet stage. */
function against(
  attributes: Attributes,
  shape: Shape,
  { average, finishing }: Pick<PlayerStrength, "average" | "finishing">,
): Omit<MatchSetup, "firstStarter"> {
  return {
    length: { legs: 9 },
    attributes,
    shape,
    opponent: { name: "As good", profile: opponentProfile({ average, finishing }), nerve: 50 },
    stage: QUIET_STAGE,
  };
}

/** One match after the other, until the bot has thrown `darts`. `own` is what it threw itself. */
function playMany(
  skill: Thrower,
  setup: Omit<MatchSetup, "firstStarter">,
  darts: number,
  seed: string,
): { readonly legs: readonly LegRecord[]; readonly own: readonly PlayedLeg[] } {
  const bot = careerBot(skill, createRng(`${seed}/bot`));
  const rng = createRng(`${seed}/play`);
  const legs: LegRecord[] = [];
  const own: PlayedLeg[] = [];
  for (let left = darts, i = 0; left > 0; i++) {
    const match = playMatch({ ...setup, firstStarter: i % 2 === 0 ? 0 : 1 }, bot, rng, left);
    legs.push(...match.legs);
    own.push(...playedLegsOf(match));
    left -= Math.max(1, statsOf(match.legs.map((l) => l.tallies[0])).darts);
  }
  return { legs, own };
}

/** The strength with these attributes after every thirty of the legs, on average. */
function ratedBy(own: readonly PlayedLeg[], attributes: Attributes, difficulty: Difficulty) {
  let [average, finishing, times] = [0, 0, 0];
  for (let to = Math.min(own.length, COUNTED_LEGS); to <= own.length; to += COUNTED_LEGS) {
    const s = strengthOf(attributes, own.slice(Math.max(0, to - COUNTED_LEGS), to), difficulty);
    average += s.average;
    finishing += s.finishing;
    times++;
  }
  return { average: average / times, finishing: finishing / times };
}

/** Matches of a fresh and calm bot against somebody as good: against a guess first, to find them. */
function playEqual(
  { skill, attributes, darts, seed }: Pick<HonestCase, "skill" | "attributes" | "darts" | "seed">,
  shape: Shape = FRESH,
) {
  const guess = against(attributes, shape, expectedOf(attributes, shape));
  const first = playMany(skill, guess, darts / 2, `${seed}/guess`).own;
  const found = against(attributes, shape, ratedBy(first, attributes, shape.difficulty));
  return playMany(skill, found, darts, `${seed}/shown`).own;
}

/**
 * The bot shows itself fresh and calm on the difficulty of `shape`, then the same player plays and is
 * simulated in `shape`.
 */
export function honesty({ shape = {}, decidersOn, ...given }: HonestCase): Honesty {
  const { skill, attributes, darts, seed } = given;
  const { difficulty } = { ...FRESH, ...shape };
  const fresh = { ...FRESH, difficulty };
  const shown = ratedBy(playEqual(given, fresh), attributes, difficulty);
  const setup = {
    ...against(attributes, { ...FRESH, ...shape }, shown),
    ...(decidersOn === undefined ? {} : { stage: decidersOn, length: { legs: 1 } }),
  };
  const { legs } = playMany(skill, setup, darts, `${seed}/played`);
  const simulated: LegRecord[] = [];
  const rng = createRng(`${seed}/simulated`);
  for (let i = 0; simulated.length < 2000; i++) {
    const as = { ...setup, firstStarter: i % 2 === 0 ? (0 as const) : (1 as const) };
    simulated.push(...simulateLegs(as, opponentProfile(shown), rng));
  }
  return { played: { ...numbers(legs), legs: legs.length }, simulated: numbers(simulated) };
}

/**
 * How well old legs tell what a player throws after training: the average a bot really has in matches
 * at each of the `levels`, and `rated[from][to]`, what `strengthOf` makes of the legs thrown at one level
 * with the hand of another. Every attribute is at the level.
 */
export function trained(
  skill: Thrower,
  levels: readonly number[],
  darts: number,
  seed: string,
  difficulty: Difficulty = FRESH.difficulty,
): { readonly thrown: readonly number[]; readonly rated: readonly (readonly number[])[] } {
  const own = levels.map((level) =>
    playEqual(
      { skill, attributes: evenAttributes(level), darts, seed: `${seed}/${level}` },
      { ...FRESH, difficulty },
    ),
  );
  return {
    thrown: own.map((legs) => statsOf(legs.map((l) => l.tally)).average),
    rated: own.map((legs) =>
      levels.map((to) => ratedBy(legs, evenAttributes(to), difficulty).average),
    ),
  };
}

/** When a player leaves every match to the simulation: never, after their first dart, or at a double. */
export type Leaves = "never" | "first dart" | "first double";

/**
 * The share of first to 3 matches won by a bot that leaves them all at the same point. The career
 * keeps their legs as it does in the game, so what they leave is what they are simulated by later. It
 * starts with thirty legs played to the end, and the opponent is as good as those.
 */
export function wonLeaving(
  { skill, attributes, seed }: Pick<HonestCase, "skill" | "attributes" | "seed">,
  leaves: Leaves,
  matches: number,
): number {
  const rng = createRng(`${seed}/leaving`);
  const bot = careerBot(skill, createRng(`${seed}/leaving/bot`));
  let kept: readonly PlayedLeg[] = [];
  const profile = () => opponentProfile(strengthOf(attributes, kept));
  const setupFor = (i: number): MatchSetup => ({
    length: { legs: 3 },
    firstStarter: i % 2 === 0 ? 0 : 1,
    attributes,
    shape: FRESH,
    opponent: { name: "As good", profile: profile(), nerve: 50 },
    stage: QUIET_STAGE,
  });
  const add = (match: Pick<CareerMatch, "setup" | "legs">): void => {
    kept = trimPlayedLegs([...kept, ...playedLegsOf(match)]);
  };
  // Twice as many as count, because the first of them meet somebody as good as a guess.
  for (let i = 0, legs = 0; legs < 2 * COUNTED_LEGS; i++) {
    const match = playMatch(setupFor(i), bot, rng);
    add(match);
    legs += match.legs.length;
  }
  const { opponent } = setupFor(0);
  const leaving = (m: CareerMatch): boolean => {
    const { darts, doubles } = matchStats(m)[0];
    if (leaves === "first dart") return darts > 0;
    return leaves === "first double" && doubles > 0;
  };
  let won = 0;
  for (let i = 0; i < matches; i++) {
    let match = startCareerMatch({ ...setupFor(i), opponent }, rng);
    while (match.score.winner === null && !leaving(match)) match = botStep(match, bot, rng).match;
    const { setup } = match;
    const legs = match.score.winner === null ? simulateRest(match, profile(), rng) : match.legs;
    if (scoreAfter(setup, legs).winner === 0) won++;
    add({ setup, legs });
  }
  return won / matches;
}

function numbers(legs: readonly LegRecord[]): { readonly average: number; readonly won: number } {
  return {
    average: statsOf(legs.map((l) => l.tallies[0])).average,
    won: legs.filter((l) => l.winner === 0).length / legs.length,
  };
}
