import * as THREE from "three";
import { type Bounds, type Distance, type Surface, surfaceOf } from "./surface";

/**
 * The player's right hand and sleeve, built from numbers: no model file. The hand is a skeleton of
 * tapered bones wrapped in one soft skin (`surface.ts`), like a hand carved from a block, so it has
 * no seams at the joints. There are two of them: one that holds a dart by its barrel, between the
 * thumb and the first two fingers, and one just after it let go. The sleeve is the league's shirt
 * in blue, with a cream cuff and a brass band and button.
 *
 * Everything is in millimetres in the dart's own frame (`dart.ts`): the dart's point is the
 * origin, it points down -z, and +y is up. The wrist is at `WRIST`.
 */

type Point = readonly [number, number, number];

/** Where the hand turns against the arm. */
export const WRIST: Point = [47, -92, 92];

/** A finger from its knuckle to its tip: the joints, and how thick it is at each. */
interface Digit {
  readonly joints: readonly [Point, Point, Point, Point] | readonly [Point, Point, Point];
  readonly radii: readonly number[];
}

interface Skeleton {
  readonly index: Digit;
  readonly middle: Digit;
  readonly ring: Digit;
  readonly little: Digit;
  readonly thumb: Digit;
}

const FINGER = [10, 9, 8, 7.2] as const;
const LITTLE = [9, 7.8, 7, 6.2] as const;
const THUMB = [13.5, 10.5, 8.6] as const;

const KNUCKLES = {
  index: [44, -4, 72],
  middle: [54, -5, 53],
  ring: [59, -13, 35],
  little: [59, -25, 19],
} as const satisfies Record<string, Point>;

/** Holding a dart: the pads of the thumb, the index and the middle finger on the barrel. */
const GRIP: Skeleton = {
  index: { joints: [KNUCKLES.index, [33, 36, 64], [13, 32, 57], [3, 11.5, 54]], radii: FINGER },
  middle: { joints: [KNUCKLES.middle, [43, 37, 41], [20, 31, 36], [8, 9.5, 37]], radii: FINGER },
  ring: { joints: [KNUCKLES.ring, [53, 26, 22], [31, 25, 15], [18, 7, 19]], radii: FINGER },
  little: { joints: [KNUCKLES.little, [57, 6, 5], [41, 9, -2], [30, -5, 2]], radii: LITTLE },
  thumb: {
    joints: [
      [14, -46, 92],
      [-9, -26, 74],
      [-8.5, -9, 57],
    ],
    radii: THUMB,
  },
};

/** Just let go: the fingers follow the dart, and the thumb has dropped away. */
const OPEN: Skeleton = {
  index: { joints: [KNUCKLES.index, [34, 33, 50], [25, 42, 28], [17, 42, 8]], radii: FINGER },
  middle: { joints: [KNUCKLES.middle, [45, 34, 31], [37, 42, 7], [30, 40, -14]], radii: FINGER },
  ring: { joints: [KNUCKLES.ring, [54, 24, 14], [46, 29, -8], [38, 22, -26]], radii: FINGER },
  little: { joints: [KNUCKLES.little, [58, 4, 0], [51, 8, -16], [43, 2, -29]], radii: LITTLE },
  thumb: {
    joints: [
      [10, -46, 88],
      [-14, -26, 64],
      [-19, -10, 44],
    ],
    radii: THUMB,
  },
};

/** A tapered bone: a cone with round ends, `ra` thick at `a` and `rb` at `b`. */
interface Bone {
  readonly a: Point;
  readonly b: Point;
  readonly ra: number;
  readonly rb: number;
}

function digitBones({ joints, radii }: Digit): Bone[] {
  const bones: Bone[] = [];
  for (let i = 0; i + 1 < joints.length; i++) {
    const a = joints[i];
    const b = joints[i + 1];
    const ra = radii[i];
    const rb = radii[i + 1];
    if (a && b && ra !== undefined && rb !== undefined) bones.push({ a, b, ra, rb });
  }
  return bones;
}

