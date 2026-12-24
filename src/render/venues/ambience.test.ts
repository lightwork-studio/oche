import { describe, expect, it } from "vitest";
import {
  cameraFlash,
  FLASH_SLOT_MS,
  FROST_CYCLE_MS,
  fireWaver,
  frost,
  lodgeSeconds,
  SMOKE_LOOP_MS,
  SWEEP_LOOP_MS,
  smoke,
  sweep,
  swell,
} from "./ambience";

const STEP = 1000 / 60;
/** Ten minutes of 60 Hz steps. */
const TIMES = Array.from({ length: 36_000 }, (_, i) => i * STEP);

/** How far a signal ranges, and the most it moves in one step. */
function motion(signal: (timeMs: number) => number): { range: number; step: number } {
  let low = Number.POSITIVE_INFINITY;
  let high = Number.NEGATIVE_INFINITY;
  let step = 0;
  let last = signal(0);
  for (const t of TIMES) {
    const v = signal(t);
    low = Math.min(low, v);
    high = Math.max(high, v);
    step = Math.max(step, Math.abs(v - last));
    last = v;
  }
  return { range: high - low, step };
}

describe("the venues' signature hazards", () => {
  const signals: [string, (t: number, reduced: boolean) => number, low: number, high: number][] = [
    ["the smoke's density", (t, r) => smoke(t, r).density, 0, 1],
    ["the swell", swell, -1, 1],
    ["the frost", frost, 0, 1],
    ["the left follow spot", (t, r) => sweep(t, r)[0], -1, 1],
    ["the right follow spot", (t, r) => sweep(t, r)[1], -1, 1],
  ];

  it.each(signals)("%s stays in its range and moves smoothly", (_, signal, low, high) => {
    for (const reduced of [false, true]) {
      for (const t of TIMES) {
        const v = signal(t, reduced);
        expect(v >= low && v <= high, `${v} at ${t} ms`).toBe(true);
      }
      expect(motion((t) => signal(t, reduced)).step).toBeLessThan(0.03);
    }
  });

  it.each(signals)("%s calms down with reduced motion", (_, signal) => {
    const full = motion((t) => signal(t, false));
    const calm = motion((t) => signal(t, true));
    expect(full.range).toBeGreaterThan(0.3);
    expect(calm.range).toBeLessThan(full.range * 0.6);
    expect(calm.step).toBeLessThan(full.step * 0.6);
  });

  it("lets the lodge's fire waver less and more slowly with reduced motion, and its snow fall slower", () => {
    const full = motion((t) => fireWaver(t, false));
    const calm = motion((t) => fireWaver(t, true));
    expect(full.range).toBeLessThanOrEqual(2);
    expect(calm.range).toBeLessThan(full.range / 2);
    expect(calm.step).toBeLessThan(full.step / 5);
    expect(lodgeSeconds(10_000, true)).toBeLessThan(lodgeSeconds(10_000, false) / 3);
  });

  it("lets the smoke drift a quarter as fast with reduced motion", () => {
    const [full, calm] = [smoke(10_000, false).drift[0], smoke(10_000, true).drift[0]];
    expect(full).toBeGreaterThan(0);
    expect(calm).toBeCloseTo(full / 4, 9);
  });

  it("brings the smoke round to the same picture, so its thickest moment is known", () => {
    for (const t of [0, 7300, 157_500]) {
      const [before, after] = [smoke(t, false), smoke(t + SMOKE_LOOP_MS, false)];
      expect(after.density).toBeCloseTo(before.density, 9);
      after.drift.forEach((drift, layer) => {
        // Whole widths across, and as it rises half as far, whole heights up.
        const widths = drift - (before.drift[layer] ?? 0);
        expect(Math.abs(widths)).toBeGreaterThan(1);
        expect(widths / 2).toBeCloseTo(Math.round(widths / 2), 9);
      });
    }
  });

  it("brings the follow spots round to the same picture too", () => {
    for (const t of [0, 2900, 11_000]) {
      const [before, after] = [sweep(t, false), sweep(t + SWEEP_LOOP_MS, false)];
      after.forEach((at, i) => {
        expect(at).toBeCloseTo(before[i] ?? Number.NaN, 9);
      });
    }
  });

  it("keeps the follow spots off the board with reduced motion", () => {
    // They cross it at 0. The left spot rests to the left, the right one to the right.
    expect(TIMES.every((t) => sweep(t, true)[0] <= -0.8 && sweep(t, true)[1] >= 0.8)).toBe(true);
  });

  it("creeps the frost in slowly, right across, and thaws it again", () => {
    const over = Array.from({ length: 401 }, (_, i) => frost((i / 400) * FROST_CYCLE_MS, false));
    expect(Math.max(...over)).toBeGreaterThan(0.99);
    expect(Math.min(...over)).toBeLessThan(0.35);
    expect(frost(0, false)).toBeCloseTo(frost(FROST_CYCLE_MS, false), 9);
  });
});

describe("the camera flashes", () => {
  it("go off now and then, at most twice in any second", () => {
    const starts: number[] = [];
    let lit = false;
    for (const t of TIMES) {
      const now = cameraFlash(t, false) !== null;
      if (now && !lit) starts.push(t);
      lit = now;
    }
    expect(starts.length).toBeGreaterThan(200);
    for (let i = 2; i < starts.length; i++) {
      expect((starts[i] ?? 0) - (starts[i - 2] ?? 0)).toBeGreaterThan(1000);
    }
  });

  it("swell and fade from one seat, never in a single frame", () => {
    let last = 0;
    const seats = new Map<number, Set<string>>();
    for (const t of TIMES) {
      const flash = cameraFlash(t, false);
      const power = flash?.power ?? 0;
      expect(Math.abs(power - last)).toBeLessThan(0.2);
      last = power;
      if (flash === null) continue;
      const slot = Math.floor(t / FLASH_SLOT_MS);
      const seen = seats.get(slot) ?? new Set();
      seats.set(slot, seen.add(flash.seat.join()));
    }
    for (const seen of seats.values()) expect(seen.size).toBe(1);
    expect(new Set([...seats.values()].flatMap((s) => [...s])).size).toBe(seats.size);
  });

  it("never go off with reduced motion", () => {
    expect(TIMES.every((t) => cameraFlash(t, true) === null)).toBe(true);
  });
});
