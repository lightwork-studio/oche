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
  /** The bosses the run has met, whose rules the last boss brings back. */
  readonly met?: readonly string[];
}

/** Aims as if the rings and the rules were plain. */
const ignoring: AimChoice = (policy, state, config) => {
  const { remaining, dartsLeft } = dartInHand(state, config);
  const plain = plainRings(state.geometry);
  const target = chooseTarget(policy, remaining, dartsLeft, plain, scoredHit, scoredHit);
  return bedOn(state.geometry, target.label) ?? target;
};

/** A leg the player starts, of a run that has beaten `met` before it. */
function afterMeeting(met: readonly string[]): Pick<RunState, "leg" | "results"> {
  const results = met.map((opponent, leg) => ({
    ...{ leg, won: true, darts: 15, scored: 501, bestVisit: 100, checkout: 40 },
    tally: {
      ...{ venue: "back-room", opponent, risk: null, bestVisit: 100, tons: 1, maximums: 0 },
      ...{ trebles: 5, doubles: 1 },
      ...{ bulls: 0, misses: 0, busts: 0, finish: "D20", gold: 0, basePay: 0 },
    },
  }));
  return { leg: met.length + (met.length % 2), results };
}

export function playQuirkLeg(
  { quirk, seed, skill, average, checkoutRate, met = [] }: QuirkLeg,
  attitude: Attitude,
): LegLog {
  const ladder = PLACEHOLDER_LADDER;
  const run: RunState = {
    ...startRun(seed, ladder),
    ...afterMeeting(met),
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
