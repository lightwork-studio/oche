/**
 * Turns a shape given as a signed distance (negative inside, millimetres) into a triangle mesh,
 * with the "surface nets" method: one vertex in every grid cell the surface passes through, at the
 * middle of where it crosses the cell's edges, and a quad around every grid edge it crosses. The
 * vertices sit where the surface is, so a coarse grid still gives rounded shapes with few
 * triangles. The mesh is closed where the shape is, and it depends on nothing but its arguments.
 */

export type Distance = (x: number, y: number, z: number) => number;

export interface Bounds {
  readonly min: readonly [number, number, number];
  readonly max: readonly [number, number, number];
}

export interface Surface {
  /** Three numbers a vertex. */
  readonly positions: Float32Array;
  /** Unit vectors out of the shape, three numbers a vertex. */
  readonly normals: Float32Array;
  /** Three a triangle, counter-clockwise seen from outside. */
  readonly indices: Uint32Array;
}

/** Blocks of this many cells are skipped as a whole when the surface can't reach them. */
const BLOCK = 4;

/**
 * The surface of `distance` within `bounds`, on a grid of `cell` millimetres. `distance` must never
 * overstate how far the surface is, or parts of it are missed. The shape should lie inside
 * `bounds`: where it is cut off, the mesh stays open.
 */
export function surfaceOf(distance: Distance, bounds: Bounds, cell: number): Surface {
  const [x0, y0, z0] = bounds.min;
  const count = (axis: 0 | 1 | 2): number =>
    Math.max(2, Math.ceil((bounds.max[axis] - bounds.min[axis]) / cell) + 1);
  const nx = count(0);
  const ny = count(1);
  const nz = count(2);
  const at = (i: number, j: number, k: number): number => i + nx * (j + ny * k);

  // The distance at every grid point near the surface. Points in skipped blocks keep the block's
  // sign, which is all that the cells around them need.
  const field = new Float32Array(nx * ny * nz);
  // From the middle of a block to its corners, and one cell more to the points next to it.
  const reach = (((BLOCK - 1) / 2) * Math.sqrt(3) + 1) * cell;
  for (let k = 0; k < nz; k += BLOCK) {
    for (let j = 0; j < ny; j += BLOCK) {
      for (let i = 0; i < nx; i += BLOCK) {
        const mid = (BLOCK - 1) / 2;
        const middle = distance(
          x0 + (i + mid) * cell,
          y0 + (j + mid) * cell,
          z0 + (k + mid) * cell,
        );
        const far = Math.abs(middle) > reach;
        for (let c = k; c < Math.min(k + BLOCK, nz); c++) {
          for (let b = j; b < Math.min(j + BLOCK, ny); b++) {
            for (let a = i; a < Math.min(i + BLOCK, nx); a++) {
              field[at(a, b, c)] = far
                ? middle
                : distance(x0 + a * cell, y0 + b * cell, z0 + c * cell);
            }
          }
        }
      }
    }
  }
  const value = (i: number, j: number, k: number): number => field[at(i, j, k)] ?? 1;

  /** Whether the cell from (i, j, k) has corners on both sides of the surface. */
  const crossed = (i: number, j: number, k: number): boolean => {
    const inside = value(i, j, k) < 0;
    const start = at(i, j, k);
    for (const step of corners) if ((field[start + step] ?? 1) < 0 !== inside) return true;
    return false;
  };
  const corners = [1, nx, nx + 1, nx * ny, nx * ny + 1, nx * ny + nx, nx * ny + nx + 1];

  const positions: number[] = [];
  const vertexOf = new Int32Array(nx * ny * nz).fill(-1);
  for (let k = 0; k < nz - 1; k++) {
    for (let j = 0; j < ny - 1; j++) {
      for (let i = 0; i < nx - 1; i++) {
        if (!crossed(i, j, k)) continue;
        let crossings = 0;
        let sx = 0;
        let sy = 0;
        let sz = 0;
        for (const [ax, ay, az, bx, by, bz] of CELL_EDGES) {
          const a = value(i + ax, j + ay, k + az);
          const b = value(i + bx, j + by, k + bz);
          if (a < 0 === b < 0) continue;
          const t = a / (a - b);
          crossings++;
          sx += ax + (bx - ax) * t;
          sy += ay + (by - ay) * t;
          sz += az + (bz - az) * t;
        }
        const x = x0 + (i + sx / crossings) * cell;
        const y = y0 + (j + sy / crossings) * cell;
        const z = z0 + (k + sz / crossings) * cell;
        vertexOf[at(i, j, k)] = positions.length / 3;
        positions.push(x, y, z);
      }
    }
  }

  const indices: number[] = [];
  const quad = (a: number, b: number, c: number, d: number, flip: boolean): void => {
    if (a < 0 || b < 0 || c < 0 || d < 0) return;
    if (flip) indices.push(a, c, b, a, d, c);
    else indices.push(a, b, c, a, c, d);
  };
  const cellVertex = (i: number, j: number, k: number): number => vertexOf[at(i, j, k)] ?? -1;
  for (let k = 1; k < nz - 1; k++) {
    for (let j = 1; j < ny - 1; j++) {
      for (let i = 1; i < nx - 1; i++) {
        const inside = value(i, j, k) < 0;
        if (inside !== value(i + 1, j, k) < 0) {
          quad(
            cellVertex(i, j - 1, k - 1),
            cellVertex(i, j, k - 1),
            cellVertex(i, j, k),
            cellVertex(i, j - 1, k),
            !inside,
          );
        }
        if (inside !== value(i, j + 1, k) < 0) {
          quad(
            cellVertex(i - 1, j, k - 1),
            cellVertex(i - 1, j, k),
            cellVertex(i, j, k),
            cellVertex(i, j, k - 1),
            !inside,
          );
        }
        if (inside !== value(i, j, k + 1) < 0) {
          quad(
            cellVertex(i - 1, j - 1, k),
            cellVertex(i, j - 1, k),
            cellVertex(i, j, k),
            cellVertex(i - 1, j, k),
            !inside,
          );
        }
      }
    }
  }
  return {
    positions: new Float32Array(positions),
    normals: normalsOf(positions, indices),
    indices: new Uint32Array(indices),
  };
}

