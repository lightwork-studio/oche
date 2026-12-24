import type { BoardGeometry } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import { createHitTester } from "../board/hit-tester";
import type { Rng } from "../rng";
import type { Vec2 } from "../vec2";

/**
 * Gaussian scatter around an aim point: sampling a landing point, and the exact-enough averages
 * over it that calibration and target choice need.
 *
 * Scatter is isotropic: x and y are independent normals with the same σ in millimetres. The
 * averages use a fixed quadrature rule instead of random samples, so they cost no RNG draws and
 * return the same number every time.
 */

/** Points in the quadrature rule: a Fibonacci number, so the lattice is evenly spread. */
export const QUADRATURE_POINTS = 4181;

/** One landing point: the aim plus two Gaussian draws, x first and then y. */
export function sampleLanding(aim: Vec2, sigma: number, rng: Rng): Vec2 {
  assertSigma(sigma);
  const dx = rng.gaussian(0, sigma);
  const dy = rng.gaussian(0, sigma);
  return { x: aim.x + dx, y: aim.y + dy };
}

/**
 * Offsets in units of σ, each with weight 1 / `QUADRATURE_POINTS`: a Fibonacci lattice on the
 * unit square pushed through the Box-Muller transform, a quasi-Monte Carlo rule for the standard
 * 2D normal. For darts it is far more accurate than a square grid of the same size, because the
 * board's rings and wires don't line up with it. Against a million random samples, its averages
 * are within about 0.06 points per dart for σ from 3 to 45 mm.
 */
const OFFSETS: readonly Vec2[] = (() => {
  const golden = (Math.sqrt(5) - 1) / 2;
  return Array.from({ length: QUADRATURE_POINTS }, (_, i) => {
    const r = Math.sqrt(-2 * Math.log((i + 0.5) / QUADRATURE_POINTS));
    const angle = 2 * Math.PI * ((i * golden) % 1);
    return { x: r * Math.cos(angle), y: r * Math.sin(angle) };
  });
})();

/**
 * The average of `value(hit)` over darts aimed at `aim` with scatter σ, by the quadrature rule
 * above. σ of 0 means the dart lands on the aim point.
 */
export function expectedOver(
  aim: Vec2,
  sigma: number,
  geometry: BoardGeometry,
  value: (hit: Hit) => number,
): number {
  assertSigma(sigma);
  if (sigma === 0) return value(hitTest(aim, geometry));
  const hitAt = createHitTester(geometry);
  let sum = 0;
  for (const o of OFFSETS) sum += value(hitAt(aim.x + o.x * sigma, aim.y + o.y * sigma));
  return sum / QUADRATURE_POINTS;
}

/** The average score of a dart aimed at `aim` with scatter σ. */
export function expectedScore(aim: Vec2, sigma: number, geometry: BoardGeometry): number {
  return expectedOver(aim, sigma, geometry, (hit) => hit.score);
}

export function assertSigma(sigma: number): void {
  if (!Number.isFinite(sigma) || sigma < 0) {
    throw new RangeError(`scatter σ must be a finite number of at least 0: ${sigma}`);
  }
}
