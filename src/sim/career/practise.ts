import { boardTargets } from "../../core/ai/targets";
import {
  type CareerInput,
  type CareerMatch,
  type LegRecord,
  type MatchSetup,
  phaseOf,
  playConfig,
  startCareerMatch,
  stepCareerMatch,
  waitsForDouble,
} from "../../core/career/match/match";
import { QUIET_STAGE, type Stage } from "../../core/career/match/pressure";
import { type MatchStats, statsOf } from "../../core/career/match/tally";
import { type Attributes, evenAttributes } from "../../core/career/player/attributes";
import { FRESH, type Shape } from "../../core/career/player/hand";
import { DEFAULT_PLAY_TIMING } from "../../core/play/play";
import { createRng, type Rng } from "../../core/rng";
import { type AimChoice, answering } from "../answers";
import type { ThrowBot } from "../bot";
import { createHumanBot, type HumanThrow, humanThrow } from "../human";
import { skillPolicy } from "../policy";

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
 * Somebody practised at the mouse, who may throw better than any of the bots: they react and plan like
 * skill 4, use the breath well, and point 4 mm off instead of about 10. The top of the hand is held
 * against them, so nobody throws like a machine.
 */
export const PRACTISED = "practised";
export type Thrower = number | typeof PRACTISED;

const practised: HumanThrow = { ...humanThrow(4), aimErrorMm: 4, breath: "sharing" };

/** The human bot at `skill`, for career matches. Show it each step's match with `watch`. */
export function careerBot(skill: Thrower, rng: Rng): ThrowBot & { watch(m: CareerMatch): void } {
  let match: CareerMatch | null = null;
  const bot = createHumanBot(
    skill === PRACTISED ? practised : humanThrow(skill),
    skillPolicy(skill === PRACTISED ? 4 : skill),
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
}

/** A bot alone at the board, leg after leg: its finished legs and their numbers. */
export function practiseCareer({
  skill,
  attributes,
  darts,
  seed,
  shape = FRESH,
  stage = QUIET_STAGE,
  doubleIn,
}: Practice): { readonly legs: readonly LegRecord[]; readonly stats: MatchStats } {
  const setup: MatchSetup = {
    length: { legs: 99, sets: 99, ...(doubleIn === undefined ? {} : { doubleIn }) },
    firstStarter: 0,
    attributes,
    shape,
    opponent: null,
    stage,
  };
  const bot = careerBot(skill, createRng(`${seed}/bot`));
  const { legs } = playMatch(setup, bot, createRng(`${seed}/play`), darts);
  return { legs, stats: statsOf(legs.map((l) => l.tallies[0])) };
}

/** The same with every attribute at `level`. */
export function practiseLevel(skill: Thrower, level: number, darts: number, seed: string) {
  return practiseCareer({ skill, attributes: evenAttributes(level), darts, seed });
}
