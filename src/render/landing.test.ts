import { describe, expect, it } from "vitest";
import type { Ring } from "../core/board/hit-test";
import type { PlayEvent, ThrownDart } from "../core/play/play";
import {
  addLandings,
  type Brush,
  drawLanding,
  LANDING_MS,
  LANDING_START,
  type Landing,
  stepLandings,
} from "./landing";

const RINGS: readonly Ring[] = ["miss", "single", "double", "treble", "outer-bull", "bull"];

const landed = (ring: Ring): PlayEvent => {
  const dart: ThrownDart = {
    reticle: { x: 0, y: 0 },
    landing: { x: 10, y: 20 },
    turnDeg: 3,
    hit: { ring, segment: ring === "miss" || ring.endsWith("bull") ? null : 20, score: 0 },
    points: 0,
    stuck: true,
    outcome: "scored",
    timedOut: false,
  };
  return { type: "landed", dart, match: [], rewards: [] };
};

const mark = (ring: Ring, ageMs: number): Landing => ({
  id: 1,
  ring,
  at: { x: 0, y: 0 },
  turnDeg: 0,
  ageMs,
});

type Stroke = readonly [kind: string, ...numbers: number[]];

/** What `drawLanding` draws: each call's kind and shape, and its strengths apart. */
function drawn(m: Landing, reduced = false): { shapes: Stroke[]; alphas: number[] } {
  const shapes: Stroke[] = [];
  const alphas: number[] = [];
  const note = (alpha: number, ...shape: Stroke): void => {
    shapes.push(shape);
    alphas.push(alpha);
  };
  const brush: Brush = {
    flash: (radius, _ink, alpha) => note(alpha, "flash", radius),
    arc: (radius, width, from, sweep, _ink, alpha) =>
      note(alpha, "arc", radius, width, from, sweep),
    stroke: (x0, y0, x1, y1, width, _ink, alpha) => note(alpha, "stroke", x0, y0, x1, y1, width),
    speck: (x, y, size, turn, _ink, alpha) => note(alpha, "speck", x, y, size, turn),
  };
  drawLanding(m, brush, reduced);
  return { shapes, alphas };
}

/** How many of each kind a mark has, telling full rings from dashes. */
function kinds(ring: Ring): string {
  const names = drawn(mark(ring, 120)).shapes.map(([kind, , , , sweep]) =>
    kind !== "arc" ? kind : (sweep ?? 0) > 6 ? "ring" : "dash",
  );
  const count = (name: string): number => names.filter((n) => n === name).length;
  return ["flash", "ring", "dash", "stroke", "speck"].map((n) => `${n} ${count(n)}`).join(", ");
}

describe("landing marks", () => {
  it("mark every dart that lands, by the ring it hit, and only those", () => {
    const events: PlayEvent[] = [
      { type: "timedOut", player: 0, misses: 2, match: [], rewards: [] },
      { type: "cleared" },
    ];
    expect(addLandings(LANDING_START, events)).toBe(LANDING_START);
    const one = addLandings(LANDING_START, [landed("treble")]);
    expect(one.marks).toEqual([
      { id: 1, ring: "treble", at: { x: 10, y: 20 }, turnDeg: 3, ageMs: 0 },
    ]);
    const two = addLandings(stepLandings(one, 100), [landed("miss")]);
    expect(two.marks.map((m) => [m.id, m.ring, m.ageMs])).toEqual([
      [1, "treble", 100],
      [2, "miss", 0],
    ]);
  });

  it("have a shape of their own for every ring, whatever their colours", () => {
    const shapes = new Set(RINGS.map(kinds));
    expect(shapes.size).toBe(RINGS.length);
    expect(kinds("double")).toContain("ring 2");
    expect(kinds("treble")).toContain("ring 3");
  });

  it("fade out and are gone within three quarters of a second", () => {
    for (const ring of RINGS) {
      const life = LANDING_MS[ring];
      expect(life).toBeLessThanOrEqual(750);
      expect(Math.max(...drawn(mark(ring, life - 1)).alphas)).toBeLessThan(0.02);
      const state = addLandings(LANDING_START, [landed(ring)]);
      expect(stepLandings(state, life - 1).marks).toHaveLength(1);
      expect(stepLandings(state, life).marks).toEqual([]);
    }
  });

  it("stand still and only fade with reduced motion", () => {
    for (const ring of RINGS) {
      const early = drawn(mark(ring, 20), true);
      const late = drawn(mark(ring, 200), true);
      expect(late.shapes).toEqual(early.shapes);
      expect(late.alphas).not.toEqual(early.alphas);
      expect(drawn(mark(ring, 200)).shapes).not.toEqual(drawn(mark(ring, 20)).shapes);
    }
  });
});
