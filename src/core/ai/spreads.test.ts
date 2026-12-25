import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { scoredHit } from "../match/rules";
import { expectedScore } from "./scatter";
import { expectedWith, spreadOf } from "./spreads";
import { boardTargets } from "./targets";

const BOARD = createBoardGeometry();
const TARGETS = boardTargets(BOARD);

describe("a spread", () => {
  it("scores on average what the scatter does", () => {
    for (const sigma of [4, 17, 45]) {
      for (const target of TARGETS) {
        const spread = spreadOf(target, sigma, BOARD);
        expect(spread.shares.reduce((sum, share) => sum + share, 0)).toBeCloseTo(1, 9);
        expect(expectedWith(spread, scoredHit)).toBeCloseTo(
          expectedScore(target.aim, sigma, BOARD),
          9,
        );
      }
    }
  });

  it("shares a board's hits with its other spreads, so they stay small in memory", () => {
    const hits = new Set<Hit>();
    let entries = 0;
    for (const sigma of [17, 45]) {
      for (const target of TARGETS) {
        const spread = spreadOf(target, sigma, BOARD);
        entries += spread.hits.length;
        for (const hit of spread.hits) hits.add(hit);
      }
    }
    // Twenty singles, doubles and trebles, the bull, the outer bull and the miss.
    expect(hits.size).toBeLessThanOrEqual(63);
    expect(entries).toBeGreaterThan(1000);
  });
});
