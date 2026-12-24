import type { BoardGeometry } from "./geometry";
import { type Hit, hitTest } from "./hit-test";

/**
 * Closer than this to a ring wire (in millimetres) or a segment wire (in shares of a segment), a
 * point goes to `hitTest`, whose rules for wires decide. It is far more than the arithmetic here can
 * be off by, and far more than `WIRE_TOLERANCE`.
 */
const NEAR_WIRE = 1e-6;

const DEG_PER_RAD = 180 / Math.PI;

/**
 * `hitTest` for many points on one board: it gives an equal hit for every point, several times as
 * fast. Fitting an opponent tests millions of points before a leg can start.
 *
 * The hits are made once per bed and shared, so they are frozen.
 */
export function createHitTester(geometry: BoardGeometry): (x: number, y: number) => Hit {
  const { rings, segments } = geometry;
  /** The outer edge of each ring that can be hit, from the bull out, and its beds. */
  const edges: number[] = [];
  const beds: (readonly Hit[])[] = [];
  for (const { inner, outer } of [
    rings.bull,
    rings.outerBull,
    rings.innerSingle,
    rings.treble,
    rings.outerSingle,
    rings.double,
  ]) {
    if (!(outer > inner)) continue;
    const r = (inner + outer) / 2;
    const bedAt = (deg: number): Hit => {
      const rad = deg / DEG_PER_RAD;
      return Object.freeze(hitTest({ x: r * Math.sin(rad), y: r * Math.cos(rad) }, geometry));
    };
    edges.push(outer);
    // Every point of a ring this narrow is near one of its wires, so its beds are never asked for.
    beds.push(outer - inner > 2 * NEAR_WIRE ? segments.map((s) => bedAt(s.centreDeg)) : []);
  }
  const count = segments.length;
  const perDeg = count / 360;
  const firstDeg = segments[0]?.startDeg ?? 0;
  const miss: Hit = Object.freeze({ ring: "miss", segment: null, score: 0 });

  return (x, y) => {
    const r = Math.sqrt(x * x + y * y);
    // The exact centre has a rule of its own.
    if (r < NEAR_WIRE) return hitTest({ x, y }, geometry);
    let band = 0;
    for (; band < edges.length; band++) {
      const past = r - (edges[band] as number);
      if (past > NEAR_WIRE) continue;
      if (past > -NEAR_WIRE) return hitTest({ x, y }, geometry);
      break;
    }
    // Far off the board, or not a point at all, which `hitTest` refuses.
    if (band === edges.length) {
      return r < Number.POSITIVE_INFINITY ? miss : hitTest({ x, y }, geometry);
    }
    let steps = (Math.atan2(x, y) * DEG_PER_RAD - firstDeg) * perDeg;
    while (steps < 0) steps += count;
    const segment = Math.floor(steps);
    const into = steps - segment;
    // The bulls have no segment wires, but hardly any point is this close to where one would be.
    if (into < NEAR_WIRE || into > 1 - NEAR_WIRE) return hitTest({ x, y }, geometry);
    return beds[band]?.[segment % count] ?? hitTest({ x, y }, geometry);
  };
}
