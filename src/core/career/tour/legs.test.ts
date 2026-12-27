import { describe, expect, it } from "vitest";
import { opponentThrow } from "../../ai/opponent";
import { createBoardGeometry } from "../../board/geometry";
import { currentPlayer, reduce, startMatch } from "../../match/match";
import { createRng } from "../../rng";
import { opponentProfile, typicalFinishing } from "../world/strength";
import {
  holdChance,
  isDecidingLeg,
  type MatchScore,
  newMatch,
  rollLegs,
  rollMatch,
  type Side,
  type Strength,
  winLeg,
} from "./legs";
import type { MatchLength } from "./types";

const someone = (average: number, change: Partial<Strength> = {}): Strength => ({
  average,
  nerve: 50,
  form: 0,
  style: "steady",
  ...change,
});

/** The score after legs won by "a" and "b", as in "aab". */
function scoreAfter(length: MatchLength, legs: string): MatchScore {
  return [...legs].reduce((s, x) => winLeg(s, length, x === "a" ? 0 : 1), newMatch(0));
}

/** How often the first of two wins, over many matches. */
function share(a: Strength, b: Strength, length: MatchLength, stage = false): number {
  let won = 0;
  const matches = 4000;
  for (let i = 0; i < matches; i++) {
    const { score } = rollMatch([a, b], length, stage, createRng(`share|${i}`));
    if (score[0] > score[1]) won++;
  }
  return won / matches;
}

describe("counting a match", () => {
  it("is won by the first to its legs", () => {
    const length = { legs: 3 };
    expect(scoreAfter(length, "abab").winner).toBeNull();
    expect(scoreAfter(length, "ababa").winner).toBe(0);
    expect(() => winLeg(scoreAfter(length, "aaa"), length, 0)).toThrow("over");
  });

  it("asks for two clear legs, but not for ever", () => {
    const length = { legs: 3, clear: 2 };
    expect(scoreAfter(length, "ababa").winner).toBeNull();
    expect(scoreAfter(length, "ababaa").winner).toBe(0);
    // Two extra legs each: the next one decides.
    const level = scoreAfter(length, "abababab");
    expect(level).toMatchObject({ legs: [4, 4], winner: null });
    expect(isDecidingLeg(level, length)).toBe(true);
    expect(isDecidingLeg(scoreAfter(length, "abab"), length)).toBe(false);
    expect(scoreAfter(length, "ababababb").winner).toBe(1);
  });

  it("plays sets, and wants two clear legs only in the last one", () => {
    const length = { legs: 3, sets: 2, clear: 1 };
    const one = scoreAfter(length, "ababa");
    expect(one).toMatchObject({ sets: [1, 0], legs: [0, 0], total: [3, 2], winner: null });
    const last = scoreAfter(length, "ababababab");
    expect(last.sets).toEqual([1, 1]);
    const sets = scoreAfter(length, "aaabbbababa");
    expect(sets).toMatchObject({ sets: [1, 1], legs: [3, 2], winner: null });
    expect(winLeg(sets, length, 0)).toMatchObject({ sets: [2, 1], winner: 0 });
  });

  it("lets the players take turns to throw first, by leg and by set", () => {
    const length = { legs: 2, sets: 3 };
    const starters: Side[] = [];
    let score = newMatch(1);
    for (const side of [0, 1, 0, 1, 1] as const) {
      starters.push(score.starter);
      score = winLeg(score, length, side);
    }
    // The first set takes three legs. The other player starts the second.
    expect(starters).toEqual([1, 0, 1, 0, 1]);
  });
});

describe("the measured legs", () => {
  it("favour the first throw and the better player", () => {
    for (const average of [35, 60, 80, 95, 101]) {
      expect(holdChance(average, average)).toBeGreaterThan(0.5);
      expect(holdChance(average, average)).toBeLessThan(0.7);
      expect(holdChance(average + 4, average)).toBeGreaterThan(holdChance(average, average));
      expect(holdChance(average, average + 4)).toBeLessThan(holdChance(average, average));
    }
  });

  it("agree with legs thrown now by the opponent AI", () => {
    const board = createBoardGeometry();
    const legs = 700;
    for (const [a, b] of [
      [96, 90],
      [62, 66],
    ] as const) {
      const people = [a, b].map((average) => ({ average, finishing: typicalFinishing(average) }));
      const profiles = people.map((p) => opponentProfile(p));
      let won = 0;
      const points = [0, 0];
      const darts = [0, 0];
      for (let i = 0; i < legs; i++) {
        const rng = createRng(`legs|${a}|${b}|${i}`);
        let { state } = startMatch({ players: 2, format: { kind: "firstTo", legs: 1 } });
        while (state.winner === null) {
          const player = currentPlayer(state) as Side;
          const { hit } = opponentThrow(state, board, profiles[player] as never, rng);
          darts[player] = (darts[player] ?? 0) + 1;
          state = reduce(state, { type: "throw", hit }).state;
        }
        if (state.winner === 0) won++;
        for (const side of [0, 1]) {
          points[side] = (points[side] ?? 0) + 501 - (state.legs[0]?.scores[side] ?? 0);
        }
      }
      // 700 legs are good for about 4 in 100.
      expect(Math.abs(won / legs - holdChance(a, b))).toBeLessThan(0.055);
      // And both threw about what their card says. Who loses more often throws fewer darts at a
      // double, which shows as a little more.
      for (const [side, average] of [a, b].entries()) {
        const thrown = (3 * (points[side] ?? 0)) / (darts[side] ?? 1);
        expect(Math.abs(thrown - average)).toBeLessThan(3.5);
      }
    }
  }, 60_000);

  it("give the better player more in a longer match", () => {
    const [a, b] = [someone(96), someone(92)];
    const short = share(a, b, { legs: 3 });
    const long = share(a, b, { legs: 18 });
    expect(short).toBeGreaterThan(0.55);
    expect(long).toBeGreaterThan(short + 0.08);
    expect(share(a, a, { legs: 6 })).toBeCloseTo(0.5, 1);
  });

  it("feel nerve on stage and in deciding legs, and form everywhere", () => {
    const length = { legs: 6 };
    const calm = someone(92, { nerve: 90 });
    const shaky = someone(92, { nerve: 10 });
    expect(share(calm, shaky, length, true)).toBeGreaterThan(share(calm, shaky, length) + 0.03);
    expect(share(calm, shaky, length)).toBeGreaterThan(0.505);
    expect(share(someone(92, { form: 5 }), someone(92, { form: -5 }), length)).toBeGreaterThan(0.6);
  });

  it("can be rolled up to a point and then on", () => {
    const length = { legs: 6 };
    const both = [someone(90), someone(90)] as const;
    const to = rollLegs(both, length, false, createRng("a"), newMatch(0), (s) => s.total[0] === 3);
    expect(to.score.total[0]).toBe(3);
    expect(to.score.winner).toBeNull();
    const on = rollLegs(both, length, false, createRng("b"), to.score);
    expect(on.score.winner).not.toBeNull();
  });
});
