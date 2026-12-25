import * as THREE from "three";
import {
  type BoardGeometry,
  type BoardModifiers,
  createBoardGeometry,
  NO_MODIFIERS,
} from "../core/board/geometry";
import type { Vec2 } from "../core/vec2";
import { scenePixelRatio } from "../platform/desktop";
import { type BoardMesh, createBoardMesh, MM } from "./board/board-mesh";
import { boardBody } from "./board/layout";
import { safeSkin } from "./board/skins";
import { BASE_FOV_DEG, EYE_HEIGHT, verticalFovDeg } from "./camera";
import type { Zoom } from "./camera-move";
import { withCrowd } from "./crowd";
import { createPicture, type Picture } from "./picture";
import { createReflections, type Reflections } from "./reflections";
import {
  BOARD_CENTRE_HEIGHT,
  OCHE_DISTANCE,
  type RoomId,
  type RoomMoment,
  type Venue,
} from "./venue";
import { createVenue, DEFAULT_VENUE } from "./venues";
import type { SceneContext, SceneFactory, SceneView } from "./view";

/**
 * Scene scale: one Three.js unit is one metre. The board is built in millimetres (board space)
 * and scaled by `MM`. The floor is y = 0, the board face is the plane z = 0 with its centre at
 * (0, BOARD_CENTRE_HEIGHT, 0), and the player stands on the oche at z = OCHE_DISTANCE looking
 * down -z. `camera.ts` explains the view.
 */

