import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../board/geometry";
import { hitTest } from "../board/hit-test";
import { createRng } from "../rng";
import { expectedOver, expectedScore, sampleLanding } from "./scatter";

const board = createBoardGeometry();
const T20 = { x: 0, y: 103 };
const D20 = { x: 0, y: 166 };
const BULL = { x: 0, y: 0 };

function meanAndStdDev(values: readonly number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1);
  return { mean, sd: Math.sqrt(variance) };
}

describe("sampleLanding", () => {
  it("adds two Gaussian draws to the aim point, x first", () => {
    const expected = createRng("landing");
    const dx = expected.gaussian(0, 12);
    const dy = expected.gaussian(0, 12);
    expect(sampleLanding(T20, 12, createRng("landing"))).toEqual({ x: dx, y: 103 + dy });
  });

  it("spreads the landing points with standard deviation σ on each axis", () => {
    const rng = createRng("spread");
    const points = Array.from({ length: 20000 }, () => sampleLanding(T20, 9, rng));
    const x = meanAndStdDev(points.map((p) => p.x));
    const y = meanAndStdDev(points.map((p) => p.y));
    // The standard error of the mean is 9 / √20000 ≈ 0.064 mm, and of the sd about 0.045 mm.
    expect(Math.abs(x.mean)).toBeLessThan(0.3);
    expect(Math.abs(y.mean - 103)).toBeLessThan(0.3);
    expect(Math.abs(x.sd - 9)).toBeLessThan(0.25);
    expect(Math.abs(y.sd - 9)).toBeLessThan(0.25);
  });

  it("lands on the aim point with σ of 0, and rejects a negative σ", () => {
    expect(sampleLanding(D20, 0, createRng("zero"))).toEqual(D20);
    expect(() => sampleLanding(D20, -1, createRng("neg"))).toThrow(RangeError);
    expect(() => sampleLanding(D20, Number.NaN, createRng("nan"))).toThrow(RangeError);
  });
});

describe("expectedScore", () => {
  it("agrees with random sampling", () => {
    const rng = createRng("quadrature");
    for (const sigma of [4, 15, 35]) {
      for (const aim of [T20, D20, BULL]) {
        const scores = Array.from(
          { length: 50000 },
          () => hitTest(sampleLanding(aim, sigma, rng), board).score,
        );
        const { mean, sd } = meanAndStdDev(scores);
        // Four standard errors of the sampled mean, plus 0.1 for the quadrature's own error.
        const tolerance = (4 * sd) / Math.sqrt(scores.length) + 0.1;
        expect(Math.abs(expectedScore(aim, sigma, board) - mean), `σ ${sigma}`).toBeLessThan(
          tolerance,
        );
      }
    }
  });

  it("is the score of the aim point with σ of 0", () => {
    expect(expectedScore(T20, 0, board)).toBe(60);
    expect(expectedOver(D20, 0, board, (hit) => (hit.ring === "double" ? 1 : 0))).toBe(1);
  });

  it("falls as the scatter grows around T20", () => {
    const values = [1, 5, 10, 20, 40].map((sigma) => expectedScore(T20, sigma, board));
    for (let i = 1; i < values.length; i++) {
      expect(values[i]).toBeLessThan(values[i - 1] ?? Number.POSITIVE_INFINITY);
    }
  });
});
