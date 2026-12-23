import * as THREE from "three";
import { createRng } from "../../core/rng";
import { EYE_HEIGHT } from "../camera";
import { BOARD_CENTRE_HEIGHT, OCHE_DISTANCE } from "../venue";

/**
 * What flies through the room at the biggest moments: the Back Room's beer mats, the Harbour Bar's
 * signal flags, the Ski Lodge's snow and the League Final's confetti. It is one instanced mesh, so
 * it is one draw, and none while the air is clear.
 *
 * Where a piece is follows from its fanfare's age alone, so a moment always looks the same. Every
 * piece keeps to the sides: none of them ever passes in front of the board.
 *
 * To give another moment a fanfare, add it to `FANFARES` and `FIRST_PIECE`, and start it
 * (`Moments.celebrate` in `moments.ts`).
 */

export type FanfareStyle = "beer-mats" | "signal-flags" | "snow" | "confetti";

/** The moments that get one. */
export type FanfareKind = "maximum" | "checkout" | "boss" | "run";

export interface Fanfare {
  /** How many pieces fly. */
  readonly pieces: number;
  /** How long until the last of them is gone, in milliseconds. */
  readonly ms: number;
  /** How much brighter the light on the crowd gets, as a share of what it is. */
  readonly light: number;
}

export const FANFARES: Readonly<Record<FanfareKind, Fanfare>> = Object.freeze({
  maximum: { pieces: 34, ms: 2600, light: 0.7 },
  checkout: { pieces: 60, ms: 3200, light: 1 },
  boss: { pieces: 95, ms: 4800, light: 1.2 },
  run: { pieces: 130, ms: 6500, light: 1.4 },
});

/** Enough for every fanfare there is at once. */
const MOST_PIECES = Object.values(FANFARES).reduce((sum, f) => sum + f.pieces, 0);

/**
 * Where each kind's pieces start among them all. They are its own, so a fanfare that starts or ends
 * leaves the pieces of the others where they are.
 */
const FIRST_PIECE = Object.freeze({
  maximum: 0,
  checkout: FANFARES.maximum.pieces,
  boss: FANFARES.maximum.pieces + FANFARES.checkout.pieces,
  run: FANFARES.maximum.pieces + FANFARES.checkout.pieces + FANFARES.boss.pieces,
}) satisfies Readonly<Record<FanfareKind, number>>;

/** A fanfare under way. */
export interface FanfareAt {
  readonly kind: FanfareKind;
  readonly ageMs: number;
}

interface Style {
  readonly colours: readonly number[];
  /** Half the piece's width and height, in metres, and how many corners it has. */
  readonly half: readonly [number, number];
  readonly corners: number;
  /** Thrown up by the crowd, or let fall from over the view. */
  readonly from: "crowd" | "above";
  /** How long one piece is in the air, in seconds, and how fast it turns, in turns a second. */
  readonly seconds: number;
  readonly turns: number;
}

const STYLES: Readonly<Record<FanfareStyle, Style>> = {
  "beer-mats": {
    colours: [0xe8d9b4, 0xb9443c, 0xe8ae47, 0xd8c79c],
    half: [0.021, 0.021],
    corners: 16,
    from: "crowd",
    seconds: 1.5,
    turns: 1.4,
  },
  "signal-flags": {
    colours: [0xd9582e, 0xe9dcb8, 0x2f7f8c, 0xe8ae47, 0x23455d],
    half: [0.02, 0.014],
    corners: 4,
    from: "crowd",
    seconds: 1.6,
    turns: 1,
  },
  snow: {
    colours: [0xeaf4ff, 0xcfe4f8, 0xffffff],
    half: [0.0075, 0.0075],
    corners: 6,
    from: "above",
    seconds: 2.4,
    turns: 0.5,
  },
  confetti: {
    colours: [0xe8ae47, 0xfbdc8f, 0x9a2e29, 0xb9443c, 0xf2efe5],
    half: [0.011, 0.006],
    corners: 4,
    from: "above",
    seconds: 2.2,
    turns: 1.1,
  },
};

/** No piece comes closer to the board's centre than this, seen against the board's plane. */
export const CLEAR_OF_BOARD = 0.29;
/** How far to the sides they go. */
const WIDEST = 0.95;

/** Where a piece is: against the board's plane from its centre, and how far out from it. */
interface Flight {
  readonly x: number;
  readonly drift: number;
  readonly y: number;
  readonly rise: number;
  readonly z: number;
  /** When it starts, as a share of the time there is for starting. */
  readonly start: number;
  readonly pace: number;
  readonly spin: THREE.Vector3;
  readonly phase: number;
}

export interface FanfareView {
  readonly object: THREE.Object3D;
  /** Puts every piece of the fanfares under way where it is. None of them clears the air. */
  show(under: readonly FanfareAt[], level: number): void;
  dispose(): void;
}

