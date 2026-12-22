import { describe, expect, it } from "vitest";
import type { Vec2 } from "../vec2";
import { createBoardGeometry, NO_MODIFIERS, rotateBoard, scaleRing } from "./geometry";
import { hitTest } from "./hit-test";

const board = createBoardGeometry();

/** A point `r` mm from the centre, `deg` degrees clockwise from straight up. */
function at(deg: number, r: number): Vec2 {
  const rad = (deg * Math.PI) / 180;
  return { x: r * Math.sin(rad), y: r * Math.cos(rad) };
}

// The regulation board, written out by hand: the segment centred at each multiple of 18°.
const CLOCKWISE_FROM_TOP = [
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
] as const;

describe("hitTest on the regulation board", () => {
  it("scores the middle of every segment in every ring", () => {
    CLOCKWISE_FROM_TOP.forEach((n, i) => {
      const deg = i * 18;
      expect(hitTest(at(deg, 50), board)).toEqual({ ring: "single", segment: n, score: n });
      expect(hitTest(at(deg, 103), board)).toEqual({ ring: "treble", segment: n, score: 3 * n });
      expect(hitTest(at(deg, 130), board)).toEqual({ ring: "single", segment: n, score: n });
      expect(hitTest(at(deg, 166), board)).toEqual({ ring: "double", segment: n, score: 2 * n });
    });
  });

  it("puts 20 at the top, 6 on the right, 3 at the bottom and 11 on the left", () => {
    expect(hitTest({ x: 0, y: 50 }, board).segment).toBe(20);
    expect(hitTest({ x: 50, y: 0 }, board).segment).toBe(6);
    expect(hitTest({ x: 0, y: -50 }, board).segment).toBe(3);
    expect(hitTest({ x: -50, y: 0 }, board).segment).toBe(11);
  });

  it("scores the bull, the outer bull and a miss without a segment", () => {
    expect(hitTest({ x: 0, y: 0 }, board)).toEqual({ ring: "bull", segment: null, score: 50 });
    expect(hitTest({ x: 3, y: -4 }, board)).toEqual({ ring: "bull", segment: null, score: 50 });
    expect(hitTest({ x: -8, y: 6 }, board)).toEqual({
      ring: "outer-bull",
      segment: null,
      score: 25,
    });
    expect(hitTest({ x: 0, y: 200 }, board)).toEqual({ ring: "miss", segment: null, score: 0 });
    expect(hitTest({ x: -300, y: -400 }, board)).toEqual({
      ring: "miss",
      segment: null,
      score: 0,
    });
  });

  it("changes ring just past each regulation radius", () => {
    const ringAt = (y: number) => hitTest({ x: 0, y }, board).ring;
    expect([6.34, 6.36].map(ringAt)).toEqual(["bull", "outer-bull"]);
    expect([15.89, 15.91].map(ringAt)).toEqual(["outer-bull", "single"]);
    expect([98.99, 99.01].map(ringAt)).toEqual(["single", "treble"]);
    expect([106.99, 107.01].map(ringAt)).toEqual(["treble", "single"]);
    expect([161.99, 162.01].map(ringAt)).toEqual(["single", "double"]);
    expect([169.99, 170.01].map(ringAt)).toEqual(["double", "miss"]);
  });

  it("gives a point on a ring wire to the inner ring", () => {
    const ringAt = (y: number) => hitTest({ x: 0, y }, board).ring;
    expect(ringAt(6.35)).toBe("bull");
    expect(ringAt(15.9)).toBe("outer-bull");
    expect(ringAt(99)).toBe("single");
    expect(ringAt(107)).toBe("treble");
    expect(ringAt(162)).toBe("single");
    expect(ringAt(170)).toBe("double");
    // The same wires at an angle, where sin and cos leave rounding noise in the radius.
    expect(hitTest(at(77, 99), board).ring).toBe("single");
    expect(hitTest(at(77, 107), board).ring).toBe("treble");
    expect(hitTest(at(200, 170), board)).toEqual({ ring: "double", segment: 19, score: 38 });
  });

  it("gives a point on a segment wire to the segment clockwise from it", () => {
    // The four diagonals are wires, and exact in floating point.
    expect(hitTest({ x: 60, y: 60 }, board).segment).toBe(4); // between 18 and 4
    expect(hitTest({ x: 60, y: -60 }, board).segment).toBe(2); // between 15 and 2
    expect(hitTest({ x: -60, y: -60 }, board).segment).toBe(16); // between 7 and 16
    expect(hitTest({ x: -60, y: 60 }, board).segment).toBe(12); // between 9 and 12
    // Wires built with sin and cos.
    expect(hitTest(at(9, 50), board).segment).toBe(1); // between 20 and 1
    expect(hitTest(at(81, 103), board)).toEqual({ ring: "treble", segment: 6, score: 18 });
    expect(hitTest(at(171, 166), board)).toEqual({ ring: "double", segment: 3, score: 6 });
  });

  it("leaves a point just off a segment wire in its own segment", () => {
    expect(hitTest(at(9 - 1e-6, 50), board).segment).toBe(20);
    expect(hitTest(at(9 + 1e-6, 50), board).segment).toBe(1);
    expect(hitTest(at(45 - 1e-6, 50), board).segment).toBe(18);
  });

  it("gives a point where a ring wire meets a segment wire to the inner, clockwise region", () => {
    expect(hitTest({ x: 70, y: 70 }, board)).toEqual({ ring: "single", segment: 4, score: 4 });
    expect(hitTest(at(9, 107), board)).toEqual({ ring: "treble", segment: 1, score: 3 });
  });

  it("wraps angles past the top", () => {
    // 20 spans 351° to 9°, across 0°. 5 spans 333° to 351°.
    expect(hitTest(at(359, 103), board)).toEqual({ ring: "treble", segment: 20, score: 60 });
    expect(hitTest(at(-1, 103), board)).toEqual({ ring: "treble", segment: 20, score: 60 });
    expect(hitTest(at(351.5, 50), board).segment).toBe(20);
    expect(hitTest(at(350.5, 50), board).segment).toBe(5);
    expect(hitTest(at(8.5, 50), board).segment).toBe(20);
    // The wire between 5 and 20 belongs to 20, from either side of zero.
    expect(hitTest(at(351, 50), board).segment).toBe(20);
    expect(hitTest(at(-9, 50), board).segment).toBe(20);
    expect(hitTest({ x: -1e-12, y: 50 }, board).segment).toBe(20);
  });

  it("rejects a point that isn't finite", () => {
    expect(() => hitTest({ x: Number.NaN, y: 0 }, board)).toThrow(RangeError);
    expect(() => hitTest({ x: 0, y: Number.POSITIVE_INFINITY }, board)).toThrow(RangeError);
  });
});

