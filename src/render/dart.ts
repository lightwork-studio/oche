import * as THREE from "three";
import type { BoardPose } from "../core/play/board-motion";
import type { Vec2 } from "../core/vec2";
import { MM } from "./board/board-mesh";
import type { Reflections } from "./reflections";

/**
 * The player's darts: a steel tip, a knurled tungsten barrel, a nylon shaft and two crossed
 * flights, turned from profiles in millimetres. A dart's origin is the point of its tip, and it
 * points down its local -z, so a dart with no rotation flies straight at the board.
 */

/** How far a stuck dart's tip sinks into what it hits, in metres. */
export const EMBED_DEPTH = 0.008;

/** Builds darts that share one set of geometries and materials. */
export interface DartKit {
  create(): THREE.Object3D;
  dispose(): void;
}

export function createDartKit(options: { readonly reflections?: Reflections } = {}): DartKit {
  const steel = new THREE.MeshStandardMaterial({
    color: 0xd0d3d8,
    metalness: 0.95,
    roughness: 0.28,
  });
  const tungsten = new THREE.MeshStandardMaterial({
    color: 0x7a7f87,
    metalness: 0.9,
    roughness: 0.42,
  });
  for (const metal of [steel, tungsten]) options.reflections?.show(metal);
  const nylon = new THREE.MeshStandardMaterial({ color: 0x17181b, roughness: 0.55 });
  const flight = new THREE.MeshStandardMaterial({
    color: 0xe0a12e,
    // A little glow of their own, so the flights read as mustard even edge-on to the lamp.
    emissive: 0x3d2a08,
    roughness: 0.6,
    side: THREE.DoubleSide,
  });

  const lathe = (points: readonly (readonly [number, number])[]): THREE.LatheGeometry => {
    const geometry = new THREE.LatheGeometry(
      points.map(([r, y]) => new THREE.Vector2(r, y)),
      18,
    );
    // The lathe turns around +y. Turn it so the profile runs from the tip at z = 0 back to +z.
    geometry.rotateX(Math.PI / 2);
    return geometry;
  };

  const tipGeometry = lathe([
    [0, 0],
    [0.35, 0.8],
    [0.9, 4],
    [1.15, 26],
    [1.5, 30],
  ]);
  const knurl: [number, number][] = [];
  for (let y = 40; y < 62; y += 2) knurl.push([3.6, y], [3.25, y + 1]);
  const barrelGeometry = lathe([
    [1.5, 30],
    [2.9, 31],
    [3.4, 33.5],
    [3.6, 38],
    ...knurl,
    [3.6, 62],
    [3.6, 66],
    [3.1, 72],
    [2.1, 76],
  ]);
  const shaftGeometry = lathe([
    [2.1, 76],
    [2.0, 78],
    [2.0, 108],
    [2.4, 110],
    [2.4, 114],
    [0, 114.5],
  ]);
  const flightShape = new THREE.Shape(
    [
      [0, 104],
      [6, 106],
      [15, 128],
      [15.5, 141],
      [0, 142],
      [-15.5, 141],
      [-15, 128],
      [-6, 106],
    ].map(([x, y]) => new THREE.Vector2(x, y)),
  );
  const flightGeometry = new THREE.ShapeGeometry(flightShape);
  flightGeometry.rotateX(Math.PI / 2);

  const geometries = [tipGeometry, barrelGeometry, shaftGeometry, flightGeometry];
  const materials = [steel, tungsten, nylon, flight];

  return {
    create() {
      const dart = new THREE.Group();
      dart.name = "dart";
      const mm = new THREE.Group();
      mm.scale.setScalar(MM);
      dart.add(mm);
      const parts: [THREE.BufferGeometry, THREE.Material][] = [
        [tipGeometry, steel],
        [barrelGeometry, tungsten],
        [shaftGeometry, nylon],
      ];
      // Darts cast no shadow. The lamp hangs high over the board, so their shadows fall as long,
      // hard streaks across the beds below and hide where the next dart should go.
      for (const [geometry, material] of parts) mm.add(new THREE.Mesh(geometry, material));
      for (const turn of [0, Math.PI / 2]) {
        const fin = new THREE.Mesh(flightGeometry, flight);
        fin.rotation.z = turn;
        mm.add(fin);
      }
      return dart;
    },
    dispose() {
      for (const g of geometries) g.dispose();
      for (const m of materials) m.dispose();
    },
  };
}

/** A dart's path from the hand to where it sticks, in world space. */
export interface FlightPath {
  readonly from: THREE.Vector3;
  /** Where the tip ends up, sunk into the surface it hits. */
  readonly to: THREE.Vector3;
  /** Height of the arc above the straight line, in metres. */
  readonly arc: number;
}

/** Height of a dart's arc above the straight line from hand to board, in metres. */
export const FLIGHT_ARC = 0.13;

const FORWARD = new THREE.Vector3(0, 0, -1);
const UP = new THREE.Vector3(0, 1, 0);

/**
 * The path from `from` to `surface`, the point where the dart meets what it hits. The tip ends
 * `EMBED_DEPTH` past that point, along the direction it arrives in.
 */