/** The back and the ball of the hand, and the wrist down into the cuff. */
function palmBones(hand: Skeleton): Bone[] {
  const thumb = hand.thumb.joints[0];
  return [
    { a: WRIST, b: KNUCKLES.index, ra: 17, rb: 12 },
    { a: WRIST, b: KNUCKLES.middle, ra: 17, rb: 12.5 },
    { a: WRIST, b: KNUCKLES.ring, ra: 17, rb: 12 },
    { a: WRIST, b: KNUCKLES.little, ra: 16, rb: 11 },
    { a: [40, -78, 92], b: thumb, ra: 19, rb: 13.5 },
    { a: [26, -46, 84], b: [40, -18, 70], ra: 10, rb: 9 },
    { a: WRIST, b: [WRIST[0] + 7, WRIST[1] - 24, WRIST[2] + 12], ra: 18, rb: 15 },
  ];
}

/** The smaller of two distances, rounded where they meet, over about `k` millimetres. */
function softMin(a: number, b: number, k: number): number {
  const gap = a < b ? b - a : a - b;
  const least = Math.min(a, b);
  if (gap >= k) return least;
  const h = k - gap;
  return least - (h * h) / (4 * k);
}

/** Numbers a bone takes in `bonesDistance`'s table. */
const PER_BONE = 9;

/**
 * The distance to the skin over `bones` as one shape, rounded where they meet, over about `k`
 * millimetres. It runs a few hundred thousand times for a hand, so the bones are one flat table.
 */
function bonesDistance(bones: readonly Bone[], k: number): Distance {
  const table = new Float64Array(bones.length * PER_BONE);
  bones.forEach(({ a, b, ra, rb }, i) => {
    const bx = b[0] - a[0];
    const by = b[1] - a[1];
    const bz = b[2] - a[2];
    const perLength = 1 / (bx * bx + by * by + bz * bz);
    table.set([...a, bx, by, bz, perLength, ra, rb - ra], i * PER_BONE);
  });
  return (x, y, z) => {
    let d = FAR;
    for (let i = 0; i < table.length; i += PER_BONE) {
      const px = x - (table[i] as number);
      const py = y - (table[i + 1] as number);
      const pz = z - (table[i + 2] as number);
      const bx = table[i + 3] as number;
      const by = table[i + 4] as number;
      const bz = table[i + 5] as number;
      const along = (px * bx + py * by + pz * bz) * (table[i + 6] as number);
      const t = Math.min(1, Math.max(0, along));
      const dx = px - bx * t;
      const dy = py - by * t;
      const dz = pz - bz * t;
      const thick = (table[i + 7] as number) + (table[i + 8] as number) * t;
      d = softMin(d, Math.sqrt(dx * dx + dy * dy + dz * dz) - thick, k);
    }
    return d;
  };
}

/** Farther than anything on the hand, in millimetres. */
const FAR = 1e6;

/** Over how much a finger is rounded into the hand, into the finger beside it and at its joints. */
const ROUNDED = { hand: 10, fingers: 2.5, joints: 3 } as const;

/** The skin: soft where a finger meets the hand, a crease where two fingers touch. */
function skinDistance(hand: Skeleton): Distance {
  const palm = bonesDistance(palmBones(hand), 14);
  const digits = [hand.index, hand.middle, hand.ring, hand.little, hand.thumb].map((digit) => ({
    distance: bonesDistance(digitBones(digit), ROUNDED.joints),
    ...ballAround(digit),
  }));
  // Each finger's rounding takes a quarter of `ROUNDED.fingers` off at most, so past this over the
  // palm's distance a finger can't reach the skin, not even by way of the others.
  const clear = ROUNDED.hand + ROUNDED.fingers * (1 + digits.length / 4);
  return (x, y, z) => {
    const toPalm = palm(x, y, z);
    let d = FAR;
    for (const { distance, centre, radius } of digits) {
      const dx = x - centre[0];
      const dy = y - centre[1];
      const dz = z - centre[2];
      const least = Math.sqrt(dx * dx + dy * dy + dz * dz) - radius;
      // Most points are near one or two fingers. The others wouldn't change the result.
      if (least >= Math.min(toPalm + clear, d + ROUNDED.fingers)) continue;
      d = softMin(d, distance(x, y, z), ROUNDED.fingers);
    }
    return softMin(toPalm, d, ROUNDED.hand);
  };
}

