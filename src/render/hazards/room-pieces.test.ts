import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { BOOM_MIC, boomMic, pubSign } from "../../core/play/obstacles";
import { waterLine } from "../../core/play/tide";
import { MM } from "../board/board-mesh";
import {
  createRoomPieces,
  DROP_MS,
  dropDart,
  inSight,
  type PiecesView,
  viewHalf,
} from "./room-pieces";

const CENTRE = new THREE.Vector3(0, 1.73, 0);
const EYE = new THREE.Vector3(0, 1.7, 2.37);
const NONE = { sign: 0, mic: 0, tide: 0, cuckoo: 0 };

const show = (change: Partial<PiecesView>) => {
  const pieces = createRoomPieces(CENTRE, EYE);
  pieces.show({
    conditions: NONE,
    timeMs: 0,
    light: 1,
    reducedMotion: false,
    nail: null,
    aspect: 16 / 9,
    ...change,
  });
  pieces.object.updateMatrixWorld(true);
  const named = (name: string): THREE.Object3D => {
    const found = pieces.object.getObjectByName(name);
    if (found === undefined) throw new Error(`no ${name}`);
    return found;
  };
  return { pieces, named };
};

/** Where the player sees `p` on the board's plane, in millimetres from the board's centre. */
function seen(p: THREE.Vector3): { x: number; y: number } {
  const at = EYE.clone().lerp(p, (EYE.z - CENTRE.z) / (EYE.z - p.z));
  return { x: (at.x - CENTRE.x) / MM, y: (at.y - CENTRE.y) / MM };
}

/** The box on the board's plane that `mesh`'s front covers from the oche. */
function outline(mesh: THREE.Mesh) {
  const at = mesh.geometry.getAttribute("position");
  const points = Array.from({ length: at.count }, (_, i) =>
    seen(new THREE.Vector3().fromBufferAttribute(at, i).applyMatrix4(mesh.matrixWorld)),
  );
  const [xs, ys] = [points.map((p) => p.x), points.map((p) => p.y)];
  return {
    x: [Math.min(...xs), Math.max(...xs)] as const,
    y: [Math.min(...ys), Math.max(...ys)] as const,
  };
}
const firstMesh = (object: THREE.Object3D): THREE.Mesh => {
  let found: THREE.Mesh | null = null;
  object.traverse((o) => {
    if (found === null && o instanceof THREE.Mesh) found = o;
  });
  if (found === null) throw new Error("nothing to draw");
  return found;
};

