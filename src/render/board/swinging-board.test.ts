import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../../core/board/geometry";
import { inFront, onBoard } from "../../core/play/board-motion";
import { movedOn } from "../../core/play/play";
import { flightPath, moveWithBoard, poseDart, swingWithBoard } from "../dart";
import { WALL_Z } from "../venue";
import { fakeCanvas } from "../venues/fake-canvas";
import { createVenue } from "../venues/index";
import { createBoardMesh, type LabelCanvas, MM } from "./board-mesh";

/** A canvas stand-in letters that take room, as the board's numbers need them. */
function labelCanvas(width: number, height: number): LabelCanvas {
  const context = { clearRect() {}, fillText() {}, measureText: () => ({ width: 40 }) };
  return { width, height, getContext: () => context as never };
}

const POSES = [
  { turnDeg: 0, shift: { x: 0, y: 0 } },
  { turnDeg: 0, shift: { x: 24, y: -7 } },
  { turnDeg: 250, shift: { x: -19, y: 6 } },
];
const POINTS = [
  { x: 0, y: 103 },
  { x: -97, y: -132 },
  { x: 8, y: 1 },
];

describe("the drawn board in any pose", () => {
  it("puts every point of the board where play has it, and leaves its own object at rest", () => {
    const board = createBoardMesh(createBoardGeometry(), { createCanvas: labelCanvas });
    const face = board.object.getObjectByName("board-face");
    if (face === undefined) throw new Error("no board face");
    for (const pose of POSES) {
      board.turn(pose.turnDeg);
      board.swing(pose.shift);
      board.object.updateMatrixWorld(true);
      expect(board.shift).toEqual(pose.shift);
      expect(board.object.position.length()).toBe(0);
      for (const point of POINTS) {
        const drawn = face.localToWorld(new THREE.Vector3(point.x, point.y, 0));
        const want = inFront(point, pose);
        expect(drawn.x / MM).toBeCloseTo(want.x, 6);
        expect(drawn.y / MM).toBeCloseTo(want.y, 6);
      }
    }
    expect(() => board.swing({ x: Number.NaN, y: 0 })).toThrow(/finite/);
    board.dispose();
  });
});

describe("a dart in a board that turns and swings", () => {
  it("moves on with the board as play moves it, its tip in the bed it scored", () => {
    const centre = new THREE.Vector3(0, 1.73, 0);
    for (const from of POSES) {
      for (const to of POSES) {
        for (const point of POINTS) {
          const landing = inFront(point, from);
          const dart = new THREE.Object3D();
          const surface = new THREE.Vector3(landing.x * MM, 1.73 + landing.y * MM, 0);
          poseDart(dart, flightPath(new THREE.Vector3(0.2, 1.4, 2.3), surface), 1, 0.4);
          const tip = dart.position.clone();
          moveWithBoard(dart, centre, from, to);
          // The model's origin is the tip, sunk into the board along its flight.
          const sunk = movedOn({ x: tip.x / MM, y: (tip.y - 1.73) / MM }, from, to);
          expect(dart.position.x / MM).toBeCloseTo(sunk.x, 6);
          expect((dart.position.y - 1.73) / MM).toBeCloseTo(sunk.y, 6);
          expect(dart.position.z).toBeCloseTo(tip.z, 9);
          const on = onBoard(sunk, to);
          expect(Math.hypot(on.x - point.x, on.y - point.y)).toBeLessThan(3);
        }
      }
    }
  });

  it("swings with the surround without turning", () => {
    const dart = new THREE.Object3D();
    dart.position.set(0.3, 1.8, 0.05);
    const tilt = dart.quaternion.clone();
    swingWithBoard(dart, { x: 4, y: 1 }, { x: -20, y: 5 });
    expect(dart.position.x).toBeCloseTo(0.276, 9);
    expect(dart.position.y).toBeCloseTo(1.804, 9);
    expect(dart.quaternion.equals(tilt)).toBe(true);
  });
});

describe("the Harbour Bar's lifebuoy", () => {
  const venue = createVenue("harbour-bar", { boardRadius: 0.226, createCanvas: fakeCanvas });
  const moment = { timeMs: 0, level: 1, reducedMotion: false, boardTurnDeg: 0 };

  it("swings with the board, and hangs still without a swell", () => {
    const float = venue.object.getObjectByName("float");
    if (float === undefined) throw new Error("no float");
    const rest = float.position.clone();
    venue.show({ ...moment, boardShift: { x: 0.024, y: -0.007 } });
    expect(float.position.x - rest.x).toBeCloseTo(0.024, 9);
    expect(float.position.y - rest.y).toBeCloseTo(-0.007, 9);
    venue.show({ ...moment, timeMs: 5000 });
    expect(float.position.distanceTo(rest)).toBe(0);
  });

  it("catches a stray dart where the ring hangs by then", () => {
    const shift = { x: 0.024, y: 0 };
    const ring = venue.surfaceZAt(0.29, 0);
    expect(venue.surfaceZAt(0.29 + 0.024, 0, shift)).toBeCloseTo(ring, 9);
    const { swingRadius = 0 } = venue;
    expect(venue.surfaceZAt(swingRadius + 0.02, 0)).toBe(WALL_Z);
    expect(venue.surfaceZAt(swingRadius + 0.02, 0, shift)).toBeGreaterThan(WALL_Z);
  });
});
