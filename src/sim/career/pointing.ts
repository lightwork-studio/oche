import { type PlayConfig, type PlayState, throwParamsOf } from "../../core/play/play";
import type { Rng } from "../../core/rng";
import { reticleAt, stepThrower } from "../../core/throw/thrower";
import { type AimChoice, answering } from "../answers";
import type { ThrowBot } from "../bot";
import { createHumanBot, type HumanThrow } from "../human";
import type { SkillPolicy } from "../policy";

/**
 * How far off the career's bots point. The league's human bot (`human.ts`) misses its bed by the same
 * amount however still the hand is. That is right for the one hand it was set by, but a career takes a
 * hand from shaky to very still, and most of what a person misses by comes from the reticle moving
 * under the mouse while they line up and press.
 *
 * So these bots miss by two parts, each a normal error on both axes:
 * - `fixedMm`, whatever the hand does;
 * - up to `movingMm` for a moving reticle: half of it at `HALF_MMS`, and in proportion to the speed far
 *   below that. It levels off, because nobody is further off than the reticle has gone.
 *
 * `movingMm` is fitted: with the league run's starting hand each skill averages about what the league's
 * bot does (`pointing.test.ts`).
 *
 * They also hold a breath until the dart is gone (`HumanThrow.holdsOn`). The league's bots let go when a
 * dart's share of it is used up, and with a short breath that is just as they press, so a little more
 * breath made them worse.
 *
 * **All of this is an assumption**, the fixed part and `HALF_MMS` most of all, until people have played
 * a career and their throws can be measured.
 */
export interface Pointing {
  readonly fixedMm: number;
  readonly movingMm: number;
}

/** The speed of the reticle that adds half of `movingMm`, in millimetres a second. */
export const HALF_MMS = 14;

/** By skill, from 1 to 5. */
export const POINTING: readonly Pointing[] = [
  { fixedMm: 11, movingMm: 57 },
  { fixedMm: 8, movingMm: 43 },
  { fixedMm: 5.5, movingMm: 30 },
  { fixedMm: 4, movingMm: 25 },
  { fixedMm: 3, movingMm: 25 },
];

export function pointingOf(skill: number): Pointing {
  const found = POINTING[skill - 1];
  if (found === undefined) throw new RangeError(`no skill ${skill}`);
  return found;
}

/** The human bot, but for how far off it points. */
export function createPointingBot(
  human: HumanThrow,
  { fixedMm, movingMm }: Pointing,
  policy: Pick<SkillPolicy, "planning" | "aimSigmaMm">,
  rng: Rng,
  choose: AimChoice = answering,
): ThrowBot {
  const bot = createHumanBot({ ...human, aimErrorMm: fixedMm, holdsOn: true }, policy, rng, choose);
  return {
    input(state, config) {
      const input = bot.input(state, config);
      if (!input.throw || input.aim === null) return input;
      const speed = swaySpeed(state, config, input.breathe);
      const off = (movingMm * speed) / (speed + HALF_MMS);
      const { x, y } = input.aim;
      return { ...input, aim: { x: x + rng.gaussian(0, off), y: y + rng.gaussian(0, off) } };
    },
  };
}

/** How fast the sway moves the reticle now, in millimetres a second. */
export function swaySpeed(state: PlayState, config: PlayConfig, breathe: boolean): number {
  const params = throwParamsOf(state, config);
  const still = { x: 0, y: 0 };
  const from = reticleAt(state.thrower, params, still);
  const to = reticleAt(stepThrower(state.thrower, params, breathe, SPAN_MS), params, still);
  return Math.hypot(to.x - from.x, to.y - from.y) / (SPAN_MS / 1000);
}

/** Long enough for a clean difference, and far shorter than the sway's quickest wave. */
const SPAN_MS = 10;
