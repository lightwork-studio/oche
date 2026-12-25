import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS, scaleRing } from "../../core/board/geometry";
import { hitTest } from "../../core/board/hit-test";
import { GAME_CONTENT } from "../../core/content/game";
import { createPipeline } from "../../core/effects/pipeline";
import { calmConditions } from "../../core/play/conditions";
import {
  LIGHT_POOL,
  lightCentre,
  MOST_DARK,
  MOST_SMOKE,
  SMOKE_BANK,
  smokeCentre,
} from "../../core/play/cover";
import {
  conditionsOf,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  startPlay,
  stepPlay,
} from "../../core/play/play";
import { createRng } from "../../core/rng";
import { DEFAULT_THROW_PARAMS } from "../../core/throw/thrower";
import { CHANGEOVER_MS } from "../board/changeover";
import { createHazardShow, type HazardView, JUKEBOX_LIGHTS, jukeboxGlow } from "./hazard-show";
import {
  bandsOnShow,
  createIceMesh,
  type IceBand,
  type IceOnShow,
  iceBands,
  iceOnShow,
} from "./ice";

const CALM = calmConditions(15_000);
const CENTRE = new THREE.Vector3(0, 1.73, 0);
const EYE = new THREE.Vector3(0, 1.7, 2.37);

/** `ice` on `geometry`, at rest. */
const lying = (ice: number, geometry = createBoardGeometry()): IceOnShow => {
  const board = { geometry, ice };
  return { from: board, to: board, share: 1 };
};

const view = (changes: Partial<HazardView> = {}): HazardView => ({
  conditions: CALM,
  ice: lying(0),
  timeMs: 0,
  light: 1,
  reducedMotion: false,
  tune: null,
  nail: null,
  aspect: 16 / 9,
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
        show.show(view({ conditions: { ...CALM, smoke: 0.8 }, timeMs, reducedMotion }));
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
        show.show(view({ conditions: { ...CALM, dark: 0.9 }, timeMs, reducedMotion }));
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
    const ice = find("ring-ice");
    expect(ice.parent).toBe(face);
    const { geometry } = ice;
    const at = geometry.getAttribute("position") as THREE.BufferAttribute;
    show.show(view({ ice: lying(0.3, iced) }));
    expect(ice.visible).toBe(true);
    const { version } = at;
    show.show(view({ ice: lying(0.3, iced), timeMs: 500 }));
    expect(at.version).toBe(version);
    show.show(view({ ice: lying(0.4, iced) }));
    expect(at.version).toBeGreaterThan(version);
    // The mesh the GPU has from the start, moved.
    expect(ice.geometry).toBe(geometry);
  });

  it("warms every part up and puts it back, and takes its ice off the board when freed", () => {
    const { show, face, find } = build();
    show.show(view({ conditions: { ...CALM, smoke: 1 } }));
    const names = ["smoke-bank", "spotlight-dark", "jukebox-glow", "ring-ice"];
    const seen = () => names.map((n) => find(n).visible);
    let during: boolean[] = [];
    show.warmUp(() => {
      during = seen();
    });
    expect(during).toEqual([true, true, true, true]);
    for (const name of names) {
      // Nothing keeps a part out of the draw: not the view's edge, nor a mesh without a triangle.
      expect(find(name).frustumCulled, name).toBe(false);
      expect(find(name).geometry.index?.count, name).toBeGreaterThan(0);
    }
    // The ice's colours carry how thick it is, which is a shader of its own.
    expect(find("ring-ice").geometry.getAttribute("color").itemSize).toBe(4);
    expect(seen()).toEqual([true, false, false, false]);
    show.dispose();
    expect(face.children).toEqual([]);
  });

  it("draws every piece of the room for the warm-up, also where the view doesn't reach", () => {
    const { show } = build();
    show.show(view());
    const names = ["pub-sign", "boom-mic", "high-tide", "cuckoo-clock", "one-nail"];
    const meshes: THREE.Mesh[] = [];
    for (const name of names) {
      show.object.getObjectByName(name)?.traverse((o) => {
        if (o instanceof THREE.Mesh) meshes.push(o);
      });
    }
    expect(meshes.length).toBeGreaterThan(30);
    const culled = () => meshes.map((m) => m.frustumCulled);
    const drawn = (o: THREE.Object3D | null): boolean =>
      o === null || (o.visible && drawn(o.parent));
    const before = culled();
    let missed: THREE.Mesh[] = meshes;
    show.warmUp(() => {
      missed = meshes.filter((m) => m.frustumCulled || !drawn(m));
    });
    expect(missed).toEqual([]);
    expect(culled()).toEqual(before);
    expect(names.map((name) => show.object.getObjectByName(name)?.visible)).not.toContain(true);
    show.dispose();
  });
});

