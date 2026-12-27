import type { OpponentProfile } from "../../ai/opponent";
import { FINISHING, PLAYED, SCORING } from "../tour/leg-table";
import type { Person } from "./types";

/**
 * How averages and doubles go together. Points of a line: average, share of darts at a double
 * that hit. They follow the bands of the levels, from the pub to the best of the world.
 */
const TYPICAL: readonly (readonly [number, number])[] = [
  [25, 0.06],
  [32, 0.09],
  [50, 0.15],
  [70, 0.25],
  [82, 0.33],
  [90, 0.375],
  [97, 0.42],
  [102, 0.45],
  [115, 0.5],
];

/** The finishing rate that usually goes with an average. */
export function typicalFinishing(average: number): number {
  let [x0, y0] = TYPICAL[0] as readonly [number, number];
  if (average <= x0) return y0;
  for (const [x, y] of TYPICAL) {
    if (average <= x) return y0 + ((y - y0) * (average - x0)) / (x - x0 || 1);
    [x0, y0] = [x, y];
  }
  return y0;
}

/**
 * The opponent AI's numbers for somebody: thrown by the AI against an equal, they come out at the
 * person's `average` over a whole match, with their share of doubles.
 */
export function opponentProfile(
  person: Pick<Person, "average" | "finishing">,
  /** Points on top of their average, for form or a big stage. */
  extra = 0,
): OpponentProfile {
  const checkoutRate = clamp(person.finishing, FINISHING[0] as number, FINISHING.at(-1) as number);
  const f = FINISHING.findIndex((x) => x >= checkoutRate);
  const high = Math.max(1, f);
  const [x0, x1] = [FINISHING[high - 1] as number, FINISHING[high] as number];
  const mix = (checkoutRate - x0) / (x1 - x0);
  const curve = PLAYED.map(
    (row) => (row[high - 1] as number) * (1 - mix) + (row[high] as number) * mix,
  );
  const wanted = clamp(person.average + extra, curve[0] as number, curve.at(-1) as number);
  const s = Math.max(
    1,
    curve.findIndex((x) => x >= wanted),
  );
  const [y0, y1] = [curve[s - 1] as number, curve[s] as number];
  const [s0, s1] = [SCORING[s - 1] as number, SCORING[s] as number];
  const average = s0 + ((s1 - s0) * (wanted - y0)) / (y1 - y0);
  // Rounded, so that the AI's fitted scatter can be kept from match to match.
  return {
    average: Math.round(average * 10) / 10,
    checkoutRate: Math.round(checkoutRate * 100) / 100,
  };
}

export function clamp(x: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, x));
}
