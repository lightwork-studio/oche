import * as THREE from "three";
import type { Vec2 } from "../../core/vec2";
import { MM } from "../board/board-mesh";
import { between, LANDSCAPE_FROM, releasePoint } from "../camera";
import { createDartKit } from "../dart";
import type { Reflections } from "../reflections";
import { createHandModel, WRIST } from "./hand-model";
import type { HandPose } from "./hand-motion";

/**
 * Draws the player's hand over the scene, in a pass of its own: its own small scene in the
 * camera's frame, with its own lights. So the room's lamps, which hang over the board, needn't
 * reach it, the hand looks the same in every venue, and its lights cost the room nothing. The
 * power cut dims it with the rest (`setLight`).
 *
 * The hand holds its dart with the point at the release point (`camera.ts`), where the dart's
 * flight starts. The view from the oche is narrow, so a hand that near would fill the corner. It is
 * drawn smaller (`handScale`), as if it were farther out, and the dart it lets go starts its flight
 * at the same size (`flightScale`).
 */

/** The hand's size against life in a landscape window. */
const HAND_SCALE = 0.35;

/** How the hand is held in a window of one shape. */
interface Stance {
  /** The hand's size, as a share of its size in a landscape window. */
  readonly size: number;
  /** Where the arm lies on screen, clockwise from straight down, in radians. */
  readonly tilt: number;
  /** How far the hand turns about the dart with the arm, in radians. */
  readonly roll: number;
}
/** In a landscape window the arm comes up from below, left of the settings' button in the corner. */
const LANDSCAPE: Stance = { size: 1, tilt: 0.28, roll: 0 };
/**
 * In a narrower one there is no room for the arm beside that button, so it comes in from the side, above
 * it. That goes from one to the other at once: anything between crosses the button. Around 3:4 the board
 * leaves the least room, and the hand is at its smallest. By window shape, and in between by the nearest two.
 */
const NARROWER: readonly (readonly [aspect: number, stance: Stance])[] = [
  [0.6, { size: 0.72, tilt: 1.16, roll: 0.38 }],
  [0.67, { size: 0.68, tilt: 1.4, roll: 0.38 }],
  [0.72, { size: 0.57, tilt: 1.5, roll: 0.38 }],
  [0.8, { size: 0.58, tilt: 1.55, roll: 0.38 }],
  [1, { size: 0.68, tilt: 1.5, roll: 0.38 }],
  [1.3, { size: 0.78, tilt: 1.4, roll: 0.38 }],
];

/** How the hand is held in a window of `aspect` (width / height). */
function stanceFor(aspect: number): Stance {
  if (!(aspect < LANDSCAPE_FROM)) return LANDSCAPE;
  const at = (pick: (stance: Stance) => number): number =>
    between(
      NARROWER.map(([shape, stance]) => [shape, pick(stance)] as const),
      aspect,
    );
  return { size: at((s) => s.size), tilt: at((s) => s.tilt), roll: at((s) => s.roll) };
}

/** The hand's size against life in a window of `aspect` (width / height). */
export function handScale(aspect: number): number {
  return HAND_SCALE * stanceFor(aspect).size;
}

/** The share of the flight in which the player's dart grows from the hand's size to life size. */
const GROWN_AT = 0.45;

/** The size of the player's dart against life at `progress` along its flight. */
export function flightScale(aspect: number, progress: number): number {
  const t = Math.min(1, Math.max(0, progress / GROWN_AT));
  const from = handScale(aspect);
  return from + (1 - from) * t * t * (3 - 2 * t);
}

/** How the held dart points: up, as at the start of its flight, and in towards the board. */
const DART_PITCH = 0.3;
const DART_YAW = 0.06;
/** How far the hand follows the reticle, as a share of its distance from the board's centre. */
const FOLLOW = 0.018;
/** How far the hand drops along the arm to leave the view, in metres. */
const RETREAT = 0.17;

