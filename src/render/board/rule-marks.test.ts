import * as THREE from "three";
import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS } from "../../core/board/geometry";
import { hitTest } from "../../core/board/hit-test";
import { type BoardMarks, NO_MARKS } from "../../core/content/boss-rules";
import { createRuleMarks, markTriangles } from "./rule-marks";

const BOARD = createBoardGeometry();
const marks = (some: Partial<BoardMarks>): BoardMarks => ({ ...NO_MARKS, ...some });

/** The beds the marks lie over, by the middles of their triangles, those off the board left out. */
function bedsUnder(geometry: typeof BOARD, some: Partial<BoardMarks>): Set<string> {
  const { at } = markTriangles(geometry, marks(some));
  const beds = new Set<string>();
  for (let i = 0; i < at.length; i += 9) {
    const mean = (axis: number) =>
      ((at[i + axis] ?? 0) + (at[i + 3 + axis] ?? 0) + (at[i + 6 + axis] ?? 0)) / 3;
    const { ring, segment } = hitTest({ x: mean(0), y: mean(1) }, geometry);
    if (ring !== "miss") beds.add(`${ring} ${segment}`);
  }
  return beds;
}

describe("the marks of a house rule on the board", () => {
  it("lie over the asked number and the buried ones, and no others", () => {
    const segmentsOf = (beds: Set<string>) => new Set([...beds].map((b) => b.split(" ")[1]));
    expect(segmentsOf(bedsUnder(BOARD, { asked: 7 }))).toEqual(new Set(["7"]));
    expect(segmentsOf(bedsUnder(BOARD, { buried: [20, 3] }))).toEqual(new Set(["20", "3"]));
    expect(markTriangles(BOARD, NO_MARKS).at).toHaveLength(0);
  });

  it("ring the asked number outside the doubles too, where no dart hides it", () => {
    const { at } = markTriangles(BOARD, marks({ asked: 7 }));
    const farthest = Math.max(
      ...Array.from({ length: at.length / 3 }, (_, i) =>
        Math.hypot(at[3 * i] ?? 0, at[3 * i + 1] ?? 0),
      ),
    );
    expect(farthest).toBeGreaterThan(BOARD.radius);
    expect(bedsUnder(BOARD, { asked: 7 }).size).toBeGreaterThan(0);
  });

  it("darken the treble bed alone of a number whose treble isn't worth it yet", () => {
    expect(bedsUnder(BOARD, { noTreble: [20, 19] })).toEqual(new Set(["treble 20", "treble 19"]));
  });

  it("follow the numbers and the rings when the board has them elsewhere", () => {
    const order = [...BOARD.segments.map((s) => s.segment)].reverse();
    const other = createBoardGeometry({
      ...NO_MODIFIERS,
      order,
      ringScale: { bull: 1, outerBull: 1, treble: 2, double: 1 },
    });
    expect(bedsUnder(other, { noTreble: [13] })).toEqual(new Set(["treble 13"]));
  });

  it("are drawn only while there is something to mark, face the player, and make nothing anew meanwhile", () => {
    const face = new THREE.Group();
    const shown = createRuleMarks(face);
    const mesh = shown.object;
    expect(mesh.visible).toBe(false);
    shown.show(BOARD, marks({ asked: 5 }));
    expect(mesh.visible).toBe(true);
    const { geometry } = mesh;
    shown.show(BOARD, marks({ asked: 5 }));
    expect(mesh.geometry).toBe(geometry);
    const at = geometry.getAttribute("position");
    const corner = (i: number) => new THREE.Vector3().fromBufferAttribute(at, i);
    const normal = corner(1)
      .sub(corner(0))
      .cross(corner(2).sub(corner(0)));
    expect(normal.z).toBeGreaterThan(0);
    // The same number for another reason looks different.
    shown.show(BOARD, marks({ buried: [5] }));
    expect(mesh.geometry).not.toBe(geometry);
    shown.show(BOARD, NO_MARKS);
    expect(mesh.visible).toBe(false);
    let drawn = false;
    shown.warmUp(() => {
      drawn = mesh.visible;
    });
    expect([drawn, mesh.visible]).toEqual([true, false]);
    shown.dispose();
    expect(face.children).toEqual([]);
  });
});