/** A ball with the whole finger in it, its rounded joints too. */
function ballAround({ joints, radii }: Digit): { readonly centre: Point; readonly radius: number } {
  const middle = (axis: 0 | 1 | 2): number =>
    joints.reduce((sum, joint) => sum + joint[axis], 0) / joints.length;
  const centre: Point = [middle(0), middle(1), middle(2)];
  const reach = joints.map(
    ([x, y, z], i) =>
      Math.hypot(x - centre[0], y - centre[1], z - centre[2]) + (radii[i] ?? 0) + ROUNDED.joints,
  );
  return { centre, radius: Math.max(...reach) };
}

const BOUNDS: Bounds = { min: [-36, -160, -44], max: [92, 60, 128] };
/** The skin's grid, in millimetres. */
const CELL = 3.2;

const SKIN = new THREE.Color(0xe6b594);
const SKIN_WARM = new THREE.Color(0xd98f74);
const NAIL = 0xf0cdb4;

/** The skin as a geometry, its colour deeper in the creases and warmer at the fingertips. */
function skinGeometry(hand: Skeleton): THREE.BufferGeometry {
  const distance = skinDistance(hand);
  const surface: Surface = surfaceOf(distance, BOUNDS, CELL);
  const { positions, normals } = surface;
  const colours = new Float32Array(positions.length);
  const tips = [hand.index, hand.middle, hand.ring, hand.little, hand.thumb].map(
    (d) => d.joints[d.joints.length - 1] as Point,
  );
  const colour = new THREE.Color();
  for (let i = 0; i < positions.length; i += 3) {
    const x = positions[i] ?? 0;
    const y = positions[i + 1] ?? 0;
    const z = positions[i + 2] ?? 0;
    const nx = normals[i] ?? 0;
    const ny = normals[i + 1] ?? 0;
    const nz = normals[i + 2] ?? 0;
    // How open the surface is: how far the skin has fallen away a little way out from it.
    let open = 0;
    for (const reach of [5, 12]) {
      open += Math.max(0, distance(x + nx * reach, y + ny * reach, z + nz * reach)) / reach / 2;
    }
    const tip = Math.min(...tips.map((t) => Math.hypot(x - t[0], y - t[1], z - t[2])));
    colour.copy(SKIN).lerp(SKIN_WARM, 0.55 * Math.max(0, 1 - tip / 16));
    colour.multiplyScalar(0.42 + 0.58 * Math.min(1, open));
    colour.toArray(colours, i);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(colours, 3));
  geometry.setIndex(new THREE.BufferAttribute(surface.indices, 1));
  return geometry;
}

/** Where the thumb's nail sits: on the far side of the thumb's end from the barrel. */
function placeNail(nail: THREE.Object3D, thumb: Digit): void {
  const n = thumb.joints.length;
  const tip = new THREE.Vector3(...(thumb.joints[n - 1] as Point));
  const joint = new THREE.Vector3(...(thumb.joints[n - 2] as Point));
  const along = tip.clone().sub(joint).normalize();
  // Away from the barrel's axis, square to the thumb.
  const out = new THREE.Vector3(tip.x, tip.y, 0);
  out.addScaledVector(along, -out.dot(along)).normalize();
  const across = new THREE.Vector3().crossVectors(out, along);
  nail.quaternion.setFromRotationMatrix(new THREE.Matrix4().makeBasis(across, out, along));
  nail.position.copy(tip).addScaledVector(out, 7).addScaledVector(along, 1.5);
}

export interface HandModel {
  /** The hand in the dart's frame, in millimetres, turning about `WRIST`. */
  readonly hand: THREE.Object3D;
  /**
   * The sleeve, in millimetres: its opening at the origin, and the arm along its -y. It is separate
   * from the hand so the wrist can bend.
   */
  readonly sleeve: THREE.Object3D;
  /** Shows the hand that holds a dart, or the one that has let go. */
  setGrip(holding: boolean): void;
  dispose(): void;
}

