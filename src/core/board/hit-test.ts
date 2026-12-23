import type { Vec2 } from "../vec2";
import {
  type Band,
  type BoardGeometry,
  BULL_SCORE,
  normalizeDeg,
  OUTER_BULL_SCORE,
  WIRE_TOLERANCE,
} from "./geometry";

export type Ring = "miss" | "single" | "double" | "treble" | "outer-bull" | "bull";

export interface Hit {
  readonly ring: Ring;
  /** The number of the segment hit, or null for the bull, the outer bull and a miss. */
  readonly segment: number | null;
  readonly score: number;
}

const MULTIPLIER = { single: 1, double: 2, treble: 3 } as const;

/** What `hit`'s field scores on a regulation board, whatever this board and the effects make of it. */
export function plainScore({ ring, segment }: Hit): number {
  if (ring === "bull") return BULL_SCORE;
  if (ring === "outer-bull") return OUTER_BULL_SCORE;
  return ring === "miss" || segment === null ? 0 : segment * MULTIPLIER[ring];
}

/**
 * Finds what a point on the board scores. The point is in board space (millimetres, centre at the
 * origin, +y up).
 *
 * Points on a wire follow two fixed rules. Anything within `WIRE_TOLERANCE` of a wire counts as on
 * it.
 * - A ring wire belongs to the inner ring. So the bull's edge scores the bull, and the outer edge
 *   of the double still scores the double.
 * - A segment wire belongs to the segment clockwise from it, the one whose starting edge it is.
 *   So the wire between 5 and 20 scores 20, and the wire between 20 and 1 scores 1.
 *
 * An empty ring (scale 0) can't be hit. Its radius belongs to the next ring that isn't empty, so
 * the bands always cover the board without gaps. At the exact centre (including -0 coordinates)
 * the angle is taken as 0°, so it scores the top segment when both bull rings are empty.
 */
export function hitTest(point: Vec2, geometry: BoardGeometry): Hit {
  if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) {
    throw new RangeError(`point must be finite: (${point.x}, ${point.y})`);
  }
  const r = Math.hypot(point.x, point.y);
  const ring = ringAt(r, geometry);
  switch (ring) {
    case "miss":
      return { ring, segment: null, score: 0 };
    case "bull":
      return { ring, segment: null, score: BULL_SCORE };
    case "outer-bull":
      return { ring, segment: null, score: OUTER_BULL_SCORE };
    default: {
      // atan2 of signed zeros gives ±180°, so the centre gets its own fixed angle.
      const angleDeg = r === 0 ? 0 : normalizeDeg((Math.atan2(point.x, point.y) * 180) / Math.PI);
      const { segment, value } = segmentAt(angleDeg, geometry);
      return { ring, segment, score: value * MULTIPLIER[ring] };
    }
  }
}

function ringAt(r: number, g: BoardGeometry): Ring {
  const { rings } = g;
  const bands: readonly (readonly [Ring, Band])[] = [
    ["bull", rings.bull],
    ["outer-bull", rings.outerBull],
    ["single", rings.innerSingle],
    ["treble", rings.treble],
    ["single", rings.outerSingle],
    ["double", rings.double],
  ];
  for (const [ring, band] of bands) {
    if (band.outer > band.inner && r <= band.outer + WIRE_TOLERANCE) return ring;
  }
  return "miss";
}

function segmentAt(angleDeg: number, g: BoardGeometry) {
  const first = g.segments[0];
  if (first === undefined) throw new RangeError("board geometry has no segments");
  const count = g.segments.length;
  const span = 360 / count;
  let steps = normalizeDeg(angleDeg - first.startDeg) / span;
  const nearestWire = Math.round(steps);
  if (Math.abs(steps - nearestWire) * span <= WIRE_TOLERANCE) steps = nearestWire;
  const found = g.segments[Math.floor(steps) % count];
  if (found === undefined) throw new RangeError(`no segment at ${angleDeg}°`);
  return found;
}
