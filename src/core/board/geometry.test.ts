import { describe, expect, it } from "vitest";
import type { Vec2 } from "../vec2";
import {
  type BoardModifiers,
  boardGeometryKey,
  createBoardGeometry,
  NO_MODIFIERS,
  normalizeDeg,
  rotateBoard,
  scaleRing,
  setSegmentOrder,
  setSegmentValue,
  turnPoint,
} from "./geometry";
import { hitTest } from "./hit-test";

/** A point `r` mm from the centre, `deg` degrees clockwise from straight up. */
function at(deg: number, r: number): Vec2 {
  const rad = (deg * Math.PI) / 180;
  return { x: r * Math.sin(rad), y: r * Math.cos(rad) };
}

/** Rounds to a nanometre, below the floating-point noise of adding radii. */
function round(mm: number): number {
  return Math.round(mm * 1e6) / 1e6;
}

/** Inner and outer edge of every ring, from the bull outwards. */
function edges(m: BoardModifiers = NO_MODIFIERS) {
  const { rings } = createBoardGeometry(m);
  return [
    rings.bull,
    rings.outerBull,
    rings.innerSingle,
    rings.treble,
    rings.outerSingle,
    rings.double,
  ].map((b) => [round(b.inner), round(b.outer)]);
}

describe("createBoardGeometry without modifiers", () => {
  const board = createBoardGeometry();

  it("uses the regulation radii", () => {
    expect(edges()).toEqual([
      [0, 6.35],
      [6.35, 15.9],
      [15.9, 99],
      [99, 107],
      [107, 162],
      [162, 170],
    ]);
    expect(board.radius).toBe(170);
  });

  it("lists the regulation segments clockwise, 18° each, with 20 centred on the top", () => {
    expect(board.segments.map((s) => s.segment)).toEqual([
      20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
    ]);
    expect(board.segments[0]).toEqual({
      segment: 20,
      value: 20,
      startDeg: 351,
      endDeg: 369,
      centreDeg: 0,
    });
    expect(board.segments[5]).toEqual({
      segment: 6,
      value: 6,
      startDeg: 81,
      endDeg: 99,
      centreDeg: 90,
    });
    for (const s of board.segments) {
      expect(s.endDeg - s.startDeg).toBe(18);
      expect(s.value).toBe(s.segment);
    }
  });
});