export interface HandView {
  /** Puts the hand in `pose`, following `reticle` (board millimetres), with dart `index` in it. */
  show(pose: HandPose, reticle: Vec2, index: number): void;
  /** Fits the hand to the view: its shape, and its vertical field of view in degrees. */
  resize(aspect: number, fovDeg: number): void;
  /** Dims the hand's lights to `level` of full, 0 to 1. */
  setLight(level: number): void;
  /** Has the graphics driver start on the hand's shaders, in the background where it can. */
  compile(renderer: THREE.WebGLRenderer): void;
  /**
   * Draws the hand over what `renderer` has drawn. Nothing when it is out of view. While `eye`,
   * the camera that drew the rest, shows an enlarged part of its view, the hand's does too, so the
   * dart in the hand and the one that has just left it stay in line.
   */
  render(renderer: THREE.WebGLRenderer, eye?: THREE.PerspectiveCamera): void;
  /**
   * Where the hand, the sleeve and the held dart appear, as points from 0,0 at the top left to 1,1
   * at the bottom right, close enough together to leave no gap wider than `step`. Points outside
   * the view are left out. For tests.
   */
  footprint(step?: number): { readonly x: number; readonly y: number }[];
  dispose(): void;
}

export function createHandView(options: { readonly reflections?: Reflections } = {}): HandView {
  const scene = new THREE.Scene();
  scene.name = "hand-pass";
  const camera = new THREE.PerspectiveCamera(24, 1, 0.05, 5);
  const model = createHandModel();
  const kit = createDartKit(options);

  // `rig` sits at the dart's point and is in millimetres, `aimed` points the dart, and `wrist` turns
  // the hand about its wrist.
  const rig = new THREE.Group();
  const aimed = new THREE.Group();
  aimed.rotation.set(DART_PITCH, DART_YAW, 0);
  const rolled = new THREE.Group();
  const wrist = new THREE.Group();
  wrist.position.set(...WRIST);
  model.hand.position.set(-WRIST[0], -WRIST[1], -WRIST[2]);
  const dart = kit.create();
  dart.scale.setScalar(1 / MM);
  scene.add(rig);
  rig.add(aimed, model.sleeve);
  aimed.add(rolled);
  rolled.add(wrist);
  wrist.add(model.hand);

  // The pub's lamp from the board side, up and to the left, the bar's glow from behind, and a dim
  // room.
  const lights: { light: THREE.Light; full: number }[] = [];
  const addLight = (light: THREE.Light, x: number, y: number, z: number): void => {
    light.position.set(x, y, z);
    scene.add(light);
    lights.push({ light, full: light.intensity });
  };
  addLight(new THREE.DirectionalLight(0xfff0de, 2.6), -0.8, 1, 0.25);
  addLight(new THREE.DirectionalLight(0xff9d52, 0.9), 1, 0.25, -0.35);
  addLight(new THREE.HemisphereLight(0xb9a894, 0x2a2024, 0.95), 0, 1, 0);

  // The dart the hand holds hangs on the wrist too, so it tilts as the hand cocks.
  const held = new THREE.Group();
  held.position.copy(model.hand.position);
  held.add(dart);
  wrist.add(held);

  let aspect = 1;
  let release = releasePoint(1, 24);
  let lightLevel = 1;
  let visible = false;
  const arm = new THREE.Vector3();
  const along = new THREE.Vector3();
  const cuff = new THREE.Vector3();
  const down = new THREE.Vector3(0, -1, 0);

  return {
    show(pose, reticle, index) {
      visible = pose.retreat < 1;
      const { tilt, roll } = stanceFor(aspect);
      const scale = handScale(aspect);
      rig.scale.setScalar(scale * MM);
      model.setGrip(pose.holding);
      dart.visible = pose.holding;
      // The flying dart starts at the same turn (`dartPoses`).
      dart.rotation.z = 0.4 + index * 1.3;
      rolled.rotation.z = roll;
      wrist.rotation.x = -pose.flick;

      arm.set(Math.sin(tilt), -Math.cos(tilt), 0.12).normalize();
      along.set(0, 0, 1).applyEuler(aimed.rotation);
      rig.position
        .set(release.x, release.y, release.z)
        .addScaledVector(along, pose.back * scale * MM)
        .addScaledVector(arm, pose.retreat * RETREAT);
      rig.position.x += reticle.x * MM * FOLLOW;
      rig.position.y += reticle.y * MM * FOLLOW;

      // The sleeve starts a little below the wrist, wherever that is now.
      cuff
        .set(...WRIST)
        .applyEuler(rolled.rotation)
        .applyEuler(aimed.rotation);
      model.sleeve.position.copy(cuff).addScaledVector(arm, 7);
      model.sleeve.quaternion.setFromUnitVectors(down, arm);
    },
    resize(nextAspect, fovDeg) {
      aspect = nextAspect;
      release = releasePoint(aspect, fovDeg);
      camera.aspect = aspect;
      camera.fov = fovDeg;
      camera.updateProjectionMatrix();
    },
    setLight(level) {
      if (level === lightLevel) return;
      lightLevel = level;
      for (const { light, full } of lights) light.intensity = full * level;
    },
    compile(renderer) {
      renderer.compile(scene, camera);
    },
    // A second pass: `renderer.info` starts again with every pass unless its `autoReset` is off, so
    // a frame's draw calls and triangles have to be counted over both.
    render(renderer, eye) {
      const part = eye?.view;
      if (part?.enabled) {
        const { fullWidth, fullHeight, offsetX, offsetY, width, height } = part;
        camera.setViewOffset(fullWidth, fullHeight, offsetX, offsetY, width, height);
      } else {
        camera.clearViewOffset();
      }
      if (!visible) return;
      const { autoClear } = renderer;
      renderer.autoClear = false;
      renderer.clearDepth();
      renderer.render(scene, camera);
      renderer.autoClear = autoClear;
    },
    footprint(step = 0.004) {
      if (!visible) return [];
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld();
      return footprintOf(rig, camera, step);
    },
    dispose() {
      for (const { light } of lights) light.dispose();
      kit.dispose();
      model.dispose();
      scene.clear();
    },
  };
}

