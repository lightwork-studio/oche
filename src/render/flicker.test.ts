import { describe, expect, it } from "vitest";
import { lightLevel, MAX_DEPTH, REDUCED_DEPTH_SHARE } from "./flicker";

const FRAME = 1000 / 60;

/** The light every millisecond for ten minutes of a leg. */
function trace(flicker: number, reducedMotion = false): number[] {
  return Array.from({ length: 600_000 }, (_, t) => lightLevel(t, flicker, reducedMotion));
}

/** The darkest moment of `light`. */
function darkest(light: readonly number[]): number {
  return light.reduce((a, b) => Math.min(a, b), 1);
}

/** When each dip starts: the light leaving full brightness. */
function dipStarts(light: readonly number[]): number[] {
  return light.flatMap((l, t) => (t > 0 && l < 1 && light[t - 1] === 1 ? [t] : []));
}

describe("the power cut's lights", () => {
  it("stay steady without a power cut", () => {
    expect(trace(0).every((l) => l === 1)).toBe(true);
  });

  it("are the same at the same moment of the leg, every time", () => {
    const once = trace(0.7);
    expect(trace(0.7)).toEqual(once);
    expect(darkest(once)).toBeLessThan(0.5);
  });

  it("dip now and then, more often the stronger the power cut", () => {
    const weak = dipStarts(trace(0.34)).length;
    const full = dipStarts(trace(1)).length;
    expect(weak).toBeGreaterThan(100);
    expect(full).toBeGreaterThan(weak);
    // About 0.6 dips a second at full strength.
    expect(full / 600).toBeGreaterThan(0.45);
    expect(full / 600).toBeLessThan(0.65);
  });

  it("never dip more than twice in any second, well under three flashes a second", () => {
    for (const flicker of [0.34, 0.68, 1]) {
      for (const reduced of [false, true]) {
        const starts = dipStarts(trace(flicker, reduced));
        starts.forEach((start, i) => {
          const next = starts[i + 2];
          if (next !== undefined) expect(next - start).toBeGreaterThan(1000);
        });
      }
    }
  });

  it("fade rather than flash: never black, and only a little change from one frame to the next", () => {
    const light = trace(1);
    expect(darkest(light)).toBeGreaterThanOrEqual(1 - MAX_DEPTH - 1e-9);
    expect(darkest(light)).toBeLessThan(1 - MAX_DEPTH + 0.05);
    let steepest = 0;
    for (let t = 0; t + FRAME < 600_000; t += 1) {
      steepest = Math.max(
        steepest,
        Math.abs(lightLevel(t + FRAME, 1, false) - lightLevel(t, 1, false)),
      );
    }
    expect(steepest).toBeLessThan(0.12);
  });

  it("only dim gently and slowly with reduced motion", () => {
    const light = trace(1, true);
    const floor = 1 - MAX_DEPTH * REDUCED_DEPTH_SHARE;
    expect(darkest(light)).toBeGreaterThanOrEqual(floor - 1e-9);
    expect(darkest(light)).toBeLessThan(floor + 0.02);
    let steepest = 0;
    for (let t = 0; t + FRAME < 600_000; t += 1) {
      steepest = Math.max(
        steepest,
        Math.abs(lightLevel(t + FRAME, 1, true) - lightLevel(t, 1, true)),
      );
    }
    expect(steepest).toBeLessThan(0.03);
  });
});
