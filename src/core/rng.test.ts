import { describe, expect, it } from "vitest";
import { createRng, createRngStream, MAX_STREAM_DRAWS } from "./rng";

describe("createRng", () => {
  it("replays the same sequence for the same seed", () => {
    const a = createRng("daily-2026-12-21");
    const b = createRng("daily-2026-12-21");
    const seqA = Array.from({ length: 100 }, () => a.next());
    const seqB = Array.from({ length: 100 }, () => b.next());
    expect(seqA).toEqual(seqB);
  });

  it("keeps producing the pinned sequence, so saved seeds replay across versions", () => {
    // Changing these numbers changes every existing seed: daily runs, saves and replays.
    const rng = createRng("oche-golden");
    expect(rng.next()).toBe(0.18190209846943617);
    expect(rng.next()).toBe(0.15745546598918736);
    expect(rng.next()).toBe(0.6716263857670128);
    expect(rng.int(1, 20)).toBe(19);
    expect(rng.gaussian()).toBeCloseTo(-1.0424736831821342, 12);
  });

  it("gives different sequences for different seeds", () => {
    const a = createRng("seed-a");
    const b = createRng("seed-b");
    const seqA = Array.from({ length: 10 }, () => a.next());
    const seqB = Array.from({ length: 10 }, () => b.next());
    expect(seqA).not.toEqual(seqB);
  });

  it("keeps floats in [0, 1) and integers inside the inclusive range", () => {
    const rng = createRng("bounds");
    const seen = new Set<number>();
    for (let i = 0; i < 10_000; i++) {
      const f = rng.next();
      expect(f).toBeGreaterThanOrEqual(0);
      expect(f).toBeLessThan(1);
      const n = rng.int(1, 6);
      expect(Number.isInteger(n)).toBe(true);
      expect(n).toBeGreaterThanOrEqual(1);
      expect(n).toBeLessThanOrEqual(6);
      seen.add(n);
    }
    expect([...seen].sort()).toEqual([1, 2, 3, 4, 5, 6]);
  });

  it("rejects an empty or fractional integer range", () => {
    const rng = createRng("bad-range");
    expect(() => rng.int(5, 4)).toThrow(RangeError);
    expect(() => rng.int(0.5, 4)).toThrow(RangeError);
  });

  it("produces gaussians with roughly the requested mean and spread", () => {
    const rng = createRng("gauss");
    const n = 20_000;
    const xs = Array.from({ length: n }, () => rng.gaussian(10, 2));
    const mean = xs.reduce((s, x) => s + x, 0) / n;
    const variance = xs.reduce((s, x) => s + (x - mean) ** 2, 0) / n;
    expect(mean).toBeCloseTo(10, 1);
    expect(Math.sqrt(variance)).toBeCloseTo(2, 1);
    expect(xs.every(Number.isFinite)).toBe(true);
  });
});

describe("createRngStream", () => {
  it("gives the same numbers as createRng and counts every number drawn", () => {
    const plain = createRng("stream");
    const stream = createRngStream("stream");
    expect(stream.seed).toBe("stream");
    expect(stream.draws).toBe(0);
    expect(stream.next()).toBe(plain.next());
    expect(stream.int(1, 20)).toBe(plain.int(1, 20));
    expect(stream.gaussian(3, 2)).toBe(plain.gaussian(3, 2));
    // One for next, one for int and two for the gaussian.
    expect(stream.draws).toBe(4);
  });

  it("picks a stream up at a saved position exactly where it left off", () => {
    const first = createRngStream("resume");
    for (let i = 0; i < 37; i++) first.gaussian();
    const saved = first.draws;
    expect(saved).toBe(74);
    const resumed = createRngStream("resume", saved);
    expect(resumed.draws).toBe(saved);
    const ahead = Array.from({ length: 50 }, () => first.next());
    const again = Array.from({ length: 50 }, () => resumed.next());
    expect(again).toEqual(ahead);
    expect(resumed.draws).toBe(first.draws);
  });

  it("rejects a position that isn't a whole number in range", () => {
    for (const bad of [-1, 0.5, Number.NaN, MAX_STREAM_DRAWS + 1]) {
      expect(() => createRngStream("bad", bad)).toThrow(RangeError);
    }
  });
});
