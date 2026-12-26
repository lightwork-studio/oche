import { boardTargets, type Target } from "../../core/ai/targets";
import type { BoardGeometry } from "../../core/board/geometry";
import type { Asked } from "../../core/career/drills/count";
import {
  boardDone,
  countOf,
  type Drill,
  type DrillInput,
  type DrillSetup,
  resultOfDrill,
  startDrill,
  stepDrill,
} from "../../core/career/drills/drill";
import { playConfig } from "../../core/career/match/match";
import type { DrillResult } from "../../core/career/types";
import { DEFAULT_PLAY_TIMING, throwParamsOf } from "../../core/play/play";
import { createRng, type Rng } from "../../core/rng";
import { reticleAt } from "../../core/throw/thrower";
import type { Vec2 } from "../../core/vec2";
import { answering } from "../answers";
import { humanThrow, STEER_EVERY_MS } from "../human";
import { skillPolicy } from "../policy";
import { createPointingBot, pointingOf } from "./pointing";

/** The career's test players (`practise.ts`) at the training drills. */

const STEP_MS = 1000 / 60;

export interface DrillPlayed extends DrillResult {
  /** How long it took, in seconds of the game's clock. */
  readonly seconds: number;
}

/** A whole drill, thrown by the bot of this skill. */
export function playDrillWith(skill: number, setup: DrillSetup): DrillPlayed {
  return playOnWith(skill, startDrill(setup));
}

/** A drill that has begun, thrown to its end by the bot of this skill. */
export function playOnWith(
  skill: number,
  { drill: from, rng }: ReturnType<typeof startDrill>,
): DrillPlayed {
  let drill = from;
  const { kind, seed } = from;
  const botRng = createRng(`${seed}/bot/${skill}`);
  const holding = holder(skill, botRng);
  const bot = createPointingBot(
    humanThrow(skill),
    pointingOf(skill),
    skillPolicy(skill),
    botRng,
    (policy, state, config) => {
      const { asked } = countOf(drill);
      return asked === null ? answering(policy, state, config) : bedOf(asked, state.geometry);
    },
  );
  let ms = 0;
  while (!countOf(drill).over) {
    const { play } = drill.match;
    let input: DrillInput & { readonly forMs?: number };
    let dtMs = STEP_MS;
    if (kind === "long-breath") input = holding(drill);
    else {
      // Shown play as it is: it looks away by itself while darts are in the air or being pulled out.
      input = bot.input(play, playConfig(drill.match));
      if (play.phase === "aiming" && !boardDone(drill)) {
        const rival = play.turn !== 0;
        dtMs = rival
          ? Math.max(STEP_MS, DEFAULT_PLAY_TIMING.opponentBeatMs - play.phaseMs)
          : (input.forMs ?? STEP_MS);
      }
    }
    const { aim, breathe, throw: thrown } = input;
    drill = stepDrill(drill, { aim, breathe, throw: thrown }, dtMs, rng).drill;
    ms += dtMs;
  }
  return { ...resultOfDrill(drill), seconds: ms / 1000 };
}

function bedOf({ ring, segment }: Asked, board: BoardGeometry): Target {
  const bed = ring === "any" ? "single" : ring;
  const target = boardTargets(board).find((t) => t.bed === bed && t.segment === segment);
  if (target === undefined) throw new Error(`the board has no ${ring} ${segment}`);
  return target;
}

/**
 * Somebody who keeps the reticle on the bull while they hold their breath: as the human bot watches the
 * sway, they see where it is every `STEER_EVERY_MS`, a reaction late, and take back a share of what it is
 * off. Where they point is off by the fixed part of `pointing.ts` each time. An assumption like the rest.
 */
function holder(skill: number, rng: Rng): (drill: Drill) => DrillInput {
  const { lookMs, reactionMs, steer } = humanThrow(skill);
  const { fixedMm } = pointingOf(skill);
  let aim: Vec2 = { x: 0, y: 0 };
  let steersAt = 0;
  let seen: { readonly at: number; readonly off: Vec2 }[] = [];
  let last = Number.POSITIVE_INFINITY;
  return (drill) => {
    const { play } = drill.match;
    const { timeMs } = play;
    const noise = (): number => rng.gaussian(0, fixedMm);
    if (timeMs < last) {
      aim = { x: noise(), y: noise() };
      steersAt = 0;
      seen = [];
    }
    last = timeMs;
    const reticle = reticleAt(play.thrower, throwParamsOf(play, playConfig(drill.match)), aim);
    seen.push({ at: timeMs, off: reticle });
    if (timeMs >= steersAt) {
      steersAt = timeMs + STEER_EVERY_MS;
      const late = seen.filter((s) => s.at <= timeMs - reactionMs).at(-1);
      if (late !== undefined) {
        // What it saw includes how far it was pointing off itself.
        const error = noise() * steer;
        aim = { x: aim.x - steer * late.off.x + error, y: aim.y - steer * late.off.y + error };
      }
    }
    return { aim, breathe: timeMs > lookMs, throw: false };
  };
}
