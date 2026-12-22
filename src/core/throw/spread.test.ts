import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../board/geometry";
import { createRng } from "../rng";
import type { Vec2 } from "../vec2";
import {
  DEFAULT_THROW_PARAMS,
  releaseDart,
  startThrower,
  stepThrower,
  type ThrowParams,
} from "./thrower";

/**
 * The statistics of the throw: how widely darts land around a fixed aim point.
 *
 * Each sample is one visit's first dart, thrown by a player who holds the aim still and lets go
 * at a random moment. The seeds are fixed, so every run computes exactly the same numbers. The
 * sample sizes keep the sampling error to a few percent, far inside the margins asserted, so a
 * change to the seeds wouldn't flip a result either.
 */

const STEP = 1000 / 60;
const AIM: Vec2 = { x: 0, y: 103 };
const GEOMETRY = createBoardGeometry();
const SAMPLES = 1500;

interface Spread {
  /** Root mean square distance from the aim, in millimetres. */
  readonly rms: number;
  readonly meanX: number;
  readonly meanY: number;
  /** Shares of landings within one and two scatter σ on the x axis. */
  readonly within: (k: number) => number;
}

/**
 * Throws `SAMPLES` darts. Each visit holds the breathe key from its start when `breathe` is set,
 * and releases at a time drawn evenly from `releaseMs`.
 */
function spread(
  params: ThrowParams,
  seed: string,
  breathe: boolean,
  releaseMs: readonly [number, number],
): Spread {
  const rng = createRng(seed);
  const landings: Vec2[] = [];
  for (let i = 0; i < SAMPLES; i++) {
    let s = startThrower(params, rng);
    const steps = Math.round((releaseMs[0] + rng.next() * (releaseMs[1] - releaseMs[0])) / STEP);
    for (let k = 0; k < steps; k++) s = stepThrower(s, params, breathe, STEP);
    landings.push(releaseDart(s, params, AIM, rng, GEOMETRY).landing);
  }
  const dx = landings.map((p) => p.x - AIM.x);
  const dy = landings.map((p) => p.y - AIM.y);
  const mean = (v: number[]): number => v.reduce((a, b) => a + b, 0) / v.length;
  return {
    rms: Math.sqrt(mean(dx.map((x, i) => x * x + (dy[i] ?? 0) ** 2))),
    meanX: mean(dx),
    meanY: mean(dy),
    within: (k) => dx.filter((x) => Math.abs(x) <= k * params.scatterMm).length / dx.length,
  };
}

const withAmplitude = (amplitudeMm: number): ThrowParams => ({
  ...DEFAULT_THROW_PARAMS,
  sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm },
});

// Release between 0.4 s and 1.6 s into the visit: after a held breath has settled (220 ms) and
// before the default budget (1.8 s) runs out, so with and without a breath see the same times.
const WINDOW = [400, 1600] as const;

describe("landing spread", () => {
  it("is wider with more sway", () => {
    const amplitudes = [12, 24, 48, 96];
    const spreads = amplitudes.map((a) => spread(withAmplitude(a), "spread:sway", false, WINDOW));
    for (let i = 1; i < spreads.length; i++) {
      const [wider, narrower] = [spreads[i], spreads[i - 1]];
      if (!wider || !narrower) throw new Error("missing sample");
      // Doubling the sway should nearly double the spread. 1.5× leaves room for the scatter.
      expect(
        wider.rms / narrower.rms,
        `amplitude ${amplitudes[i]} vs ${amplitudes[i - 1]}`,
      ).toBeGreaterThan(1.5);
    }
  });

  it("is narrower with a held breath", () => {
    for (const seed of ["spread:breathe-1", "spread:breathe-2"]) {
      const free = spread(DEFAULT_THROW_PARAMS, seed, false, WINDOW);
      const steady = spread(DEFAULT_THROW_PARAMS, seed, true, WINDOW);
      // A settled breath leaves 28% of the sway. With the scatter, the spread should fall to
      // under 40%. Asserting under 60% leaves a wide margin.
      expect(steady.rms / free.rms).toBeLessThan(0.6);
      expect(free.rms).toBeGreaterThan(15);
    }
  });

  it("is back to full width once the visit's breath has run out", () => {
    const { budgetMs, settleMs } = DEFAULT_THROW_PARAMS.breathe;
    // Held from the start of the visit, the breath is spent and faded by the time of release.
    const late = [budgetMs + settleMs + 100, budgetMs + 1300] as const;
    const free = spread(DEFAULT_THROW_PARAMS, "spread:spent", false, late);
    const spent = spread(DEFAULT_THROW_PARAMS, "spread:spent", true, late);
    expect(spent.rms / free.rms).toBeGreaterThan(0.85);
    expect(spent.rms / free.rms).toBeLessThan(1.15);
  });

  it("is a small Gaussian scatter around the reticle when nothing sways", () => {
    const params = withAmplitude(0);
    const s = spread(params, "spread:scatter", false, WINDOW);
    const sigma = params.scatterMm;
    // Two axes of σ give an RMS distance of σ√2, centred on the aim.
    expect(s.rms / (sigma * Math.SQRT2)).toBeGreaterThan(0.93);
    expect(s.rms / (sigma * Math.SQRT2)).toBeLessThan(1.07);
    expect(Math.abs(s.meanX)).toBeLessThan(sigma * 0.1);
    expect(Math.abs(s.meanY)).toBeLessThan(sigma * 0.1);
    // A normal distribution has 68.3% within 1σ and 95.4% within 2σ.
    expect(s.within(1)).toBeGreaterThan(0.64);
    expect(s.within(1)).toBeLessThan(0.72);
    expect(s.within(2)).toBeGreaterThan(0.93);
    expect(s.within(2)).toBeLessThan(0.975);
    // And it is small next to the default sway.
    const swaying = spread(DEFAULT_THROW_PARAMS, "spread:scatter", false, WINDOW);
    expect(s.rms * 3).toBeLessThan(swaying.rms);
  });
});
