import { findCheckout } from "../core/ai/checkout";
import { chooseAim } from "../core/ai/opponent";
import { boardTargets, type Target } from "../core/ai/targets";
import { type BoardGeometry, turnPoint } from "../core/board/geometry";
import type { DartInfo } from "../core/effects/effect";
import { type EffectPipeline, NO_EFFECTS } from "../core/effects/pipeline";
import { currentLeg, currentPlayer } from "../core/match/match";
import type { HitScorer } from "../core/match/rules";
import {
  conditionsOf,
  type PlayConfig,
  type PlayInput,
  type PlayState,
  throwParamsOf,
} from "../core/play/play";
import type { Rng } from "../core/rng";
import { PLAYER } from "../core/run/run";
import { reticleAt, stepThrower } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { type Planning, type SkillPolicy, TIMER_MARGIN_MS } from "./policy";

/**
 * The bot at the oche: it throws the player's darts through the real throw model, one fixed step
 * at a time, as a person at the keyboard would. How well it times its throws and where it aims
 * come from its skill's policy (`policy.ts`, which documents both).
 *
 * It is stateful (it remembers the dart it is lining up and a click on its way), so use one bot
 * per run. Its own randomness (reaction times) comes from its own `Rng`, so it never takes a number
 * from the game's streams: the same run seed and skill give the same run.
 */
export interface ThrowBot {
  /** What the player does this step, for the leg at the oche. */
  input(state: PlayState, config: PlayConfig): PlayInput;
}

const IDLE: PlayInput = Object.freeze({ aim: null, breathe: false, throw: false });

interface Lining {
  /**
   * Which dart: the visits finished in the leg and the darts thrown in the visit in play. A new
   * dart also starts whenever play starts aiming afresh (`phaseMs` 0).
   */
  readonly key: string;
  /** The bed it aims at. */
  readonly target: Target;
  /**
   * Where it points to hit it, on the board at rest: the bed's aim point, off by this dart's aim
   * error. The bot takes this point for the bed, so it doesn't know it is off.
   */
  readonly point: Vec2;
  /** This dart's reaction time, in milliseconds. */
  readonly reactionMs: number;
  /** When the click lands, in the dart's aiming time (`phaseMs`), once it has decided. */
  clickAtMs: number | null;
}

export function createThrowBot(policy: SkillPolicy, rng: Rng): ThrowBot {
  let lining: Lining | null = null;
  return {
    input(state, config) {
      if (state.phase !== "aiming" || currentPlayer(state.match) !== PLAYER) return IDLE;
      const leg = currentLeg(state.match);
      const visit = leg.current;
      if (visit === null) return IDLE;
      const key = `${leg.visits.length}:${visit.darts.length}`;
      if (lining === null || lining.key !== key || state.phaseMs === 0) {
        const remaining = leg.scores[PLAYER] ?? 0;
        const dartsLeft = visit.dartsAllowed - visit.darts.length;
        const info: DartInfo = {
          player: PLAYER,
          own: true,
          leg: leg.index,
          index: visit.darts.length,
          dartsAllowed: visit.dartsAllowed,
          remaining,
        };
        const scorer = pipelineOf(config).scorer(state.effects, info);
        const target = chooseTarget(policy, remaining, dartsLeft, state.geometry, scorer);
        lining = {
          key,
          target,
          point: {
            x: target.aim.x + rng.gaussian(0, policy.aimErrorMm),
            y: target.aim.y + rng.gaussian(0, policy.aimErrorMm),
          },
          reactionMs: Math.max(0, rng.gaussian(policy.reactionMs, policy.reactionJitterMs)),
          clickAtMs: null,
        };
      }
      return aimAndRelease(policy, lining, state, config);
    },
  };
}

function pipelineOf(config: PlayConfig): EffectPipeline {
  return config.effects ?? NO_EFFECTS;
}

/** One step of lining up `lining`'s dart: where to point, whether to breathe, whether to click. */
function aimAndRelease(
  policy: SkillPolicy,
  lining: Lining,
  state: PlayState,
  config: PlayConfig,
): PlayInput {
  const conditions = conditionsOf(state, config);
  const params = throwParamsOf(state, config);
  // Where the bed will be when a dart released now sticks: ahead of a turning board.
  const turnAt = (delayMs: number): number =>
    state.spinDeg + (conditions.spinDegPerS * (delayMs + config.flightMs)) / 1000;
  const aim = turnPoint(lining.point, turnAt(0));
  const now = state.phaseMs;
  const breatheHeld = (distance: number): boolean => {
    switch (policy.breathe) {
      case "never":
        return false;
      case "always":
        return true;
      case "near":
        return lining.clickAtMs !== null || distance <= policy.breatheWithinMm;
    }
  };

  const reticle = reticleAt(state.thrower, params, state.aim);
  const distanceNow = Math.hypot(reticle.x - aim.x, reticle.y - aim.y);
  if (lining.clickAtMs !== null) {
    return { aim, breathe: breatheHeld(distanceNow), throw: now >= lining.clickAtMs };
  }

  // Judge the distance where the reticle will be after the share of the reaction time it reads ahead.
  const aheadMs = policy.reactionMs * policy.anticipation;
  const breathe = breatheHeld(distanceNow);
  const ahead =
    aheadMs > 0
      ? reticleAt(stepThrower(state.thrower, params, breathe, aheadMs), params, state.aim)
      : reticle;
  const there = aheadMs > 0 ? turnPoint(lining.point, turnAt(aheadMs)) : aim;
  const distance = Math.hypot(ahead.x - there.x, ahead.y - there.y);

  const visit = currentLeg(state.match).current;
  const dartsLeft = visit === null ? 1 : visit.dartsAllowed - visit.darts.length;
  const timeLeft = conditions.visitTimeMs - state.visitClockMs;
  const late = timeLeft - lining.reactionMs <= TIMER_MARGIN_MS * dartsLeft;
  const waited = now / policy.patienceMs;
  const tolerance = policy.toleranceMm * (1 + policy.relax * waited);
  if (late || distance <= tolerance) {
    lining.clickAtMs = now + lining.reactionMs;
    return { aim, breathe, throw: lining.reactionMs <= 0 };
  }
  return { aim, breathe, throw: false };
}

/**
 * Where the bot aims its next dart, on the board at rest, by its policy's `planning` (see
 * `policy.ts`), with `remaining` to go and `dartsLeft` in the visit. `scorer` is how the leg's
 * effects score each bed for this dart.
 */
export function chooseTarget(
  policy: Pick<SkillPolicy, "planning" | "aimSigmaMm">,
  remaining: number,
  dartsLeft: number,
  geometry: BoardGeometry,
  scorer: HitScorer,
): Target {
  const planning: Planning = policy.planning;
  if (planning === "smart") {
    const sigma = policy.aimSigmaMm;
    return chooseAim(remaining, dartsLeft, geometry, { scoring: sigma, finishing: sigma }, scorer)
      .target;
  }
  const route =
    planning === "naive"
      ? findCheckout(remaining, dartsLeft, geometry)
      : findCheckout(remaining, dartsLeft, geometry, scorer);
  return route?.darts[0] ?? treble20(geometry);
}

/** The treble 20 wherever the board has it, or its first treble, or its first bed. */
function treble20(geometry: BoardGeometry): Target {
  const targets = boardTargets(geometry);
  const found =
    targets.find((t) => t.label === "T20") ?? targets.find((t) => t.bed === "treble") ?? targets[0];
  if (found === undefined) throw new Error("the board has nothing to aim at");
  return found;
}