export function createHandModel(): HandModel {
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(thing: T): T => {
    owned.push(thing);
    return thing;
  };
  const skin = own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.62 }));
  const nailMaterial = own(new THREE.MeshStandardMaterial({ color: NAIL, roughness: 0.35 }));
  const nailGeometry = own(new THREE.SphereGeometry(1, 12, 8));
  nailGeometry.scale(5.4, 2.2, 7);

  const hand = new THREE.Group();
  hand.name = "hand";
  const build = (skeleton: Skeleton, name: string): THREE.Object3D => {
    const group = new THREE.Group();
    group.name = name;
    group.add(new THREE.Mesh(own(skinGeometry(skeleton)), skin));
    const nail = new THREE.Mesh(nailGeometry, nailMaterial);
    placeNail(nail, skeleton.thumb);
    group.add(nail);
    hand.add(group);
    return group;
  };
  const grip = build(GRIP, "hand-grip");
  const open = build(OPEN, "hand-open");
  open.visible = false;

  return {
    hand,
    sleeve: buildSleeve(own),
    setGrip(holding) {
      grip.visible = holding;
      open.visible = !holding;
    },
    dispose() {
      for (const thing of owned) thing.dispose();
      owned.length = 0;
    },
  };
}

/** How long the sleeve is, in millimetres: long enough to leave every view. */
const SLEEVE_LENGTH = 620;

function buildSleeve(own: <T extends { dispose(): void }>(thing: T) => T): THREE.Object3D {
  const sleeve = new THREE.Group();
  sleeve.name = "sleeve";
  const cloth = own(
    new THREE.MeshStandardMaterial({ color: 0x34678a, roughness: 0.85, flatShading: true }),
  );
  const cream = own(new THREE.MeshStandardMaterial({ color: 0xefe3c7, roughness: 0.8 }));
  const brass = own(
    new THREE.MeshStandardMaterial({ color: 0xe8ae47, roughness: 0.4, metalness: 0.2 }),
  );
  const inside = own(
    new THREE.MeshStandardMaterial({ color: 0x3a3126, roughness: 1, side: THREE.BackSide }),
  );
  const turned = (
    points: readonly (readonly [number, number])[],
    segments: number,
    material: THREE.Material,
  ): THREE.BufferGeometry => {
    // The lathe wants its profile from the bottom up, so the faces look out.
    const profile = [...points].reverse().map(([r, y]) => new THREE.Vector2(r, -y));
    const geometry = own(new THREE.LatheGeometry(profile, segments));
    sleeve.add(new THREE.Mesh(geometry, material));
    return geometry;
  };
  // The cuff, turned back over the sleeve, and its lining.
  const cuff: [number, number][] = [
    [28.5, 1],
    [30.5, 0],
    [32, 2],
    [32.5, 26],
    [31, 28],
  ];
  turned(cuff, 20, cream);
  turned(
    [
      [29, 1],
      [26, 40],
    ],
    20,
    inside,
  );
  turned(
    [
      [30, 27],
      [33.4, 28],
      [33.6, 34],
      [30, 35],
    ],
    20,
    brass,
  );
  // The sleeve widens to the elbow, with folds that sit at an angle.
  const rings: [number, number][] = [[30, 34]];
  for (let y = 40; y <= SLEEVE_LENGTH; y += 20) {
    rings.push([34.5 + Math.min(14, (y - 40) * 0.07), y]);
  }
  const cloths = turned(rings, 14, cloth);
  const position = cloths.getAttribute("position");
  for (let i = 0; i < position.count; i++) {
    const x = position.getX(i);
    const y = position.getY(i);
    const z = position.getZ(i);
    const angle = Math.atan2(z, x);
    const fold = 1 + 0.045 * Math.sin(-y * 0.075 + 2 * angle) + 0.02 * Math.sin(-y * 0.21 - angle);
    position.setXYZ(i, x * fold, y, z * fold);
  }
  const button = own(new THREE.CylinderGeometry(5, 5, 2.4, 14));
  button.rotateX(Math.PI / 2);
  const stud = new THREE.Mesh(button, brass);
  stud.position.set(-10, -14, 31.5);
  stud.rotation.y = -0.31;
  sleeve.add(stud);
  return sleeve;
}