describe("the ice", () => {
  const iced = (factor: number) =>
    createBoardGeometry(scaleRing(scaleRing(NO_MODIFIERS, "treble", factor), "double", factor));

  it("lies on what the rings have lost and never on a treble or a double that scores", () => {
    for (const factor of [0.91, 0.69, 0.57]) {
      const board = iced(factor);
      const plain = createBoardGeometry();
      const bands = iceBands({ geometry: board, ice: 1 - factor });
      expect(bands).toHaveLength(4);
      const { treble, double } = plain.rings;
      const ends = [treble.inner, treble.outer, double.inner, double.outer];
      bands.forEach((band, i) => {
        expect(band.far).toBeCloseTo(ends[i] ?? 0, 6);
      });
      const { geometry } = createIceMesh(bands);
      const at = geometry.getAttribute("position");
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

  it("has no width without the hazard, and is the same on every load, moved there or made there", () => {
    for (const { ring, far } of iceBands({ geometry: iced(1), ice: 0 })) expect(far).toBe(ring);
    const bands = iceBands({ geometry: iced(0.7), ice: 0.3 });
    const made = createIceMesh(bands).geometry.getAttribute("position").array;
    const moved = createIceMesh(iceBands({ geometry: iced(0.9), ice: 0.1 }));
    moved.lay(bands);
    expect([...moved.geometry.getAttribute("position").array]).toEqual([...made]);
  });

  /** Every step of the first `ms` of a leg with ice at level 3, which the player feels at `strength`. */
  function leg(strength: number, ms: number) {
    const id = "iced-rings";
    const config: PlayConfig = {
      board: NO_MODIFIERS,
      throw: DEFAULT_THROW_PARAMS,
      seats: [
        HUMAN_SEAT,
        { kind: "ai", name: "Walt", profile: { average: 40, checkoutRate: 0.1 } },
      ],
      match: {},
      ...DEFAULT_PLAY_TIMING,
      visitTimeMs: 1000,
      effects: createPipeline([GAME_CONTENT.createEffect(id, id, { cap: 3 }, strength)]),
    };
    const rng = createRng("ice");
    const states = [startPlay(config, rng, [], { [id]: { visits: 6, level: 3 } })];
    for (let t = 0; t < ms; t += 1000 / 60) {
      const last = states[states.length - 1];
      if (last === undefined) break;
      const nobody = { aim: null, breathe: false, throw: false };
      states.push(stepPlay(last, config, nobody, 1000 / 60, rng).state);
    }
    return { config, states };
  }

  /** Where the rings of a board ended before the ice: the same on both players' boards. */
  const PLAIN = iceBands({ geometry: createBoardGeometry(), ice: 0 }).map((b) => b.ring);

  it("covers what the thrower's own board has lost, for a player who feels less of it too", () => {
    for (const strength of [1, 0.5, 0]) {
      const { config, states } = leg(strength, 12_000);
      const turns = new Set<number>();
      for (const state of states) {
        const ice = iceOnShow(state, config, true);
        turns.add(state.turn);
        const factor = 0.91 ** (state.turn === 0 ? 3 * strength : 3);
        expect(ice.to.ice).toBeCloseTo(1 - factor, 9);
        bandsOnShow(ice).forEach((band, i) => {
          expect(band.far, `strength ${strength}`).toBeCloseTo(PLAIN[i] ?? 0, 6);
        });
      }
      expect(turns.size).toBe(2);
      const { ice, rivalIce } = conditionsOf(states[0] as (typeof states)[0], config);
      expect(ice === rivalIce).toBe(strength === 1);
    }
  });

  it("slides with the rings from one player's board to the other's", () => {
    const { config, states } = leg(0.5, 12_000);
    const start = states.findIndex((s) => s.turn === 1);
    const [mine, theirs] = [states[start - 1], states[start]].map((s) => {
      if (s === undefined) throw new Error("the rival never came up");
      return iceBands({ geometry: s.geometry, ice: 0 }).map((b) => b.ring);
    });
    let last: readonly IceBand[] | null = null;
    let between = 0;
    for (const state of states.slice(start, start + Math.ceil(CHANGEOVER_MS / (1000 / 60)) + 2)) {
      const show = iceOnShow(state, config, false);
      const bands = bandsOnShow(show);
      bands.forEach((band, i) => {
        // On the ring's edge as it is drawn: as far along as the face and the wires.
        const [a, b] = [mine?.[i] ?? 0, theirs?.[i] ?? 0];
        expect(band.ring).toBeCloseTo(a + (b - a) * show.share, 9);
        expect(band.far).toBeCloseTo(PLAIN[i] ?? 0, 6);
        if (last !== null) expect(Math.abs(band.ring - (last[i]?.ring ?? 0))).toBeLessThan(0.1);
      });
      if (show.share > 0 && show.share < 1) between++;
      last = bands;
    }
    expect(between).toBeGreaterThan(15);
    // With reduced motion it is there at once, as the rings are.
    const first = states[start];
    if (first !== undefined) expect(iceOnShow(first, config, true).share).toBe(1);
  });
});
