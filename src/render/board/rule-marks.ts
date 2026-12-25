import * as THREE from "three";
import {
  type BoardGeometry,
  boardGeometryKey,
  createBoardGeometry,
} from "../../core/board/geometry";
import { type BoardMarks, NO_MARKS } from "../../core/content/boss-rules";
import { polarToBoard } from "./layout";

/**
 * What a boss's house rule marks on the board for the player's darts (`content/boss-rules.ts`), beside
 * the shade over shut numbers (`shut-shade.ts`):
 * - the number it **asks** for: a warm light over its wedge, and a gold band round the edge of the board,
 * - numbers that are **buried**: snow over the wedge, deep at the rim, thin enough to see the wires,
 * - trebles that count only as a **single** so far: the bed as dark as a shut number.
 *
 * It is one mesh that lies on the face, so it turns and swings with the board, follows its numbers wherever
 * they are, and costs one draw call while there is something to mark.
 */
export interface RuleMarks {
  readonly object: THREE.Mesh;
  /** Marks `marks` on `geometry`. Nothing is made anew while neither changes. */
  show(geometry: BoardGeometry, marks: BoardMarks): void;
  /** Draws it once, so its shader is ready before the first mark in the middle of a leg. */
  warmUp(draw: () => void): void;
  dispose(): void;
}

/** How high the marks lie, in millimetres: over the shade and the ice, under the wires' tops. */
const LIFT = 0.27;
/** Steps of an arc across one segment. */
const STEPS = 6;
/** The band round the asked number, in millimetres outside the doubles. */
const BAND = { from: 1.5, to: 11 };

type Paint = readonly [red: number, green: number, blue: number, alpha: number];
const paint = (hex: number, alpha: number): Paint => {
  const { r, g, b } = new THREE.Color(hex);
  return [r, g, b, alpha];
};
const ASKED = paint(0xffc62e, 0.55);
const ASKED_BAND = paint(0xffc93c, 1);
const SNOW_THIN = paint(0xcfe2f6, 0.8);
const SNOW_DEEP = paint(0xf4f9ff, 0.97);
const SHUT = paint(0x050403, 0.78);

/** The marks as triangles on the face, in the board's millimetres, and a colour for every corner. */
export function markTriangles(
  geometry: BoardGeometry,
  { asked, buried, noTreble }: BoardMarks,
): { readonly at: Float32Array; readonly colours: Float32Array } {
  const at: number[] = [];
  const colours: number[] = [];
  const { rings, radius } = geometry;
  const sector = (
    { startDeg, endDeg }: BoardGeometry["segments"][number],
    inner: number,
    outer: number,
    within: Paint,
    without: Paint = within,
  ): void => {
    if (!(outer > inner)) return;
    const point = (step: number, r: number): number[] => {
      const { x, y } = polarToBoard(r, startDeg + ((endDeg - startDeg) * step) / STEPS);
      return [x, y, LIFT];
    };
    for (let i = 0; i < STEPS; i++) {
      const [a, b, c, d] = [
        point(i, inner),
        point(i, outer),
        point(i + 1, outer),
        point(i + 1, inner),
      ];
      // The angles run clockwise, so this order faces the player.
      at.push(...a, ...c, ...b, ...a, ...d, ...c);
      colours.push(...within, ...without, ...without, ...within, ...within, ...without);
    }
  };
  for (const s of geometry.segments) {
    if (s.segment === asked) {
      sector(s, rings.innerSingle.inner, radius, ASKED);
      sector(s, radius + BAND.from, radius + BAND.to, ASKED_BAND);
    }
    if (buried.includes(s.segment))
      sector(s, rings.innerSingle.inner, radius, SNOW_THIN, SNOW_DEEP);
    if (noTreble.includes(s.segment)) sector(s, rings.treble.inner, rings.treble.outer, SHUT);
  }
  return { at: new Float32Array(at), colours: new Float32Array(colours) };
}

export function createRuleMarks(face: THREE.Object3D): RuleMarks {
  const material = new THREE.MeshBasicMaterial({
    vertexColors: true,
    transparent: true,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.name = "rule-marks";
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 2;
  face.add(mesh);
  let laid = "";
  const lay = (geometry: BoardGeometry, marks: BoardMarks): void => {
    const { at, colours } = markTriangles(geometry, marks);
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry();
    mesh.geometry.setAttribute("position", new THREE.BufferAttribute(at, 3));
    mesh.geometry.setAttribute("color", new THREE.BufferAttribute(colours, 4));
  };
  return {
    object: mesh,
    show(geometry, marks) {
      const { asked, buried, noTreble } = marks;
      mesh.visible = asked !== null || buried.length + noTreble.length > 0;
      if (!mesh.visible) return;
      const key = `${asked}|${buried.join()}|${noTreble.join()}|${boardGeometryKey(geometry)}`;
      if (key === laid) return;
      laid = key;
      lay(geometry, marks);
    },
    warmUp(draw) {
      const before = mesh.visible;
      if (laid === "") lay(createBoardGeometry(), { ...NO_MARKS, asked: 20 });
      mesh.visible = true;
      draw();
      mesh.visible = before;
    },
    dispose() {
      face.remove(mesh);
      mesh.geometry.dispose();
      material.dispose();
    },
  };
}
