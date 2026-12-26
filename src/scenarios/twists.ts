import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { currentLeg } from "../core/match/match";
import { summarizePlay } from "../core/play/play";
import { autoplayInput } from "../core/run/autoplay";
import type { Risk } from "../core/run/choice";
import { PLAYER } from "../core/run/run";
import { encodeRunSave } from "../core/run/save";
import { type RunSession, resumeRunSession } from "../core/run/session";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createRunScene } from "../render/run-scene";
import type { SceneFactory } from "../render/view";
import { choiceRun } from "./runs";

/**
 * A leg under each rule twist, at a moment that shows what it does: the fourth leg of a run at the
 * Harbour Bar, against the card that carries the twist, played on by the test player until `until`.
 * Then the game loads it as it would any save, and goes on from there.
 */
interface TwistMoment {
  /** The twist's content ID. */
  readonly twist: string;
  /** The card that carries it. */
  readonly risk: Risk;
  /** Whether the leg has got to the moment to show. At once when left out. */
  readonly until?: (session: RunSession) => boolean;
  /** The run's seed, where the leg only gets there on some. The choice scenario's when left out. */
  readonly seed?: string;
}

const MOMENTS = {
  /** The player's first visit, with the short clock about to run down. */
  "closing-time": {
    twist: "closing-time",
    risk: "riskier",
    until: ({ state }) => state.phase === "aiming" && state.turn === PLAYER,
  },
  /** The start of the leg: 501 to the rival's lower score. */
  "head-start": { twist: "head-start", risk: "riskier" },
  /** The player has just scored enough to throw again. */
  "stay-on": {
    twist: "stay-on",
    risk: "riskier",
    until: ({ state }) =>
      state.phase === "visit-over" &&
      state.turn === PLAYER &&
      currentLeg(state.match).current?.player === PLAYER,
  },
  /** The player's third dart at the narrow board, and no hazards beside it. */
  "quiet-night": {
    twist: "quiet-night",
    risk: "safer",
    until: ({ state }) =>
      state.phase === "aiming" && state.turn === PLAYER && state.darts.length === 2,
  },
  /** On a finish that ends in a single, which the checkout route shows. */
  "any-way-home": {
    twist: "any-way-home",
    risk: "safer",
    until: ({ state, config }) =>
      state.phase === "aiming" &&
      state.turn === PLAYER &&
      (summarizePlay(state, config).checkout?.at(-1)?.label.startsWith("S") ?? false),
  },
  /** Late in a good leg, with the house well up and the hand shaking for it. */
  "rowdy-house": {
    twist: "rowdy-house",
    risk: "riskier",
    until: ({ state }) =>
      state.phase === "aiming" && state.darts.length === 2 && state.economy.crowd >= 58,
    seed: "choice-3911644",
  },
  /** The player's first visit, in which nothing but a double or the bull counts. */
  "knock-first": {
    twist: "knock-first",
    risk: "riskier",
    until: ({ state }) => state.phase === "aiming" && state.turn === PLAYER,
  },
  /** The player's second visit, in which the number is shut. */
  "hot-potato": {
    twist: "hot-potato",
    risk: "safer",
    until: ({ state }) =>
      state.phase === "aiming" &&
      state.turn === PLAYER &&
      currentLeg(state.match).visits.some((v) => v.player === PLAYER),
  },
} as const satisfies Record<string, TwistMoment>;

export type TwistScenario = keyof typeof MOMENTS;

/** Far more steps than a leg takes. */
const MAX_STEPS = 40_000;
const STEP_MS = 1000 / 60;

/** The run of the scenario `name`, played to its moment. */
export function twistSession(name: TwistScenario): RunSession {
  const moment: TwistMoment = MOMENTS[name];
  const run = choiceRun(undefined, moment.seed);
  const { choice } = run;
  if (choice === null) throw new Error("the fourth leg offers no choice");
  const card = { ...choice[moment.risk], twist: { id: moment.twist, numbers: {} } };
  const session = resumeRunSession(
    {
      // Its card is this scenario's and not the seed's draw, so nothing dealt it.
      run: { ...run, choice: { ...choice, [moment.risk]: card, picked: moment.risk }, deal: null },
      leg: null,
    },
    { ladder: PLACEHOLDER_LADDER, content: GAME_CONTENT },
  );
  const { until } = moment;
  for (let i = 0; until !== undefined && !until(session); i++) {
    if (i >= MAX_STEPS || session.between) throw new Error(`the leg never got to ${name}`);
    session.step(autoplayInput(session), STEP_MS);
  }
  return session;
}

/** A leg under the twist `name`. */
export function twistLeg(name: TwistScenario): SceneFactory {
  const storage = memorySaveStorage({ [RUN_SLOT]: encodeRunSave(twistSession(name).save()) });
  return createRunScene({ storage, start: "play", profile: false });
}
