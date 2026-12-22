import type { Band, BoardGeometry } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import type { Vec2 } from "../vec2";

/** A bed a player can aim at. Singles count as one bed per segment. */
export type Bed = "treble" | "single" | "double" | "outer-bull" | "bull";

/** One bed of one board, with the point to aim at and what hitting it scores. */
export interface Target {
  readonly bed: Bed;
  /** The segment's number, or null for the bull and the outer bull. */
  readonly segment: number | null;
  /** The middle of the bed in board space, the point a player aims at. */
  readonly aim: Vec2;
  /** What the aim point scores: `hitTest(aim, geometry)`, so it follows the board's values. */
  readonly hit: Hit;
  /** Position in `boardTargets`, which is the order ties are broken in. */
  readonly index: number;
  /** Usual notation: `T20`, `S5`, `D16`, `25` for the outer bull and `Bull` for the bull. */
  readonly label: string;
}

const PREFIX = { treble: "T", single: "S", double: "D" } as const;

/**
 * Every bed of a board that can be hit: each segment's treble, single and double, then the outer
 * bull and the bull. Trebles, singles and doubles each follow the geometry's segment order. Rings
 * removed by a scale of 0 have no targets.
 *
 * A single is two beds on the board, inside and outside the treble. Its aim point is the middle
 * of the larger one by area (the outer bed on a regulation board), so one target stands for both.
 *
 * The list, its targets and their aim points and hits are frozen: solvers and the AI cache them.
 */
export function boardTargets(geometry: BoardGeometry): readonly Target[] {
  const { rings } = geometry;
  const singleBand =
    area(rings.outerSingle) >= area(rings.innerSingle) ? rings.outerSingle : rings.innerSingle;
  const beds: readonly (readonly [Exclude<Bed, "bull" | "outer-bull">, Band])[] = [
    ["treble", rings.treble],
    ["single", singleBand],
    ["double", rings.double],
  ];

  const targets: Target[] = [];
  const add = (bed: Bed, segment: number | null, aim: Vec2, label: string): void => {
    const hit = hitTest(aim, geometry);
    const ring = bed === "outer-bull" ? "outer-bull" : bed;
    if (hit.ring !== ring || hit.segment !== segment) {
      throw new Error(`aim point of ${label} scores ${hit.ring} ${hit.segment}`);
    }
    targets.push(
      Object.freeze({
        bed,
        segment,
        aim: Object.freeze(aim),
        hit: Object.freeze(hit),
        index: targets.length,
        label,
      }),
    );
  };

  for (const [bed, band] of beds) {
    if (!(band.outer > band.inner)) continue;
    const r = (band.inner + band.outer) / 2;
    for (const s of geometry.segments) {
      const rad = (s.centreDeg * Math.PI) / 180;
      add(bed, s.segment, { x: r * Math.sin(rad), y: r * Math.cos(rad) }, PREFIX[bed] + s.segment);
    }
  }
  if (rings.outerBull.outer > rings.outerBull.inner) {
    add("outer-bull", null, { x: 0, y: (rings.outerBull.inner + rings.outerBull.outer) / 2 }, "25");
  }
  if (rings.bull.outer > rings.bull.inner) add("bull", null, { x: 0, y: 0 }, "Bull");
  return Object.freeze(targets);
}

function area(band: Band): number {
  return band.outer * band.outer - band.inner * band.inner;
}
