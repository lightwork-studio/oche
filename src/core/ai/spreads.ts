import { createBoardCache } from "../board/board-cache";
import type { BoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { HitScorer } from "../match/rules";
import { expectedOver } from "./scatter";
import type { Target } from "./targets";

/**
 * What the darts aimed at a bed hit, and by which share of them: `shares[i]` of them hit `hits[i]`. Two
 * plain lists, and the hits are the same objects in every spread of a board, because a board has 62 beds to
 * aim at and each spread a few dozen it can hit.
 */
export interface Spread {
  readonly hits: readonly Hit[];
  readonly shares: readonly number[];
}

interface BoardSpreads {
  /** Every bed hit so far, by ring and segment. */
  readonly beds: Map<string, Hit>;
  /** By σ and the bed aimed at. */
  readonly known: Map<string, Spread>;
}

/** How many boards' spreads are kept: those of a leg whose board changes back and forth. */
export const SPREAD_BOARDS = 6;

/** Per board, then by σ and bed: working one out takes thousands of points, scoring it a few dozen. */
const spreads = createBoardCache<BoardSpreads>(SPREAD_BOARDS);

/** What darts aimed at `target` with scatter `sigma` hit on `geometry`. Cached per board, σ and bed. */
export function spreadOf(target: Target, sigma: number, geometry: BoardGeometry): Spread {
  const { beds, known } = spreads.get(geometry, () => ({ beds: new Map(), known: new Map() }));
  const key = `${sigma}:${target.index}`;
  let spread = known.get(key);
  if (spread === undefined) {
    const counts = new Map<string, number>();
    let points = 0;
    expectedOver(target.aim, sigma, geometry, (hit) => {
      const bed = `${hit.ring}:${hit.segment}`;
      if (!beds.has(bed)) beds.set(bed, hit);
      counts.set(bed, (counts.get(bed) ?? 0) + 1);
      points++;
      return 0;
    });
    spread = {
      hits: [...counts.keys()].map((bed) => beds.get(bed) as Hit),
      shares: [...counts.values()].map((count) => count / points),
    };
    known.set(key, spread);
  }
  return spread;
}

/** What a dart scores on average with a `spread`, its beds scored by `scorer`. */
export function expectedWith({ hits, shares }: Spread, scorer: HitScorer): number {
  return hits.reduce((sum, hit, i) => sum + scorer(hit).hit.score * (shares[i] ?? 0), 0);
}
