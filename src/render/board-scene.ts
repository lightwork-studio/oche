import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  type BoardGeometry,
  type BoardModifiers,
  createBoardGeometry,
  NO_MODIFIERS,
} from "../core/board/geometry";
import type { Vec2 } from "../core/vec2";
import { type BoardMesh, createBoardMesh, MM } from "./board/board-mesh";
import { boardBody } from "./board/layout";
import { BASE_FOV_DEG, EYE_HEIGHT, verticalFovDeg } from "./camera";
import { BOARD_CENTRE_HEIGHT, createVenue, OCHE_DISTANCE } from "./venue";
import type { SceneContext, SceneFactory, SceneView } from "./view";

/**
 * Scene scale: one Three.js unit is one metre. The board is built in millimetres (board space)
 * and scaled by `MM`. The floor is y = 0, the board face is the plane z = 0 with its centre at
 * (0, BOARD_CENTRE_HEIGHT, 0), and the player stands on the oche at z = OCHE_DISTANCE looking
 * down -z. `camera.ts` explains the view.
 */

/** The board in its venue, seen from the oche, with the board built from `modifiers`. */
export function createBoardScene(modifiers: BoardModifiers = NO_MODIFIERS): SceneFactory {
  return ({ root }: SceneContext): SceneView => {
    const stage = createStage(root, modifiers);
    return {
      update() {
        // Nothing moves on a bare board.
      },
      render: () => stage.render(),
      resize: (width, height) => stage.resize(width, height),
      boardToViewport: (point) => stage.boardToViewport(point),
      viewportToBoard: (point) => stage.viewportToBoard(point),
      dispose: () => stage.dispose(),
    };
  };
}

/**
 * The board, its venue, the lights and the player's camera, drawn into a canvas in `root`. Scenes
 * build on a stage and add what moves.
 */
export interface Stage {
  readonly renderer: THREE.WebGLRenderer;
  readonly scene: THREE.Scene;
  readonly camera: THREE.PerspectiveCamera;
  readonly board: BoardMesh;
  /** The board the stage draws now (`board.geometry`). */
  readonly geometry: BoardGeometry;
  /** The room reflection, for metal that should mirror the same room as the wire. */
  readonly reflections: THREE.Texture;
  render(): void;
  /**
   * Sets the room's lights to `level` of their full brightness, from 0 to 1: the lamp, the bar
   * light, the spill and the room's glow dim together, as when the power sags (`flicker.ts`), and
   * the exposure drops to `0.45 + 0.55 × level` of its own. So the light reaching the screen, before
   * tone mapping, is about `level × (0.45 + 0.55 × level)` of full: 0.11 at a level of 0.2.
   */
  setLight(level: number): void;
  resize(width: number, height: number): void;
  /** Where a board point (millimetres) appears: 0,0 at the top left, 1,1 at the bottom right. */
  boardToViewport(point: Vec2): { x: number; y: number };
  /**
   * The board point (millimetres) under a viewport position in the same units, on the plane of
   * the board face. Null when that line of sight never meets the plane.
   */
  viewportToBoard(point: { x: number; y: number }): Vec2 | null;
  dispose(): void;
}

export function createStage(root: HTMLElement, modifiers: BoardModifiers): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  try {
    return buildStage(root, renderer, modifiers);
  } catch (error) {
    // Free the GL context and take the canvas off the page, so a failed start leaves nothing.
    renderer.dispose();
    renderer.forceContextLoss();
    renderer.domElement.remove();
    throw error;
  }
}