/** The normal at each vertex: the mean of its triangles', the larger ones counting for more. */
function normalsOf(positions: readonly number[], indices: readonly number[]): Float32Array {
  const normals = new Float32Array(positions.length);
  const p = (vertex: number, axis: number): number => positions[vertex * 3 + axis] ?? 0;
  for (let i = 0; i + 2 < indices.length; i += 3) {
    const a = indices[i] ?? 0;
    const b = indices[i + 1] ?? 0;
    const c = indices[i + 2] ?? 0;
    const ux = p(b, 0) - p(a, 0);
    const uy = p(b, 1) - p(a, 1);
    const uz = p(b, 2) - p(a, 2);
    const vx = p(c, 0) - p(a, 0);
    const vy = p(c, 1) - p(a, 1);
    const vz = p(c, 2) - p(a, 2);
    const n = [uy * vz - uz * vy, uz * vx - ux * vz, ux * vy - uy * vx];
    for (const vertex of [a, b, c]) {
      for (let axis = 0; axis < 3; axis++) {
        normals[vertex * 3 + axis] = (normals[vertex * 3 + axis] ?? 0) + (n[axis] ?? 0);
      }
    }
  }
  for (let i = 0; i < normals.length; i += 3) {
    const x = normals[i] ?? 0;
    const y = normals[i + 1] ?? 0;
    const z = normals[i + 2] ?? 0;
    const length = Math.hypot(x, y, z) || 1;
    normals[i] = x / length;
    normals[i + 1] = y / length;
    normals[i + 2] = z / length;
  }
  return normals;
}

/** The twelve edges of a cell, each from one corner to another. */
const CELL_EDGES: readonly (readonly [number, number, number, number, number, number])[] = [
  [0, 0, 0, 1, 0, 0],
  [0, 1, 0, 1, 1, 0],
  [0, 0, 1, 1, 0, 1],
  [0, 1, 1, 1, 1, 1],
  [0, 0, 0, 0, 1, 0],
  [1, 0, 0, 1, 1, 0],
  [0, 0, 1, 0, 1, 1],
  [1, 0, 1, 1, 1, 1],
  [0, 0, 0, 0, 0, 1],
  [1, 0, 0, 1, 0, 1],
  [0, 1, 0, 0, 1, 1],
  [1, 1, 0, 1, 1, 1],
];
