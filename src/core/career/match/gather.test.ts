import { describe, expect, it } from "vitest";
import { boardTargets } from "../../ai/targets";
import { createBoardGeometry } from "../../board/geometry";
import type { DartInfo } from "../../effects/effect";
import { createPipeline } from "../../effects/pipeline";
import { createRng } from "../../rng";
import { gatherEffect, gathered, REACH_MM } from "./gather";

const BOARD = createBoardGeometry();
const T20 = { x: 0, y: 103 };
const aimOf = (label: string) => boardTargets(BOARD).find((t) => t.label === label)?.aim ?? T20;
const off = (p: { x: number; y: number }) => Math.hypot(p.x, p.y - 103);

const DART: DartInfo = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: 501 };
const land = (point: typeof T20, dart: Partial<DartInfo>, doubleIn = false, reticle = point) =>
  createPipeline([gatherEffect(0.5, 501, doubleIn)]).landing(
    point,
    {},
    { ...DART, ...dart },
    createRng("g"),
    BOARD,
    reticle,
  );

describe("darts that find their bed", () => {
  it("draws a near miss in, and a far one not at all", () => {
    // 1 mm over the wire, thrown at the treble 20.
    const near = gathered({ x: 0, y: 108 }, T20, 0.3, BOARD);
    expect(near.y).toBeLessThan(107);
    expect(near.y).toBeGreaterThan(103);
    const far = { x: 0, y: 107 + REACH_MM };
    expect(gathered(far, T20, 0.55, BOARD)).toBe(far);
    expect(gathered({ x: 0, y: 108 }, T20, 0, BOARD)).toEqual({ x: 0, y: 108 });
  });

  it("goes by the bed thrown at, not by the one nearby", () => {
    // It comes down next to the treble 5 but was thrown at the treble 20.
    const point = { x: -17, y: 101 };
    expect(off(gathered(point, T20, 0.5, BOARD))).toBeLessThan(off(point));
    // Thrown at the big single, a dart by the treble's wire stays where it is.
    const single = aimOf("S20");
    expect(gathered({ x: 0, y: 108 }, single, 0.5, BOARD)).toEqual({ x: 0, y: 108 });
  });

  it("never turns two darts round", () => {
    for (const across of [true, false]) {
      let before = 0;
      for (let d = 0; d < 40; d += 0.25) {
        const p = across ? { x: d, y: 103 } : { x: 0, y: 103 + d };
        const now = off(gathered(p, T20, 0.55, BOARD));
        expect(now).toBeGreaterThanOrEqual(before);
        expect(now).toBeLessThanOrEqual(off(p) + 1e-9);
        before = now;
      }
    }
  });

  it("never helps into a bust, nor into a treble before the opening double", () => {
    const point = { x: 0, y: 108 };
    expect(land(point, { remaining: 100 }, false, T20)).not.toEqual(point);
    expect(land(point, { remaining: 61 }, false, T20)).toEqual(point);
    expect(land(point, { remaining: 60 }, false, T20)).toEqual(point);
    expect(land(point, { remaining: 501 }, true, T20)).toEqual(point);
    const double = { x: 0, y: 171 };
    expect(land(double, { remaining: 501 }, true, aimOf("D20"))).not.toEqual(double);
    expect(land(double, { remaining: 40 }, false, aimOf("D20"))).not.toEqual(double);
  });

  it("leaves the opponent's darts alone", () => {
    const point = { x: 0, y: 108 };
    expect(land(point, { own: false, player: 1 }, false, T20)).toEqual(point);
  });
});
