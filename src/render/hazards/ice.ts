import * as THREE from "three";
import type { BoardGeometry } from "../../core/board/geometry";
import { createRng } from "../../core/rng";

/**
 * The ice on the treble and the double (the Black Ice hazard): a pale band along both edges of each
 * ring, over the width the ring has lost. What is left between them is the ring play scores.
 */
export interface IceBand {
  /** The edge on the ring, in millimetres from the centre: exactly where the ring ends now. */
  readonly ring: number;
  /** The far edge, where the ring ended before the ice. */
  readonly far: number;
}

/** Around the board, in steps of 1.5 degrees. */
const STEPS = 240;
/** How high the ice lies on the face, in millimetres: under the wires' tops and the numbers. */
const LIFT = 0.15;

/**
 * The bands of ice on `geometry`'s rings, when ice has taken `ice` of their width (from 0 to below
 * 1). The ring's edges are the board's own, so the ice can never cover a bed that scores.
 */
export function iceBands(geometry: BoardGeometry, ice: number): readonly IceBand[] {
  if (!(ice > 0)) return [];
  const { treble, double } = geometry.rings;
  return [treble, double].flatMap(({ inner, outer }) => {
    const lost = ((outer - inner) * ice) / (1 - ice) / 2;
    return [
      { ring: inner, far: inner - lost },
      { ring: outer, far: outer + lost },
    ];
  });
}

/**
 * The bands as one mesh on the face, with colours that thin out towards a ragged far edge. The edge
 * on the ring is a clean circle.
 */
export function iceGeometry(bands: readonly IceBand[]): THREE.BufferGeometry {
  const rng = createRng("hazards:ice");
  const positions: number[] = [];
  const colours: number[] = [];
  const normals: number[] = [];
  const index: number[] = [];
  for (const { ring, far } of bands) {
    const first = positions.length / 3;
    for (let i = 0; i <= STEPS; i++) {
      const angle = ((i % STEPS) / STEPS) * 2 * Math.PI;
      // Each step draws its own numbers, but the last is the first again, so the ends meet.
      const seam = i === STEPS;
      const reach = seam
        ? (positions[first * 3 + 3] ?? 0)
        : ring + (far - ring) * (0.8 + 0.5 * rng.next());
      const shade = seam ? (colours[first * 4 + 2] ?? 1) : 0.86 + 0.14 * rng.next();
      for (const [r, alpha] of [
        [ring, 0.95],
        [reach, 0.7],
      ] as const) {
        positions.push(r * Math.cos(angle), r * Math.sin(angle), LIFT);
        normals.push(0, 0, 1);
        colours.push(shade * 0.82, shade * 0.94, shade, alpha);
      }
    }
    for (let i = 0; i < STEPS; i++) {
      const a = first + 2 * i;
      const quad =
        far > ring ? [a, a + 1, a + 3, a, a + 3, a + 2] : [a, a + 3, a + 1, a, a + 2, a + 3];
      index.push(...quad);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.Float32BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.Float32BufferAttribute(colours, 4));
  geometry.setIndex(index);
  return geometry;
}
