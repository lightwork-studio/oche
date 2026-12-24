import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { type BoardGeometry, boardGeometryKey } from "../../core/board/geometry";
import { NO_SHIFT } from "../../core/play/board-motion";
import type { Vec2 } from "../../core/vec2";
import type { Reflections } from "../reflections";
import {
  boardBody,
  boardFaces,
  boardWires,
  type FaceColour,
  type FacePatch,
  numberLabels,
  polarToBoard,
} from "./layout";
import { type BoardSkin, CLASSIC_SKIN, faceTones } from "./skins";

const FACE_COLOURS: readonly FaceColour[] = ["singleDark", "singleLight", "ringRed", "ringGreen"];

/** Board space is millimetres. The scene is in metres. */
export const MM = 0.001;

/** Wire thickness, in millimetres. */
export const WIRE_DIAMETER = 1.4;

/** How deep the board body is, in millimetres. */
const BODY_DEPTH = 38;

/** Pixels per millimetre on a number's texture. */
const LABEL_PX_PER_MM = 5;

/** Most a face patch's arc may turn between two vertices, in degrees. */
const ARC_STEP_DEG = 2;

/**
 * Anything a number can be drawn on: a DOM canvas in the game, or a stand-in in unit tests. Its
 * 2D context only needs to draw filled text.
 */
export interface LabelCanvas {
  width: number;
  height: number;
  getContext(kind: "2d"): LabelContext | null;
}

export type LabelContext = Pick<
  CanvasRenderingContext2D,
  | "clearRect"
  | "fillText"
  | "measureText"
  | "font"
  | "fillStyle"
  | "textAlign"
  | "textBaseline"
  | "shadowColor"
  | "shadowBlur"
  | "shadowOffsetY"
>;

export interface BoardMeshOptions {
  /** Makes the canvases the numbers are drawn on. Defaults to a DOM canvas. */
  readonly createCanvas?: (width: number, height: number) => LabelCanvas;
  /** A reflection map for the metal wire, usually a prefiltered room. Without one it looks matte. */
  readonly reflections?: Reflections;
  /** As `BoardMesh.update` takes it, for the first board. */
  readonly roomFor?: number;
}

/** One mesh of the board's own: its shape for one geometry, and what it is made of. */
interface Part {
  readonly name: string;
  readonly material: THREE.Material;
  readonly geometry: THREE.BufferGeometry;
}

/** The meshes on their way from one board to another: each one's vertices on both. */
interface Slide {
  readonly key: string;
  readonly parts: readonly {
    readonly at: THREE.BufferAttribute;
    readonly from: Float32Array;
    readonly to: Float32Array;
  }[];
  share: number;
}

/** The dartboard as Three.js meshes, rebuilt from core geometry whenever it changes. */
export interface BoardMesh {
  /**
   * The board, in metres, with the centre of the face at its origin and the face looking down +z.
   * Board-space x and y map to its local x and y.
   */
  readonly object: THREE.Object3D;
  /** The geometry the meshes show now. */
  readonly geometry: BoardGeometry;
  /**
   * Shows `geometry` instead, freeing the old meshes' GPU buffers. A geometry equal to the
   * current one costs nothing, so callers may pass one every frame. The body and the number ring
   * have room for a double out to `roomFor` millimetres, so boards of different sizes can take
   * turns without the body changing.
   */
  update(geometry: BoardGeometry, roomFor?: number): void;
  /**
   * Shows a board on its way from `from` to `to`: every ring at `share` of the way between its two
   * widths, from 0 to 1, with `to`'s numbers. The meshes are built once for the pair and only move
   * after that, so it is cheap to call every frame. Two boards whose rings don't match up (one
   * has a ring the other lacks) can't slide: it shows `to`. `geometry` is `to` throughout.
   */
  slide(from: BoardGeometry, to: BoardGeometry, share: number, roomFor?: number): void;
  /** How far out the board's body reaches, in millimetres. */
  readonly bodyRadius: number;
  /** Paints the board in `skin`, on the meshes it has. It starts in the classic one. */
  paint(skin: BoardSkin): void;
  /**
   * Turns the drawn board clockwise by `deg` degrees from rest, as a turning board's `spinDeg`
   * says, without rebuilding anything: the face, wire and numbers turn together about the centre.
   * `object` itself doesn't turn, so board space stays the space in front of the board.
   */
  turn(deg: number): void;
  /** How far the drawn board is turned now, in degrees clockwise. */
  readonly turnDeg: number;
  /**
   * Hangs the drawn board `shift` millimetres from where it hangs at rest, as a swinging board's
   * pose says. Like a turn it leaves `object`, and so board space, where it is.
   */
  swing(shift: Vec2): void;
  /** How far the drawn board has swung now, in millimetres. */
  readonly shift: Vec2;
  /**
   * What turns and swings with the board, in millimetres of the board at rest with the face at
   * z = 0. A hazard's own picture on the board goes in it, and whoever adds it frees it.
   */
  readonly face: THREE.Object3D;
  /** Frees every geometry, material and texture the board owns. */
  dispose(): void;
}