/** The triangles of what is visible under `root`, sampled on screen every `step` of the view. */
function footprintOf(
  root: THREE.Object3D,
  camera: THREE.Camera,
  step: number,
): { x: number; y: number }[] {
  const cells = new Map<number, { x: number; y: number }>();
  /** Cells in a row, more than fit across the view. */
  const row = Math.ceil(1 / step) + 2;
  const corner = new THREE.Vector3();
  const add = (x: number, y: number): void => {
    if (x < 0 || x > 1 || y < 0 || y > 1) return;
    const key = Math.round(x / step) + row * Math.round(y / step);
    if (!cells.has(key)) cells.set(key, { x, y });
  };
  root.traverseVisible((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    const geometry = object.geometry as THREE.BufferGeometry;
    const position = geometry.getAttribute("position");
    const points = Array.from({ length: position.count }, (_, i) => {
      corner.fromBufferAttribute(position, i).applyMatrix4(object.matrixWorld).project(camera);
      return { x: (corner.x + 1) / 2, y: (1 - corner.y) / 2 };
    });
    const index = geometry.getIndex();
    const count = index?.count ?? position.count;
    const vertex = (i: number) => points[index?.getX(i) ?? i] ?? { x: -1, y: -1 };
    for (let i = 0; i + 2 < count; i += 3) {
      const a = vertex(i);
      const b = vertex(i + 1);
      const c = vertex(i + 2);
      const size = Math.max(
        Math.hypot(b.x - a.x, b.y - a.y),
        Math.hypot(c.x - a.x, c.y - a.y),
        Math.hypot(c.x - b.x, c.y - b.y),
      );
      const parts = Math.max(1, Math.ceil(size / step));
      for (let p = 0; p <= parts; p++) {
        for (let q = 0; p + q <= parts; q++) {
          const s = p / parts;
          const t = q / parts;
          add(a.x + (b.x - a.x) * s + (c.x - a.x) * t, a.y + (b.y - a.y) * s + (c.y - a.y) * t);
        }
      }
    }
  });
  return [...cells.values()];
}
