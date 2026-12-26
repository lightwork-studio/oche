import { type BoardGeometry, type BoardRings, REGULATION } from "../../core/board/geometry";
import type { Vec2 } from "../../core/vec2";

/**
 * What the board looks like, worked out from core geometry without Three.js: the coloured
 * patches of the face, the wires and the number ring. The mesh builder only turns this into
 * triangles, so these rules are tested here in plain TypeScript.
 *
 * Everything is in board space: millimetres from the centre, +y up, angles in degrees clockwise
 * from straight up (see `src/core/board/geometry.ts`).
 */

/** The four face colours. Their actual tones live in the mesh builder. */
export type FaceColour = "singleDark" | "singleLight" | "ringRed" | "ringGreen";

export type BandName = keyof BoardRings;

/** One coloured piece of the face: a ring sector, or a whole ring for the bulls. */
export interface FacePatch {
  readonly band: BandName;
  readonly inner: number;
  readonly outer: number;
  /** Clockwise start angle. A whole ring runs from 0 to 360. */
  readonly startDeg: number;
  /** Clockwise end angle, `startDeg` plus the span. It can exceed 360. */
  readonly endDeg: number;
  readonly colour: FaceColour;
  /** The segment number the patch belongs to, or null for the bulls. */
  readonly segment: number | null;
}

/**
 * The coloured face, skipping empty bands. Colours belong to positions, as on a real board: the
 * segment at index 0 of the order (20 on a regulation board) has a dark single with red treble
 * and double, and the colours then alternate clockwise. The bull is red and the outer bull green.
 */
export function boardFaces(geometry: BoardGeometry): FacePatch[] {
  const { rings, segments } = geometry;
  const patches: FacePatch[] = [];
  const whole = (band: BandName, colour: FaceColour): void => {
    const { inner, outer } = rings[band];
    if (outer > inner) {
      patches.push({ band, inner, outer, startDeg: 0, endDeg: 360, colour, segment: null });
    }
  };
  whole("bull", "ringRed");
  whole("outerBull", "ringGreen");

  const segmented: readonly BandName[] = ["innerSingle", "treble", "outerSingle", "double"];
  for (const band of segmented) {
    const { inner, outer } = rings[band];
    if (!(outer > inner)) {
      continue;
    }
    const isSingle = band === "innerSingle" || band === "outerSingle";
    segments.forEach((s, i) => {
      const even = i % 2 === 0;
      const colour: FaceColour = isSingle
        ? even
          ? "singleDark"
          : "singleLight"
        : even
          ? "ringRed"
          : "ringGreen";
      patches.push({
        band,
        inner,
        outer,
        startDeg: s.startDeg,
        endDeg: s.endDeg,
        colour,
        segment: s.segment,
      });
    });
  }
  return patches;
}

/** A straight wire between two segments, along a radius. */
export interface Spoke {
  readonly deg: number;
  readonly inner: number;
  readonly outer: number;
}

/** A round wire along a ring's edge. */
export interface Circle {
  readonly radius: number;
  /** How thick the wire is, in millimetres. */
  readonly thickness: number;
}

export interface WireLayout {
  /** The circular wires by radius, ascending, one per edge of a scoring ring that isn't empty. */
  readonly circles: readonly Circle[];
  /** One per segment edge, from the outer bull's edge to the edge of the board. */
  readonly spokes: readonly Spoke[];
}

/** Wire thickness, in millimetres. */
export const WIRE_DIAMETER = 1.4;

/** The thinnest wire there is, for a ring that is hardly wider than a wire. */
const THIN_WIRE = 0.3;

/** A ring this wide or wider has full wires, and one this narrow or narrower the thinnest, in millimetres. */
const FULL_WIRE_FROM = 4;
const THIN_WIRE_TO = 1.6;

/**
 * How thick the wires along the edges of a ring `width` millimetres wide are. Half of each lies on the ring,
 * so full ones would cover a narrow ring altogether: they are thinner there, and its colour still shows.
 */
export function wireFor(width: number): number {
  const share = (width - THIN_WIRE_TO) / (FULL_WIRE_FROM - THIN_WIRE_TO);
  return THIN_WIRE + (WIRE_DIAMETER - THIN_WIRE) * Math.min(1, Math.max(0, share));
}

/**
 * The wires: a circle around each non-empty scoring ring (bull, outer bull, treble, double) and a
 * spoke on every segment edge. A ring scaled to nothing leaves no wire behind, so the beds it
 * separated meet without one, and a narrow one has thinner wires (`wireFor`).
 */
export function boardWires(geometry: BoardGeometry): WireLayout {
  const { rings } = geometry;
  const thickness = new Map<number, number>();
  for (const band of ["bull", "outerBull", "treble", "double"] as const) {
    const { inner, outer } = rings[band];
    if (outer > inner) {
      const wire = wireFor(outer - inner);
      for (const radius of inner > 0 ? [inner, outer] : [outer]) {
        thickness.set(radius, Math.min(wire, thickness.get(radius) ?? wire));
      }
    }
  }
  const spokes = geometry.segments.map(
    (s): Spoke => ({ deg: s.startDeg, inner: rings.innerSingle.inner, outer: geometry.radius }),
  );
  const circles = [...thickness]
    .map(([radius, wire]): Circle => ({ radius, thickness: wire }))
    .sort((a, b) => a.radius - b.radius);
  return { circles, spokes };
}

/** A number on the number ring. */
export interface NumberLabel {
  /** The segment's value as it scores, which may differ from its printed number. */
  readonly text: string;
  readonly segment: number;
  /** The middle of the segment, where the label sits. */
  readonly deg: number;
}

/** One label per segment, at its centre, showing the value it scores as a single. */
export function numberLabels(geometry: BoardGeometry): NumberLabel[] {
  return geometry.segments.map((s) => ({
    text: formatSegmentValue(s.value),
    segment: s.segment,
    deg: s.centreDeg,
  }));
}

/** Whole numbers as they are, anything else to at most two decimals. */
export function formatSegmentValue(value: number): string {
  if (Number.isInteger(value)) {
    return String(value);
  }
  return String(Number(value.toFixed(2)));
}

/** The black body around the face and the radius where its numbers sit. */
export interface BoardBody {
  /** Centre line of the number ring. */
  readonly numberRadius: number;
  /** Height of a number, in millimetres. */
  readonly numberHeight: number;
  /** Outer edge of the board. */
  readonly radius: number;
}

/**
 * Sizes the number ring and body. On a regulation board the numbers sit 24 mm outside the double
 * and the body ends at 226 mm (a 452 mm board). A wider double pushes both outwards, so the
 * numbers never cover the face. A narrower one leaves them where they are. `roomFor` is the widest
 * double the body is to hold, when boards of different sizes take turns on it.
 */
export function boardBody(geometry: BoardGeometry, roomFor = 0): BoardBody {
  const numberRadius = Math.max(geometry.radius, roomFor, REGULATION.doubleOuter) + 24;
  return { numberRadius, numberHeight: 24, radius: numberRadius + 32 };
}

/** A point at `radius` and clockwise angle `deg` in board space. */
export function polarToBoard(radius: number, deg: number): Vec2 {
  const rad = (deg * Math.PI) / 180;
  return { x: radius * Math.sin(rad), y: radius * Math.cos(rad) };
}