describe("ring width modifiers", () => {
  it("widens a 1.5× treble about its centre radius, taking room from both single beds", () => {
    const m = scaleRing(NO_MODIFIERS, "treble", 1.5);
    expect(edges(m)).toEqual([
      [0, 6.35],
      [6.35, 15.9],
      [15.9, 97],
      [97, 109],
      [109, 162],
      [162, 170],
    ]);
    const board = createBoardGeometry(m);
    expect(hitTest(at(0, 98), board)).toEqual({ ring: "treble", segment: 20, score: 60 });
    expect(hitTest(at(18, 108.5), board)).toEqual({ ring: "treble", segment: 1, score: 3 });
    expect(hitTest(at(0, 96.5), board).ring).toBe("single");
    expect(hitTest(at(0, 109.5), board).ring).toBe("single");
    expect(hitTest(at(0, 97), board).ring).toBe("single"); // wire goes to the inner ring
    expect(hitTest(at(0, 109), board).ring).toBe("treble");
  });

  it("narrows a 0.5× treble about its centre radius", () => {
    const m = scaleRing(NO_MODIFIERS, "treble", 0.5);
    expect(edges(m)[3]).toEqual([101, 105]);
    const board = createBoardGeometry(m);
    expect(hitTest(at(0, 100), board).ring).toBe("single");
    expect(hitTest(at(0, 106), board).ring).toBe("single");
    expect(hitTest(at(0, 103), board).ring).toBe("treble");
  });

  it("widens the double both ways, which grows the playing area", () => {
    const board = createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 1.5));
    expect(board.rings.double).toEqual({ inner: 160, outer: 172 });
    expect(board.rings.outerSingle).toEqual({ inner: 107, outer: 160 });
    expect(board.radius).toBe(172);
    expect(hitTest(at(90, 171), board)).toEqual({ ring: "double", segment: 6, score: 12 });
    expect(hitTest(at(90, 161), board).ring).toBe("double");
    expect(hitTest(at(90, 172.5), board).ring).toBe("miss");
  });

  it("grows the bull outwards and pushes the outer bull out with it", () => {
    const m = scaleRing(NO_MODIFIERS, "bull", 2);
    expect(edges(m).slice(0, 3)).toEqual([
      [0, 12.7],
      [12.7, 22.25],
      [22.25, 99],
    ]);
    const board = createBoardGeometry(m);
    expect(hitTest(at(30, 12), board).ring).toBe("bull");
    expect(hitTest(at(30, 20), board).ring).toBe("outer-bull");
    expect(hitTest(at(30, 23), board).ring).toBe("single");
  });

  it("widens the outer bull outwards only, so the bull keeps its size", () => {
    const m = scaleRing(NO_MODIFIERS, "outerBull", 2);
    expect(edges(m).slice(0, 2)).toEqual([
      [0, 6.35],
      [6.35, 25.45],
    ]);
  });

  it("shrinks the bull and pulls the outer bull in", () => {
    const m = scaleRing(NO_MODIFIERS, "bull", 0.5);
    expect(edges(m).slice(0, 2)).toEqual([
      [0, 3.175],
      [3.175, 12.725],
    ]);
  });

  it("stops a ring at a line in the single bed, so rings never overlap", () => {
    // The bulls and the treble share the inner bed at 84 mm. The outer bed's middle is 134.5 mm.
    const treble = edges(scaleRing(NO_MODIFIERS, "treble", 20));
    expect(treble[3]).toEqual([84, 134.5]);
    expect(treble[2]).toEqual([15.9, 84]);
    expect(treble[5]).toEqual([162, 170]); // the double doesn't move

    let all = NO_MODIFIERS;
    all = scaleRing(all, "bull", 100);
    all = scaleRing(all, "outerBull", 100);
    all = scaleRing(all, "treble", 100);
    all = scaleRing(all, "double", 100);
    const e = edges(all);
    expect(e).toEqual([
      [0, 84],
      [84, 84],
      [84, 84],
      [84, 134.5],
      [134.5, 134.5],
      [134.5, 566],
    ]);
    for (let i = 1; i < e.length; i++) {
      expect(e[i]?.[0]).toBe(e[i - 1]?.[1]);
      expect(e[i]?.[1]).toBeGreaterThanOrEqual(e[i]?.[0] ?? Number.NaN);
    }

    const board = createBoardGeometry(all);
    expect(hitTest(at(0, 84), board).ring).toBe("bull");
    expect(hitTest(at(0, 84.1), board).ring).toBe("treble");
    expect(hitTest(at(0, 134.5), board).ring).toBe("treble");
    expect(hitTest(at(0, 134.6), board).ring).toBe("double");
  });

  it("removes a ring at scale 0: single beds meet, the board ends sooner, or the outer bull moves in", () => {
    const noTreble = createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 0));
    expect(noTreble.rings.treble).toEqual({ inner: 103, outer: 103 });
    expect(hitTest(at(0, 103), noTreble)).toEqual({ ring: "single", segment: 20, score: 20 });

    const noDouble = createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 0));
    expect(noDouble.rings.double).toEqual({ inner: 166, outer: 166 });
    expect(noDouble.radius).toBe(166);
    expect(hitTest(at(0, 165), noDouble)).toEqual({ ring: "single", segment: 20, score: 20 });
    expect(hitTest(at(0, 166), noDouble).ring).toBe("single");
    expect(hitTest(at(0, 168), noDouble)).toEqual({ ring: "miss", segment: null, score: 0 });

    const noBull = createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", 0));
    expect(hitTest({ x: 0, y: 0 }, noBull)).toEqual({
      ring: "outer-bull",
      segment: null,
      score: 25,
    });
    expect(noBull.rings.outerBull).toEqual({ inner: 0, outer: 9.55 });
    expect(hitTest(at(0, 12), noBull).ring).toBe("single");
  });

  it("shrinks the playing area with a narrower double", () => {
    const board = createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 0.5));
    expect(board.rings.double).toEqual({ inner: 164, outer: 168 });
    expect(board.radius).toBe(168);
    expect(hitTest(at(0, 169), board).ring).toBe("miss");
  });

  it("gives the bulls 0.44 of what they ask for past 67 mm, and nothing past 84", () => {
    const bulls = (bull: number, outerBull: number) =>
      edges(scaleRing(scaleRing(NO_MODIFIERS, "bull", bull), "outerBull", outerBull)).slice(0, 2);
    const near = (rings: number[][], expected: number[][]) =>
      expect(rings.flat().map((mm) => Number(mm.toFixed(6)))).toEqual(expected.flat());
    // 12.7 + 47.75 = 60.45 mm: all of it.
    near(bulls(2, 5), [
      [0, 12.7],
      [12.7, 60.45],
    ]);
    // 12.7 + 57.3 = 70 mm, 3 too many: 68.32. The bull keeps its size.
    near(bulls(2, 6), [
      [0, 12.7],
      [12.7, 68.32],
    ]);
    // 12.7 + 95.5 = 108.2 mm would come to 85.128.
    near(bulls(2, 10), [
      [0, 12.7],
      [12.7, 84],
    ]);
    // A bull that big goes by the same rule, so the outer bull is still around it.
    near(bulls(11, 1), [
      [0, 68.254],
      [68.254, 72.456],
    ]);
    const board = createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", 20));
    expect(board.rings.outerBull).toEqual({ inner: 84, outer: 84 });
    expect(hitTest(at(0, 83.9), board).ring).toBe("bull");
    expect(hitTest(at(0, 84.1), board).ring).toBe("single");
  });

  it("multiplies scales, in any order", () => {
    const twice = scaleRing(scaleRing(NO_MODIFIERS, "treble", 1.25), "treble", 1.2);
    expect(twice.ringScale.treble).toBe(1.5);
    expect(edges(twice)).toEqual(edges(scaleRing(NO_MODIFIERS, "treble", 1.5)));

    const a = scaleRing(scaleRing(NO_MODIFIERS, "treble", 2), "bull", 3);
    const b = scaleRing(scaleRing(NO_MODIFIERS, "bull", 3), "treble", 2);
    expect(createBoardGeometry(a)).toEqual(createBoardGeometry(b));
  });
});

