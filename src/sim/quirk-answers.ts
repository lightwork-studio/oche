import { drawHazards, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { scoredHit } from "../core/match/rules";
import { createRng } from "../core/rng";
import { type RunState, startRun } from "../core/run/run";
import { resumeRunSession } from "../core/run/session";
import { type AimChoice, answering } from "./answers";
import { bedOn, plainRings } from "./boss-answers";
import { chooseTarget, dartInHand } from "./bot";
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

/** Aims as if the rings and the rules were plain. */
const ignoring: AimChoice = (policy, state, config) => {
  const { remaining, dartsLeft } = dartInHand(state, config);
  const plain = plainRings(state.geometry);
  const target = chooseTarget(policy, remaining, dartsLeft, plain, scoredHit, scoredHit);
  return bedOn(state.geometry, target.label) ?? target;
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
