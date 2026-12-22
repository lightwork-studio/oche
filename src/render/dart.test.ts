import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  dartPoses,
  EMBED_DEPTH,
  type FlightPath,
  flightPath,
  placeDarts,
  poseDart,
  turnWithBoard,
} from "./dart";

const HAND = new THREE.Vector3(0.1, 1.6, 1.8);
const SURFACE = new THREE.Vector3(0, 1.83, 0);

/** The direction the dart's tip points in. */
const pointing = (dart: THREE.Object3D): THREE.Vector3 =>
  new THREE.Vector3(0, 0, -1).applyQuaternion(dart.quaternion);

describe("dart flight", () => {
  it("leaves from the hand and sticks with its tip sunk into the surface", () => {
    const path = flightPath(HAND, SURFACE);
    const dart = new THREE.Object3D();
    poseDart(dart, path, 0, 0);
    expect(dart.position.distanceTo(HAND)).toBeLessThan(1e-9);
    poseDart(dart, path, 1, 0);
    expect(dart.position.distanceTo(SURFACE)).toBeCloseTo(EMBED_DEPTH, 9);
    // Sunk in along the way it points, so behind the face.
    expect(dart.position.z).toBeLessThan(SURFACE.z);
  });

  it("rises on an arc and arrives nose down, with its tail up", () => {
    const path = flightPath(HAND, SURFACE);
    const dart = new THREE.Object3D();
    poseDart(dart, path, 0.5, 0);
    const straight = HAND.clone().lerp(path.to, 0.5);
    expect(dart.position.y - straight.y).toBeCloseTo(path.arc, 9);
    expect(pointing(dart).y).toBeGreaterThan(-0.05);

    poseDart(dart, path, 1, 0);
    const end = pointing(dart);
    expect(end.z).toBeLessThan(-0.9);
    expect(end.y).toBeLessThan(-0.1);
  });

  it("rolls about its own axis without changing where it points", () => {
    const path = flightPath(HAND, SURFACE);
    const a = new THREE.Object3D();
    const b = new THREE.Object3D();
    poseDart(a, path, 0.7, 0);
    poseDart(b, path, 0.7, 2.1);
    expect(pointing(a).distanceTo(pointing(b))).toBeLessThan(1e-9);
    expect(a.quaternion.angleTo(b.quaternion)).toBeCloseTo(2.1, 6);
  });
});

describe("a dart in a turning board", () => {
  it("turns with the board about its centre, its tilt in the board turning too", () => {
    const centre = new THREE.Vector3(0, 1.73, 0);
    const path = flightPath(HAND, SURFACE);
    const dart = new THREE.Object3D();
    poseDart(dart, path, 1, 0.4);
    const at = dart.position.clone();
    const tilt = pointing(dart);
    turnWithBoard(dart, centre, 0);
    expect(dart.position.distanceTo(at)).toBe(0);
    // A quarter turn clockwise, seen from the oche: the dart above the centre goes to its right.
    turnWithBoard(dart, centre, 90);
    expect(dart.position.x - centre.x).toBeCloseTo(at.y - centre.y, 9);
    expect(dart.position.y - centre.y).toBeCloseTo(-(at.x - centre.x), 9);
    expect(dart.position.z).toBeCloseTo(at.z, 9);
    const turned = pointing(dart);
    expect(turned.x).toBeCloseTo(tilt.y, 9);
    expect(turned.y).toBeCloseTo(-tilt.x, 9);
    expect(turned.z).toBeCloseTo(tilt.z, 9);
  });
});

describe("the visit's darts on screen", () => {
  const FLIGHT_MS = 260;
  const landing = (x: number, y: number) => ({ x, y });
  const pathFor = (_i: number, at: { x: number; y: number }): FlightPath =>
    flightPath(HAND, new THREE.Vector3(at.x / 1000, 1.73 + at.y / 1000, 0));
  const three = () => [new THREE.Object3D(), new THREE.Object3D(), new THREE.Object3D()];

  it("shows no dart before the first throw", () => {
    const poses = dartPoses({ darts: [], phaseMs: 500 }, FLIGHT_MS, 3);
    expect(poses).toEqual([null, null, null]);
    const darts = three();
    placeDarts(darts, poses, pathFor);
    expect(darts.map((d) => d.visible)).toEqual([false, false, false]);
  });

  it("shows a dart in the air partway along its flight", () => {
    const at = landing(0, 103);
    const poses = dartPoses({ darts: [{ landing: at, stuck: false }], phaseMs: 130 }, FLIGHT_MS, 3);
    expect(poses[0]?.progress).toBeCloseTo(0.5, 9);
    expect(poses.slice(1)).toEqual([null, null]);
    const darts = three();
    placeDarts(darts, poses, pathFor);
    expect(darts.map((d) => d.visible)).toEqual([true, false, false]);
    const path = pathFor(0, at);
    expect(darts[0]?.position.distanceTo(path.from)).toBeGreaterThan(0.5);
    expect(darts[0]?.position.distanceTo(path.to)).toBeGreaterThan(0.5);
  });

  it("shows stuck darts at their landings, each at its own angle", () => {
    const a = landing(0, 103);
    const b = landing(-20, 98);
    const poses = dartPoses(
      {
        darts: [
          { landing: a, stuck: true },
          { landing: b, stuck: true },
        ],
        phaseMs: 40,
      },
      FLIGHT_MS,
      3,
    );
    expect(poses.map((p) => p?.progress ?? null)).toEqual([1, 1, null]);
    expect(poses[0]?.roll).not.toBeCloseTo(poses[1]?.roll ?? 0, 3);
    const darts = three();
    placeDarts(darts, poses, pathFor);
    expect(darts.map((d) => d.visible)).toEqual([true, true, false]);
    expect(darts[0]?.position.distanceTo(pathFor(0, a).to)).toBeLessThan(1e-9);
    expect(darts[1]?.position.distanceTo(pathFor(1, b).to)).toBeLessThan(1e-9);
  });

  it("hides every dart again once the visit's darts are pulled out", () => {
    const darts = three();
    const stuck = { landing: landing(0, 103), stuck: true };
    placeDarts(
      darts,
      dartPoses({ darts: [stuck, stuck, stuck], phaseMs: 0 }, FLIGHT_MS, 3),
      pathFor,
    );
    expect(darts.map((d) => d.visible)).toEqual([true, true, true]);
    placeDarts(darts, dartPoses({ darts: [], phaseMs: 0 }, FLIGHT_MS, 3), pathFor);
    expect(darts.map((d) => d.visible)).toEqual([false, false, false]);
  });
});