// Radii in every ring that has segments, including the ring wires, with the ring and multiplier
// expected there. Wires go to the inner ring.
const RADII = [
  [16, "single", 1],
  [30, "single", 1],
  [70, "single", 1],
  [99, "single", 1],
  [101, "treble", 3],
  [105, "treble", 3],
  [107, "treble", 3],
  [120, "single", 1],
  [150, "single", 1],
  [162, "single", 1],
  [164, "double", 2],
  [168, "double", 2],
  [170, "double", 2],
] as const;

describe("hitTest on every segment wire", () => {
  it("gives each wire of the regulation board to the segment clockwise from it, in every ring", () => {
    for (let k = 0; k < 20; k++) {
      const n = CLOCKWISE_FROM_TOP[(k + 1) % 20] ?? Number.NaN;
      const wire = 9 + 18 * k;
      for (const deg of [wire, wire - 360]) {
        for (const [r, ring, multiplier] of RADII) {
          expect(hitTest(at(deg, r), board), `${deg}° at ${r} mm`).toEqual({
            ring,
            segment: n,
            score: n * multiplier,
          });
        }
      }
    }
  });

  it("gives each wire of a rotated board to the segment clockwise from it, in every ring", () => {
    for (const rotation of [0.1, 7.3, 200.9, -33.3]) {
      const rotated = createBoardGeometry(rotateBoard(NO_MODIFIERS, rotation));
      CLOCKWISE_FROM_TOP.forEach((n, i) => {
        const wire = rotation - 9 + 18 * i;
        const startDeg = rotated.segments[i]?.startDeg ?? Number.NaN;
        for (const deg of [wire, wire - 360, wire + 360, startDeg]) {
          for (const [r, ring, multiplier] of RADII) {
            expect(hitTest(at(deg, r), rotated), `${rotation}°: ${deg}° at ${r} mm`).toEqual({
              ring,
              segment: n,
              score: n * multiplier,
            });
          }
        }
      });
    }
  });
});

describe("hitTest at the exact centre", () => {
  it("takes the angle as 0°, even for negative zeros, when both bulls are gone", () => {
    let m = scaleRing(NO_MODIFIERS, "bull", 0);
    m = scaleRing(m, "outerBull", 0);
    const noBulls = createBoardGeometry(m);
    const top = { ring: "single", segment: 20, score: 20 };
    expect(hitTest({ x: 0, y: 0 }, noBulls)).toEqual(top);
    expect(hitTest({ x: -0, y: -0 }, noBulls)).toEqual(top);
    expect(hitTest({ x: 0, y: -0 }, noBulls)).toEqual(top);
    expect(hitTest({ x: -0, y: 0 }, noBulls)).toEqual(top);
    // Off the centre the angle counts as usual: just below it is 3.
    expect(hitTest({ x: 0, y: -1 }, noBulls)).toEqual({ ring: "single", segment: 3, score: 3 });
  });
});