export function createBoardMesh(initial: BoardGeometry, options: BoardMeshOptions = {}): BoardMesh {
  const createCanvas = options.createCanvas ?? domCanvas;
  const object = new THREE.Group();
  object.name = "board";
  const mm = new THREE.Group();
  mm.name = "board-face";
  mm.scale.setScalar(MM);
  object.add(mm);
  let turnDeg = 0;
  let shift: Vec2 = NO_SHIFT;

  let skin = CLASSIC_SKIN;
  const faceMaterials = Object.fromEntries(
    FACE_COLOURS.map((c) => [c, new THREE.MeshStandardMaterial({ roughness: 0.88, metalness: 0 })]),
  ) as Record<FaceColour, THREE.MeshStandardMaterial>;
  const wireMaterial = new THREE.MeshStandardMaterial({
    roughness: 0.38,
    metalness: 0.85,
    envMapIntensity: 0.9,
  });
  options.reflections?.show(wireMaterial);
  const bodyMaterial = new THREE.MeshStandardMaterial({ roughness: 0.75 });
  const labelPlane = new THREE.PlaneGeometry(1, 1);
  /** One material and texture per distinct number text. */
  const labelMaterials = new Map<string, THREE.MeshStandardMaterial>();

  const paint = (next: BoardSkin): void => {
    skin = next;
    const tones = faceTones(skin);
    for (const c of FACE_COLOURS) faceMaterials[c].color.setHex(tones[c]);
    wireMaterial.color.setHex(skin.wire);
    bodyMaterial.color.setHex(skin.body);
    // The numbers are drawn in white, so their material's colour is the colour they show.
    for (const material of labelMaterials.values()) material.color.setHex(skin.numbers);
  };
  paint(skin);

  /** The meshes whose geometry belongs to the current board, rebuilt on every change. */
  let built: THREE.Mesh[] = [];
  let labelMeshes: THREE.Mesh[] = [];
  let current = initial;
  let currentKey = "";
  let body = boardBody(initial, options.roomFor);
  let slide: Slide | null = null;
  let disposed = false;

  const labelMaterial = (text: string): THREE.MeshStandardMaterial => {
    let material = labelMaterials.get(text);
    if (!material) {
      const texture = new THREE.CanvasTexture(
        drawLabel(createCanvas, text) as unknown as HTMLCanvasElement,
      );
      texture.colorSpace = THREE.SRGBColorSpace;
      texture.anisotropy = 4;
      material = new THREE.MeshStandardMaterial({
        map: texture,
        color: skin.numbers,
        transparent: true,
        roughness: 0.4,
        metalness: 0.25,
        depthWrite: false,
      });
      labelMaterials.set(text, material);
    }
    return material;
  };

  /** The face and the wires of `geometry`: what differs between two boards on the same body. */
  const faceParts = (geometry: BoardGeometry): Part[] => {
    const parts: Part[] = [];
    const faces = boardFaces(geometry);
    for (const colour of FACE_COLOURS) {
      const patches = faces.filter((p) => p.colour === colour);
      if (patches.length > 0) {
        parts.push({
          name: `face-${colour}`,
          material: faceMaterials[colour],
          geometry: facesGeometry(patches),
        });
      }
    }

    const wires = boardWires(geometry);
    const circles = wires.circles.map((r) => {
      const torus = new THREE.TorusGeometry(r, WIRE_DIAMETER / 2, 6, 256);
      torus.translate(0, 0, WIRE_DIAMETER / 2);
      return torus;
    });
    const spokes = wires.spokes
      .filter((s) => s.outer > s.inner)
      .map((s) => {
        const length = s.outer - s.inner;
        const spoke = new THREE.CylinderGeometry(
          WIRE_DIAMETER / 2,
          WIRE_DIAMETER / 2,
          length,
          6,
          1,
          true,
        );
        spoke.rotateZ((-s.deg * Math.PI) / 180);
        const mid = polarToBoard(s.inner + length / 2, s.deg);
        spoke.translate(mid.x, mid.y, WIRE_DIAMETER / 2);
        return spoke;
      });
    const wireParts = [...circles, ...spokes];
    if (wireParts.length > 0) {
      const merged = mergeGeometries(wireParts);
      for (const part of wireParts) part.dispose();
      if (!merged) {
        throw new Error("could not merge the wire geometry");
      }
      parts.push({ name: "wires", material: wireMaterial, geometry: merged });
    }
    return parts;
  };

  const build = (geometry: BoardGeometry): void => {
    for (const mesh of built) {
      mesh.geometry.dispose();
      mm.remove(mesh);
    }
    for (const mesh of labelMeshes) {
      mm.remove(mesh);
    }
    labelMeshes = [];
    slide = null;

    built = faceParts(geometry).map((p) => meshOf(p.geometry, p.material, p.name));
    const bodyGeometry = new THREE.CylinderGeometry(body.radius, body.radius, BODY_DEPTH, 160);
    bodyGeometry.rotateX(Math.PI / 2);
    bodyGeometry.translate(0, 0, -BODY_DEPTH / 2 - 0.4);
    built.push(meshOf(bodyGeometry, bodyMaterial, "body"));

    for (const mesh of built) {
      mesh.castShadow = true;
      mesh.receiveShadow = true;
      mm.add(mesh);
    }

    const labels = numberLabels(geometry);
    const used = new Set(labels.map((l) => l.text));
    for (const [text, material] of labelMaterials) {
      if (!used.has(text)) {
        material.map?.dispose();
        material.dispose();
        labelMaterials.delete(text);
      }
    }
    for (const label of labels) {
      const material = labelMaterial(label.text);
      const image = material.map?.image as { width: number; height: number } | undefined;
      const aspect = image ? image.width / image.height : 1;
      const mesh = new THREE.Mesh(labelPlane, material);
      mesh.name = `number-${label.segment}`;
      mesh.scale.set(body.numberHeight * aspect, body.numberHeight, 1);
      const at = polarToBoard(body.numberRadius, label.deg);
      mesh.position.set(at.x, at.y, 0.2);
      // Numbers turn with the board, as they would on a real one.
      mesh.rotation.z = (-geometry.rotationDeg * Math.PI) / 180;
      labelMeshes.push(mesh);
      mm.add(mesh);
    }
  };

  const update = (geometry: BoardGeometry, roomFor = 0): void => {
    if (disposed) {
      throw new Error("the board mesh has been disposed");
    }
    const nextBody = boardBody(geometry, roomFor);
    const sameBody = nextBody.radius === body.radius;
    if (!(geometry === current && sameBody && currentKey !== "")) {
      const key = boardGeometryKey(geometry);
      current = geometry;
      if (key !== currentKey || !sameBody) {
        currentKey = key;
        body = nextBody;
        build(geometry);
      }
    }
    if (slide !== null) moveTo(slide, 1);
  };

  /** Moves the meshes to `share` of the way. */
  const moveTo = (s: Slide, share: number): void => {
    if (s.share === share) return;
    s.share = share;
    for (const { at, from, to } of s.parts) {
      const array = at.array as Float32Array;
      for (let i = 0; i < array.length; i++) {
        const a = from[i] ?? 0;
        array[i] = share === 1 ? (to[i] ?? 0) : a + ((to[i] ?? 0) - a) * share;
      }
      at.needsUpdate = true;
    }
  };

  /** The slide from `from` to the board on show, which moves nothing when their meshes don't match. */
  const slideFrom = (from: BoardGeometry, key: string): Slide => {
    const start = faceParts(from);
    const parts = built
      .filter((mesh) => mesh.name !== "body")
      .map((mesh) => {
        const at = mesh.geometry.getAttribute("position") as THREE.BufferAttribute;
        const first = start.find((p) => p.name === mesh.name)?.geometry.getAttribute("position");
        return {
          at,
          from: Float32Array.from(first?.array ?? []),
          to: Float32Array.from(at.array),
        };
      });
    for (const p of start) p.geometry.dispose();
    const match =
      start.length === parts.length && parts.every((p) => p.from.length === p.to.length);
    return { key, parts: match ? parts : [], share: 1 };
  };

  update(initial, options.roomFor);

  return {
    object,
    get geometry() {
      return current;
    },
    get bodyRadius() {
      return body.radius;
    },
    update,
    slide(from, to, share, roomFor) {
      const towards = Number.isFinite(share) ? Math.min(1, Math.max(0, share)) : 1;
      update(to, roomFor);
      if (towards === 1) return;
      const key = boardGeometryKey(from);
      if (key === currentKey) return;
      if (slide?.key !== key) slide = slideFrom(from, key);
      moveTo(slide, towards);
    },
    paint,
    turn(deg) {
      if (!Number.isFinite(deg)) throw new RangeError(`the board's turn must be finite: ${deg}`);
      turnDeg = deg;
      // Clockwise as the player sees it is negative about +z, which points at the player.
      mm.rotation.z = (-deg * Math.PI) / 180;
    },
    get turnDeg() {
      return turnDeg;
    },
    swing(to) {
      if (!Number.isFinite(to.x) || !Number.isFinite(to.y)) {
        throw new RangeError(`the board's swing must be finite: (${to.x}, ${to.y})`);
      }
      shift = to;
      mm.position.set(to.x * MM, to.y * MM, 0);
    },
    get shift() {
      return shift;
    },
    face: mm,
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      for (const mesh of built) mesh.geometry.dispose();
      built = [];
      labelMeshes = [];
      labelPlane.dispose();
      for (const material of Object.values(faceMaterials)) material.dispose();
      wireMaterial.dispose();
      bodyMaterial.dispose();
      for (const material of labelMaterials.values()) {
        material.map?.dispose();
        material.dispose();
      }
      labelMaterials.clear();
      object.clear();
    },
  };
}

