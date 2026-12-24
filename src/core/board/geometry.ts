import type { Vec2 } from "../vec2";

/**
 * Dartboard geometry: ring radii, segment angles and segment values, built from regulation
 * measurements plus modifiers.
 *
 * Units and axes: millimetres, with the board centre at the origin and +y up. Angles are degrees
 * measured clockwise from straight up, so 90° is 3 o'clock and 180° is 6 o'clock.
 *
 * Effects never edit radii or angles directly. They change a `BoardModifiers` value (per-ring
 * width scale, rotation, segment order, per-segment value) with the helpers below, and
 * `createBoardGeometry` resolves the result. Width scales multiply and rotations add, and both are
 * only combined there, so the order in which effects apply them changes the result by
 * floating-point rounding at most. Order and value changes replace earlier ones, so for those
 * the last effect wins.
 *
 * Widening a ring (see `createBoardGeometry` for the exact rule):
 * - The treble and double keep their centre radius and grow or shrink equally both ways. So a
 *   wider double grows the playing area and a narrower one shrinks it: the double's outer edge
 *   is the edge of the board.
 * - The bull is a disc: its radius scales. The outer bull is a band that starts at the bull's edge
 *   and keeps its scaled width, so a bigger bull pushes the outer bull outwards and a smaller one
 *   pulls it in.
 * - The bulls have the room up to 84 mm (`BULLS.limit`), most of the inner single bed, and the
 *   treble stops there on its way in. In the outer single bed the treble and the double each stop
 *   at the bed's regulation middle. So rings never overlap, the treble and double never move because
 *   another ring grew, and the result doesn't depend on the order of the scales.
 * - Past 67 mm (`BULLS.easeFrom`) the bulls get less than half of what their scales ask for
 *   (`BULLS.ease`). The widest a run can ask for is 100 mm, on a board whose treble starts at 87.
 *   This way it ends at 82, so that Plumb Bob and Lodestone Tips never reach for the same dart, and
 *   each payment still widens the outer bull, though by less than its card says.
 *   `styles-upgrades.test.ts` checks that for every set of upgrades a case can hold.
 * - The single beds are whatever is left between the scoring rings. They have no scale of their
 *   own.
 * - Scale 0 removes a ring. Without the treble, the two single beds meet. Without the double, the
 *   board ends at 166 mm and its old area is a miss. Without the bull, the outer bull reaches the
 *   centre.
 *
 * Renderers should expect empty bands (`inner === outer`) and skip them.
 */

/** Regulation radii in millimetres from the centre. */
export const REGULATION = Object.freeze({
  /** Outer radius of the bull (inner bull, 50). */
  bullRadius: 6.35,
  /** Outer radius of the outer bull (25). */
  outerBullRadius: 15.9,
  trebleInner: 99,
  trebleOuter: 107,
  doubleInner: 162,
  /** Also the edge of the playing area. */
  doubleOuter: 170,
});

/** Segment numbers clockwise from the top, with 20 centred on the top. */
export const STANDARD_ORDER: readonly number[] = Object.freeze([
  20, 1, 18, 4, 13, 6, 10, 15, 2, 17, 3, 19, 7, 16, 8, 11, 14, 9, 12, 5,
]);

/** How far out the bull and the outer bull may reach, in millimetres (see the top of this file). */
export const BULLS = Object.freeze({
  /** Up to here their edges are where the scales put them. */
  easeFrom: 67,
  /** The share of every millimetre past `easeFrom` that they still get. */
  ease: 0.44,
  /** No bull reaches further out, and no treble further in. */
  limit: 84,
});

export const SEGMENT_COUNT = 20;
export const SEGMENT_SPAN_DEG = 360 / SEGMENT_COUNT;
export const BULL_SCORE = 50;
export const OUTER_BULL_SCORE = 25;

/**
 * Points closer than this to a wire (in millimetres for ring wires, in degrees for segment wires)
 * count as on the wire. It absorbs floating-point noise, so a point built on a wire with sin and
 * cos is treated the same as one that lands on it exactly.
 */
export const WIRE_TOLERANCE = 1e-9;

/** The rings whose width a modifier can scale. */
export type ScalableRing = "bull" | "outerBull" | "treble" | "double";

export const SCALABLE_RINGS: readonly ScalableRing[] = Object.freeze([
  "bull",
  "outerBull",
  "treble",
  "double",
]);

export interface BoardModifiers {
  /** Width scale per ring, 1 for regulation. 0 removes the ring. */
  readonly ringScale: Readonly<Record<ScalableRing, number>>;
  /**
   * Clockwise rotation of the segments in degrees, any finite number (not wrapped). Rings are
   * circles, so they don't change.
   */
  readonly rotationDeg: number;
  /** Segment numbers clockwise from the top at rotation 0. A permutation of 1 to 20. */
  readonly order: readonly number[];
  /** Base value of a segment by its number, where it differs from the number itself. */
  readonly segmentValues: Readonly<Partial<Record<number, number>>>;
}