describe("rotation", () => {
  it("turns the segments clockwise", () => {
    const board = createBoardGeometry(rotateBoard(NO_MODIFIERS, 18));
    expect(board.segments[0]).toMatchObject({ segment: 20, centreDeg: 18, startDeg: 9 });
    expect(hitTest(at(0, 50), board).segment).toBe(5);
    expect(hitTest(at(18, 50), board).segment).toBe(20);
    expect(hitTest(at(108, 103), board)).toEqual({ ring: "treble", segment: 6, score: 18 });
    // Rings are circles, so rotation leaves them alone.
    expect(board.rings).toEqual(createBoardGeometry().rings);
  });

  it("puts a wire on the top at a half-segment turn, and the top goes to the clockwise segment", () => {
    const board = createBoardGeometry(rotateBoard(NO_MODIFIERS, 9));
    expect(board.segments[0]).toMatchObject({ segment: 20, startDeg: 0, endDeg: 18 });
    expect(hitTest({ x: 0, y: 50 }, board).segment).toBe(20);
    expect(hitTest(at(-0.5, 50), board).segment).toBe(5);
    expect(hitTest(at(17.5, 50), board).segment).toBe(20);
    expect(hitTest(at(18, 50), board).segment).toBe(1);
  });

  it("wraps past a full turn and accepts negative turns", () => {
    const back = createBoardGeometry(rotateBoard(NO_MODIFIERS, -18));
    expect(back.rotationDeg).toBe(342);
    expect(hitTest(at(0, 50), back).segment).toBe(1);
    expect(hitTest(at(342, 50), back).segment).toBe(20);
    expect(createBoardGeometry(rotateBoard(NO_MODIFIERS, 720 + 18))).toEqual(
      createBoardGeometry(rotateBoard(NO_MODIFIERS, 18)),
    );
    expect(createBoardGeometry(rotateBoard(NO_MODIFIERS, 360)).segments).toEqual(
      createBoardGeometry().segments,
    );
  });

  it("adds rotations together", () => {
    const m = rotateBoard(rotateBoard(NO_MODIFIERS, 10), 8);
    expect(m.rotationDeg).toBe(18);
    expect(hitTest(at(0, 50), createBoardGeometry(m)).segment).toBe(5);
  });

  it("gives the same board for two turns in either order", () => {
    // Wrapping after each turn would round differently: 10.399999999999977 against
    // 10.400000000000034. The sum is kept as it is and wrapped once.
    for (const [a, b] of [
      [350.3, 20.1],
      [200.9, 300.7],
      [0.1, 359.95],
    ] as const) {
      const ab = rotateBoard(rotateBoard(NO_MODIFIERS, a), b);
      const ba = rotateBoard(rotateBoard(NO_MODIFIERS, b), a);
      expect(ab.rotationDeg).toBe(ba.rotationDeg);
      expect(createBoardGeometry(ab)).toEqual(createBoardGeometry(ba));
    }
  });

  it("rejects a sum of turns that overflows", () => {
    const huge = rotateBoard(NO_MODIFIERS, Number.MAX_VALUE);
    expect(() => rotateBoard(huge, Number.MAX_VALUE)).toThrow(RangeError);
  });
});

