/**
 * Ordinary least squares over columns that count things, for measuring what each of many things in a leg is
 * worth at once (`outliers.ts`).
 */

/** One observation: its value and the columns that are on. */
export interface Observation {
  readonly y: number;
  /** A column listed twice counts two of its thing. */
  readonly on: readonly number[];
}

export interface Estimate {
  /** What one of the column's thing adds to the value, with every other column equal. */
  readonly value: number;
  readonly standardError: number;
}

/** A column on in fewer observations than this isn't estimated. */
export const MIN_ON = 10;

/**
 * Fits `y` as the sum of a worth for each time a column is on, and gives each column's worth, or null
 * for one that can't be told: on too rarely (`MIN_ON`), or always on together with columns before it.
 * There is no constant, so give it columns of which exactly one is always on (the ladder leg).
 *
 * The standard errors are the heteroscedasticity-consistent ones (HC1): a leg won or lost scatters
 * more the closer its chances are to even, so the plain ones would be off.
 */
export function fitLine(
  observations: readonly Observation[],
  columns: number,
): (Estimate | null)[] {
  const counts = new Array<number>(columns).fill(0);
  for (const { on } of observations) for (const c of new Set(on)) counts[c] = (counts[c] ?? 0) + 1;

  // The normal equations, XᵀX and Xᵀy.
  const xx = square(columns);
  const xy = new Float64Array(columns);
  for (const { y, on } of observations) {
    for (const a of on) {
      xy[a] = (xy[a] ?? 0) + y;
      for (const b of on) add(xx, a, b, 1);
    }
  }
  const { inverse, used } = invert(xx, (c) => (counts[c] ?? 0) >= MIN_ON);
  const beta = new Float64Array(columns);
  for (let a = 0; a < columns; a++) {
    for (let b = 0; b < columns; b++) beta[a] = (beta[a] ?? 0) + at(inverse, a, b) * (xy[b] ?? 0);
  }

  // The sandwich: each observation's own squared miss, instead of one variance for all.
  const meat = square(columns);
  for (const { y, on } of observations) {
    let miss = y;
    for (const c of on) miss -= beta[c] ?? 0;
    for (const a of on) for (const b of on) add(meat, a, b, miss * miss);
  }
  const free = observations.length - used.filter(Boolean).length;
  const scale = free > 0 ? observations.length / free : Number.NaN;
  return Array.from({ length: columns }, (_, c) => {
    if (used[c] !== true || !Number.isFinite(scale)) return null;
    let variance = 0;
    for (let a = 0; a < columns; a++) {
      const left = at(inverse, c, a);
      if (left === 0) continue;
      for (let b = 0; b < columns; b++) variance += left * at(meat, a, b) * at(inverse, b, c);
    }
    return { value: beta[c] ?? 0, standardError: Math.sqrt(variance * scale) };
  });
}

interface Square {
  readonly size: number;
  readonly cells: Float64Array;
}

function square(size: number): Square {
  return { size, cells: new Float64Array(size * size) };
}

function at(m: Square, row: number, column: number): number {
  return m.cells[row * m.size + column] ?? 0;
}

function add(m: Square, row: number, column: number, value: number): void {
  const i = row * m.size + column;
  m.cells[i] = (m.cells[i] ?? 0) + value;
}

/**
 * The inverse of a symmetric matrix over the columns that `wanted` keeps and that aren't a sum of the
 * columns before them, by Gauss-Jordan sweeps. The rows and columns of the others are 0.
 */
function invert(
  m: Square,
  wanted: (column: number) => boolean,
): { inverse: Square; used: boolean[] } {
  const { size } = m;
  const a: Square = { size, cells: m.cells.slice() };
  const used = Array.from({ length: size }, () => false);
  const set = (row: number, column: number, value: number): void => {
    a.cells[row * size + column] = value;
  };
  for (let p = 0; p < size; p++) {
    const pivot = at(a, p, p);
    // What is left of a column once the ones before it are taken out: nothing, if they make it up.
    if (!wanted(p) || pivot <= 1e-7 * at(m, p, p)) continue;
    used[p] = true;
    for (let c = 0; c < size; c++) if (c !== p) set(p, c, at(a, p, c) / pivot);
    for (let r = 0; r < size; r++) {
      const factor = at(a, r, p);
      if (r === p || factor === 0) continue;
      for (let c = 0; c < size; c++) if (c !== p) add(a, r, c, -factor * at(a, p, c));
      set(r, p, -factor / pivot);
    }
    set(p, p, 1 / pivot);
  }
  const inverse = square(size);
  for (let r = 0; r < size; r++) {
    for (let c = 0; c < size; c++) if (used[r] && used[c]) add(inverse, r, c, at(a, r, c));
  }
  return { inverse, used };
}