function meshOf(
  geometry: THREE.BufferGeometry,
  material: THREE.Material,
  name: string,
): THREE.Mesh {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.name = name;
  return mesh;
}

/** Flat ring sectors in the z = 0 plane, facing +z, in board space. */
function facesGeometry(patches: readonly FacePatch[]): THREE.BufferGeometry {
  const positions: number[] = [];
  const indices: number[] = [];
  for (const p of patches) {
    const span = p.endDeg - p.startDeg;
    const steps = Math.max(1, Math.ceil(span / ARC_STEP_DEG));
    const base = positions.length / 3;
    for (let i = 0; i <= steps; i++) {
      const deg = p.startDeg + (span * i) / steps;
      const inner = polarToBoard(p.inner, deg);
      const outer = polarToBoard(p.outer, deg);
      positions.push(inner.x, inner.y, 0, outer.x, outer.y, 0);
    }
    for (let i = 0; i < steps; i++) {
      const a = base + i * 2;
      // Angles run clockwise, so this winding faces +z.
      indices.push(a, a + 3, a + 1, a, a + 2, a + 3);
    }
  }
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.Float32BufferAttribute(positions, 3));
  const normals = new Float32Array(positions.length);
  for (let i = 2; i < normals.length; i += 3) normals[i] = 1;
  geometry.setAttribute("normal", new THREE.BufferAttribute(normals, 3));
  geometry.setIndex(indices);
  return geometry;
}