export function flightPath(from: THREE.Vector3, surface: THREE.Vector3): FlightPath {
  const end = tangentAt(from, surface, FLIGHT_ARC, 1, new THREE.Vector3());
  return {
    from: from.clone(),
    to: surface.clone().addScaledVector(end, EMBED_DEPTH),
    arc: FLIGHT_ARC,
  };
}

/** The point at progress `t` along `path`, 0 in the hand and 1 where the dart sticks. */
export function flightPoint(path: FlightPath, t: number, out: THREE.Vector3): THREE.Vector3 {
  return out
    .copy(path.from)
    .lerp(path.to, t)
    .addScaledVector(UP, path.arc * 4 * t * (1 - t));
}

/**
 * Puts `dart` where it is at progress `t` (0 in the hand, 1 stuck) along `path`: on a parabolic
 * arc, pointing along its direction of travel, and turned by `roll` radians about its own axis.
 */
export function poseDart(dart: THREE.Object3D, path: FlightPath, t: number, roll: number): void {
  const u = Math.min(1, Math.max(0, t));
  flightPoint(path, u, dart.position);
  const direction = tangentAt(path.from, path.to, path.arc, u, new THREE.Vector3());
  dart.quaternion.setFromUnitVectors(FORWARD, direction);
  dart.rotateZ(roll);
}

const BOARD_AXIS = new THREE.Vector3(0, 0, 1);
const turning = new THREE.Quaternion();

/**
 * Turns a posed dart with a turning board: about the board's axis through `centre`, the board's
 * centre in the world, clockwise by `deg` as seen from the oche. Its tilt and roll in the board
 * turn with it, as a dart stuck in a turning board does.
 */
export function turnWithBoard(dart: THREE.Object3D, centre: THREE.Vector3, deg: number): void {
  if (deg === 0) return;
  turning.setFromAxisAngle(BOARD_AXIS, (-deg * Math.PI) / 180);
  dart.position.sub(centre).applyQuaternion(turning).add(centre);
  dart.quaternion.premultiply(turning);
}

/**
 * Moves a posed dart on with the board it stuck in: from the board's pose then, `from`, to its pose
 * now, `to`. `centre` is where the board's centre hangs at rest, in the world. It is `movedOn` for
 * the drawn dart, tilt and roll included.
 */
export function moveWithBoard(
  dart: THREE.Object3D,
  centre: THREE.Vector3,
  from: BoardPose,
  to: BoardPose,
): void {
  hung.set(from.shift.x * MM, from.shift.y * MM, 0).add(centre);
  turnWithBoard(dart, hung, to.turnDeg - from.turnDeg);
  swingWithBoard(dart, from.shift, to.shift);
}

/** Moves a dart as far as the board has swung, for one that stuck in what hangs with it. */
export function swingWithBoard(dart: THREE.Object3D, from: Vec2, to: Vec2): void {
  dart.position.x += (to.x - from.x) * MM;
  dart.position.y += (to.y - from.y) * MM;
}

const hung = new THREE.Vector3();

/** The unit direction of travel at progress `t` along an arc of height `arc` from `a` to `b`. */
function tangentAt(
  a: THREE.Vector3,
  b: THREE.Vector3,
  arc: number,
  t: number,
  out: THREE.Vector3,
): THREE.Vector3 {
  return out
    .subVectors(b, a)
    .addScaledVector(UP, arc * 4 * (1 - 2 * t))
    .normalize();
}

/** Where one of the visit's darts is drawn: its landing and how far along its flight it is. */
export interface DartPose {
  readonly landing: { readonly x: number; readonly y: number };
  /** 0 in the hand, 1 stuck. */
  readonly progress: number;
  /** Turn about the dart's own axis, in radians. */
  readonly roll: number;
}

/**
 * The pose of each of `slots` darts from the leg's state: null for a slot with no dart thrown this
 * visit (so after the darts are pulled out, every slot is null) and for a dart the visit timer
 * counted as a miss, the flight progress for the dart in the air, and 1 for darts that have stuck.
 */
export function dartPoses(
  play: {
    readonly darts: readonly {
      readonly landing: DartPose["landing"];
      readonly stuck: boolean;
      readonly timedOut?: boolean;
    }[];
    readonly phaseMs: number;
  },
  flightMs: number,
  slots: number,
): (DartPose | null)[] {
  return Array.from({ length: slots }, (_, i) => {
    const dart = play.darts[i];
    if (dart === undefined || dart.timedOut === true) return null;
    const progress = dart.stuck || flightMs <= 0 ? 1 : Math.min(1, play.phaseMs / flightMs);
    // Each dart spins in flight and settles at its own angle.
    return { landing: dart.landing, progress, roll: 0.4 + i * 1.3 + progress * 5 * Math.PI };
  });
}

/**
 * Shows and poses `darts` to match `poses`: a dart with no pose is hidden, the others are put on
 * the path `pathFor` gives for their landing.
 */
export function placeDarts(
  darts: readonly THREE.Object3D[],
  poses: readonly (DartPose | null)[],
  pathFor: (index: number, landing: DartPose["landing"]) => FlightPath,
): void {
  darts.forEach((dart, i) => {
    const pose = poses[i] ?? null;
    dart.visible = pose !== null;
    if (pose !== null) poseDart(dart, pathFor(i, pose.landing), pose.progress, pose.roll);
  });
}