/** Regulation board: every scale 1, no rotation, the standard order and values. */
export const NO_MODIFIERS: BoardModifiers = Object.freeze({
  ringScale: Object.freeze({ bull: 1, outerBull: 1, treble: 1, double: 1 }),
  rotationDeg: 0,
  order: STANDARD_ORDER,
  segmentValues: Object.freeze({}),
});

/** Multiplies a ring's width scale by `factor`. */
export function scaleRing(m: BoardModifiers, ring: ScalableRing, factor: number): BoardModifiers {
  assertScale(factor, `scale factor for ${ring}`);
  const scale = m.ringScale[ring] * factor;
  assertScale(scale, `scale of ${ring}`);
  return { ...m, ringScale: { ...m.ringScale, [ring]: scale } };
}

/**
 * Rotates the segments clockwise by `deg` degrees (negative turns them anticlockwise). The sum is
 * kept as it is and only wrapped into [0, 360) by `createBoardGeometry`.
 */
export function rotateBoard(m: BoardModifiers, deg: number): BoardModifiers {
  assertFinite(deg, "rotation");
  const rotationDeg = m.rotationDeg + deg;
  assertFinite(rotationDeg, "rotation");
  return { ...m, rotationDeg };
}

/** Replaces the segment order (numbers clockwise from the top at rotation 0). */
export function setSegmentOrder(m: BoardModifiers, order: readonly number[]): BoardModifiers {
  assertOrder(order);
  return { ...m, order: [...order] };
}

/** Sets the base value of the segment with number `segment`, wherever that segment sits. */
export function setSegmentValue(m: BoardModifiers, segment: number, value: number): BoardModifiers {
  assertSegmentNumber(segment);
  assertFinite(value, `value of segment ${segment}`);
  return { ...m, segmentValues: { ...m.segmentValues, [segment]: value } };
}

/** A ring as the radii of its inner and outer edge. `inner === outer` means the ring is empty. */
export interface Band {
  readonly inner: number;
  readonly outer: number;
}

/** Every ring from the centre outwards. Neighbouring bands share their edge. */
export interface BoardRings {
  /** The inner bull, a disc (`inner` is always 0). */
  readonly bull: Band;
  readonly outerBull: Band;
  readonly innerSingle: Band;
  readonly treble: Band;
  readonly outerSingle: Band;
  readonly double: Band;
}

export interface SegmentGeometry {
  /** The number printed on the segment, which identifies it. */
  readonly segment: number;
  /** Base value: a single scores this, a double twice and a treble three times. */
  readonly value: number;
  /** Clockwise edge where the segment starts, in [0, 360). */
  readonly startDeg: number;
  /** `startDeg + SEGMENT_SPAN_DEG`, so it can exceed 360 for the segment that spans the top. */
  readonly endDeg: number;
  /** Middle of the segment, in [0, 360). */
  readonly centreDeg: number;
}

export interface BoardGeometry {
  readonly rings: BoardRings;
  /** In the modifiers' order: index 0 is the segment centred on `rotationDeg`. */
  readonly segments: readonly SegmentGeometry[];
  /** Clockwise rotation in [0, 360). */
  readonly rotationDeg: number;
  /** Edge of the playing area: the double's outer edge. */
  readonly radius: number;
}

/**
 * Resolves modifiers into the radii and angles that hit-testing and rendering use.
 *
 * Ring edges, with s the ring's width scale and R the regulation radii:
 * - bull: [0, reach(R.bull · s)]
 * - outer bull: from the bull's edge to reach(R.bull · s of the bull + (R.outerBull − R.bull) · s)
 * - treble: centre 103, [max(103 − 4s, a), min(103 + 4s, b)]
 * - double: centre 166, [max(166 − 4s, b), 166 + 4s]
 *
 * where a = 84 is the bulls' limit, b = 134.5 is the middle line of the regulation outer single bed,
 * and reach(r) is r up to 67 and min(67 + (r − 67) · 0.44, a) from there.
 */
export function createBoardGeometry(m: BoardModifiers = NO_MODIFIERS): BoardGeometry {
  for (const ring of SCALABLE_RINGS) assertScale(m.ringScale[ring], `scale of ${ring}`);
  assertFinite(m.rotationDeg, "rotation");
  assertOrder(m.order);
  for (const [key, value] of Object.entries(m.segmentValues)) {
    if (String(Number(key)) !== key) throw new RangeError(`segment key must be a number: ${key}`);
    assertSegmentNumber(Number(key));
    if (value !== undefined) assertFinite(value, `value of segment ${key}`);
  }

  const rings = resolveRings(m.ringScale);
  const rotationDeg = normalizeDeg(m.rotationDeg);
  const segments = m.order.map((segment, i): SegmentGeometry => {
    const centreDeg = normalizeDeg(rotationDeg + i * SEGMENT_SPAN_DEG);
    const startDeg = normalizeDeg(centreDeg - SEGMENT_SPAN_DEG / 2);
    return {
      segment,
      value: m.segmentValues[segment] ?? segment,
      startDeg,
      endDeg: startDeg + SEGMENT_SPAN_DEG,
      centreDeg,
    };
  });

  return { rings, segments, rotationDeg, radius: rings.double.outer };
}

