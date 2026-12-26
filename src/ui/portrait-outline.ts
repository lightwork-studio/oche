import { type Face, n } from "./portrait-ink";

/**
 * Where a head's outline runs, for what has to stay inside it: a day's stubble, and hair cut short at the
 * sides. An outline is SVG path data of the commands the heads are drawn with: `M`, `L`, `H`, `V`, `Q`, `T`,
 * `A` for half an ellipse, and `Z`.
 */
type Point = readonly [x: number, y: number];

/** The path as short straight lines. */
export function pointsOf(d: string): readonly Point[] {
  const points: Point[] = [];
  let at: Point = [0, 0];
  let control: Point | null = null;
  const go = (to: Point): void => {
    points.push(to);
    at = to;
  };
  const curve = (c: Point, to: Point): void => {
    const from = at;
    for (let i = 1; i <= STEPS; i++) {
      const t = i / STEPS;
      const [a, b, e] = [(1 - t) ** 2, 2 * t * (1 - t), t ** 2];
      go([a * from[0] + b * c[0] + e * to[0], a * from[1] + b * c[1] + e * to[1]]);
    }
    control = c;
  };
  for (const [, command = "", rest = ""] of d.matchAll(/([A-Z])([^A-Z]*)/g)) {
    const v = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
    const p = (i: number): Point => [v[i] ?? 0, v[i + 1] ?? 0];
    if (command === "Q") for (let i = 0; i < v.length; i += 4) curve(p(i), p(i + 2));
    else if (command === "T") {
      for (let i = 0; i < v.length; i += 2) {
        const c: Point = control ?? at;
        curve([2 * at[0] - c[0], 2 * at[1] - c[1]], p(i));
      }
    } else {
      control = null;
      if (command === "M" || command === "L") for (let i = 0; i < v.length; i += 2) go(p(i));
      else if (command === "H") go([v[0] ?? 0, at[1]]);
      else if (command === "V") go([at[0], v[0] ?? 0]);
      else if (command === "A") {
        // From one side of an ellipse to the other, over its lower or its upper half.
        const [rx, ry, to] = [v[0] ?? 0, v[1] ?? 0, p(5)];
        const middle: Point = [(at[0] + to[0]) / 2, at[1]];
        const side = Math.sign(to[0] - at[0]);
        for (let i = 1; i <= 2 * STEPS; i++) {
          const a = (i / (2 * STEPS)) * Math.PI;
          go([middle[0] - side * rx * Math.cos(a), middle[1] + side * ry * Math.sin(a)]);
        }
      }
    }
  }
  return points;
}
const STEPS = 12;

/** The heads' outlines as lines. There are only a few heads, and every face asks about its own many times. */
const LINES = new Map<string, readonly Point[]>();
function linesOf(outline: string): readonly Point[] {
  const known = LINES.get(outline);
  if (known !== undefined) return known;
  const points = pointsOf(outline);
  LINES.set(outline, points);
  return points;
}

/** How far from the middle a head's outline is at a height, or 0 over and under it. */
export function halfAt(outline: string, y: number): number {
  const points = linesOf(outline);
  let half = 0;
  points.forEach(([x1, y1], i) => {
    const [x0, y0] = points[(i || points.length) - 1] ?? [x1, y1];
    if (Math.min(y0, y1) > y || Math.max(y0, y1) < y) return;
    const x = y1 === y0 ? Math.max(x0, x1) : x0 + ((x1 - x0) * (y - y0)) / (y1 - y0);
    half = Math.max(half, x - 60);
  });
  return half;
}

/** Half the ink of a head's outline: what is painted on the skin ends where it begins. */
export const EDGE = 1.3;

/**
 * The right edge of a head from one height to another, `inset` from its outline, as `[from the middle,
 * height]`. At the chin it ends on the middle line.
 */
export function edgeOf(
  { outline }: Face,
  from: number,
  to: number,
  inset = EDGE,
): readonly Point[] {
  const count = 14;
  return Array.from({ length: count + 1 }, (_, i): Point => {
    // Closer together towards `to`, where a chin turns.
    const y = from + (to - from) * Math.sin(((i / count) * Math.PI) / 2);
    // As far from what is over and under it as from what is beside it.
    const half = Math.min(
      halfAt(outline, y) - inset,
      halfAt(outline, y + inset),
      halfAt(outline, y - inset),
    );
    return [Math.max(0, half), y];
  });
}

/** Points on one side (1 right, -1 left) of the portrait's middle as path data, without the first command. */
export const along = (points: readonly Point[], side: 1 | -1): string =>
  points.map(([x, y]) => `${n(60 + side * x)} ${n(y)}`).join("L");

/** The highest point of a head's outline, where every hairstyle has to be over it. */
export const topOf = ({ outline }: Face): number => Math.min(...linesOf(outline).map(([, y]) => y));

/**
 * From the middle to the side of the head at the temples, where short hair ends. Most heads are about as wide
 * there as at the ears, and one with heavy cheeks isn't.
 */
export const templeOf = (f: Face): number => Math.min(f.half, halfAt(f.outline, 52) + 1);

/** A path with each of its points somewhere else. It can have every command but the `A` of an ellipse. */
export function moved(d: string, to: (point: Point) => Point): string {
  let at: Point = [0, 0];
  return [...d.matchAll(/([A-Z])([^A-Z]*)/g)]
    .map(([, command = "", rest = ""]) => {
      if (command === "Z") return command;
      const v = (rest.match(/-?[\d.]+/g) ?? []).map(Number);
      const points: Point[] = [];
      if (command === "H") points.push(...v.map((x): Point => [x, at[1]]));
      else if (command === "V") points.push(...v.map((y): Point => [at[0], y]));
      else for (let i = 0; i < v.length; i += 2) points.push([v[i] ?? 0, v[i + 1] ?? 0]);
      at = points.at(-1) ?? at;
      const as = command === "H" || command === "V" ? "L" : command;
      return as + points.map((p) => to(p).map(n).join(" ")).join(" ");
    })
    .join("");
}

/**
 * `paths`, all drawn smaller by the same towards the point (60, `y`), if one of them would come closer to the
 * head's outline than `room`.
 */
export function within(
  paths: readonly string[],
  { outline }: Face,
  y: number,
  room: number,
): readonly string[] {
  const points = paths.flatMap(pointsOf);
  const fits = (size: number): boolean =>
    points.every(([px, py]) => {
      const [x, at] = [Math.abs(px - 60) * size, y + (py - y) * size];
      return x <= halfAt(outline, at) - room && halfAt(outline, at + room) > 0;
    });
  let size = 1;
  while (size > 0.5 && !fits(size)) size -= 0.05;
  if (size === 1) return paths;
  return paths.map((d) => moved(d, ([px, py]) => [60 + (px - 60) * size, y + (py - y) * size]));
}
