import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS } from "../../core/board/geometry";
import { hitTest } from "../../core/board/hit-test";
import { createShutShade, shutStripes, shutWedges } from "./shut-shade";

const BOARD = createBoardGeometry();

/** The middles of the wedges' triangles, on the board. */
function middles(at: Float32Array): { x: number; y: number }[] {
  return Array.from({ length: at.length / 9 }, (_, i) => {
    const mean = (axis: number) =>
      ((at[9 * i + axis] ?? 0) + (at[9 * i + 3 + axis] ?? 0) + (at[9 * i + 6 + axis] ?? 0)) / 3;
    return { x: mean(0), y: mean(1) };
  });
}

describe("the shade over shut numbers", () => {
  it("covers the shut numbers and no others, and leaves the bulls open", () => {
    const shut = [20, 1, 18];
    const over = middles(shutWedges(BOARD, shut));
    expect(over.length).toBeGreaterThan(10);
    const seen = new Set(over.map((at) => hitTest(at, BOARD).segment));
    expect([...seen].sort((a, b) => Number(a) - Number(b))).toEqual([1, 18, 20]);
    const wedges = shutWedges(BOARD, shut);
    let nearest = Number.POSITIVE_INFINITY;
    let farthest = 0;
    for (let i = 0; i < wedges.length; i += 3) {
      const r = Math.hypot(wedges[i] ?? 0, wedges[i + 1] ?? 0);
      nearest = Math.min(nearest, r);
      farthest = Math.max(farthest, r);
    }
    expect(nearest).toBeCloseTo(BOARD.rings.outerBull.outer, 1);
    expect(farthest).toBeCloseTo(BOARD.radius, 1);
    expect(shutWedges(BOARD, [])).toHaveLength(0);
  });

  it("follows the numbers when the board has them in another order", () => {
    const order = [...BOARD.segments.map((s) => s.segment)].reverse();
    const shuffled = createBoardGeometry({ ...NO_MODIFIERS, order });
    const seen = middles(shutWedges(shuffled, [13])).map((at) => hitTest(at, shuffled).segment);
    expect(new Set(seen)).toEqual(new Set([13]));
    expect(shutWedges(shuffled, [13])).not.toEqual(shutWedges(BOARD, [13]));
  });

  it("stripes a double that doesn't finish, and nothing but its bed", () => {
    const over = middles(shutStripes(BOARD, [20])).map((at) => hitTest(at, BOARD));
    expect(over.length).toBeGreaterThan(5);
    for (const { ring, segment } of over) expect([ring, segment]).toEqual(["double", 20]);
    const shade = createShutShade(new THREE.Group());
    shade.show(BOARD, [], [20]);
    expect(shade.object.visible).toBe(true);
    const { geometry } = shade.object;
    shade.show(BOARD, [], [16]);
    expect(shade.object.geometry).not.toBe(geometry);
    shade.dispose();
  });

  it("is drawn only while something is shut, faces the player, and makes nothing anew meanwhile", () => {
    const face = new THREE.Group();
    const shade = createShutShade(face);
    const mesh = shade.object;
    expect(mesh.visible).toBe(false);
    shade.show(BOARD, [5]);
    expect(mesh.visible).toBe(true);
    const { geometry } = mesh;
    shade.show(BOARD, [5]);
    expect(mesh.geometry).toBe(geometry);
    const at = geometry.getAttribute("position");
    const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(at, i);
    const normal = corner(1)
      .sub(corner(0))
      .cross(corner(2).sub(corner(0)));
    expect(normal.z).toBeGreaterThan(0);
    shade.show(BOARD, [5, 12]);
    expect(mesh.geometry).not.toBe(geometry);
    shade.show(BOARD, []);
    expect(mesh.visible).toBe(false);
    let drawn = false;
    shade.warmUp(() => {
      drawn = mesh.visible;
    });
    expect([drawn, mesh.visible]).toEqual([true, false]);
    shade.dispose();
    expect(face.children).toEqual([]);
  });
});
