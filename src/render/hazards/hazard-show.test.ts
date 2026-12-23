import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS, scaleRing } from "../../core/board/geometry";
import { hitTest } from "../../core/board/hit-test";
import {
  LIGHT_POOL,
  lightCentre,
  MOST_DARK,
  MOST_SMOKE,
  SMOKE_BANK,
  smokeCentre,
} from "../../core/play/cover";
import { createHazardShow, type HazardView, JUKEBOX_LIGHTS, jukeboxGlow } from "./hazard-show";
import { iceBands, iceGeometry } from "./ice";

const CENTRE = new THREE.Vector3(0, 1.73, 0);
const EYE = new THREE.Vector3(0, 1.7, 2.37);

const view = (changes: Partial<HazardView> = {}): HazardView => ({
  conditions: { smoke: 0, dark: 0, ice: 0 },
  timeMs: 0,
  light: 1,
  reducedMotion: false,
  geometry: createBoardGeometry(),
  tune: null,
  ...changes,
});

function build() {
  const face = new THREE.Group();
  const show = createHazardShow({ centre: CENTRE, eye: EYE, face });
  const find = (name: string): THREE.Mesh => {
    const mesh = show.object.getObjectByName(name) ?? face.getObjectByName(name);
    if (!(mesh instanceof THREE.Mesh)) throw new Error(`no ${name}`);
    return mesh;
  };
  const uniforms = (name: string) => (find(name).material as THREE.ShaderMaterial).uniforms;
  return { show, face, find, uniforms };
}

/** The point of the board's plane that the player sees behind `local` of `mesh`, in millimetres. */
function behind(mesh: THREE.Mesh, local: THREE.Vector3): { x: number; y: number } {
  mesh.updateMatrixWorld(true);
  const at = mesh.localToWorld(local.clone());
  const on = EYE.clone().lerp(at, (EYE.z - CENTRE.z) / (EYE.z - at.z));
  return { x: (on.x - CENTRE.x) * 1000, y: (on.y - CENTRE.y) * 1000 };
}

