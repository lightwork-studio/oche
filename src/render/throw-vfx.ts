import * as THREE from "three";
import type { BoardPose } from "../core/play/board-motion";
import { movedOn, poseOf } from "../core/play/play";
import type { Vec2 } from "../core/vec2";
import { MM } from "./board/board-mesh";
import { type FlightPath, flightPoint } from "./dart";
import { type Brush, drawLanding, type Ink, type Landing } from "./landing";

/**
 * The trail of the dart in the air and the marks of the darts that landed (`landing.ts`), drawn as
 * one see-through mesh that is filled again every frame. One mesh and one material, whatever is on
 * show, so it costs one draw call, and one shader to compile up front.
 */

const INKS: Readonly<Record<Ink, number>> = {
  chalk: 0xf2efe5,
  brass: 0xe8ae47,
  glint: 0xfbdc8f,
  claret: 0xb9443c,
  good: 0xa3d983,
  dust: 0xb89a78,
  shade: 0x1a120c,
};

/**
 * Room for this many quads: six of the largest marks and a trail. A mark is gone before the player
 * could land that many more darts.
 */
const MAX_QUADS = 1600;
/** The dark edge around every line, in millimetres, so chalk and brass read on the cream beds. */
const EDGE = 2;
const EDGE_ALPHA = 0.7;
/** A full ring is drawn in this many pieces. */
const RING_PIECES = 40;
/** How far in front of what it hit a mark is drawn, in metres: clear of the board's wires. */
const MARK_LIFT = 0.004;
/** The same for a miss: clear of the slope of an open door. */
const MISS_LIFT = 0.022;

/** The trail: how much of the flight it covers, and its pieces, width and strength. */
const TRAIL = { share: 0.42, pieces: 18, width: 0.0085, alpha: 0.75 } as const;
/** Its dark edge, so brass light reads on a cream lifebuoy or pale pine too: wider, and fainter. */
const TRAIL_EDGE = { width: 0.0165, alpha: 0.7 } as const;
/** How far behind the dart's point the trail starts, as a share of the flight: a dart's length. */
const TRAIL_GAP = 0.075;

/** The dart whose trail is on show. */
export interface Trail {
  readonly path: FlightPath;
  /**
   * How far along its flight the dart is, 0 to 1. Past 1 it has stuck, and the trail runs on into
   * it.
   */
  readonly progress: number;
  /** The dart's size against life at each point of its flight: the trail is as wide as it was. */
  readonly sizeAt: (progress: number) => number;
}

export interface ThrowVfx {
  readonly object: THREE.Object3D;
  draw(view: ThrowVfxView): void;
  dispose(): void;
}

export interface ThrowVfxView {
  readonly trail: Trail | null;
  readonly marks: readonly Landing[];
  /** Where the board hangs now. */
  readonly board: BoardPose;
  readonly reducedMotion: boolean;
  /** Where the player's eye is, in the world. */
  readonly eye: THREE.Vector3;
}

export interface ThrowVfxOptions {
  /** The board's centre in the world. */
  readonly centre: THREE.Vector3;
  /** The z of what a dart hits at a point in front of the board, in metres from the centre. */
  readonly surfaceZ: (x: number, y: number) => number;
  /** The board's outer edge now, in metres. */
  readonly bodyRadius: () => number;
  /** How far out the surround swings with the board, in metres (`Stage.swingRadius`). 0 left out. */
  readonly swingRadius?: () => number;
}