export function createFanfare(style: FanfareStyle, seed: string): FanfareView {
  const { colours, half, corners, from, seconds, turns } = STYLES[style];
  const rng = createRng(`${seed}/fanfare`);
  const geometry = pieceGeometry(half, corners);
  const level = { value: 1 };
  const material = paper(level);
  const mesh = new THREE.InstancedMesh(geometry, material, MOST_PIECES);
  mesh.name = "fanfare";
  mesh.frustumCulled = false;
  // Always on show, with nothing to draw while the air is clear: so its shader and buffers are
  // ready with the room, not when the first piece flies.
  mesh.count = 0;
  const colour = new THREE.Color();
  const flights: Flight[] = [];
  for (let i = 0; i < MOST_PIECES; i++) {
    const side = i % 2 === 0 ? -1 : 1;
    const above = from === "above";
    const x = CLEAR_OF_BOARD + 0.05 + rng.next() ** 1.4 * (WIDEST - CLEAR_OF_BOARD - 0.05);
    flights.push({
      x: side * x,
      drift: side * (above ? 0.05 * rng.next() : (WIDEST - x) * 0.35 * rng.next()),
      y: above ? 0.62 : -0.46,
      rise: above ? -1.25 : 0.4 + 0.5 * rng.next(),
      z: 0.45 + 0.5 * rng.next(),
      start: rng.next(),
      pace: 0.85 + 0.3 * rng.next(),
      spin: new THREE.Vector3(rng.next() - 0.5, rng.next() - 0.5, rng.next() - 0.5).normalize(),
      phase: rng.next() * Math.PI * 2,
    });
    mesh.setColorAt(i, colour.setHex(colours[i % colours.length] ?? 0xffffff));
    mesh.setMatrixAt(i, new THREE.Matrix4().makeScale(0, 0, 0));
  }

  const place = new THREE.Matrix4();
  const position = new THREE.Vector3();
  const turn = new THREE.Quaternion();
  const size = new THREE.Vector3();
  return {
    object: mesh,
    show(under, light) {
      level.value = light;
      const lastOf = (kind: FanfareKind): number => FIRST_PIECE[kind] + FANFARES[kind].pieces;
      mesh.count = Math.max(0, ...under.map((at) => lastOf(at.kind)));
      if (mesh.count === 0) return;
      for (let i = 0; i < mesh.count; i++) {
        const flight = flights[i];
        const at = under.find(({ kind }) => i >= FIRST_PIECE[kind] && i < lastOf(kind));
        if (flight === undefined || at === undefined) {
          mesh.setMatrixAt(i, place.makeScale(0, 0, 0));
          continue;
        }
        const { ms } = FANFARES[at.kind];
        const { x, drift, y, rise, z, start, pace, spin, phase } = flight;
        const life = Math.min((seconds * 1000) / pace, ms * 0.75);
        // They start one after another, early rather than late, and the last is down in time.
        const age = at.ageMs - start ** 1.6 * (ms - life);
        const t = age / life;
        if (t <= 0 || t >= 1) {
          mesh.setMatrixAt(i, place.makeScale(0, 0, 0));
          continue;
        }
        const flutter = from === "above" ? 0.018 * Math.sin(t * 9 + phase) : 0;
        const seenX = x + drift * t + flutter * Math.sign(x);
        // Thrown up it slows, stops and falls again. From above it only falls.
        const seenY = from === "above" ? y + rise * t : y + rise * 4 * t * (1 - t);
        const near = (OCHE_DISTANCE - z) / OCHE_DISTANCE;
        position.set(
          seenX * near,
          EYE_HEIGHT + (BOARD_CENTRE_HEIGHT + seenY - EYE_HEIGHT) * near,
          z,
        );
        turn.setFromAxisAngle(spin, phase + (age / 1000) * turns * Math.PI * 2);
        // It comes and goes small, never from one frame to the next.
        size.setScalar(Math.min(1, t * 12, (1 - t) * 6));
        mesh.setMatrixAt(i, place.compose(position, turn, size));
      }
      mesh.instanceMatrix.needsUpdate = true;
    },
    dispose() {
      mesh.dispose();
      geometry.dispose();
      material.dispose();
    },
  };
}

/** A flat piece with `corners` corners: a rectangle for four, a disc for many. */
function pieceGeometry(half: readonly [number, number], corners: number): THREE.BufferGeometry {
  if (corners === 4) return new THREE.PlaneGeometry(half[0] * 2, half[1] * 2);
  const geometry = new THREE.CircleGeometry(1, corners);
  geometry.scale(half[0], half[1], 1);
  return geometry;
}

/** Paper in the lamplight: brightest flat on to the player, and never black. */
function paper(level: { value: number }): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    name: "oche-fanfare",
    side: THREE.DoubleSide,
    uniforms: { level },
    vertexShader: `
      varying vec3 tint;
      varying float facing;
      void main() {
        tint = instanceColor;
        mat3 turned = mat3( modelViewMatrix ) * mat3( instanceMatrix );
        facing = abs( normalize( turned * vec3( 0.0, 0.0, 1.0 ) + vec3( 1e-6 ) ).z );
        gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4( position, 1.0 );
      }`,
    fragmentShader: `
      uniform float level;
      varying vec3 tint;
      varying float facing;
      void main() {
        gl_FragColor = vec4( tint * ( 0.3 + 0.6 * facing ) * level, 1.0 );
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}