function buildStage(
  root: HTMLElement,
  renderer: THREE.WebGLRenderer,
  modifiers: BoardModifiers,
): Stage {
  renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFSoftShadowMap;
  root.appendChild(renderer.domElement);

  const scene = new THREE.Scene();
  scene.background = new THREE.Color(0x07080a);

  // A faint studio reflection, so the metal wire has something to mirror.
  const pmrem = new THREE.PMREMGenerator(renderer);
  const room = new RoomEnvironment();
  const environment = pmrem.fromScene(room, 0.04);
  room.dispose();
  pmrem.dispose();
  scene.environment = environment.texture;
  scene.environmentIntensity = 0.18;

  const camera = new THREE.PerspectiveCamera(BASE_FOV_DEG, 1, 0.05, 30);
  camera.position.set(0, EYE_HEIGHT, OCHE_DISTANCE);
  camera.lookAt(0, BOARD_CENTRE_HEIGHT, 0);
  const eyeToBoard = camera.position.distanceTo(new THREE.Vector3(0, BOARD_CENTRE_HEIGHT, 0));

  const geometry = createBoardGeometry(modifiers);
  const board: BoardMesh = createBoardMesh(geometry, { reflections: environment.texture });
  board.object.position.set(0, BOARD_CENTRE_HEIGHT, 0);
  scene.add(board.object);

  const venue = createVenue(boardBody(geometry).radius * MM);
  scene.add(venue.object);

  // Dim bar light, a warm lamp over the board and a cool spill from the room.
  const bar = new THREE.HemisphereLight(0x5a4a3c, 0x0a0b10, 0.22);
  scene.add(bar);
  const lamp = new THREE.SpotLight(0xffe4c2, 11, 0, THREE.MathUtils.degToRad(24), 0.7, 2);
  lamp.position.set(0, BOARD_CENTRE_HEIGHT + 0.75, 0.85);
  lamp.target.position.set(0, BOARD_CENTRE_HEIGHT - 0.04, 0);
  lamp.castShadow = true;
  lamp.shadow.mapSize.set(2048, 2048);
  lamp.shadow.bias = -0.0002;
  lamp.shadow.normalBias = 0.01;
  lamp.shadow.camera.near = 0.3;
  lamp.shadow.camera.far = 4;
  scene.add(lamp, lamp.target);
  const spill = new THREE.PointLight(0x6f86b8, 0.5, 0, 2);
  spill.position.set(-1.6, 2.4, 1.6);
  scene.add(spill);
  const lights = [bar, lamp, spill].map((light) => ({ light, full: light.intensity }));
  const fullEnvironment = scene.environmentIntensity;
  const fullExposure = renderer.toneMappingExposure;
  let lightLevel = 1;

  const projected = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const facePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const onFace = new THREE.Vector3();

  return {
    renderer,
    scene,
    camera,
    board,
    get geometry() {
      return board.geometry;
    },
    reflections: environment.texture,
    render() {
      renderer.render(scene, camera);
    },
    setLight(level) {
      const next = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 1));
      if (next === lightLevel) return;
      lightLevel = next;
      for (const { light, full } of lights) light.intensity = full * next;
      // The room's glow and the eye's exposure sag with it, so the whole room darkens, not only
      // what the lamps light.
      scene.environmentIntensity = fullEnvironment * next;
      renderer.toneMappingExposure = fullExposure * (0.45 + 0.55 * next);
    },
    resize(width, height) {
      renderer.setSize(width, height);
      camera.aspect = width / Math.max(height, 1);
      camera.fov = verticalFovDeg(camera.aspect, eyeToBoard);
      camera.updateProjectionMatrix();
    },
    boardToViewport(point) {
      board.object.updateWorldMatrix(true, false);
      camera.updateMatrixWorld();
      projected.set(point.x * MM, point.y * MM, 0);
      board.object.localToWorld(projected).project(camera);
      return { x: (projected.x + 1) / 2, y: (1 - projected.y) / 2 };
    },
    viewportToBoard(point) {
      board.object.updateWorldMatrix(true, false);
      camera.updateMatrixWorld();
      ndc.set(point.x * 2 - 1, 1 - point.y * 2);
      ray.setFromCamera(ndc, camera);
      // The face plane in world space: the board's local z = 0.
      facePlane.set(new THREE.Vector3(0, 0, 1), 0);
      facePlane.applyMatrix4(board.object.matrixWorld);
      if (ray.ray.intersectPlane(facePlane, onFace) === null) {
        return null;
      }
      board.object.worldToLocal(onFace);
      return { x: onFace.x / MM, y: onFace.y / MM };
    },
    dispose() {
      board.dispose();
      venue.dispose();
      environment.dispose();
      lamp.dispose();
      spill.dispose();
      bar.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}
