import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { EYE_HEIGHT } from "../camera";
import { BOARD_CENTRE_HEIGHT, OCHE_DISTANCE } from "../venue";
import { glowOf } from "./crowd-view";
import {
  createFanfare,
  FANFARES,
  type FanfareAt,
  type FanfareKind,
  type FanfareStyle,
} from "./fanfare";

const STYLES: readonly FanfareStyle[] = ["beer-mats", "signal-flags", "snow", "confetti"];
const KINDS = Object.keys(FANFARES) as FanfareKind[];
/** The board's outer edge, in metres. */
const BOARD = 0.226;

function meshOf(view: { object: THREE.Object3D }): THREE.InstancedMesh {
  if (!(view.object instanceof THREE.InstancedMesh)) throw new Error("not one instanced mesh");
  return view.object;
}

/** Where the corners of every flying piece are seen against the board's plane, from its centre. */
function seen(mesh: THREE.InstancedMesh): { x: number; y: number }[] {
  const points: { x: number; y: number }[] = [];
  const place = new THREE.Matrix4();
  const corner = new THREE.Vector3();
  const position = mesh.geometry.getAttribute("position");
  for (let i = 0; i < mesh.count; i++) {
    mesh.getMatrixAt(i, place);
    if (place.determinant() === 0) continue;
    for (let k = 0; k < position.count; k++) {
      corner.fromBufferAttribute(position, k).applyMatrix4(place);
      const reach = OCHE_DISTANCE / (OCHE_DISTANCE - corner.z);
      points.push({
        x: corner.x * reach,
        y: EYE_HEIGHT + (corner.y - EYE_HEIGHT) * reach - BOARD_CENTRE_HEIGHT,
      });
    }
  }
  return points;
}

describe("what flies at the biggest moments", () => {
  it.each(STYLES)("%s: never passes in front of the board, and is gone by the end", (style) => {
    const view = createFanfare(style, "test");
    const mesh = meshOf(view);
    for (const kind of KINDS) {
      let most = 0;
      for (let ageMs = 0; ageMs < FANFARES[kind].ms; ageMs += 50) {
        view.show([{ kind, ageMs }], 1);
        const points = seen(mesh);
        most = Math.max(most, points.length);
        for (const { x, y } of points) expect(Math.hypot(x, y)).toBeGreaterThan(BOARD + 0.02);
      }
      expect(most).toBeGreaterThan(0);
      view.show([{ kind, ageMs: FANFARES[kind].ms }], 1);
      expect(seen(mesh)).toEqual([]);
    }
    view.dispose();
  });

  it("draws nothing while the air is clear, and one mesh whatever is under way", () => {
    const view = createFanfare("confetti", "test");
    const mesh = meshOf(view);
    expect(mesh.visible).toBe(true);
    expect(mesh.count).toBe(0);
    view.show([{ kind: "checkout", ageMs: 1400 }], 1);
    const checkout = seen(mesh).length;
    // A won run follows on its checkout: what is in the air stays there.
    view.show(
      [
        { kind: "checkout", ageMs: 1400 },
        { kind: "run", ageMs: 0 },
      ],
      1,
    );
    expect(seen(mesh)).toHaveLength(checkout);
    view.show([], 1);
    expect(mesh.count).toBe(0);
    view.dispose();
  });

  it.each(STYLES)("%s: leaves a fanfare's pieces alone when another starts or ends", (style) => {
    const view = createFanfare(style, "test");
    const mesh = meshOf(view);
    /** Where every piece in the air is. */
    const flying = (under: readonly FanfareAt[]): string[] => {
      view.show(under, 1);
      const place = new THREE.Matrix4();
      const found: string[] = [];
      for (let i = 0; i < mesh.count; i++) {
        mesh.getMatrixAt(i, place);
        if (place.determinant() !== 0) found.push(place.elements.map((n) => n.toFixed(6)).join());
      }
      return found;
    };
    for (const kind of KINDS) {
      for (const other of KINDS.filter((k) => k !== kind)) {
        const at = { kind, ageMs: FANFARES[kind].ms / 2 };
        const alone = flying([at]);
        expect(alone.length).toBeGreaterThan(5);
        // All of them are where they were, on either side of the other one, down to its last step.
        for (const ageMs of [0, 900, FANFARES[other].ms - 1]) {
          expect(flying([at, { kind: other, ageMs }])).toEqual(expect.arrayContaining(alone));
          expect(flying([{ kind: other, ageMs }, at])).toEqual(expect.arrayContaining(alone));
        }
      }
    }
    // So a won run's go on as they were once its checkout's are down.
    const run = { kind: "run", ageMs: 1800 } as const;
    const checkout = { kind: "checkout", ageMs: FANFARES.checkout.ms - 1 } as const;
    expect(flying([run])).toEqual(flying([checkout, run]));
    view.dispose();
  });

  it("puts the same pieces in the same places at the same moment", () => {
    const [a, b] = [createFanfare("snow", "test"), createFanfare("snow", "test")];
    b.show([{ kind: "run", ageMs: 3000 }], 1);
    for (const view of [a, b]) view.show([{ kind: "maximum", ageMs: 900 }], 1);
    expect(seen(meshOf(b))).toEqual(seen(meshOf(a)));
    expect(seen(meshOf(a)).length).toBeGreaterThan(0);
  });

  it("swells the light on the crowd once and slowly, so nothing flashes", () => {
    for (const kind of KINDS) {
      const { ms, light } = FANFARES[kind];
      const glow = Array.from({ length: Math.ceil(ms / 10) + 1 }, (_, i) =>
        glowOf({ kind, ageMs: Math.min(ms, i * 10) }),
      );
      expect(glow[0]).toBe(0);
      expect(glow.at(-1)).toBeCloseTo(0, 6);
      expect(Math.max(...glow)).toBeCloseTo(light, 1);
      const turns = glow.filter(
        (g, i) => i > 0 && i < glow.length - 1 && g > (glow[i - 1] ?? 0) && g >= (glow[i + 1] ?? 0),
      );
      expect(turns.length).toBeLessThanOrEqual(1);
      // Three steps of 10 ms are more than half a frame of a slow screen.
      glow.forEach((g, i) => {
        expect(Math.abs(g - (glow[i - 3] ?? g))).toBeLessThan(0.15);
      });
    }
  });
});
