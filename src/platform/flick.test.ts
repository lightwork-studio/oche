import { describe, expect, it } from "vitest";
import { MOUSE_PUSH } from "./controls";
import { CLEAN_LEAN, CLEAN_MS, type Flick, flickResult, readFlick, type Sample } from "./flick";

interface Push {
  /** How long the whole push takes, in milliseconds. */
  readonly ms: number;
  readonly leanDeg?: number;
  /** How far it goes, in window heights. */
  readonly length?: number;
  /** How far the hand draws back first. */
  readonly back?: number;
  /** How long the hand rests at the bottom, with a mouse that says nothing meanwhile. */
  readonly restMs?: number;
}

/** Where a hand is through a push: it speeds up and slows down again, as a hand does. */
function handAt(push: Push, ms: number): { x: number; y: number } {
  const { length = 0.2, leanDeg = 0, back = 0.1, restMs = 0 } = push;
  const lean = (leanDeg * Math.PI) / 180;
  const ease = (t: number): number => {
    const c = Math.min(1, Math.max(0, t));
    return c * c * (3 - 2 * c);
  };
  const drawn = -back * ease(ms / 200);
  const pushed = length * ease((ms - 200 - restMs) / push.ms);
  return { x: pushed * Math.sin(lean), y: drawn + pushed * Math.cos(lean) };
}

/** What a mouse that reports every `everyMs` tells of the push, moving `scale` times as far on screen. */
function record(
  push: Push,
  everyMs = 8,
  scale = 1,
  phase = 0,
): { samples: Sample[]; endMs: number } {
  const endMs = 200 + (push.restMs ?? 0) + push.ms;
  const samples: Sample[] = [{ x: 0.5, y: -0.4, atMs: 0 }];
  for (let ms = phase; ms < endMs + everyMs; ms += everyMs) {
    const at = handAt(push, Math.min(ms, endMs));
    const next = { x: 0.5 + at.x * scale, y: -0.4 + at.y * scale, atMs: ms };
    const last = samples.at(-1);
    if (last !== undefined && last.x === next.x && last.y === next.y) continue;
    samples.push(next);
  }
  return { samples, endMs };
}

const read = (push: Push, everyMs?: number, scale?: number, phase?: number): Flick | null => {
  const { samples, endMs } = record(push, everyMs, scale, phase);
  return readFlick(samples, MOUSE_PUSH, endMs + 10);
};
const thrown = (push: Push, everyMs?: number, scale?: number, phase?: number) => {
  const flick = read(push, everyMs, scale, phase);
  if (flick === null) throw new Error("no throw");
  return flickResult(flick);
};

