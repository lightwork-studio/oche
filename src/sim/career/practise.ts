import { boardTargets } from "../../core/ai/targets";
import {
  type CareerInput,
  type CareerMatch,
  type LegRecord,
  phaseOf,
  playConfig,
  startCareerMatch,
  stepCareerMatch,
  waitsForDouble,
} from "../../core/career/match/match";
import { QUIET_STAGE, type Stage } from "../../core/career/match/pressure";
import type { CareerOpponent, MatchSetup } from "../../core/career/match/setup";
import { type MatchStats, statsOf } from "../../core/career/match/tally";
import { type Attributes, evenAttributes } from "../../core/career/player/attributes";
import { FRESH, type Shape } from "../../core/career/player/hand";
import { DEFAULT_PLAY_TIMING } from "../../core/play/play";
import { createRng, type Rng } from "../../core/rng";
import { type AimChoice, answering } from "../answers";
import type { ThrowBot } from "../bot";
import { humanThrow } from "../human";
import { skillPolicy } from "../policy";
import { createPointingBot, type Pointing, pointingOf } from "./pointing";

/** The test bots in a career: what a player of each skill throws with a hand of these attributes. */

/** Where the bots aim: as ever, but at the double 20 until they have started. */
const careerAim =
  (match: () => CareerMatch | null): AimChoice =>
  (policy, state, config) => {
    const now = match();
    if (now === null || !waitsForDouble(now)) return answering(policy, state, config);
    const d20 = boardTargets(state.geometry).find((t) => t.label === "D20");
    if (d20 === undefined) throw new Error("the board has no double 20");
    return d20;
  };

/**
 * Skill 4, but pointing 4 mm off however much the reticle moves. No attribute helps their pointing, so
 * they are far too good with a shaky hand. They show what the top of the hand gives somebody the
 * assumption in `pointing.ts` underrates.
 */
export const PRACTISED = "practised";
export type Thrower = number | typeof PRACTISED;

const practised: Pointing = { fixedMm: 4, movingMm: 0 };

/** The human bot at `skill`, pointing as `pointing.ts` has it, for career matches. Show it each step's match with `watch`. */
export function careerBot(skill: Thrower, rng: Rng): ThrowBot & { watch(m: CareerMatch): void } {
  let match: CareerMatch | null = null;
  const as = skill === PRACTISED ? 4 : skill;
  const bot = createPointingBot(
    humanThrow(as),
    skill === PRACTISED ? practised : pointingOf(skill),
    skillPolicy(as),
    rng,
    careerAim(() => match),
  );
  return {
    input: bot.input,
    watch: (m) => {
      match = m;
    },
  };
}

const STEP_MS = 1000 / 60;

/** Plays a match on by one step with `bot`, or by the whole of a wait. */
export function botStep(match: CareerMatch, bot: ReturnType<typeof careerBot>, rng: Rng) {
  bot.watch(match);
  const { play } = match;
  const config = playConfig(match);
  if (phaseOf(match) === "leg-over") {
    return stepCareerMatch(match, { aim: null, breathe: false, throw: false, next: true }, 0, rng);
  }
  const input = bot.input(play, config);
  const { flightMs, visitPauseMs, opponentBeatMs } = DEFAULT_PLAY_TIMING;
  const rival = play.phase === "aiming" && play.turn !== 0;
  const wait = rival
    ? opponentBeatMs - play.phaseMs
    : play.phase === "flight"
      ? flightMs - play.phaseMs
      : play.phase === "visit-over"
        ? visitPauseMs - play.phaseMs
        : (input.forMs ?? STEP_MS);
  const { aim, breathe, throw: thrown } = input;
  const hands: CareerInput = { aim, breathe, throw: thrown };
  return stepCareerMatch(match, hands, Math.max(0, wait) + 1e-6, rng);
}

/** Plays a whole match with `bot`, or as many legs of it as are won within `darts` of the player's. */
export function playMatch(
  setup: MatchSetup,
  bot: ReturnType<typeof careerBot>,
  rng: Rng,
  darts = Number.POSITIVE_INFINITY,
): CareerMatch {
  let match = startCareerMatch(setup, rng);
  let thrown = 0;
  while (phaseOf(match) !== "match-over" && thrown < darts) {
    const step = botStep(match, bot, rng);
    thrown += step.events.filter((e) => e.type === "released" && e.player === 0).length;
    match = step.match;
  }
  return match;
}

export interface Practice {
  readonly skill: Thrower;
  readonly attributes: Attributes;
  readonly darts: number;
  readonly seed: string;
  readonly shape?: Shape;
  readonly stage?: Stage;
  readonly doubleIn?: true;
  /** Every leg decides a match, against somebody who hardly ever wins one. */
  readonly deciders?: true;
}

/** Nobody to be afraid of, so the bot throws nearly every leg to its end. */
const FEEBLE: CareerOpponent = {
  name: "Somebody",
  profile: { average: 15, checkoutRate: 0.03 },
  nerve: 50,
};

/** A bot alone at the board, or in one decider after the other: its finished legs and their numbers. */
export function practiseCareer({
  skill,
  attributes,
  darts,
  seed,
  shape = FRESH,
  stage = QUIET_STAGE,
  doubleIn,
  deciders,
}: Practice): { readonly legs: readonly LegRecord[]; readonly stats: MatchStats } {
  const setup: MatchSetup = {
    length: {
      ...(deciders === undefined ? { legs: 99, sets: 99 } : { legs: 1 }),
      ...(doubleIn === undefined ? {} : { doubleIn }),
    },
    firstStarter: 0,
    attributes,
    shape,
    opponent: deciders === undefined ? null : FEEBLE,
    stage,
  };
  const bot = careerBot(skill, createRng(`${seed}/bot`));
  const rng = createRng(`${seed}/play`);
  const legs: LegRecord[] = [];
  for (let left = darts; left > 0; ) {
    const played = playMatch(setup, bot, rng, left).legs;
    legs.push(...played);
    if (deciders === undefined) break;
    left -= Math.max(1, statsOf(played.map((l) => l.tallies[0])).darts);
  }
  return { legs, stats: statsOf(legs.map((l) => l.tallies[0])) };
}

/** The same with every attribute at `level`. */
export function practiseLevel(skill: Thrower, level: number, darts: number, seed: string) {
  return practiseCareer({ skill, attributes: evenAttributes(level), darts, seed });
}
