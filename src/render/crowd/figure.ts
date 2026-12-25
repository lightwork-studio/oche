import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

/**
 * The parts one of the crowd is put together from: a torso with its neck, a head with ears, two
 * pieces for an arm and something on the head. They are seen from behind and against the light, so
 * they are only shapes: no faces, fingers or folds. The `bare` attribute says which corners are skin
 * (or, on a glass, the beer's head) and which are cloth.
 *
 * Units are metres at life size. A figure faces the board, down -z. The torso's origin is between
 * the shoulders, the head's is where the neck meets it, and an arm's piece runs down its own -y from
 * the joint at its origin.
 */

/** Where things are on a figure, from between its shoulders. */
export const FIGURE = Object.freeze({
  /** Where the head sits on the neck. */
  neck: 0.12,
  /** The top of a bare head. */
  crown: 0.345,
  shoulder: Object.freeze({ x: 0.178, y: -0.035 }),
  /** The arm's two pieces, and how far the fist reaches past the second. */
  upperArm: 0.27,
  forearm: 0.25,
  fist: 0.05,
});

/** What somebody wears on their head, or how their hair is. */
export type Headwear =
  "flat-cap" | "docker-hat" | "bobble-hat" | "long-hair" | "bun" | "curls" | "trilby";

/** An oval cross-section of a shape that is round about the y axis: how high, wide and deep. */
type Ring = readonly [y: number, rx: number, rz: number, z?: number];

