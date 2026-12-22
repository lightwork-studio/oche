import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { createBoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { replay } from "./match";
import { legStats } from "./stats";

const solver = checkoutSolver(createBoardGeometry());

/** Darts in the usual notation (`T20`, `S1`, `D16`, `Bull`), separated by spaces. */
function darts(codes: string): Hit[] {
  return codes
    .split(/\s+/)
    .filter((c) => c !== "" && c !== "|")
    .map((code) => {
      const target = solver.targets.find((t) => t.label === code);
      if (target === undefined) throw new Error(`no bed ${code}`);
      return target.hit;
    });
}

describe("leg stats", () => {
  it("count darts and points per player, with the average per three darts", () => {
    const { state } = replay({}, darts("T20 T20 T20 | S1 S5 S20 | T20 S20"));
    expect(legStats(state)).toEqual([
      // The visit being thrown counts too.
      { darts: 5, scored: 260, average: 156, checkout: null },
      { darts: 3, scored: 26, average: 26, checkout: null },
    ]);
  });

  it("give the winner's checkout, and count a bust as darts but no points", () => {
    const { state } = replay(
      { startScore: 101 },
      darts("T20 S1 S20 | S20 S20 S20 | T20 | S1 S1 S1 | D10"),
    );
    expect(state.winner).toBe(0);
    expect(legStats(state)).toEqual([
      // 101 - 81 = 20, then T20 busts and ends the visit, then D10 checks out from 20.
      { darts: 5, scored: 101, average: (101 / 5) * 3, checkout: 20 },
      { darts: 6, scored: 63, average: 31.5, checkout: null },
    ]);
  });

  it("are all zero before the first dart", () => {
    const { state } = replay({}, []);
    expect(legStats(state)).toEqual([
      { darts: 0, scored: 0, average: 0, checkout: null },
      { darts: 0, scored: 0, average: 0, checkout: null },
    ]);
  });
});
