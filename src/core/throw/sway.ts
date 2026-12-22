import type { Rng } from "../rng";
import type { Vec2 } from "../vec2";

/**
 * The sway of the player's hand: an offset from the aim point that drifts by itself.
 *
 * Each axis is a sum of a few sine waves at unrelated frequency ratios, with phases and small
 * ratio changes drawn from the run's `Rng` at the start of every visit. The sum never repeats
 * within a visit and reads as smooth noise: a slow drift, a faster wander on top and a faint
 * tremor. The x and y axes use different ratios, so the reticle traces loops rather than lines.
 *
 * The pattern holds only the shape. `SwayParams` scale it in size and speed, so effects can make
 * the sway wider or faster without changing its shape.
 */
export interface SwayParams {
  /**
   * How far the sway can take the reticle from the aim point on each axis, in millimetres. All
   * waves at their peak together reach exactly this. Typical offsets are about half of it.
   */
  readonly amplitudeMm: number;
  /** Tempo of the slowest wave, in cycles per second. The other waves are faster in proportion. */
  readonly frequencyHz: number;
}

/** One sine wave of a sway pattern. */
export interface SwayWave {
  /** Frequency as a multiple of `SwayParams.frequencyHz`. */
  readonly ratio: number;
  /** Share of the amplitude. The weights of an axis add up to 1. */
  readonly weight: number;
  /** Phase in radians. */
  readonly phase: number;
}

/** The shape of one visit's sway. */
export interface SwayPattern {
  readonly x: readonly SwayWave[];
  readonly y: readonly SwayWave[];
}

/**
 * The waves each axis sums, before the per-visit changes: the drift, the wander, a quicker
 * wobble and a faint tremor. The y axis runs a little slower than x.
 */
const WAVES: readonly { readonly ratio: number; readonly weight: number }[] = [
  { ratio: 1, weight: 1 },
  { ratio: 1.73, weight: 0.5 },
  { ratio: 2.91, weight: 0.25 },
  { ratio: 6.37, weight: 0.07 },
];
const Y_TEMPO = 0.83;
/** How far a visit may move each wave's ratio either way, as a share of it. */
const RATIO_JITTER = 0.12;

/** Draws a new sway pattern, taking two numbers from `rng` for each wave of each axis. */
export function createSwayPattern(rng: Rng): SwayPattern {
  const total = WAVES.reduce((sum, w) => sum + w.weight, 0);
  const axis = (tempo: number): SwayWave[] =>
    WAVES.map((w) => ({
      ratio: w.ratio * tempo * (1 + (rng.next() * 2 - 1) * RATIO_JITTER),
      weight: w.weight / total,
      phase: rng.next() * 2 * Math.PI,
    }));
  const x = axis(1);
  const y = axis(Y_TEMPO);
  return { x, y };
}

/**
 * The sway offset in millimetres at `timeS` seconds of sway time. It is continuous in time, zero
 * when the amplitude is zero, and never more than the amplitude on either axis.
 */
export function swayOffset(pattern: SwayPattern, params: SwayParams, timeS: number): Vec2 {
  const cycles = params.frequencyHz * timeS;
  const axis = (waves: readonly SwayWave[]): number => {
    let sum = 0;
    for (const w of waves) sum += w.weight * Math.sin(2 * Math.PI * w.ratio * cycles + w.phase);
    return sum * params.amplitudeMm;
  };
  return { x: axis(pattern.x), y: axis(pattern.y) };
}
