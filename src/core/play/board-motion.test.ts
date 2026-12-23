import { describe, expect, it } from "vitest";
import { heavySwell } from "../content/venue-hazards";
import { type BoardPose, inFront, NO_SHIFT, onBoard, swellShift } from "./board-motion";
import { movedOn } from "./play";
import { SNAPSHOT_LIMITS } from "./snapshot";

const POSES: BoardPose[] = [
  { turnDeg: 0, shift: NO_SHIFT },
  { turnDeg: 77, shift: NO_SHIFT },
  { turnDeg: 0, shift: { x: 24, y: -7 } },
  { turnDeg: 341, shift: { x: -18, y: 5 } },
];
const POINTS = [
  { x: 0, y: 0 },
  { x: 0, y: 103 },
  { x: -140, y: 88 },
];

describe("the board's pose", () => {
  it("maps a point of the board in front of the player and back", () => {
    for (const pose of POSES) {
      for (const point of POINTS) {
        const back = onBoard(inFront(point, pose), pose);
        expect(back.x).toBeCloseTo(point.x, 9);
        expect(back.y).toBeCloseTo(point.y, 9);
      }
    }
  });

  it("turns the board about its own centre, wherever that hangs", () => {
    const pose = { turnDeg: 90, shift: { x: 10, y: 4 } };
    expect(inFront({ x: 0, y: 0 }, pose)).toEqual({ x: 10, y: 4 });
    const top = inFront({ x: 0, y: 100 }, pose);
    expect(top.x).toBeCloseTo(110, 9);
    expect(top.y).toBeCloseTo(4, 9);
  });

  it("carries a dart from any pose to any other in its bed", () => {
    for (const from of POSES) {
      for (const to of POSES) {
        for (const point of POINTS) {
          const now = onBoard(movedOn(inFront(point, from), from, to), to);
          expect(now.x).toBeCloseTo(point.x, 9);
          expect(now.y).toBeCloseTo(point.y, 9);
        }
      }
    }
  });
});

describe("the swell", () => {
  it("swings the board no further than it says, and nearly that far", () => {
    let [across, up] = [0, 0];
    for (let t = 0; t < 600_000; t += 100) {
      const { x, y } = swellShift(24, t);
      across = Math.max(across, Math.abs(x));
      up = Math.max(up, Math.abs(y));
    }
    expect(across).toBeLessThanOrEqual(24);
    expect(across).toBeGreaterThan(22);
    expect(up).toBeLessThanOrEqual(24 * 0.3 + 1e-9);
    expect(up).toBeGreaterThan(6.5);
  });

  it("starts at rest and moves slowly enough to follow by eye", () => {
    expect(swellShift(24, 0)).toEqual({ x: 0, y: 0 });
    let fastest = 0;
    for (let t = 0; t < 300_000; t += 100) {
      const [a, b] = [swellShift(24, t), swellShift(24, t + 100)];
      fastest = Math.max(fastest, Math.hypot(b.x - a.x, b.y - a.y) * 10);
    }
    // In millimetres a second: a bed at the treble 20 is about 30 mm wide.
    expect(fastest).toBeLessThan(24 * 1.35);
  });

  it("isn't there without the hazard, and never swings past what a save may hold", () => {
    expect(swellShift(0, 1234)).toBe(NO_SHIFT);
    // The most the hazard's numbers allow.
    const { mmPerLevel, cap } = heavySwell.numbers;
    const furthest = (mmPerLevel?.max ?? Number.NaN) * (cap?.max ?? Number.NaN);
    expect(furthest).toBeLessThanOrEqual(SNAPSHOT_LIMITS.shiftMm);
  });
});
