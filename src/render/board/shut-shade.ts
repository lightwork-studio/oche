import * as THREE from "three";
import { type BoardGeometry, boardGeometryKey } from "../../core/board/geometry";
import { polarToBoard } from "./layout";

/**
 * The shade over numbers that score nothing for whoever throws, because somebody's habit or house
 * rule has shut them (`content/quirks.ts`): a dark wedge from the outer bull to the edge of the board,
 * thin enough to read the beds through. It lies on the face, so it turns and swings with the board
 * and follows its numbers wherever they are.
 */
export interface ShutShade {
  readonly object: THREE.Mesh;
  /** Shades `shut` (1 to 20) on `geometry`. Nothing is made anew while neither changes. */
  show(geometry: BoardGeometry, shut: readonly number[]): void;
  /** Draws it once, so its shader is ready before the first number shuts in the middle of a leg. */
  warmUp(draw: () => void): void;
  dispose(): void;
}

/** How dark the shade is, and how high it lies, in millimetres: over the ice, under the wires' tops. */
const DARK = 0.74;
const LIFT = 0.25;
/** Steps of an arc across one segment. */
const STEPS = 6;

/** Where the wedges are: triangles on the face, in the board's millimetres. */
export function shutWedges(geometry: BoardGeometry, shut: readonly number[]): Float32Array {
  const inner = geometry.rings.innerSingle.inner;
  const outer = geometry.radius;
  const at: number[] = [];
  for (const { segment, startDeg, endDeg } of geometry.segments) {
    if (!shut.includes(segment)) continue;
    const point = (deg: number, radius: number): number[] => {
      const { x, y } = polarToBoard(radius, deg);
      return [x, y, LIFT];
    };
    for (let i = 0; i < STEPS; i++) {
      const from = startDeg + ((endDeg - startDeg) * i) / STEPS;
      const to = startDeg + ((endDeg - startDeg) * (i + 1)) / STEPS;
      const [a, b, c, d] = [
        point(from, inner),
        point(from, outer),
        point(to, outer),
        point(to, inner),
      ];
      // The angles run clockwise, so this order faces the player.
      at.push(...a, ...c, ...b, ...a, ...d, ...c);
    }
  }
  return new Float32Array(at);
}

export function createShutShade(face: THREE.Object3D): ShutShade {
  const material = new THREE.MeshBasicMaterial({
    color: 0x050403,
    transparent: true,
    opacity: DARK,
    depthWrite: false,
  });
  const mesh = new THREE.Mesh(new THREE.BufferGeometry(), material);
  mesh.name = "shut-shade";
  mesh.visible = false;
  mesh.frustumCulled = false;
  mesh.renderOrder = 1;
  face.add(mesh);
  let laid = "";
  const lay = (positions: Float32Array): void => {
    mesh.geometry.dispose();
    mesh.geometry = new THREE.BufferGeometry();
    mesh.geometry.setAttribute("position", new THREE.BufferAttribute(positions, 3));
  };
  return {
    object: mesh,
    show(geometry, shut) {
      mesh.visible = shut.length > 0;
      if (!mesh.visible) return;
      const key = `${shut.join()}|${boardGeometryKey(geometry)}`;
      if (key === laid) return;
      laid = key;
      lay(shutWedges(geometry, shut));
    },
    warmUp(draw) {
      const before = mesh.visible;
      if (laid === "") lay(new Float32Array([0, 0, LIFT, 0, 1, LIFT, 1, 0, LIFT]));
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
