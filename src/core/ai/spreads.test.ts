import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { scoredHit } from "../match/rules";
import { expectedScore } from "./scatter";
import { expectedWith, prepareSpreads, SPREAD_SIGMAS, spreadOf } from "./spreads";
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

  it("is worked out a few beds at a time, and only once", () => {
    const [sigma, most] = [21, 5];
    let calls = 0;
    while (!prepareSpreads(TARGETS, sigma, BOARD, most)) calls++;
    expect(calls).toBe(Math.ceil(TARGETS.length / most) - 1);
    const known = TARGETS.map((t) => spreadOf(t, sigma, BOARD));
    expect(prepareSpreads(TARGETS, sigma, BOARD, most)).toBe(true);
    expect(TARGETS.every((t, i) => spreadOf(t, sigma, BOARD) === known[i])).toBe(true);
  });

  it("is let go once a few other scatters were asked for since, not while it is in use", () => {
    const [target] = TARGETS;
    if (target === undefined) throw new Error("no beds");
    const [used, left] = [101, 102].map((sigma) => spreadOf(target, sigma, BOARD));
    for (let i = 0; i < SPREAD_SIGMAS; i++) {
      spreadOf(target, 110 + i, BOARD);
      expect(spreadOf(target, 101, BOARD)).toBe(used);
    }
    expect(spreadOf(target, 102, BOARD)).not.toBe(left);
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
