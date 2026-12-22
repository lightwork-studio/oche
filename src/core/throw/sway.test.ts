import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import { createSwayPattern, swayOffset } from "./sway";

const PARAMS = { amplitudeMm: 30, frequencyHz: 0.4 };

describe("sway", () => {
  it("draws the same pattern from the same seed and a different one from another", () => {
    const a = createSwayPattern(createRng("sway"));
    expect(createSwayPattern(createRng("sway"))).toEqual(a);
    expect(createSwayPattern(createRng("other"))).not.toEqual(a);
  });

  it("gives each visit its own pattern from the same stream", () => {
    const rng = createRng("visits");
    const first = createSwayPattern(rng);
    const second = createSwayPattern(rng);
    expect(second).not.toEqual(first);
    expect(swayOffset(second, PARAMS, 1.3)).not.toEqual(swayOffset(first, PARAMS, 1.3));
  });

  it("stays within the amplitude on each axis and uses most of it", () => {
    const rng = createRng("bounds");
    let peak = 0;
    for (let v = 0; v < 20; v++) {
      const pattern = createSwayPattern(rng);
      for (let t = 0; t < 20; t += 0.01) {
        const o = swayOffset(pattern, PARAMS, t);
        expect(Math.abs(o.x)).toBeLessThanOrEqual(PARAMS.amplitudeMm + 1e-9);
        expect(Math.abs(o.y)).toBeLessThanOrEqual(PARAMS.amplitudeMm + 1e-9);
        peak = Math.max(peak, Math.abs(o.x), Math.abs(o.y));
      }
    }
    expect(peak).toBeGreaterThan(PARAMS.amplitudeMm * 0.75);
  });

  it("scales with the amplitude and is still with none", () => {
    const pattern = createSwayPattern(createRng("scale"));
    const one = swayOffset(pattern, PARAMS, 2.2);
    const two = swayOffset(pattern, { ...PARAMS, amplitudeMm: 60 }, 2.2);
    expect(two.x).toBeCloseTo(one.x * 2, 9);
    expect(two.y).toBeCloseTo(one.y * 2, 9);
    const still = swayOffset(pattern, { ...PARAMS, amplitudeMm: 0 }, 2.2);
    expect(Math.hypot(still.x, still.y)).toBe(0);
  });

  it("runs faster with a higher frequency", () => {
    const pattern = createSwayPattern(createRng("tempo"));
    const fast = swayOffset(pattern, { ...PARAMS, frequencyHz: 0.8 }, 1.5);
    const slow = swayOffset(pattern, PARAMS, 3);
    expect(fast.x).toBeCloseTo(slow.x, 9);
    expect(fast.y).toBeCloseTo(slow.y, 9);
  });

  it("moves smoothly: no jump between two 60 Hz steps", () => {
    const pattern = createSwayPattern(createRng("smooth"));
    let last = swayOffset(pattern, PARAMS, 0);
    let longest = 0;
    for (let i = 1; i < 600; i++) {
      const o = swayOffset(pattern, PARAMS, i / 60);
      longest = Math.max(longest, Math.hypot(o.x - last.x, o.y - last.y));
      last = o;
    }
    // A wave of weight w and frequency f moves at most 2π·f·w·A per second.
    expect(longest).toBeLessThan(3);
    expect(longest).toBeGreaterThan(0.1);
  });
});