/**
 * Draws one number on its own canvas with a generic font family, so it needs no web font and
 * draws the same on every load.
 */
function drawLabel(
  createCanvas: (width: number, height: number) => LabelCanvas,
  text: string,
): LabelCanvas {
  const height = 24 * LABEL_PX_PER_MM;
  const font = `bold ${Math.round(height * 0.78)}px sans-serif`;
  const probe = createCanvas(1, 1).getContext("2d");
  if (!probe) {
    throw new Error("no 2D canvas context for the board numbers");
  }
  probe.font = font;
  const width = Math.max(height, Math.ceil(probe.measureText(text).width + height * 0.3));
  const canvas = createCanvas(width, height);
  const ctx = canvas.getContext("2d");
  if (!ctx) {
    throw new Error("no 2D canvas context for the board numbers");
  }
  ctx.clearRect(0, 0, width, height);
  ctx.font = font;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.shadowColor = "rgba(0, 0, 0, 0.85)";
  ctx.shadowBlur = height * 0.06;
  ctx.shadowOffsetY = height * 0.03;
  ctx.fillStyle = "#fff";
  ctx.fillText(text, width / 2, height / 2 + height * 0.04);
  return canvas;
}

function domCanvas(width: number, height: number): LabelCanvas {
  const canvas = document.createElement("canvas");
  canvas.width = width;
  canvas.height = height;
  return canvas;
}