/** Skins `rings` from the bottom up into one smooth, closed shape. It is bare where `bare` says so. */
function loft(
  rings: readonly Ring[],
  segments: number,
  bare: (y: number) => boolean = () => false,
): THREE.BufferGeometry {
  const positions: number[] = [];
  const index: number[] = [];
  for (const [y, rx, rz, z = 0] of rings) {
    for (let s = 0; s < segments; s++) {
      const a = (s / segments) * Math.PI * 2;
      positions.push(Math.sin(a) * rx, y, z - Math.cos(a) * rz);
    }
  }
  for (let r = 0; r + 1 < rings.length; r++) {
    for (let s = 0; s < segments; s++) {
      const a = r * segments + s;
      const b = r * segments + ((s + 1) % segments);
      index.push(a, a + segments, b, b, a + segments, b + segments);
    }
  }
  for (const [end, up] of [
    [0, false],
    [rings.length - 1, true],
  ] as const) {
    const [y = 0, , , z = 0] = rings[end] ?? [];
    const middle = positions.length / 3;
    positions.push(0, y, z);
    for (let s = 0; s < segments; s++) {
      const a = end * segments + s;
      const b = end * segments + ((s + 1) % segments);
      if (up) index.push(a, middle, b);
      else index.push(b, middle, a);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const skin = positions.flatMap((y, i) => (i % 3 === 1 ? [bare(y) ? 1 : 0] : []));
  geometry.setAttribute("bare", new THREE.Float32BufferAttribute(skin, 1));
  geometry.setIndex(index);
  geometry.computeVertexNormals();
  return geometry;
}

/** A ball, squashed and moved, with only what `loft` shapes have, so the two can be merged. */
function ball(
  size: readonly [number, number, number],
  at: readonly [number, number, number],
  [around, down]: readonly [number, number] = [6, 4],
): THREE.BufferGeometry {
  const geometry = new THREE.SphereGeometry(1, around, down);
  geometry.deleteAttribute("uv");
  const corners = geometry.getAttribute("position").count;
  geometry.setAttribute("bare", new THREE.Float32BufferAttribute(new Float32Array(corners), 1));
  geometry.scale(...size);
  geometry.translate(...at);
  return geometry;
}

/** One geometry of several. The parts are freed. */
function merged(parts: readonly THREE.BufferGeometry[]): THREE.BufferGeometry {
  const whole = mergeGeometries([...parts]);
  for (const part of parts) part.dispose();
  return whole;
}

export function torsoGeometry(): THREE.BufferGeometry {
  return loft(
    [
      [-0.62, 0.17, 0.12],
      [-0.34, 0.165, 0.118],
      [-0.14, 0.196, 0.124],
      [-0.055, 0.212, 0.112],
      [-0.01, 0.2, 0.096],
      [0.022, 0.158, 0.082],
      [0.05, 0.098, 0.07],
      [0.08, 0.063, 0.062],
      [0.15, 0.056, 0.058, -0.006],
    ],
    14,
    (y) => y > 0.07,
  );
}

/** How far under the shoulders the hips are, and the feet of somebody who isn't given longer legs. */
export const LEGS = Object.freeze({ hips: 0.56, feet: 1.42 });

/** Both legs, from inside the torso down to the shoes. For those who are seen as far down as that. */
export function legsGeometry(): THREE.BufferGeometry {
  const { hips, feet } = LEGS;
  const leg = (side: number): THREE.BufferGeometry[] => {
    const trouser = loft(
      [
        [-feet + 0.03, 0.058, 0.07],
        [-feet + 0.12, 0.057, 0.064],
        [-feet + 0.4, 0.066, 0.072],
        [-feet + 0.6, 0.074, 0.086],
        [-hips - 0.16, 0.076, 0.092],
        // Narrower where the shirt hangs over them, so that they stay under it all round.
        [-hips - 0.06, 0.064, 0.07],
        [-hips, 0.06, 0.062],
      ],
      14,
    );
    trouser.translate(side * 0.084, 0, 0);
    // They stand a little apart, with the feet turned out.
    const shoe = ball([0.05, 0.045, 0.13], [0, 0, -0.045], [10, 6]);
    shoe.rotateY(-side * 0.25);
    shoe.translate(side * 0.092, -feet + 0.045, 0);
    return [trouser, shoe];
  };
  return merged([...leg(-1), ...leg(1)]);
}

export function headGeometry(): THREE.BufferGeometry {
  return merged([
    loft(
      [
        [-0.012, 0.04, 0.048, -0.014],
        [0.012, 0.057, 0.074, -0.012],
        [0.05, 0.069, 0.09, -0.008],
        [0.1, 0.077, 0.098],
        [0.145, 0.076, 0.099],
        [0.185, 0.064, 0.084],
        [0.212, 0.042, 0.056],
        [0.225, 0.014, 0.02],
      ],
      14,
    ),
    // Ears, which make it somebody's head from behind, and a nose for those who turn to the side.
    ball([0.011, 0.03, 0.02], [-0.08, 0.088, 0.004]),
    ball([0.011, 0.03, 0.02], [0.08, 0.088, 0.004]),
    ball([0.012, 0.022, 0.024], [0, 0.075, -0.1]),
  ]);
}

/**
 * How many sides an arm has. With half as many, all the light on its edge falls on the last side before the
 * outline, and where that one is seen edge on it is a broken line of bright pixels beside a dark arm. With
 * these it is a thinner and darker line, and the figures' material (`crowd-view.ts`) fades out the rest.
 */
const ARM_SIDES = 16;

/** The upper arm, from the shoulder to the elbow. */
export function upperArmGeometry(): THREE.BufferGeometry {
  const { upperArm } = FIGURE;
  return loft(
    [
      [-upperArm - 0.03, 0.02, 0.02],
      [-upperArm, 0.04, 0.04],
      [-upperArm * 0.4, 0.051, 0.051],
      [0, 0.056, 0.056],
      [0.045, 0.026, 0.026],
    ],
    ARM_SIDES,
  );
}

/** The forearm, from the elbow to the wrist, with the hand closed. */
export function forearmGeometry(): THREE.BufferGeometry {
  const { forearm, fist } = FIGURE;
  return loft(
    [
      [-forearm - fist, 0.02, 0.024],
      [-forearm - fist * 0.55, 0.039, 0.045],
      [-forearm - 0.004, 0.036, 0.042],
      [-forearm + 0.022, 0.026, 0.028],
      [-forearm * 0.4, 0.04, 0.04],
      [0, 0.04, 0.04],
      [0.03, 0.02, 0.02],
    ],
    ARM_SIDES,
    (y) => y < -forearm,
  );
}

/** Something for the head, from the same origin as the head. */
export function headwearGeometry(kind: Headwear): THREE.BufferGeometry {
  switch (kind) {
    case "flat-cap":
      // Low, wide and pulled forward over a short peak.
      return merged([
        loft(
          [
            [0.142, 0.084, 0.106],
            [0.168, 0.1, 0.124, -0.012],
            [0.196, 0.096, 0.12, -0.014],
            [0.222, 0.066, 0.088, -0.01],
            [0.232, 0.02, 0.03, -0.006],
          ],
          14,
        ),
        ball([0.062, 0.008, 0.045], [0, 0.15, -0.125]),
      ]);
    case "docker-hat":
      // A knitted hat with a thick roll round its edge.
      return loft(
        [
          [0.122, 0.082, 0.104],
          [0.132, 0.092, 0.115],
          [0.168, 0.092, 0.115],
          [0.178, 0.081, 0.103],
          [0.215, 0.072, 0.09],
          [0.243, 0.046, 0.058],
          [0.253, 0.012, 0.016],
        ],
        14,
      );
    case "bobble-hat":
      return merged([
        loft(
          [
            [0.115, 0.082, 0.104],
            [0.125, 0.09, 0.112],
            [0.16, 0.09, 0.112],
            [0.17, 0.082, 0.103],
            [0.215, 0.07, 0.086],
            [0.255, 0.036, 0.044],
            [0.265, 0.01, 0.012],
          ],
          14,
        ),
        ball([0.038, 0.037, 0.038], [0, 0.29, 0], [8, 6]),
      ]);
    case "long-hair":
      return loft(
        [
          [-0.1, 0.062, 0.03, 0.085],
          [-0.06, 0.092, 0.046, 0.07],
          [0.02, 0.098, 0.07, 0.044],
          [0.1, 0.094, 0.094, 0.02],
          [0.16, 0.087, 0.1, 0.008],
          [0.21, 0.063, 0.076, 0.003],
          [0.24, 0.02, 0.026],
        ],
        14,
      );
    case "bun":
      return merged([
        loft(
          [
            [0.07, 0.07, 0.076, 0.03],
            [0.12, 0.084, 0.09, 0.018],
            [0.17, 0.078, 0.092, 0.008],
            [0.212, 0.055, 0.068],
            [0.236, 0.016, 0.02],
          ],
          14,
        ),
        ball([0.042, 0.04, 0.042], [0, 0.245, 0.045], [8, 6]),
      ]);
    case "curls":
      return merged([
        ball([0.1, 0.098, 0.112], [0, 0.155, 0.016], [8, 6]),
        // Curls all over it, but not in the face.
        ...[0, 1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11].map((i) => {
          const up = 0.95 - i * 0.12;
          const out = Math.sqrt(1 - up * up);
          const round = i * 2.4;
          return ball(
            [0.04, 0.04, 0.04],
            [
              0.082 * out * Math.sin(round),
              0.15 + 0.085 * up,
              0.03 + 0.085 * out * Math.cos(round),
            ],
          );
        }),
      ]);
    case "trilby":
      return loft(
        [
          [0.15, 0.118, 0.142],
          [0.157, 0.128, 0.152],
          [0.166, 0.084, 0.106],
          [0.2, 0.08, 0.1],
          [0.255, 0.066, 0.086],
          [0.262, 0.034, 0.066],
        ],
        14,
      );
  }
}

/** A pint glass from its foot up, with its beer's head. */
export function pintGeometry(): THREE.BufferGeometry {
  return loft(
    [
      [0, 0.029, 0.029],
      [0.005, 0.031, 0.031],
      [0.105, 0.041, 0.041],
      [0.108, 0.043, 0.043],
      [0.138, 0.044, 0.044],
      [0.152, 0.026, 0.026],
    ],
    10,
    (y) => y > 0.106,
  );
}