describe("the hazards that are things in the room", () => {
  it("are not there without their hazard", () => {
    const { pieces } = show({});
    expect(pieces.parts).toHaveLength(5);
    expect(pieces.parts.map((p) => p.visible)).toEqual([false, false, false, false, false]);
  });

  it.each([false, true])("the sign covers what play says it does (reduced motion: %s)", (calm) => {
    for (const timeMs of [0, 1700, 2100, 3000]) {
      const { named } = show({ conditions: { ...NONE, sign: 0.7 }, timeMs, reducedMotion: calm });
      const { x, y } = outline(firstMesh(named("pub-sign")));
      const sign = pubSign(0.7, timeMs);
      if (sign === null) throw new Error("no sign");
      expect(Math.abs(x[0] - (sign.centre.x - sign.half.x)), `${timeMs}`).toBeLessThan(5);
      expect(Math.abs(x[1] - (sign.centre.x + sign.half.x)), `${timeMs}`).toBeLessThan(5);
      expect(Math.abs(y[0] - (sign.centre.y - sign.half.y)), `${timeMs}`).toBeLessThan(5);
      expect(Math.abs(y[1] - (sign.centre.y + sign.half.y)), `${timeMs}`).toBeLessThan(5);
    }
  });

  it("the microphone covers what play says it does", () => {
    for (const timeMs of [0, 3700, 5200]) {
      const { named } = show({ conditions: { ...NONE, mic: 1 }, timeMs });
      const { x, y } = outline(firstMesh(named("boom-mic")));
      const mic = boomMic(1, timeMs);
      if (mic === null) throw new Error("no microphone");
      // Its fur is uneven, and it is as deep as it is wide.
      expect(Math.abs(y[0] - (mic.centre.y - BOOM_MIC.half.y)), `${timeMs}`).toBeLessThan(8);
      expect(Math.abs(x[1] - x[0] - 2 * BOOM_MIC.half.x), `${timeMs}`).toBeLessThan(10);
    }
  });

  it("the water stands as high as play has it", () => {
    const timeMs = 5500;
    const { named } = show({ conditions: { ...NONE, tide: 0.84 }, timeMs });
    const sheet = firstMesh(named("high-tide"));
    const { top } = (sheet.material as THREE.ShaderMaterial).uniforms;
    const surface = new THREE.Vector3(0, top?.value as number, 0).applyMatrix4(sheet.matrixWorld);
    expect(seen(surface).y).toBeCloseTo(waterLine(0.84, timeMs), 3);
  });

  it("the clock hangs clear of the board, and its bird comes out when play says", () => {
    const at = (timeMs: number) => show({ conditions: { ...NONE, cuckoo: 1 }, timeMs });
    const clock = at(6000).named("cuckoo-clock");
    const box = new THREE.Box3().setFromObject(clock);
    expect((box.min.x - CENTRE.x) / MM).toBeGreaterThan(235);
    const depth = (timeMs: number): number =>
      new THREE.Box3().setFromObject(at(timeMs).named("cuckoo-clock")).max.z;
    expect(depth(6000)).toBeGreaterThan(depth(1000) + 0.05);
  });

  it("the clock is in view and clear of the board's numbers in a window of any shape", () => {
    for (const aspect of [
      0.4,
      0.5,
      9 / 16,
      0.67,
      0.75,
      0.92,
      0.94,
      1,
      1.25,
      4 / 3,
      1.5,
      1.68,
      16 / 9,
      2.4,
    ]) {
      // At the cap, with the bird out as far as it comes.
      const { named } = show({ conditions: { ...NONE, cuckoo: 1 }, timeMs: 6000, aspect });
      const half = viewHalf(aspect, EYE.distanceTo(CENTRE));
      named("cuckoo-clock").traverse((o) => {
        if (!(o instanceof THREE.Mesh)) return;
        const { x, y } = outline(o);
        expect(Math.max(...x.map(Math.abs)), `${aspect}`).toBeLessThan(half);
        expect(Math.max(...y.map(Math.abs)), `${aspect}`).toBeLessThan(half / aspect);
        const near = (from: number, to: number) => Math.max(0, from, -to);
        // The number ring and what holds it end at 226.
        expect(Math.hypot(near(...x), near(...y)), `${aspect}`).toBeGreaterThan(226);
      });
    }
  });

  it("the cords run from the nail to the board where it hangs", () => {
    const pose = { turnDeg: 12, shift: { x: 0, y: 0 } };
    const { named } = show({ nail: pose });
    const nail = named("one-nail");
    expect(nail.visible).toBe(true);
    // Both ends of each cord: one at the nail over the board's middle, one on the board's edge.
    const cords = nail.children.slice(-2) as THREE.Mesh[];
    const ends = cords.map((c) => {
      const half = new THREE.Vector3(0, c.scale.y / 2, 0).applyEuler(c.rotation);
      return [c.position.clone().add(half), c.position.clone().sub(half)].sort((a, b) => b.y - a.y);
    });
    for (const [up, down] of ends) {
      expect(up?.x).toBeCloseTo(0, 6);
      expect(Math.hypot(down?.x ?? 0, down?.y ?? 0)).toBeCloseTo(220, 0);
    }
    // Turned to the right, the board's top leans that way.
    expect((ends[0]?.[1]?.x ?? 0) + (ends[1]?.[1]?.x ?? 0)).toBeGreaterThan(20);
  });

  it("a dropped dart falls from in front of the board and is gone", () => {
    const dart = new THREE.Object3D();
    inSight(CENTRE, EYE, { x: 0, y: 100 }, 0.2, dart.position);
    const from = dart.position.clone();
    dropDart(dart, 200);
    expect(dart.visible).toBe(true);
    expect(dart.position.y).toBeLessThan(from.y - 0.1);
    dropDart(dart, DROP_MS + 1);
    expect(dart.visible).toBe(false);
  });
});