export function createThrowVfx(options: ThrowVfxOptions): ThrowVfx {
  const { centre, surfaceZ, bodyRadius, swingRadius = () => 0 } = options;
  const positions = new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 4 * 3), 3);
  const colours = new THREE.BufferAttribute(new Float32Array(MAX_QUADS * 4 * 4), 4);
  positions.setUsage(THREE.DynamicDrawUsage);
  colours.setUsage(THREE.DynamicDrawUsage);
  const index = new Uint16Array(MAX_QUADS * 6);
  for (let q = 0; q < MAX_QUADS; q++) {
    index.set([q * 4, q * 4 + 1, q * 4 + 2, q * 4, q * 4 + 2, q * 4 + 3], q * 6);
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", positions);
  geometry.setAttribute("color", colours);
  geometry.setIndex(new THREE.BufferAttribute(index, 1));
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
    side: THREE.DoubleSide,
  });
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = "throw-vfx";
  // It is filled anew every frame, so its bounds are never known.
  mesh.frustumCulled = false;
  mesh.visible = false;

  const inks = Object.fromEntries(
    Object.entries(INKS).map(([name, hex]) => [name, new THREE.Color(hex)]),
  ) as Record<Ink, THREE.Color>;

  let quads = 0;
  const vertex = (
    corner: number,
    x: number,
    y: number,
    z: number,
    ink: THREE.Color,
    alpha: number,
  ): void => {
    positions.setXYZ(quads * 4 + corner, x, y, z);
    colours.setXYZW(quads * 4 + corner, ink.r, ink.g, ink.b, alpha);
  };

  /** A brush that draws around `at`, in metres in the world. */
  const brushAt = (at: THREE.Vector3): Brush => {
    const plain = plainBrushAt(at);
    return {
      flash: plain.flash,
      arc(radius, width, from, sweep, ink, alpha) {
        // A dash's edge goes round its ends too.
        const end = Math.abs(sweep) < 2 * Math.PI ? EDGE / radius : 0;
        const wide = width + 2 * EDGE;
        plain.arc(radius, wide, from - end, sweep + 2 * end, "shade", alpha * EDGE_ALPHA);
        plain.arc(radius, width, from, sweep, ink, alpha);
      },
      stroke(x0, y0, x1, y1, width, ink, alpha) {
        plain.stroke(x0, y0, x1, y1, width + 2 * EDGE, "shade", alpha * EDGE_ALPHA);
        plain.stroke(x0, y0, x1, y1, width, ink, alpha);
      },
      speck(x, y, size, angle, ink, alpha) {
        plain.speck(x, y, size + 2 * EDGE, angle, "shade", alpha * EDGE_ALPHA);
        plain.speck(x, y, size, angle, ink, alpha);
      },
    };
  };

  const plainBrushAt = (at: THREE.Vector3): Brush => {
    const quad = (corners: readonly number[], ink: Ink, alpha: number): void => {
      if (quads >= MAX_QUADS || alpha <= 0) return;
      for (let c = 0; c < 4; c++) {
        const x = corners[c * 2] ?? 0;
        const y = corners[c * 2 + 1] ?? 0;
        vertex(c, at.x + x * MM, at.y + y * MM, at.z, inks[ink], alpha);
      }
      quads++;
    };
    const plain: Brush = {
      flash: (radius, ink, alpha) => plain.arc(radius / 2, radius, 0, 2 * Math.PI, ink, alpha),
      arc(radius, width, from, sweep, ink, alpha) {
        const pieces = Math.max(1, Math.ceil((Math.abs(sweep) / (2 * Math.PI)) * RING_PIECES));
        const inner = Math.max(0, radius - width / 2);
        const outer = radius + width / 2;
        for (let i = 0; i < pieces; i++) {
          const a = from + (sweep * i) / pieces;
          const b = from + (sweep * (i + 1)) / pieces;
          const [ca, sa, cb, sb] = [Math.cos(a), Math.sin(a), Math.cos(b), Math.sin(b)];
          quad(
            [inner * ca, inner * sa, outer * ca, outer * sa, outer * cb, outer * sb].concat([
              inner * cb,
              inner * sb,
            ]),
            ink,
            alpha,
          );
        }
      },
      stroke(x0, y0, x1, y1, width, ink, alpha) {
        const length = Math.hypot(x1 - x0, y1 - y0) || 1;
        const nx = (-(y1 - y0) / length) * (width / 2);
        const ny = ((x1 - x0) / length) * (width / 2);
        const tip = 0.15;
        quad(
          [x0 - nx, y0 - ny, x1 - nx * tip, y1 - ny * tip, x1 + nx * tip, y1 + ny * tip].concat([
            x0 + nx,
            y0 + ny,
          ]),
          ink,
          alpha,
        );
      },
      speck(x, y, size, angle, ink, alpha) {
        const c = (Math.cos(angle) * size) / 2;
        const s = (Math.sin(angle) * size) / 2;
        quad(
          [x - c + s, y - s - c, x + c + s, y + s - c, x + c - s, y + s + c, x - c - s, y - s + c],
          ink,
          alpha,
        );
      },
    };
    return plain;
  };

  const at = new THREE.Vector3();
  const drawMark = (mark: Landing, board: BoardPose, reducedMotion: boolean): void => {
    const then = poseOf(mark);
    const away = Math.hypot(mark.at.x - then.shift.x, mark.at.y - then.shift.y) * MM;
    const inBoard = away <= bodyRadius();
    // A mark in the board moves with it, as the dart does, and one in the surround swings with it.
    const now = inBoard ? board : { turnDeg: then.turnDeg, shift: board.shift };
    const point: Vec2 = inBoard || away <= swingRadius() ? movedOn(mark.at, then, now) : mark.at;
    const x = point.x * MM;
    const y = point.y * MM;
    const z = surfaceZ(x, y) + (inBoard ? MARK_LIFT : MISS_LIFT);
    at.set(centre.x + x, centre.y + y, centre.z + z);
    drawLanding(mark, brushAt(at), reducedMotion);
  };

  const here = new THREE.Vector3();
  const ahead = new THREE.Vector3();
  const behind = new THREE.Vector3();
  const side = new THREE.Vector3();
  const sight = new THREE.Vector3();
  const drawTrail = ({ path, progress, sizeAt }: Trail, eye: THREE.Vector3): void => {
    const head = Math.min(1, progress) - TRAIL_GAP * sizeAt(progress);
    const tail = Math.max(0, progress - TRAIL_GAP - TRAIL.share);
    if (head <= tail) return;
    const point = (i: number): number => tail + ((head - tail) * i) / TRAIL.pieces;
    /** Puts the ribbon's two corners at point `i` into the piece being drawn, thin and faint at the tail. */
    const across = (
      left: number,
      right: number,
      i: number,
      width: number,
      ink: THREE.Color,
      alpha: number,
    ) => {
      flightPoint(path, point(i), here);
      // The ribbon faces the eye, square to the path on both sides of the point, so its pieces join.
      flightPoint(path, point(Math.min(i + 1, TRAIL.pieces)), ahead);
      flightPoint(path, point(Math.max(i - 1, 0)), behind);
      side.subVectors(ahead, behind).cross(sight.subVectors(eye, here)).normalize();
      const u = i / TRAIL.pieces;
      side.multiplyScalar((width / 2) * u * sizeAt(point(i)));
      vertex(left, here.x - side.x, here.y - side.y, here.z - side.z, ink, alpha * u * u);
      vertex(right, here.x + side.x, here.y + side.y, here.z + side.z, ink, alpha * u * u);
    };
    const ribbon = (width: number, ink: THREE.Color, alpha: number): void => {
      for (let i = 0; i < TRAIL.pieces && quads < MAX_QUADS; i++) {
        across(0, 3, i, width, ink, alpha);
        across(1, 2, i + 1, width, ink, alpha);
        quads++;
      }
    };
    ribbon(TRAIL_EDGE.width, inks.shade, TRAIL_EDGE.alpha);
    ribbon(TRAIL.width, inks.glint, TRAIL.alpha);
  };

  return {
    object: mesh,
    draw({ trail, marks, board, reducedMotion, eye }) {
      const before = quads;
      quads = 0;
      // The dart moves without the streak behind it when motion is reduced.
      if (trail !== null && !reducedMotion) drawTrail(trail, eye);
      for (const mark of marks) drawMark(mark, board, reducedMotion);
      mesh.visible = quads > 0;
      geometry.setDrawRange(0, quads * 6);
      if (quads === 0 && before === 0) return;
      for (const [attribute, size] of [
        [positions, 3],
        [colours, 4],
      ] as const) {
        attribute.clearUpdateRanges();
        attribute.addUpdateRange(0, quads * 4 * size);
        attribute.needsUpdate = true;
      }
    },
    dispose() {
      geometry.dispose();
      material.dispose();
    },
  };
}
