import type { BoardGeometry } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import type { Rng } from "../rng";
import type { Vec2 } from "../vec2";
import { createSwayPattern, type SwayParams, type SwayPattern, swayOffset } from "./sway";

/**
 * The player's throw: sway, breathe and release.
 *
 * - The reticle is the aim point plus the sway offset (`sway.ts`), scaled down while the player
 *   holds their breath.
 * - **Breathe** steadies the hand. While the key is held, the breath settles in over `settleMs`,
 *   taking `damping` of the sway's size and `slowing` of its tempo away. Holding drains the
 *   visit's breath budget. Once it is empty, or the key is let go, the steadiness fades out over
 *   `settleMs` again. The budget refills at the start of each visit, and the player can split it
 *   across as many holds as they like.
 * - **Release** lands the dart at the reticle plus a small Gaussian scatter, then `hitTest` scores
 *   it.
 *
 * Everything moves in the fixed steps of the game clock and draws its randomness from the run's
 * `Rng`, so a visit replays exactly from the seed and the inputs. `ThrowParams` is plain data, so
 * upgrades and hazards can change it between steps.
 */

export interface BreatheParams {
  /** Share of the sway's size a settled breath takes away, from 0 to 1. */
  readonly damping: number;
  /** Share of the sway's tempo a settled breath takes away, from 0 to 1. */
  readonly slowing: number;
  /** How long the player can hold their breath in one visit, in milliseconds. */
  readonly budgetMs: number;
  /** How long a breath takes to settle in, and to fade out again, in milliseconds. */
  readonly settleMs: number;
}

export interface ThrowParams {
  readonly sway: SwayParams;
  readonly breathe: BreatheParams;
  /** Standard deviation of the release scatter on each axis, in millimetres. */
  readonly scatterMm: number;
}

/**
 * The starting hand. The sway drifts across about a segment's width at the treble, a settled
 * breath shrinks it to under a third, and the scatter is small next to both, so where the dart
 * lands is decided by when the player lets go.
 */
export const DEFAULT_THROW_PARAMS: ThrowParams = Object.freeze({
  sway: Object.freeze({ amplitudeMm: 36, frequencyHz: 0.32 }),
  breathe: Object.freeze({ damping: 0.72, slowing: 0.45, budgetMs: 1800, settleMs: 220 }),
  scatterMm: 3.2,
});

export interface BreathState {
  /** How settled the breath is, from 0 (not held) to 1 (fully settled). */
  readonly steadiness: number;
  /** Breath left in this visit, in milliseconds. */
  readonly leftMs: number;
}

export interface ThrowerState {
  readonly pattern: SwayPattern;
  /** Seconds of sway time. It runs with the clock, and slower while a breath is held. */
  readonly swayTimeS: number;
  readonly breath: BreathState;
}

/** A released dart. */
export interface Release {
  /** Where the reticle was at the moment of release. */
  readonly reticle: Vec2;
  /** Where the dart lands: the reticle plus the scatter. */
  readonly landing: Vec2;
  readonly hit: Hit;
}

/** Throws a `RangeError` for parameters the model can't use. */
export function assertThrowParams(p: ThrowParams): void {
  assertRange(p.sway.amplitudeMm, 0, Number.POSITIVE_INFINITY, "sway amplitude");
  assertRange(p.sway.frequencyHz, 0, Number.POSITIVE_INFINITY, "sway frequency");
  assertRange(p.breathe.damping, 0, 1, "breathe damping");
  assertRange(p.breathe.slowing, 0, 1, "breathe slowing");
  assertRange(p.breathe.budgetMs, 0, Number.POSITIVE_INFINITY, "breath budget");
  if (!(p.breathe.settleMs > 0) || !Number.isFinite(p.breathe.settleMs)) {
    throw new RangeError(`breath settle time must be finite and above 0: ${p.breathe.settleMs}`);
  }
  assertRange(p.scatterMm, 0, Number.POSITIVE_INFINITY, "release scatter");
}

/** The thrower at the start of a visit: a new sway pattern from `rng` and a full breath. */
export function startThrower(params: ThrowParams, rng: Rng): ThrowerState {
  assertThrowParams(params);
  return {
    pattern: createSwayPattern(rng),
    swayTimeS: 0,
    breath: { steadiness: 0, leftMs: params.breathe.budgetMs },
  };
}

/** Moves the thrower on by `dtMs`, with the breathe key held or not over the whole step. */
export function stepThrower(
  state: ThrowerState,
  params: ThrowParams,
  breatheHeld: boolean,
  dtMs: number,
): ThrowerState {
  if (!Number.isFinite(dtMs) || dtMs < 0) {
    throw new RangeError(`a step needs a finite, non-negative time: ${dtMs}`);
  }
  const { breathe } = params;
  const holding = breatheHeld && state.breath.leftMs > 0;
  const leftMs = holding ? Math.max(0, state.breath.leftMs - dtMs) : state.breath.leftMs;
  const change = dtMs / breathe.settleMs;
  const steadiness = holding
    ? Math.min(1, state.breath.steadiness + change)
    : Math.max(0, state.breath.steadiness - change);
  // The tempo of this step uses the steadiness it starts with, so the sway clock never jumps.
  const tempo = 1 - breathe.slowing * state.breath.steadiness;
  return {
    pattern: state.pattern,
    swayTimeS: state.swayTimeS + (dtMs / 1000) * tempo,
    breath: { steadiness, leftMs },
  };
}

/** How much of the sway's size is left: 1 without a breath, `1 - damping` with a settled one. */
export function swayScale(state: ThrowerState, params: ThrowParams): number {
  return 1 - params.breathe.damping * state.breath.steadiness;
}

/** Where the reticle is: the aim point plus the scaled sway offset. */
export function reticleAt(state: ThrowerState, params: ThrowParams, aim: Vec2): Vec2 {
  const offset = swayOffset(state.pattern, params.sway, state.swayTimeS);
  const scale = swayScale(state, params);
  return { x: aim.x + offset.x * scale, y: aim.y + offset.y * scale };
}

/**
 * Releases a dart aimed at `aim`: it lands at the reticle plus a Gaussian scatter drawn from
 * `rng` (two numbers), and `geometry` scores it.
 */
export function releaseDart(
  state: ThrowerState,
  params: ThrowParams,
  aim: Vec2,
  rng: Rng,
  geometry: BoardGeometry,
): Release {
  const reticle = reticleAt(state, params, aim);
  const landing = {
    x: reticle.x + rng.gaussian(0, params.scatterMm),
    y: reticle.y + rng.gaussian(0, params.scatterMm),
  };
  return { reticle, landing, hit: hitTest(landing, geometry) };
}

function assertRange(value: number, min: number, max: number, what: string): void {
  if (!Number.isFinite(value) || value < min || value > max) {
    const range = max === Number.POSITIVE_INFINITY ? `at least ${min}` : `from ${min} to ${max}`;
    throw new RangeError(`${what} must be finite and ${range}: ${value}`);
  }
}