function resolveRings(scale: Readonly<Record<ScalableRing, number>>): BoardRings {
  const R = REGULATION;
  const outerBedMiddle = (R.trebleOuter + R.doubleInner) / 2;

  const bullRadius = R.bullRadius * scale.bull;
  const outerBullWidth = (R.outerBullRadius - R.bullRadius) * scale.outerBull;
  const bullEdge = bullsReach(bullRadius);
  const outerBullEdge = bullsReach(bullRadius + outerBullWidth);
  const treble = scaleAboutCentre(R.trebleInner, R.trebleOuter, scale.treble);
  const double = scaleAboutCentre(R.doubleInner, R.doubleOuter, scale.double);
  const trebleBand: Band = {
    inner: Math.max(treble.inner, BULLS.limit),
    outer: Math.min(treble.outer, outerBedMiddle),
  };
  const doubleBand: Band = { inner: Math.max(double.inner, outerBedMiddle), outer: double.outer };

  return {
    bull: { inner: 0, outer: bullEdge },
    outerBull: { inner: bullEdge, outer: outerBullEdge },
    innerSingle: { inner: outerBullEdge, outer: trebleBand.inner },
    treble: trebleBand,
    outerSingle: { inner: trebleBand.outer, outer: doubleBand.inner },
    double: doubleBand,
  };
}

/** Where an edge of the bulls ends up that the scales put at `radius`. */
function bullsReach(radius: number): number {
  const { easeFrom, ease, limit } = BULLS;
  return radius <= easeFrom ? radius : Math.min(easeFrom + (radius - easeFrom) * ease, limit);
}

function scaleAboutCentre(inner: number, outer: number, scale: number): Band {
  const centre = (inner + outer) / 2;
  const half = ((outer - inner) / 2) * scale;
  return { inner: centre - half, outer: centre + half };
}

/**
 * A board point turned clockwise by `deg` degrees about the centre, as the board face turns it.
 * A turn of 0 returns the point itself, so a board that doesn't turn costs nothing and keeps its
 * numbers bit for bit.
 *
 * A board that turns as a whole (the spinning board hazard) is the same board turned, not a new
 * board: a point `p` on the turned board lands where `turnPoint(p, -deg)` lands on the board at
 * rest, so play hit-tests the point turned back, and the renderer turns the drawn board instead of
 * rebuilding it.
 */
export function turnPoint(p: Vec2, deg: number): Vec2 {
  if (deg === 0) return p;
  const rad = (deg * Math.PI) / 180;
  const cos = Math.cos(rad);
  const sin = Math.sin(rad);
  return { x: p.x * cos + p.y * sin, y: p.y * cos - p.x * sin };
}

const keys = new WeakMap<BoardGeometry, string>();

/**
 * Everything a resolved board is, as a string: two boards with the same key score every point the
 * same and draw the same. Caches that hold work per board (the checkout solver, the AI's ranking
 * of beds, the drawn mesh) key by it rather than by the object, so a board resolved again from the
 * same modifiers finds the work already done. Worked out once per object.
 */
export function boardGeometryKey(g: BoardGeometry): string {
  let key = keys.get(g);
  if (key === undefined) {
    key = JSON.stringify([g.rings, g.segments, g.rotationDeg, g.radius]);
    keys.set(g, key);
  }
  return key;
}

/**
 * Wraps an angle into [0, 360). An angle already in range comes back unchanged, bit for bit.
 */
export function normalizeDeg(deg: number): number {
  const rest = deg % 360; // exact in floating point, with the sign of `deg`
  if (rest >= 0) return rest + 0; // + 0 turns -0 into 0
  const wrapped = rest + 360;
  // A tiny negative angle such as -1e-14 rounds up to 360 here, which is the same angle as 0.
  return wrapped === 360 ? 0 : wrapped;
}

function assertFinite(value: number, what: string): void {
  if (!Number.isFinite(value)) throw new RangeError(`${what} must be a finite number: ${value}`);
}

function assertScale(value: number, what: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new RangeError(`${what} must be a finite number of at least 0: ${value}`);
  }
}

function assertSegmentNumber(segment: number): void {
  if (!Number.isInteger(segment) || segment < 1 || segment > SEGMENT_COUNT) {
    throw new RangeError(`segment must be an integer from 1 to ${SEGMENT_COUNT}: ${segment}`);
  }
}

function assertOrder(order: readonly number[]): void {
  const seen = new Set<number>();
  for (const segment of order) {
    assertSegmentNumber(segment);
    seen.add(segment);
  }
  if (order.length !== SEGMENT_COUNT || seen.size !== SEGMENT_COUNT) {
    throw new RangeError(`segment order must list 1 to ${SEGMENT_COUNT} once each: ${order}`);
  }
}