describe("a board turned as a whole", () => {
  it("turns points clockwise about the centre, and back again", () => {
    const p = at(30, 120);
    const turned = turnPoint(p, 50);
    expect(turned.x).toBeCloseTo(at(80, 120).x, 9);
    expect(turned.y).toBeCloseTo(at(80, 120).y, 9);
    const back = turnPoint(turned, -50);
    expect(back.x).toBeCloseTo(p.x, 9);
    expect(back.y).toBeCloseTo(p.y, 9);
    // A quarter turn takes 12 o'clock to 3 o'clock.
    const quarter = turnPoint({ x: 0, y: 1 }, 90);
    expect(quarter.x).toBeCloseTo(1, 12);
    expect(quarter.y).toBeCloseTo(0, 12);
  });

  it("leaves a point as it is, the same object, for no turn", () => {
    const p = { x: -3.25, y: 101.5 };
    expect(turnPoint(p, 0)).toBe(p);
  });

  it("scores a turned point as the board rotated by the same angle would", () => {
    const shuffled = setSegmentOrder(NO_MODIFIERS, [...NO_MODIFIERS.order].reverse());
    const still = createBoardGeometry(shuffled);
    for (const deg of [7.5, 33, 181, -64.2]) {
      const rotated = createBoardGeometry(rotateBoard(shuffled, deg));
      for (let i = 0; i < 400; i++) {
        // Points across the board, clear of the wires.
        const p = at(i * 7.31 + 0.37, 4 + ((i * 37.3) % 175));
        expect(hitTest(turnPoint(p, -deg), still), `${deg}° at ${i}`).toEqual(hitTest(p, rotated));
      }
    }
  });
});

describe("boardGeometryKey", () => {
  it("is the same for two geometries of the same board, and differs for another board", () => {
    const a = createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", 0.8));
    const b = createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", 0.8));
    expect(a).not.toBe(b);
    expect(boardGeometryKey(a)).toBe(boardGeometryKey(b));
    expect(boardGeometryKey(a)).not.toBe(boardGeometryKey(createBoardGeometry()));
    expect(boardGeometryKey(createBoardGeometry(rotateBoard(NO_MODIFIERS, 1)))).not.toBe(
      boardGeometryKey(createBoardGeometry()),
    );
  });
});