describe("a flick", () => {
  it("that is quick and straight sends the dart exactly where the reticle is", () => {
    for (const ms of [60, 100, 160, 220]) {
      for (const leanDeg of [-9, 0, 9]) {
        expect(thrown({ ms, leanDeg }), `${ms} ms, ${leanDeg}°`).toEqual({
          push: { x: expect.closeTo(0, 9), y: expect.closeTo(0, 9) },
          speed: "clean",
          side: "clean",
        });
      }
    }
  });

  it("drops the dart when it is slow, and further the slower it is", () => {
    const drops = [320, 400, 600].map((ms) => thrown({ ms }));
    expect(drops.map((d) => d.speed)).toEqual(["soft", "soft", "soft"]);
    const [a = 0, b = 0, c = 0] = drops.map((d) => d.push.y);
    expect(a).toBeLessThan(0);
    expect(b).toBeLessThan(a);
    expect(c).toBeLessThan(b);
  });

  it("has the dart climb when it is a jerk", () => {
    const { speed, push } = flickResult({ leanDeg: 0, tookMs: 5 });
    expect(speed).toBe("hard");
    expect(push.y).toBeCloseTo(24);
  });

  it("sends the dart to the side it leans to", () => {
    expect(thrown({ ms: 120, leanDeg: 20 })).toMatchObject({ side: "right", speed: "clean" });
    expect(thrown({ ms: 120, leanDeg: 20 }).push.x).toBeCloseTo(22, 0);
    expect(thrown({ ms: 120, leanDeg: -20 }).push.x).toBeCloseTo(-22, 0);
    expect(thrown({ ms: 120, leanDeg: 30 }).push.x).toBeCloseTo(44, 0);
  });

  it("changes nothing suddenly at the edges of a clean one", () => {
    const at = (leanDeg: number, tookMs: number) => flickResult({ leanDeg, tookMs }).push;
    expect(Math.abs(at(CLEAN_LEAN + 0.5, 80).x)).toBeLessThan(2);
    expect(Math.abs(at(0, CLEAN_MS.max + 2).y)).toBeLessThan(1);
    expect(Math.abs(at(0, CLEAN_MS.min - 1).y)).toBeLessThan(2);
  });

  it("flies the same at every mouse speed and window size", () => {
    for (const push of [{ ms: 120, leanDeg: 18 }, { ms: 420 }, { ms: 300, leanDeg: -25 }]) {
      const usual = thrown(push);
      for (const scale of [0.3, 0.5, 2, 4]) {
        const other = thrown(push, 8, scale);
        expect(other.push.x, `×${scale}`).toBeCloseTo(usual.push.x, 5);
        expect(other.push.y, `×${scale}`).toBeCloseTo(usual.push.y, 5);
      }
    }
  });

  it("flies the same at every report rate, to a few millimetres at the slowest", () => {
    for (const push of [
      { ms: 120, leanDeg: 18 },
      { ms: 420 },
      { ms: 300, leanDeg: -25 },
      { ms: 60, leanDeg: 5 },
    ]) {
      const usual = thrown(push, 1);
      for (const [everyMs, within] of [
        [2, 0.5],
        [8, 1.5],
        [1000 / 60, 4],
      ] as const) {
        for (const phase of [0, everyMs / 3, everyMs / 2]) {
          const other = thrown(push, everyMs, 1, phase);
          const off = Math.hypot(other.push.x - usual.push.x, other.push.y - usual.push.y);
          expect(off, `every ${everyMs} ms, ${JSON.stringify(push)}`).toBeLessThan(within);
        }
      }
    }
  });

  it("doesn't count the time the hand waits before it", () => {
    expect(thrown({ ms: 120, restMs: 900 })).toEqual(thrown({ ms: 120 }));
    // Nor how far it was drawn back, if at all.
    expect(thrown({ ms: 120, back: 0 }).speed).toBe("clean");
    expect(thrown({ ms: 120, back: 0.3 }).speed).toBe("clean");
  });

  it("goes soft when the hand stops before it lets go", () => {
    const { samples, endMs } = record({ ms: 120 });
    const held = (ms: number) => readFlick(samples, MOUSE_PUSH, endMs + ms);
    expect(flickResult(held(60) ?? { leanDeg: 0, tookMs: 0 }).speed).toBe("clean");
    expect(flickResult(held(500) ?? { leanDeg: 0, tookMs: 0 }).speed).toBe("soft");
  });

  it("is no throw when it is short, goes down or to the side, or is drawn back again", () => {
    expect(read({ ms: 100, length: 0.03, back: 0 })).toBeNull();
    expect(read({ ms: 100, leanDeg: 75 })).toBeNull();
    expect(read({ ms: 100, leanDeg: 180 })).toBeNull();
    expect(readFlick([], MOUSE_PUSH, 0)).toBeNull();
    const { samples, endMs } = record({ ms: 100 });
    const back = [1, 2, 3, 4].map((i) => ({
      x: 0.5,
      y: (samples.at(-1)?.y ?? 0) - i * 0.05,
      atMs: endMs + i * 20,
    }));
    expect(readFlick([...samples, ...back], MOUSE_PUSH, endMs + 100)).toBeNull();
  });

  it("is only the last push of several", () => {
    const first = record({ ms: 100, leanDeg: 30 });
    const second = record({ ms: 100, leanDeg: 0 });
    const from = first.samples.at(-1) ?? { x: 0, y: 0, atMs: 0 };
    const joined = [
      ...first.samples,
      ...second.samples.map((s) => ({
        x: s.x - 0.5 + from.x,
        y: s.y + 0.4 + from.y,
        atMs: s.atMs + from.atMs + 50,
      })),
    ];
    const flick = readFlick(joined, MOUSE_PUSH, from.atMs + 50 + second.endMs);
    expect(flick?.leanDeg).toBeCloseTo(0, 5);
  });

  it("isn't bent by the edge of the screen, where the pointer can only go sideways", () => {
    const { samples, endMs } = record({ ms: 120, leanDeg: 8 }, 8);
    const edge = -0.4 + 0.05;
    const cut = samples.map((s) => (s.y > edge ? { ...s, y: edge, x: s.x + 0.02 } : s));
    // The way up to the edge leans as the push does.
    expect(Math.abs(readFlick(cut, MOUSE_PUSH, endMs)?.leanDeg ?? 99)).toBeLessThan(20);
  });
});
