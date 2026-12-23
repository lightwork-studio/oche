import * as THREE from "three";
import { afterEach, describe, expect, it, vi } from "vitest";
import { type FlightPath, flightPath, flightPoint } from "./dart";
import type { Landing } from "./landing";
import { createThrowVfx, type ThrowVfx, type ThrowVfxView } from "./throw-vfx";

const CENTRE = new THREE.Vector3(0, 1.73, 0);
const EYE = new THREE.Vector3(0, 1.68, 2.37);
const PATH: FlightPath = flightPath(new THREE.Vector3(0.1, 1.6, 1.8), CENTRE);

let open: ThrowVfx[] = [];
const create = (): ThrowVfx => {
  const vfx = createThrowVfx({ centre: CENTRE, surfaceZ: () => 0, bodyRadius: () => 0.226 });
  open.push(vfx);
  return vfx;
};
afterEach(() => {
  for (const vfx of open) vfx.dispose();
  open = [];
});

const NOTHING: ThrowVfxView = {
  trail: null,
  marks: [],
  board: { turnDeg: 0, shift: { x: 0, y: 0 } },
  reducedMotion: false,
  eye: EYE,
};
const flying = (progress: number) => ({ path: PATH, progress, sizeAt: () => 1 });
const single = (x: number, y: number): Landing => ({
  id: 1,
  ring: "single",
  at: { x, y },
  turnDeg: 0,
  ageMs: 50,
});

/** The corners of what the effects draw. */
function corners(vfx: ThrowVfx): THREE.Vector3[] {
  const { geometry } = vfx.object as THREE.Mesh<THREE.BufferGeometry>;
  const position = geometry.getAttribute("position");
  return Array.from({ length: (geometry.drawRange.count / 6) * 4 }, (_, i) =>
    new THREE.Vector3().fromBufferAttribute(position, i),
  );
}
const middle = (points: readonly THREE.Vector3[]): THREE.Vector3 =>
  new THREE.Box3().setFromPoints([...points]).getCenter(new THREE.Vector3());

describe("the trail", () => {
  it("follows the dart along its flight, behind it, and runs into it once it has stuck", () => {
    const vfx = create();
    vfx.draw({ ...NOTHING, trail: flying(0.6) });
    expect(vfx.object.visible).toBe(true);
    const point = flightPoint(PATH, 0.6, new THREE.Vector3());
    const trail = corners(vfx);
    expect(Math.min(...trail.map((p) => p.z))).toBeGreaterThan(point.z);
    // Every part of it is by the path the dart took.
    for (const corner of trail) {
      const off = Array.from({ length: 101 }, (_, i) =>
        flightPoint(PATH, i / 100, new THREE.Vector3()).distanceTo(corner),
      );
      expect(Math.min(...off)).toBeLessThan(0.015);
    }
    vfx.draw({ ...NOTHING, trail: flying(1.6) });
    expect(vfx.object.visible).toBe(false);
  });

  it("has a dark edge outside its light, to show on any surround", () => {
    const vfx = create();
    vfx.draw({ ...NOTHING, trail: flying(0.6) });
    const { geometry } = vfx.object as THREE.Mesh<THREE.BufferGeometry>;
    const colour = geometry.getAttribute("color");
    /** The widest piece in the dark ink, or in the light one, across the flight. */
    const width = (dark: boolean): number => {
      const points = corners(vfx);
      let widest = 0;
      for (let i = 0; i < points.length; i += 4) {
        const [near, far] = [points[i + 1], points[i + 2]];
        if (colour.getX(i) < 0.1 !== dark || near === undefined || far === undefined) continue;
        widest = Math.max(widest, near.distanceTo(far));
      }
      return widest;
    };
    expect(width(false)).toBeGreaterThan(0.004);
    expect(width(true)).toBeGreaterThan(width(false) * 1.5);
  });

  it("is one smooth ribbon, whose pieces meet without a gap or an overlap", () => {
    const vfx = create();
    vfx.draw({ ...NOTHING, trail: flying(0.6) });
    const points = corners(vfx);
    let joins = 0;
    for (let i = 4; i < points.length; i += 4) {
      const [left, right] = [points[i], points[i + 3]];
      const [before, after] = [points[i - 3], points[i - 2]];
      if (!left || !right || !before || !after) throw new Error("a piece lacks a corner");
      // The light starts again at the tail, where the dark edge has ended.
      if (left.distanceTo(right) === 0) continue;
      expect(left.distanceTo(before)).toBeLessThan(1e-6);
      expect(right.distanceTo(after)).toBeLessThan(1e-6);
      joins++;
    }
    expect(joins).toBeGreaterThan(30);
  });

  it("is left out with reduced motion", () => {
    const vfx = create();
    vfx.draw({ ...NOTHING, trail: flying(0.6), reducedMotion: true });
    expect(vfx.object.visible).toBe(false);
  });
});

describe("the marks", () => {
  it("lie where the dart landed, and turn with a turning board", () => {
    const vfx = create();
    vfx.draw({ ...NOTHING, marks: [single(0, 100)] });
    expect(middle(corners(vfx)).x).toBeCloseTo(0, 1);
    expect(middle(corners(vfx)).y).toBeCloseTo(CENTRE.y + 0.1, 1);
    vfx.draw({
      ...NOTHING,
      marks: [single(0, 100)],
      board: { turnDeg: 90, shift: { x: 0, y: 0 } },
    });
    expect(middle(corners(vfx)).x).toBeCloseTo(0.1, 1);
    // A miss beside the board stays on the wall.
    vfx.draw({
      ...NOTHING,
      marks: [single(0, 300)],
      board: { turnDeg: 90, shift: { x: 0, y: 0 } },
    });
    expect(middle(corners(vfx)).y).toBeCloseTo(CENTRE.y + 0.3, 1);
  });

  it("draw nothing when there are none, and free their mesh in the end", () => {
    const vfx = create();
    vfx.draw(NOTHING);
    expect(vfx.object.visible).toBe(false);
    const { geometry, material } = vfx.object as THREE.Mesh<THREE.BufferGeometry, THREE.Material>;
    const freed = vi.fn();
    geometry.addEventListener("dispose", freed);
    material.addEventListener("dispose", freed);
    vfx.dispose();
    expect(freed).toHaveBeenCalledTimes(2);
  });
});
