import * as THREE from "three";
import { describe, expect, it } from "vitest";
import {
  type BoardGeometry,
  createBoardGeometry,
  NO_MODIFIERS,
  rotateBoard,
  scaleRing,
  setSegmentValue,
} from "../../core/board/geometry";
import { type BoardMesh, createBoardMesh, type LabelCanvas, MM } from "./board-mesh";
import { FINAL_SKIN } from "./skins";

/** A canvas stand-in for Node: it measures text by its length and records what it draws. */
function fakeCanvas(drawn: string[]) {
  return (width: number, height: number): LabelCanvas => {
    const ctx = {
      font: "",
      fillStyle: "",
      textAlign: "start",
      textBaseline: "alphabetic",
      shadowColor: "",
      shadowBlur: 0,
      shadowOffsetY: 0,
      clearRect() {},
      fillText(text: string) {
        drawn.push(text);
      },
      measureText(text: string) {
        return { width: text.length * 40 } as TextMetrics;
      },
    };
    return { width, height, getContext: () => ctx as never };
  };
}

function build(geometry: BoardGeometry, drawn: string[] = []): BoardMesh {
  return createBoardMesh(geometry, { createCanvas: fakeCanvas(drawn) });
}

function meshes(board: BoardMesh): THREE.Mesh[] {
  const found: THREE.Mesh[] = [];
  board.object.traverse((o) => {
    if (o instanceof THREE.Mesh) found.push(o);
  });
  return found;
}

function named(board: BoardMesh, name: string): THREE.Mesh {
  const mesh = meshes(board).find((m) => m.name === name);
  if (!mesh) throw new Error(`no mesh named ${name}`);
  return mesh;
}

/** Distinct vertex radii of a mesh, in board millimetres, rounded to 0.01 mm. */
function radii(mesh: THREE.Mesh): number[] {
  const position = mesh.geometry.getAttribute("position");
  const found = new Set<number>();
  for (let i = 0; i < position.count; i++) {
    found.add(Math.round(Math.hypot(position.getX(i), position.getY(i)) * 100) / 100);
  }
  return [...found].sort((a, b) => a - b);
}

/** Everything the board's meshes hold on the GPU. */
function resources(board: BoardMesh) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  for (const mesh of meshes(board)) {
    geometries.add(mesh.geometry);
    for (const material of [mesh.material].flat()) {
      materials.add(material);
      if (material instanceof THREE.MeshStandardMaterial && material.map) {
        textures.add(material.map);
      }
    }
  }
  return { geometries, materials, textures };
}

