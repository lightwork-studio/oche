import { describe, expect, it } from "vitest";
import { createRng } from "../rng";
import {
  type BoardGeometry,
  createBoardGeometry,
  NO_MODIFIERS,
  rotateBoard,
  scaleRing,
} from "./geometry";
import { hitTest } from "./hit-test";
import { createHitTester } from "./hit-tester";

const BOARDS: readonly (readonly [string, BoardGeometry])[] = [
  ["the regulation board", createBoardGeometry()],
  ["a turned board", createBoardGeometry(rotateBoard(NO_MODIFIERS, 37.3))],
  ["a board turned by half a segment", createBoardGeometry(rotateBoard(NO_MODIFIERS, 9))],
  ["a board without a treble ring", createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 0))],
  [
    "a board with no bulls and a wide double",
    createBoardGeometry(
      scaleRing(scaleRing(scaleRing(NO_MODIFIERS, "bull", 0), "outerBull", 0), "double", 2.5),
    ),
  ],
  [
    "a board with a treble ring too narrow to see",
    createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 1e-8)),
  ],
  [
    "a board with its numbers worth something else",
    createBoardGeometry({ ...NO_MODIFIERS, segmentValues: { 1: 50, 7: 2.5 } }),
  ],
];

describe.each(BOARDS)("the hit tester on %s", (_name, geometry) => {
  const hitAt = createHitTester(geometry);

  it("gives the hit that hitTest gives, all over the board and off it", () => {
    const rng = createRng("hit-tester");
    for (let i = 0; i < 20_000; i++) {
      const x = 400 * (rng.next() - 0.5);
      const y = 400 * (rng.next() - 0.5);
      expect(hitAt(x, y)).toEqual(hitTest({ x, y }, geometry));
    }
  });

  it("agrees with hitTest on every wire, and a hair to either side of it", () => {
    const { rings } = geometry;
    const radii = Object.values(rings).flatMap((band) => [band.inner, band.outer]);
    const middles = Object.values(rings).map((band) => (band.inner + band.outer) / 2);
    const wires = geometry.segments.map((s) => s.startDeg);
    const spokes = geometry.segments.map((s) => s.centreDeg);
    const off = [0, 1e-12, 1e-9, 1.1e-9, 1e-7, 1e-5].flatMap((d) => [d, -d]);
    const points = [
      ...off.flatMap((d) => radii.flatMap((r) => [...wires, ...spokes].map((a) => [r + d, a]))),
      ...off.flatMap((d) => middles.flatMap((r) => wires.map((a) => [r, a + d]))),
    ];
    for (const [r = 0, deg = 0] of points) {
      const rad = (deg * Math.PI) / 180;
      const x = r * Math.sin(rad);
      const y = r * Math.cos(rad);
      expect(hitAt(x, y), `${r} mm at ${deg} degrees`).toEqual(hitTest({ x, y }, geometry));
    }
  });
});

describe("the hit tester", () => {
  const hitAt = createHitTester(createBoardGeometry());

  it("refuses a point that isn't one, as hitTest does", () => {
    expect(() => hitAt(Number.NaN, 0)).toThrow(RangeError);
    expect(() => hitAt(0, Number.POSITIVE_INFINITY)).toThrow(RangeError);
  });

  it("shares its hits, so nobody may change them", () => {
    expect(hitAt(0, 103)).toBe(hitAt(1, 104));
    expect(Object.isFrozen(hitAt(0, 103))).toBe(true);
    expect(Object.isFrozen(hitAt(0, 500))).toBe(true);
  });
});
