import { drawHazards, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { scoredHit } from "../core/match/rules";
import { createRng } from "../core/rng";
import { type RunState, startRun } from "../core/run/run";
import { resumeRunSession } from "../core/run/session";
import { type AimChoice, answering } from "./answers";
import { chooseTarget, dartInHand } from "./bot";
import { EVEN_RIVALS } from "./dealt";
import { createHumanBot, humanThrow } from "./human";
import { skillPolicy } from "./policy";
import { type LegLog, playLeg } from "./run";

/**
 * Does knowing somebody's quirk win legs? The same leg is played twice by the human bot, once as
 * somebody who has never read the card and doesn't look at what is shut, and once with its answer to it
 * (`answers.ts`). Both throw as well as each other, at the same person, from the same streams, so what
 * is left is what the answer is worth.
 */

/** How the bot plays a leg against a quirk: as if it weren't there, or with its answer. */
export type Attitude = "ignores" | "answers";

export interface QuirkLeg {
  /** The quirk's content ID, of somebody who can be on any leg or of a boss. */
  readonly quirk: string | null;
  readonly seed: string;
  /** How good the bot is, and how strong the opponent. */
  readonly skill: number;
  readonly average: number;
  readonly checkoutRate: number;
}

/** Aims as if the board and the rules were plain. */
const ignoring: AimChoice = (policy, state, config) => {
  const { remaining, dartsLeft } = dartInHand(state, config);
  return chooseTarget(policy, remaining, dartsLeft, state.geometry, scoredHit, scoredHit);
};

export function playQuirkLeg(
  { quirk, seed, skill, average, checkoutRate }: QuirkLeg,
  attitude: Attitude,
): LegLog {
  const ladder = PLACEHOLDER_LADDER;
  const run: RunState = {
    ...startRun(seed, ladder),
    leg: 0,
    hazards: drawHazards(ladder, seed, 0),
    foe: { opponent: "regular", average, checkoutRate, quirk, gold: 0 },
    choice: null,
  };
  const session = resumeRunSession({ run, leg: null }, { ladder });
  const bot = createHumanBot(
    humanThrow(skill),
    skillPolicy(skill),
    createRng(`${seed}/bot/throw`),
    attitude === "answers" ? answering : ignoring,
  );
  if (session.between) session.nextLeg();
  return playLeg(session, bot);
}

/** Legs won out of `n` of a quirk each way, on the same seeds. */
export function quirkAnswerTest(
  leg: Omit<QuirkLeg, "seed">,
  base: string,
  n: number,
): Readonly<Record<Attitude, number>> {
  const won = { ignores: 0, answers: 0 };
  for (let i = 0; i < n; i++) {
    for (const attitude of ["ignores", "answers"] as const) {
      if (playQuirkLeg({ ...leg, seed: `${base}/${i}` }, attitude).won) won[attitude]++;
    }
  }
  return won;
}

/** Legs in 100 an answer has to win on top. */
export const WORTH = 5;

/**
 * Legs in 100 the answer to `quirk` wins on top at `skill`, against somebody as strong, over `legs` legs.
 * With 400 it is off by two or three in 100 either way, with 1,600 by about one.
 */
export function worth(quirk: string, skill: number, legs: number): number {
  const rival = EVEN_RIVALS[skill];
  if (rival === undefined) throw new Error(`no even rival for skill ${skill}`);
  const won = quirkAnswerTest({ quirk, skill, ...rival }, "quirk-answers", legs);
  return ((won.answers - won.ignores) / legs) * 100;
}

/**
 * The habits whose answer is worth little more than it has to be, at one skill or another. They need 1,600 legs
 * to tell (`quirk-answers-close.test.ts`), where 400 do for the rest.
 */
export const CLOSE_CALLS: readonly string[] = Object.freeze([
  "copycat",
  "same-old-double",
  "quiet-please",
]);