describe("normalizeDeg", () => {
  it("wraps into [0, 360)", () => {
    expect(normalizeDeg(0)).toBe(0);
    expect(normalizeDeg(360)).toBe(0);
    expect(normalizeDeg(-360)).toBe(0);
    expect(normalizeDeg(738)).toBe(18);
    expect(normalizeDeg(-18)).toBe(342);
  });

  it("gives +0, never -0 or 360, at the edges", () => {
    // -1e-14 + 360 rounds to 360 in floating point, which must come out as 0.
    expect(Object.is(normalizeDeg(-1e-14), 0)).toBe(true);
    expect(Object.is(normalizeDeg(-0), 0)).toBe(true);
    expect(Object.is(normalizeDeg(-360), 0)).toBe(true);
    // A slightly larger negative angle stays just below 360.
    expect(normalizeDeg(-1e-13)).toBe(359.9999999999999);
  });

  it("returns an angle already in range unchanged", () => {
    for (const deg of [0.1, 7.3, 179.99999999999997, 350.3, 359.99999999999994]) {
      expect(normalizeDeg(deg)).toBe(deg);
    }
  });
});

describe("segment order", () => {
  const swapped = [1, 20, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5];

  it("places segments in the new order", () => {
    const board = createBoardGeometry(setSegmentOrder(NO_MODIFIERS, swapped));
    expect(hitTest(at(0, 103), board)).toEqual({ ring: "treble", segment: 1, score: 3 });
    expect(hitTest(at(18, 166), board)).toEqual({ ring: "double", segment: 20, score: 40 });
    expect(hitTest(at(36, 50), board).segment).toBe(18);
  });

  it("combines with rotation", () => {
    const m = rotateBoard(setSegmentOrder(NO_MODIFIERS, swapped), 180);
    const board = createBoardGeometry(m);
    expect(hitTest(at(180, 50), board).segment).toBe(1);
    expect(hitTest(at(0, 50), board).segment).toBe(3);
  });

  it("rejects an order that isn't each of 1 to 20 once", () => {
    expect(() => setSegmentOrder(NO_MODIFIERS, swapped.slice(1))).toThrow(RangeError);
    expect(() => setSegmentOrder(NO_MODIFIERS, [...swapped.slice(1), 20])).toThrow(RangeError);
    expect(() => setSegmentOrder(NO_MODIFIERS, [...swapped.slice(1), 21])).toThrow(RangeError);
    expect(() => setSegmentOrder(NO_MODIFIERS, [...swapped.slice(1), 0])).toThrow(RangeError);
    expect(() => setSegmentOrder(NO_MODIFIERS, [...swapped, 21])).toThrow(RangeError);
    expect(() =>
      createBoardGeometry({ ...NO_MODIFIERS, order: [1.5, ...swapped.slice(1)] }),
    ).toThrow(RangeError);
  });
});

