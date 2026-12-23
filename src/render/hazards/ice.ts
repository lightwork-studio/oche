import * as THREE from "three";
import type { BoardGeometry } from "../../core/board/geometry";
import { conditionsOf, iceOn, type PlayConfig, type PlayState } from "../../core/play/play";
import { createRng } from "../../core/rng";
import { boardOnShow } from "../board/changeover";

/**
 * The ice on the treble and the double (the Black Ice hazard): a pale band along both edges of each
 * ring, over the width the ring has lost. What is left between them is the ring play scores.
 */
export interface IceBand {
  /** The edge on the ring, in millimetres from the centre: exactly where the ring ends now. */
  readonly ring: number;
  /** The far edge, where the ring ended before the ice. The same without any. */
  readonly far: number;
}

/** One board's ice: the board, and how much of its rings' width the ice took (from 0 to below 1). */
export interface IcedBoard {
  readonly geometry: BoardGeometry;
  readonly ice: number;
}

/** The ice on show: `to`'s, or on its way there from `from`'s, as the rings are (`changeover.ts`). */
export interface IceOnShow {
  readonly from: IcedBoard;
  readonly to: IcedBoard;
  /** How far it has come, from 0 to 1. */
  readonly share: number;
}

/** Around the board, in steps of 1.5 degrees. */
const STEPS = 240;
/** How high the ice lies on the face, in millimetres: under the wires' tops and the numbers. */
const LIFT = 0.15;
/** The bands of a board, from the centre out: the inner and the outer edge of the treble, then the double's. */
const OUTER = [false, true, false, true] as const;

/**
 * The four bands of ice on a board's rings. The ring's edges are the board's own, so the ice can
 * never cover a bed that scores.
 */
export function iceBands({ geometry, ice }: IcedBoard): readonly IceBand[] {
  const { treble, double } = geometry.rings;
  return [treble, double].flatMap(({ inner, outer }) => {
    const lost = ((outer - inner) * ice) / (1 - ice) / 2;
    return [
      { ring: inner, far: inner - lost },
      { ring: outer, far: outer + lost },
    ];
  });
}

/** The ice on the board `boardOnShow` shows: what each thrower's own board has lost to it. */
export function iceOnShow(state: PlayState, config: PlayConfig, reducedMotion: boolean): IceOnShow {
  const conditions = conditionsOf(state, config);
  const { from, to, fromPlayer, share } = boardOnShow(state, reducedMotion);
  const on = (geometry: BoardGeometry, player: number): IcedBoard => ({
    geometry,
    ice: iceOn(conditions, config, player),
  });
  return { from: on(from, fromPlayer), to: on(to, state.turn), share };
}

/** The bands on show: every edge as far along as the rings and the wires are. */
export function bandsOnShow({ from, to, share }: IceOnShow): readonly IceBand[] {
  const end = iceBands(to);
  if (share >= 1) return end;
  const start = iceBands(from);
  const along = (a: number, b: number): number => a + (b - a) * share;
  return end.map((band, i) => {
    const { ring, far } = start[i] ?? band;
    return { ring: along(ring, band.ring), far: along(far, band.far) };
  });
}

/** The ice as one mesh on the face, which is moved, never made anew. */
export interface IceMesh {
  readonly geometry: THREE.BufferGeometry;
  /** Lays the ice over `bands` (`iceBands`). */
  lay(bands: readonly IceBand[]): void;
}

/**
 * The mesh of the four bands, with colours that thin out towards a ragged far edge. The edge on the
 * ring is a clean circle.
 */
export function createIceMesh(bands: readonly IceBand[]): IceMesh {
  const rng = createRng("hazards:ice");
  /** How far each step's ice reaches, as a share of the way from the ring to the far edge. */
  const reaches: number[] = [];
  const colours: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  OUTER.forEach((outer, band) => {
    const steps = Array.from({ length: STEPS }, () => ({
      reach: 0.8 + 0.5 * rng.next(),
      shade: 0.86 + 0.14 * rng.next(),
    }));
    const first = band * 2 * (STEPS + 1);
    for (let i = 0; i <= STEPS; i++) {
      // The last step is the first again, so the ends meet.
      const { reach, shade } = steps[i % STEPS] ?? { reach: 1, shade: 1 };
      reaches.push(reach);
      for (const alpha of [0.95, 0.7]) {
        normals.push(0, 0, 1);
        colours.push(shade * 0.82, shade * 0.94, shade, alpha);
      }
    }
    for (let i = 0; i < STEPS; i++) {
      const a = first + 2 * i;
      index.push(
        ...(outer ? [a, a + 1, a + 3, a, a + 3, a + 2] : [a, a + 3, a + 1, a, a + 2, a + 3]),
      );
    }
  });
  const positions = new Float32Array(reaches.length * 2 * 3);
  const at = new THREE.BufferAttribute(positions, 3);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", at);
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
  geometry.setIndex(index);

  const lay = (next: readonly IceBand[]): void => {
    reaches.forEach((reach, k) => {
      const { ring, far } = next[Math.floor(k / (STEPS + 1))] ?? { ring: 0, far: 0 };
      const angle = (((k % (STEPS + 1)) % STEPS) / STEPS) * 2 * Math.PI;
      const [x, y] = [Math.cos(angle), Math.sin(angle)];
      const edge = ring + (far - ring) * reach;
      positions.set([ring * x, ring * y, LIFT, edge * x, edge * y, LIFT], k * 6);
    });
    at.needsUpdate = true;
  };
  lay(bands);
  return { geometry, lay };
}