describe("createBoardMesh", () => {
  it("builds the face from the geometry's radii, in millimetres scaled to metres", () => {
    const board = build(createBoardGeometry());
    expect(board.object.getObjectByName("board")).toBe(board.object);
    const mm = board.object.children[0];
    expect(mm?.scale.x).toBe(MM);

    expect(radii(named(board, "face-ringRed"))).toEqual([0, 6.35, 99, 107, 162, 170]);
    expect(radii(named(board, "face-ringGreen"))).toEqual([6.35, 15.9, 99, 107, 162, 170]);
    expect(radii(named(board, "face-singleDark"))).toEqual([15.9, 99, 107, 162]);
    board.dispose();
  });

  it("draws a 1.5× treble from 97 to 109 mm", () => {
    const board = build(createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 1.5)));
    expect(radii(named(board, "face-ringRed"))).toEqual([0, 6.35, 97, 109, 162, 170]);
    expect(radii(named(board, "face-singleLight"))).toEqual([15.9, 97, 109, 162]);
    board.dispose();
  });

  it("puts each number at its segment's centre, outside the double", () => {
    const drawn: string[] = [];
    let m = rotateBoard(NO_MODIFIERS, 18);
    m = setSegmentValue(m, 20, 60);
    const board = build(createBoardGeometry(m), drawn);
    const twenty = named(board, "number-20");
    // Rotated one segment clockwise, 20 sits where 1 normally does.
    expect(twenty.position.x).toBeCloseTo(194 * Math.sin(Math.PI / 10), 6);
    expect(twenty.position.y).toBeCloseTo(194 * Math.cos(Math.PI / 10), 6);
    expect(twenty.rotation.z).toBeCloseTo(-Math.PI / 10, 9);
    expect(drawn).toContain("60");
    expect(drawn).not.toContain("20");
    expect(meshes(board).filter((mesh) => mesh.name.startsWith("number-"))).toHaveLength(20);
    board.dispose();
  });

  it("frees the old geometry and unused numbers on every rebuild, and keeps the rest", () => {
    const board = build(createBoardGeometry());
    const before = resources(board);
    const seen = new Set<THREE.EventDispatcher<{ dispose: object }>>();
    const disposed = new Set<unknown>();
    const track = (r: ReturnType<typeof resources>): void => {
      for (const thing of [...r.geometries, ...r.materials, ...r.textures]) {
        if (!seen.has(thing)) {
          seen.add(thing);
          thing.addEventListener("dispose", () => disposed.add(thing));
        }
      }
    };
    track(before);
    const meshCount = meshes(board).length;

    for (let frame = 1; frame <= 60; frame++) {
      let m = rotateBoard(NO_MODIFIERS, frame * 3);
      m = scaleRing(m, "treble", 1 + frame / 60);
      m = setSegmentValue(m, 20, 100 + frame);
      board.update(createBoardGeometry(m));
      const now = resources(board);
      track(now);
      expect(meshes(board)).toHaveLength(meshCount);
      // One texture per distinct number: each old value of 20 is freed as the next arrives.
      expect(now.textures.size).toBe(20);
    }

    // Everything no mesh uses any more has been freed, and nothing still in use has.
    const live = resources(board);
    const inUse = new Set<unknown>([...live.geometries, ...live.materials, ...live.textures]);
    for (const thing of seen) {
      expect(disposed.has(thing)).toBe(!inUse.has(thing));
    }
    // The 19 unchanged numbers kept their textures, and the face, wire and body materials live
    // as long as the board.
    expect([...before.textures].filter((t) => inUse.has(t))).toHaveLength(19);
    expect([...before.materials].filter((m) => inUse.has(m))).toHaveLength(4 + 1 + 1 + 19);

    board.dispose();
    for (const thing of seen) {
      expect(disposed.has(thing)).toBe(true);
    }
    expect(board.object.children).toHaveLength(0);
    expect(() => board.update(createBoardGeometry())).toThrow(/disposed/);
  });

  it("skips the rebuild for an unchanged geometry", () => {
    const board = build(createBoardGeometry());
    const before = resources(board);
    board.update(createBoardGeometry());
    const after = resources(board);
    expect([...after.geometries]).toEqual([...before.geometries]);
    board.dispose();
  });

  it("slides the rings from one board to another, moving the meshes it built once", () => {
    const from = createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 1.5));
    const to = createBoardGeometry();
    const board = build(from);
    board.slide(from, to, 0);
    expect(radii(named(board, "face-ringRed"))).toEqual([0, 6.35, 97, 109, 162, 170]);
    expect(board.geometry).toBe(to);
    const before = resources(board);
    board.slide(from, to, 0.5);
    expect(radii(named(board, "face-ringRed"))).toEqual([0, 6.35, 98, 108, 162, 170]);
    expect(radii(named(board, "face-singleLight"))).toEqual([15.9, 98, 108, 162]);
    board.slide(from, to, 1);
    expect(radii(named(board, "face-ringRed"))).toEqual([0, 6.35, 99, 107, 162, 170]);
    expect(resources(board)).toEqual(before);
    // A plain update in the middle of a slide ends it.
    board.slide(from, to, 0.25);
    board.update(to);
    expect(radii(named(board, "face-ringRed"))).toEqual([0, 6.35, 99, 107, 162, 170]);
    board.dispose();
  });

  it("shows the next board at once when their rings don't match up", () => {
    const from = createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 0));
    const board = build(from);
    board.slide(from, createBoardGeometry(), 0.5);
    expect(radii(named(board, "face-ringRed"))).toEqual([0, 6.35, 99, 107, 162, 170]);
    board.dispose();
  });

  it("keeps the body and the numbers in place while boards of two sizes take turns", () => {
    const wide = createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 2));
    const plain = createBoardGeometry();
    const board = createBoardMesh(wide, {
      createCanvas: fakeCanvas([]),
      roomFor: wide.radius,
    });
    const place = () => [board.bodyRadius, named(board, "number-20").position.y];
    const at = place();
    board.slide(wide, plain, 0.5, wide.radius);
    expect(place()).toEqual(at);
    board.slide(wide, plain, 1, wide.radius);
    expect(place()).toEqual(at);
    // Without the room for it, the plain board alone is smaller.
    board.update(plain);
    expect(board.bodyRadius).toBeLessThan(at[0] ?? 0);
    board.dispose();
  });

  it("turns the face, wire and numbers together without rebuilding them", () => {
    const board = build(createBoardGeometry());
    const before = resources(board);
    const face = board.object.getObjectByName("board-face");
    board.turn(90);
    expect(board.turnDeg).toBe(90);
    // Clockwise, seen from the oche: the 20 at the top goes round to the right.
    board.object.updateMatrixWorld(true);
    const twenty = named(board, "number-20").getWorldPosition(new THREE.Vector3());
    expect(twenty.x).toBeGreaterThan(0.1);
    expect(Math.abs(twenty.y)).toBeLessThan(0.01);
    expect(board.object.rotation.z).toBe(0);
    expect(face?.rotation.z).toBeCloseTo(-Math.PI / 2, 12);
    for (const deg of [0.5, 45, 359]) board.turn(deg);
    board.update(board.geometry);
    expect([...resources(board).geometries]).toEqual([...before.geometries]);
    expect(() => board.turn(Number.NaN)).toThrow(/finite/);
    board.dispose();
  });

  it("paints a skin on the face, wire, body and numbers, and keeps it through a rebuild", () => {
    const board = build(createBoardGeometry());
    const before = resources(board);
    board.paint(FINAL_SKIN);
    // Paint only: the same meshes, materials and textures.
    expect(resources(board)).toEqual(before);
    board.update(createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 60)));
    const colour = (name: string): number => {
      const { material } = named(board, name);
      if (!(material instanceof THREE.MeshStandardMaterial)) throw new Error(`${name} is unlit`);
      return material.color.getHex();
    };
    expect(colour("face-singleDark")).toBe(FINAL_SKIN.singles.dark);
    expect(colour("face-singleLight")).toBe(FINAL_SKIN.singles.light);
    expect(colour("face-ringRed")).toBe(FINAL_SKIN.rings.a);
    expect(colour("face-ringGreen")).toBe(FINAL_SKIN.rings.b);
    expect(colour("wires")).toBe(FINAL_SKIN.wire);
    expect(colour("body")).toBe(FINAL_SKIN.body);
    // A number kept from before, and one drawn new.
    expect(colour("number-1")).toBe(FINAL_SKIN.numbers);
    expect(colour("number-20")).toBe(FINAL_SKIN.numbers);
    board.dispose();
  });

  it("draws the thin wires of a narrow ring", () => {
    const board = build(createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 0.2)));
    const at = named(board, "wires").geometry.getAttribute("position");
    // Between two spokes there is nothing but the round wires: the highest point of those at the treble.
    let top = 0;
    for (let i = 0; i < at.count; i++) {
      const [x, y] = [at.getX(i), at.getY(i)];
      const radius = Math.hypot(x, y);
      const fromSpoke = Math.abs((((Math.atan2(x, y) * 180) / Math.PI + 360) % 18) - 9);
      if (radius > 101 && radius < 105 && fromSpoke > 2) top = Math.max(top, at.getZ(i));
    }
    expect(top).toBeGreaterThan(0.2);
    expect(top).toBeLessThan(0.35);
    board.dispose();
  });

  it("draws no mesh for an empty ring", () => {
    const board = build(createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", 0)));
    expect(radii(named(board, "face-ringRed"))).toEqual([99, 107, 162, 170]);
    board.dispose();
  });
});