describe("the hazards' picture", () => {
  it("shows nothing without a hazard", () => {
    const { show, find } = build();
    show.show(view());
    for (const name of ["smoke-bank", "spotlight-dark", "jukebox-glow", "ring-ice"]) {
      expect(find(name).visible, name).toBe(false);
    }
  });

  it("draws the smoke over the points of the board it covers in play, with reduced motion too", () => {
    const { show, find, uniforms } = build();
    for (const reducedMotion of [false, true]) {
      for (const timeMs of [1000, 3300, 4500, 21_700]) {
        show.show(view({ conditions: { smoke: 0.8, dark: 0, ice: 0 }, timeMs, reducedMotion }));
        const smoke = find("smoke-bank");
        expect(smoke.visible).toBe(true);
        const want = smokeCentre(timeMs);
        const middle = behind(smoke, new THREE.Vector3());
        expect(middle.x).toBeCloseTo(want.x, 6);
        expect(middle.y).toBeCloseTo(want.y, 6);
        const edge = behind(smoke, new THREE.Vector3(SMOKE_BANK.halfWidthMm, 0, 0));
        expect(edge.x - middle.x).toBeCloseTo(SMOKE_BANK.halfWidthMm, 6);
        const { opacity, churn, core } = uniforms("smoke-bank");
        expect(opacity?.value).toBeCloseTo(0.8 * MOST_SMOKE, 9);
        expect(core?.value).toBe(SMOKE_BANK.core);
        // Only the smoke's own churning stops.
        expect(churn?.value === 0).toBe(reducedMotion);
      }
    }
  });

  it("draws the dark round the pool of light where play has it, with reduced motion too", () => {
    const { show, find, uniforms } = build();
    for (const reducedMotion of [false, true]) {
      for (const timeMs of [0, 1900, 8000]) {
        show.show(view({ conditions: { smoke: 0, dark: 0.9, ice: 0 }, timeMs, reducedMotion }));
        const middle = behind(find("spotlight-dark"), new THREE.Vector3());
        expect(middle.x).toBeCloseTo(0, 6);
        expect(middle.y).toBeCloseTo(0, 6);
        const { pool, core, edge, opacity, still } = uniforms("spotlight-dark");
        expect(pool?.value).toMatchObject(lightCentre(timeMs));
        expect([core?.value, edge?.value]).toEqual([LIGHT_POOL.coreMm, LIGHT_POOL.edgeMm]);
        expect(opacity?.value).toBeCloseTo(0.9 * MOST_DARK, 9);
        // The light no longer sweeps the room, only the board.
        expect(still?.value).toBe(reducedMotion ? 1 : 0);
      }
    }
  });

  it("glows with the record in slow beats, and steadily with reduced motion", () => {
    for (const tempo of ["quick", "slow"] as const) {
      expect(JUKEBOX_LIGHTS[tempo].beatMs).toBeGreaterThan(900);
      const tune = { tempo, level: 4 };
      const glow = (reduced: boolean) =>
        Array.from({ length: 600 }, (_, i) => jukeboxGlow(tune, i * 10, reduced));
      expect(new Set(glow(true)).size).toBe(1);
      const beats = glow(false);
      expect(Math.max(...beats)).toBeLessThanOrEqual(1);
      expect(Math.min(...beats)).toBeGreaterThan(0.6);
      // Turns from brighter to darker: at most seven in six seconds.
      const peaks = beats.filter(
        (b, i) => i > 0 && b > (beats[i - 1] ?? 0) && b >= (beats[i + 1] ?? 1),
      );
      expect(peaks.length).toBeLessThanOrEqual(7);
    }
    const { show, find, uniforms } = build();
    show.show(view({ tune: { tempo: "slow", level: 1 } }));
    expect(find("jukebox-glow").visible).toBe(true);
    const colour = (): string => JSON.stringify(uniforms("jukebox-glow").colour?.value);
    const slow = colour();
    show.show(view({ tune: { tempo: "quick", level: 1 } }));
    expect(colour()).not.toBe(slow);
  });

  it("keeps the ice on the board, and lays it again only for another board", () => {
    const { show, face, find } = build();
    const iced = createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 0.7));
    const conditions = { smoke: 0, dark: 0, ice: 0.3 };
    show.show(view({ conditions, geometry: iced }));
    const ice = find("ring-ice");
    expect(ice.parent).toBe(face);
    const { geometry } = ice;
    show.show(view({ conditions, geometry: iced, timeMs: 500 }));
    expect(ice.geometry).toBe(geometry);
    show.show(view({ conditions: { ...conditions, ice: 0.4 }, geometry: iced }));
    expect(ice.geometry).not.toBe(geometry);
  });

  it("warms every part up and puts it back, and takes its ice off the board when freed", () => {
    const { show, face, find } = build();
    show.show(view({ conditions: { smoke: 1, dark: 0, ice: 0 } }));
    const names = ["smoke-bank", "spotlight-dark", "jukebox-glow", "ring-ice"];
    const seen = () => names.map((n) => find(n).visible);
    let during: boolean[] = [];
    show.warmUp(() => {
      during = seen();
    });
    expect(during).toEqual([true, true, true, true]);
    expect(seen()).toEqual([true, false, false, false]);
    show.dispose();
    expect(face.children).toEqual([]);
  });
});

describe("the ice", () => {
  const iced = (factor: number) =>
    createBoardGeometry(scaleRing(scaleRing(NO_MODIFIERS, "treble", factor), "double", factor));

  it("lies on what the rings have lost and never on a treble or a double that scores", () => {
    for (const factor of [0.91, 0.69, 0.57]) {
      const board = iced(factor);
      const plain = createBoardGeometry();
      const bands = iceBands(board, 1 - factor);
      expect(bands).toHaveLength(4);
      const { treble, double } = plain.rings;
      const ends = [treble.inner, treble.outer, double.inner, double.outer];
      bands.forEach((band, i) => {
        expect(band.far).toBeCloseTo(ends[i] ?? 0, 6);
      });
      const mesh = iceGeometry(bands);
      const at = mesh.getAttribute("position");
      const mids = bands.map(({ ring, far }) => (ring + far) / 2);
      for (const r of mids) {
        const { ring } = hitTest({ x: r * Math.sin(0.05), y: r * Math.cos(0.05) }, board);
        expect(["treble", "double"]).not.toContain(ring);
      }
      // Every corner of the mesh is off the rings, or on their very edge.
      for (let i = 0; i < at.count; i++) {
        const r = Math.hypot(at.getX(i), at.getY(i));
        for (const { inner, outer } of [board.rings.treble, board.rings.double]) {
          expect(r <= inner + 1e-3 || r >= outer - 1e-3).toBe(true);
        }
      }
    }
  });

  it("isn't there without the hazard, and is the same on every load", () => {
    expect(iceBands(iced(1), 0)).toEqual([]);
    const lay = () => [...iceGeometry(iceBands(iced(0.7), 0.3)).getAttribute("position").array];
    expect(lay()).toEqual(lay());
  });
});