/** The board in `venue`, seen from the oche, with the board built from `modifiers`. */
export function createBoardScene(
  modifiers: BoardModifiers = NO_MODIFIERS,
  venue: RoomId = DEFAULT_VENUE,
): SceneFactory {
  return ({ root, settings }: SceneContext): SceneView => {
    const stage = createStage(root, modifiers, venue);
    // A setting may change the picture while its state stays the same.
    const unsubscribe = settings.subscribe(stage.picture.lose);
    let timeMs = 0;
    return {
      update(dtMs) {
        // Nothing moves on a bare board, only in the room around it.
        timeMs += dtMs;
      },
      render(again = false) {
        const reducedMotion = settings.reducedMotion();
        stage.setSafeColours(settings.get().colours === "safe");
        if (!stage.picture.needs(timeMs, reducedMotion) && !again) return false;
        stage.showRoom({ timeMs, level: 1, reducedMotion });
        stage.render();
        return true;
      },
      venue: () => stage.venue,
      resize: (width, height) => stage.resize(width, height),
      boardToViewport: (point) => stage.boardToViewport(point),
      viewportToBoard: (point) => stage.viewportToBoard(point),
      dispose() {
        unsubscribe();
        stage.dispose();
      },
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
  readonly reflections: Reflections;
  /**
   * What the canvas shows, for a scene to leave out the frames that would draw it again. It is lost
   * when the canvas gets another size, the room changes or the graphics card loses it.
   */
  readonly picture: Picture;
  render(): void;
  /**
   * Has the graphics driver start on the shaders of everything in the scene, shown or not, in the
   * background where it can.
   */
  compile(): void;
  /**
   * Enlarges the picture about a point of the board, for the frames drawn until it is called with
   * null. `boardToViewport` and `viewportToBoard` go with the picture while it lasts. So a scene
   * zooms only while it draws, and reads the pointer through the resting view.
   */
  zoom(zoom: Zoom | null): void;
  /** Paints the board's rings in the colour-blind safe palette, here and at every venue after. */
  setSafeColours(on: boolean): void;
  /** The venue on stage. */
  readonly venue: RoomId;
  /**
   * Moves the board to another venue: its room, its lights and its board skin. The old room is
   * freed. A room is built to fit its board, so a board of another size gets a new one too. Says
   * whether the room changed. When nothing did it costs nothing, so callers may ask every frame.
   */
  setVenue(id: RoomId): boolean;
  /**
   * Gets another venue's room ready while this one is on stage, so moving there doesn't hold a
   * frame up. The first call builds the room and has the GPU compile its shaders in the background.
   * Each call after that loads one of its textures. Nothing changes on screen. Callers may ask every
   * frame: once the room is ready, or when it is the one on stage, it costs nothing. The room fits
   * a board whose double reaches out to `widest` millimetres, or else the board on stage now. If the
   * board has another size on the way in, the room is built again then.
   */
  prepareVenue(id: RoomId, widest?: number): void;
  /**
   * Shows the room at a moment: what moves in it, its signature hazard and its lights. The lights
   * are at `level` of their full brightness, from 0 to 1: everything in the room that shines dims
   * together, as when the power sags (`flicker.ts`), and the exposure drops to
   * `0.45 + 0.55 × level` of its own. So the light reaching the screen, before tone mapping, is
   * about `level × (0.45 + 0.55 × level)` of full: 0.11 at a level of 0.2.
   */
  showRoom(at: Omit<RoomMoment, "boardTurnDeg" | "boardShift">): void;
  /**
   * How far out from the board's face the first surface at (x, y) is, in metres from the board's
   * centre: the face itself, or what the venue has around it. Where a drawn dart sticks. `shift` is
   * how far the board has swung by then, in millimetres, and as far as it has now when left out.
   */
  surfaceZAt(x: number, y: number, shift?: Vec2): number;
  /**
   * How far out from the board's centre the room swings with it, in metres: the surround's edge
   * where it does, 0 where only the board swings.
   */
  readonly swingRadius: number;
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

export function createStage(
  root: HTMLElement,
  modifiers: BoardModifiers,
  venue: RoomId = DEFAULT_VENUE,
  /** The widest double the board's body is to hold (`BoardMesh.update`). */
  roomFor = 0,
): Stage {
  const renderer = new THREE.WebGLRenderer({ antialias: true });
  try {
    return buildStage(root, renderer, modifiers, venue, roomFor);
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
  firstVenue: RoomId,
  roomFor: number,
): Stage {
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.0;
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  root.appendChild(renderer.domElement);

  const picture = createPicture();

  const scene = new THREE.Scene();
  const background = new THREE.Color();
  scene.background = background;

  const reflections = createReflections(renderer);
  scene.environment = reflections.texture;
  // A graphics card that was reset has lost the picture, and the reflections with it.
  renderer.domElement.addEventListener("webglcontextlost", () => reflections.lose());
  renderer.domElement.addEventListener("webglcontextrestored", () => {
    reflections.redraw();
    scene.environment = reflections.texture;
    picture.lose();
  });

  const camera = new THREE.PerspectiveCamera(BASE_FOV_DEG, 1, 0.05, 30);
  camera.position.set(0, EYE_HEIGHT, OCHE_DISTANCE);
  camera.lookAt(0, BOARD_CENTRE_HEIGHT, 0);
  const eyeToBoard = camera.position.distanceTo(new THREE.Vector3(0, BOARD_CENTRE_HEIGHT, 0));

  const geometry = createBoardGeometry(modifiers);
  const board: BoardMesh = createBoardMesh(geometry, {
    reflections,
    roomFor,
  });
  board.object.position.set(0, BOARD_CENTRE_HEIGHT, 0);
  scene.add(board.object);

  const bodyRadius = (): number => board.bodyRadius * MM;
  let safe = false;
  const paint = ({ skin }: Venue): void => board.paint(safe ? safeSkin(skin) : skin);
  const enter = (room: Venue): Venue => {
    scene.add(room.object);
    paint(room);
    background.setHex(room.background);
    return room;
  };
  const build = (id: RoomId, boardRadius = bodyRadius()): Venue => {
    const options = { boardRadius };
    return withCrowd(createVenue(id, options), options);
  };
  /** The board's radius the room was built for. */
  let fitted = bodyRadius();
  let venue = enter(build(firstVenue));
  /** The room made ready for the next leg, the board's radius it fits and the textures to load. */
  let prepared: { room: Venue; fitted: number; textures: THREE.Texture[] } | null = null;
  const fullExposure = renderer.toneMappingExposure;

  const projected = new THREE.Vector3();
  const ray = new THREE.Raycaster();
  const ndc = new THREE.Vector2();
  const facePlane = new THREE.Plane(new THREE.Vector3(0, 0, 1), 0);
  const onFace = new THREE.Vector3();
  const boardToViewport = (point: Vec2): { x: number; y: number } => {
    board.object.updateWorldMatrix(true, false);
    camera.updateMatrixWorld();
    projected.set(point.x * MM, point.y * MM, 0);
    board.object.localToWorld(projected).project(camera);
    return { x: (projected.x + 1) / 2, y: (1 - projected.y) / 2 };
  };

  return {
    renderer,
    scene,
    camera,
    board,
    get geometry() {
      return board.geometry;
    },
    reflections,
    picture,
    render() {
      renderer.render(scene, camera);
    },
    compile() {
      renderer.compile(scene, camera);
    },
    zoom(zoom) {
      camera.clearViewOffset();
      if (zoom === null) return;
      // The part of the resting view that fills the picture. It keeps `about` where it was.
      const { x, y } = boardToViewport(zoom.about);
      const { aspect } = camera;
      const share = 1 / zoom.by;
      const rest = 1 - share;
      camera.setViewOffset(aspect, 1, x * rest * aspect, y * rest, share * aspect, share);
    },
    setSafeColours(on) {
      if (on === safe) return;
      safe = on;
      paint(venue);
    },
    get venue() {
      return venue.id;
    },
    setVenue(id) {
      if (id === venue.id && bodyRadius() === fitted) return false;
      picture.lose();
      const ready = prepared;
      prepared = null;
      const old = venue;
      scene.remove(old.object);
      fitted = bodyRadius();
      const fits = ready !== null && ready.room.id === id && ready.fitted === fitted;
      venue = enter(fits ? ready.room : build(id));
      // Rooms share most of their shaders, which are freed with the last room that uses them. So the
      // new room takes hold of its own before the others go.
      renderer.compile(scene, camera);
      old.dispose();
      if (!fits) ready?.room.dispose();
      return true;
    },
    prepareVenue(id, widest) {
      const fits =
        widest === undefined ? bodyRadius() : boardBody(createBoardGeometry(), widest).radius * MM;
      if (id === venue.id && fits === fitted) return;
      if (prepared === null || prepared.room.id !== id || prepared.fitted !== fits) {
        prepared?.room.dispose();
        const room = build(id, fits);
        prepared = { room, fitted: fits, textures: texturesOf(room.object) };
        // A scene of its own with the stage's reflection: the shaders depend on the lights and the
        // environment, and the room must not show yet.
        const wings = new THREE.Scene();
        wings.environment = scene.environment;
        wings.add(room.object);
        renderer.compile(wings, camera);
        // And what is on stage but not drawn yet, such as the darts before the first throw.
        renderer.compile(scene, camera);
        return;
      }
      const texture = prepared.textures.pop();
      if (texture !== undefined) renderer.initTexture(texture);
    },
    showRoom({ timeMs, level, reducedMotion, crowd, entrance }) {
      const light = Math.min(1, Math.max(0, Number.isFinite(level) ? level : 1));
      venue.show({
        timeMs,
        level: light,
        reducedMotion,
        boardTurnDeg: board.turnDeg,
        boardShift: { x: board.shift.x * MM, y: board.shift.y * MM },
        ...(crowd === undefined ? {} : { crowd }),
        ...(entrance === undefined ? {} : { entrance }),
      });
      // The room's glow and the eye's exposure sag with the lights, so the whole room darkens, not
      // only what the lamps light.
      scene.environmentIntensity = venue.environmentIntensity * light;
      renderer.toneMappingExposure = fullExposure * (0.45 + 0.55 * light);
    },
    surfaceZAt(x, y, at = board.shift) {
      const shift = { x: at.x * MM, y: at.y * MM };
      const onBoard = Math.hypot(x - shift.x, y - shift.y) <= bodyRadius();
      return onBoard ? 0 : venue.surfaceZAt(x, y, shift);
    },
    get swingRadius() {
      return venue.swingRadius ?? 0;
    },
    resize(width, height) {
      picture.lose();
      renderer.setPixelRatio(scenePixelRatio(window, height));
      renderer.setSize(width, height);
      camera.aspect = width / Math.max(height, 1);
      camera.fov = verticalFovDeg(camera.aspect, eyeToBoard);
      camera.updateProjectionMatrix();
    },
    boardToViewport,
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
      prepared?.room.dispose();
      reflections.dispose();
      renderer.dispose();
      renderer.forceContextLoss();
      renderer.domElement.remove();
    },
  };
}

/** Every texture the materials under `root` draw with, each once. */
function texturesOf(root: THREE.Object3D): THREE.Texture[] {
  const found = new Set<THREE.Texture>();
  root.traverse((object) => {
    if (!(object instanceof THREE.Mesh)) return;
    for (const material of [object.material].flat()) {
      for (const value of Object.values(material)) {
        if (value instanceof THREE.Texture) found.add(value);
      }
    }
  });
  return [...found];
}
