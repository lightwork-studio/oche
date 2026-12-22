import { describe, expect, it } from "vitest";
import { type Distance, surfaceOf } from "./surface";

const ball: Distance = (x, y, z) => Math.hypot(x - 2, y + 1, z) - 20;
const BOUNDS = { min: [-24, -26, -25], max: [28, 24, 25] } as const;

describe("a mesh from a distance", () => {
  const { positions, normals, indices } = surfaceOf(ball, BOUNDS, 3);
  const point = (i: number): [number, number, number] => [
    positions[i * 3] ?? Number.NaN,
    positions[i * 3 + 1] ?? Number.NaN,
    positions[i * 3 + 2] ?? Number.NaN,
  ];

  it("lies on the shape's surface", () => {
    expect(positions.length).toBeGreaterThan(300);
    for (let i = 0; i < positions.length / 3; i++) {
      expect(Math.abs(ball(...point(i)))).toBeLessThan(0.6);
    }
  });

  it("is closed: every edge joins two triangles, once in each direction", () => {
    const edges = new Set<string>();
    for (let i = 0; i < indices.length; i += 3) {
      const [a, b, c] = [indices[i], indices[i + 1], indices[i + 2]];
      for (const edge of [`${a}>${b}`, `${b}>${c}`, `${c}>${a}`]) {
        expect(edges.has(edge)).toBe(false);
        edges.add(edge);
      }
    }
    for (const edge of edges) {
      const [a, b] = edge.split(">");
      expect(edges.has(`${b}>${a}`)).toBe(true);
    }
  });

  it("faces out, by its normals and by its triangles' winding", () => {
    for (let i = 0; i < positions.length / 3; i++) {
      const [x, y, z] = point(i);
      const out =
        ((x - 2) * (normals[i * 3] ?? 0) +
          (y + 1) * (normals[i * 3 + 1] ?? 0) +
          z * (normals[i * 3 + 2] ?? 0)) /
        20;
      expect(out).toBeGreaterThan(0.95);
    }
    // The volume the triangles enclose is positive only when they wind outwards.
    let volume = 0;
    for (let i = 0; i < indices.length; i += 3) {
      const [ax, ay, az] = point(indices[i] ?? 0);
      const [bx, by, bz] = point(indices[i + 1] ?? 0);
      const [cx, cy, cz] = point(indices[i + 2] ?? 0);
      volume +=
        (ax * (by * cz - bz * cy) + ay * (bz * cx - bx * cz) + az * (bx * cy - by * cx)) / 6;
    }
    const ideal = (4 / 3) * Math.PI * 20 ** 3;
    expect(volume / ideal).toBeGreaterThan(0.95);
    expect(volume / ideal).toBeLessThan(1.02);
  });
});