describe("segment values", () => {
  it("scores a segment's new value in every ring", () => {
    const board = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 100));
    expect(hitTest(at(0, 50), board)).toEqual({ ring: "single", segment: 20, score: 100 });
    expect(hitTest(at(0, 103), board)).toEqual({ ring: "treble", segment: 20, score: 300 });
    expect(hitTest(at(0, 166), board)).toEqual({ ring: "double", segment: 20, score: 200 });
    expect(hitTest(at(18, 50), board)).toEqual({ ring: "single", segment: 1, score: 1 });
    expect(hitTest({ x: 0, y: 0 }, board).score).toBe(50);
  });

  it("follows the segment when the order and rotation change", () => {
    let m = setSegmentValue(NO_MODIFIERS, 3, 0);
    m = setSegmentOrder(m, [3, 1, 18, 4, 13, 6, 10, 15, 2, 17, 20, 19, 7, 16, 8, 11, 14, 9, 12, 5]);
    m = rotateBoard(m, 90);
    const board = createBoardGeometry(m);
    expect(hitTest(at(90, 103), board)).toEqual({ ring: "treble", segment: 3, score: 0 });
    expect(hitTest(at(270, 103), board)).toEqual({ ring: "treble", segment: 20, score: 60 });
  });

  it("keeps the last value set for a segment", () => {
    const m = setSegmentValue(setSegmentValue(NO_MODIFIERS, 7, 70), 7, 14);
    expect(createBoardGeometry(m).segments.find((s) => s.segment === 7)?.value).toBe(14);
  });

  it("rejects an unknown segment or a value that isn't finite", () => {
    expect(() => setSegmentValue(NO_MODIFIERS, 21, 10)).toThrow(RangeError);
    expect(() => setSegmentValue(NO_MODIFIERS, 0, 10)).toThrow(RangeError);
    expect(() => setSegmentValue(NO_MODIFIERS, 20, Number.NaN)).toThrow(RangeError);
    expect(() => createBoardGeometry({ ...NO_MODIFIERS, segmentValues: { 25: 10 } })).toThrow(
      RangeError,
    );
  });

  it("rejects a value keyed by anything but a plain segment number, as from a parsed save", () => {
    for (const key of ["01", "1.0", " 1", "1e1", "+1", "x"]) {
      const segmentValues = JSON.parse(`{"${key}": 10}`);
      expect(() => createBoardGeometry({ ...NO_MODIFIERS, segmentValues }), key).toThrow(
        RangeError,
      );
    }
    const plain = createBoardGeometry({ ...NO_MODIFIERS, segmentValues: JSON.parse('{"10": 99}') });
    expect(plain.segments.find((s) => s.segment === 10)?.value).toBe(99);
  });
});

describe("modifiers", () => {
  it("compose a full build of every kind", () => {
    let m = NO_MODIFIERS;
    m = scaleRing(m, "treble", 1.5);
    m = scaleRing(m, "double", 0.5);
    m = rotateBoard(m, -36);
    m = setSegmentValue(m, 18, 36);
    const board = createBoardGeometry(m);
    // 18 is the third segment, so -36° brings it to the top.
    expect(hitTest(at(0, 98), board)).toEqual({ ring: "treble", segment: 18, score: 108 });
    expect(hitTest(at(0, 163), board)).toEqual({ ring: "single", segment: 18, score: 36 });
    expect(hitTest(at(0, 165), board)).toEqual({ ring: "double", segment: 18, score: 72 });
    expect(hitTest(at(0, 168.5), board).ring).toBe("miss");
  });

  it("leave the modifiers they are given unchanged", () => {
    const before = structuredClone(NO_MODIFIERS);
    scaleRing(NO_MODIFIERS, "treble", 2);
    rotateBoard(NO_MODIFIERS, 18);
    setSegmentOrder(NO_MODIFIERS, [...NO_MODIFIERS.order].reverse());
    setSegmentValue(NO_MODIFIERS, 20, 0);
    expect(NO_MODIFIERS).toEqual(before);
    expect(createBoardGeometry().segments[0]?.segment).toBe(20);
  });

  it("reject negative or non-finite scales and rotations", () => {
    expect(() => scaleRing(NO_MODIFIERS, "treble", -1)).toThrow(RangeError);
    expect(() => scaleRing(NO_MODIFIERS, "bull", Number.POSITIVE_INFINITY)).toThrow(RangeError);
    // Each factor is finite, but their product overflows.
    const big = scaleRing(NO_MODIFIERS, "treble", 1e200);
    expect(() => scaleRing(big, "treble", 1e200)).toThrow(RangeError);
    expect(() => rotateBoard(NO_MODIFIERS, Number.NaN)).toThrow(RangeError);
    expect(() =>
      createBoardGeometry({
        ...NO_MODIFIERS,
        ringScale: { ...NO_MODIFIERS.ringScale, double: -2 },
      }),
    ).toThrow(RangeError);
    expect(() => createBoardGeometry({ ...NO_MODIFIERS, rotationDeg: Number.NaN })).toThrow(
      RangeError,
    );
  });
});
