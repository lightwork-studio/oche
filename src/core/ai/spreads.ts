import { createBoardCache } from "../board/board-cache";
import type { BoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { HitScorer } from "../match/rules";
import { expectedOver } from "./scatter";
import type { Target } from "./targets";

/** What the darts aimed at a bed hit, by how often. */
export type Spread = readonly { readonly hit: Hit; readonly share: number }[];

/** Per board and σ, then by bed: working one out takes thousands of points, scoring it a few dozen. */
const spreads = createBoardCache<Map<string, Spread>>();

/** What darts aimed at `target` with scatter `sigma` hit on `geometry`. Cached per board, σ and bed. */
export function spreadOf(target: Target, sigma: number, geometry: BoardGeometry): Spread {
  const known = spreads.get(geometry, () => new Map());
  const key = `${sigma}:${target.index}`;
  let spread = known.get(key);
  if (spread === undefined) {
    const hits = new Map<string, { hit: Hit; share: number }>();
    let points = 0;
    expectedOver(target.aim, sigma, geometry, (hit) => {
      const bed = `${hit.ring}:${hit.segment}`;
      const entry = hits.get(bed) ?? { hit, share: 0 };
      entry.share++;
      points++;
      hits.set(bed, entry);
      return 0;
    });
    spread = [...hits.values()].map(({ hit, share }) => ({ hit, share: share / points }));
    known.set(key, spread);
  }
  return spread;
}

/** What a dart scores on average with a `spread`, its beds scored by `scorer`. */
export function expectedWith(spread: Spread, scorer: HitScorer): number {
  return spread.reduce((sum, { hit, share }) => sum + scorer(hit).hit.score * share, 0);
}
