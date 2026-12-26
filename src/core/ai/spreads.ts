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

/** The spreads worked out so far for one σ, by the index of the bed aimed at. */
type Aimed = Map<number, Spread>;

interface BoardSpreads {
  /** Every bed hit so far, by ring and segment. */
  readonly beds: Map<string, Hit>;
  /** By σ, the one asked for last at the end. */
  readonly bySigma: Map<number, Aimed>;
}

/** How many boards' spreads are kept: those of a leg whose board changes back and forth. */
export const SPREAD_BOARDS = 6;

/**
 * How many scatters' spreads are kept per board, the ones asked for last. A leg needs two, its opponent's
 * two scatters, and every opponent brings their own.
 */
export const SPREAD_SIGMAS = 4;

/** Per board, then by σ and bed: working one out takes thousands of points, scoring it a few dozen. */
const spreads = createBoardCache<BoardSpreads>(SPREAD_BOARDS);

/** The spreads of `sigma` on `geometry`, which lets go of the σ that wasn't asked for the longest. */
function spreadsOf(
  sigma: number,
  geometry: BoardGeometry,
): { beds: Map<string, Hit>; aimed: Aimed } {
  const { beds, bySigma } = spreads.get(geometry, () => ({ beds: new Map(), bySigma: new Map() }));
  const aimed: Aimed = bySigma.get(sigma) ?? new Map();
  bySigma.delete(sigma);
  bySigma.set(sigma, aimed);
  for (const oldest of bySigma.keys()) {
    if (bySigma.size <= SPREAD_SIGMAS) break;
    bySigma.delete(oldest);
  }
  return { beds, aimed };
}

/** What darts aimed at `target` with scatter `sigma` hit on `geometry`. Cached per board, σ and bed. */
export function spreadOf(target: Target, sigma: number, geometry: BoardGeometry): Spread {
  const { beds, aimed } = spreadsOf(sigma, geometry);
  let spread = aimed.get(target.index);
  if (spread === undefined) {
    spread = workOut(target, sigma, geometry, beds);
    aimed.set(target.index, spread);
  }
  return spread;
}

/**
 * Works out the spreads of up to `most` of `targets` that aren't known yet, each most of a millisecond's
 * work, for a caller that spreads the work over time. Returns whether they are all known now.
 */
export function prepareSpreads(
  targets: readonly Target[],
  sigma: number,
  geometry: BoardGeometry,
  most: number,
): boolean {
  const { beds, aimed } = spreadsOf(sigma, geometry);
  if (aimed.size >= targets.length) return true;
  const missing = targets.filter((t) => !aimed.has(t.index));
  for (const target of missing.slice(0, most)) {
    aimed.set(target.index, workOut(target, sigma, geometry, beds));
  }
  return missing.length <= most;
}

function workOut(
  target: Target,
  sigma: number,
  geometry: BoardGeometry,
  beds: Map<string, Hit>,
): Spread {
  const counts = new Map<string, number>();
  let points = 0;
  expectedOver(target.aim, sigma, geometry, (hit) => {
    const bed = `${hit.ring}:${hit.segment}`;
    if (!beds.has(bed)) beds.set(bed, hit);
    counts.set(bed, (counts.get(bed) ?? 0) + 1);
    points++;
    return 0;
  });
  return {
    hits: [...counts.keys()].map((bed) => beds.get(bed) as Hit),
    shares: [...counts.values()].map((count) => count / points),
  };
}

/** What a dart scores on average with a `spread`, its beds worth what `worth` says. */
export function averageOf({ hits, shares }: Spread, worth: (hit: Hit) => number): number {
  return hits.reduce((sum, hit, i) => sum + worth(hit) * (shares[i] ?? 0), 0);
}

/** What a dart scores on average with a `spread`, its beds scored by `scorer`. */
export function expectedWith(spread: Spread, scorer: HitScorer): number {
  return averageOf(spread, (hit) => scorer(hit).hit.score);
}
