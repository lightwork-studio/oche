import { describe, expect, it } from "vitest";
import type { LegTally } from "../match/tally";
import { evenAttributes, STARTING_ATTRIBUTES } from "./attributes";
import {
  COUNTED_LEGS,
  expectedOf,
  nerveOf,
  type PlayedLeg,
  spreadOf,
  strengthIn,
  strengthOf,
} from "./form";
import { FRESH } from "./hand";

/** A leg of 501 in `darts` darts with `doubles` at the finish. */
const leg = (darts: number, doubles: number, level = 50): PlayedLeg => {
  const tally: LegTally = {
    darts,
    points: 501,
    firstDarts: 9,
    firstPoints: 180,
    doubles,
    doublesHit: 1,
    starts: 0,
    s180: 0,
    s140: 0,
    s100: 0,
    checkout: 40,
  };
  return {
    tally,
    leftAt: null,
    attributes: evenAttributes(level),
    shape: FRESH,
    pressure: { scoring: 0, finishing: 0 },
  };
};
const legs = (n: number, of: PlayedLeg) => Array.from({ length: n }, () => of);

describe("the player when they don't throw", () => {
  it("is a little worse than what they last threw, whoever they are", () => {
    // 501 in 24 darts is an average of 62.6, and one in three doubles hit.
    const { average, finishing } = strengthOf(evenAttributes(50), legs(COUNTED_LEGS, leg(24, 3)));
    expect(average).toBeGreaterThan(0.95 * 62.6);
    expect(average).toBeLessThan(62.6);
    expect(finishing).toBeGreaterThan(0.95 / 3);
    expect(finishing).toBeLessThan(1 / 3);
  });

  it("goes by the last legs only", () => {
    const old = legs(20, leg(60, 9));
    const now = legs(COUNTED_LEGS, leg(24, 3));
    const at = evenAttributes(50);
    expect(strengthOf(at, [...old, ...now])).toEqual(strengthOf(at, now));
    expect(strengthOf(at, [...now, ...old]).average).toBeLessThan(strengthOf(at, now).average);
  });

  it("follows training until the next played leg, both ways", () => {
    const played = legs(COUNTED_LEGS, leg(24, 3));
    const at = (level: number) => strengthOf(evenAttributes(level), played);
    let before = at(20);
    for (let level = 21; level <= 99; level++) {
      const now = at(level);
      expect(now.average).toBeGreaterThan(before.average);
      expect(now.finishing).toBeGreaterThanOrEqual(before.finishing);
      before = now;
    }
    const gain = at(60).average / at(50).average;
    const expected =
      expectedOf(evenAttributes(60)).average / expectedOf(evenAttributes(50)).average;
    // A little of the first guess always stays, so not to the last digit.
    expect(gain).toBeCloseTo(expected, 1);
  });

  it("starts from what the hand should throw, and lets the darts take over", () => {
    const none = strengthOf(STARTING_ATTRIBUTES);
    const expected = expectedOf(STARTING_ATTRIBUTES);
    expect(none.average).toBeCloseTo(0.97 * expected.average);
    const some = strengthOf(
      STARTING_ATTRIBUTES,
      legs(5, { ...leg(24, 3), attributes: STARTING_ATTRIBUTES }),
    );
    expect(some.average).toBeGreaterThan(none.average);
    expect(some.average).toBeLessThan(0.97 * 62.6);
  });

  it("copes with legs without a dart at a double", () => {
    const lost = leg(24, 0);
    const played = legs(COUNTED_LEGS, { ...lost, tally: { ...lost.tally, doublesHit: 0 } });
    const { finishing } = strengthOf(evenAttributes(50), played);
    expect(finishing).toBeGreaterThan(0);
    expect(finishing).toBeLessThan(1);
  });

  it("is as good after a tired and nervous week as after a fresh one", () => {
    const at = evenAttributes(50);
    const shape = { ...FRESH, freshness: 0, form: -5 };
    const pressure = { scoring: 0.8, finishing: 1 };
    const cost = expectedOf(at, shape, pressure).average / expectedOf(at).average;
    expect(cost).toBeLessThan(0.9);
    const fresh = strengthOf(at, legs(COUNTED_LEGS, leg(24, 3)));
    // The same player throws those legs in more darts, and hits fewer doubles.
    const hard = strengthOf(
      at,
      legs(COUNTED_LEGS, { ...leg(Math.round(24 / cost), 4), shape, pressure }),
    );
    expect(Math.abs(hard.average - fresh.average)).toBeLessThan(2);
    // And a leg thrown when tired says more than the same leg thrown fresh.
    const same = strengthOf(at, legs(COUNTED_LEGS, { ...leg(24, 3), shape, pressure }));
    expect(same.average).toBeGreaterThan(fresh.average);
  });

  it("is lowered once by the shape for matches the tour only works out", () => {
    const at = evenAttributes(50);
    const fresh = strengthOf(at);
    expect(strengthIn(fresh, at, FRESH)).toEqual(fresh);
    const tired = strengthIn(fresh, at, { ...FRESH, freshness: 0 });
    expect(tired.average).toBeLessThan(fresh.average);
    expect(tired.finishing).toBeLessThan(fresh.finishing);
  });

  it("scatters wider when tired, out of form or nervous, and not at all when fresh and calm", () => {
    const at = evenAttributes(50);
    expect(spreadOf(at, FRESH, 0)).toBe(1);
    expect(spreadOf(at, { ...FRESH, difficulty: "amateur" }, 0)).toBe(1);
    expect(spreadOf(at, { ...FRESH, freshness: 0 }, 0)).toBeGreaterThan(1.05);
    expect(spreadOf(at, { ...FRESH, form: -5 }, 0)).toBeGreaterThan(1);
    expect(spreadOf(at, { ...FRESH, form: 5 }, 0)).toBeLessThan(1);
    const nervous = spreadOf({ ...at, nerve: 0 }, FRESH, 1);
    expect(nervous).toBeGreaterThan(1.05);
    expect(spreadOf({ ...at, nerve: 99 }, FRESH, 1)).toBeLessThan(1 + 0.3 * (nervous - 1));
  });

  it("gains nothing from legs left before the finish", () => {
    const at = evenAttributes(50);
    const whole = leg(30, 5);
    // 461 points in 24 darts, and then six darts for the last 40, of which they threw none.
    const cut: PlayedLeg = {
      ...whole,
      leftAt: 40,
      tally: { ...whole.tally, darts: 24, points: 461, doubles: 0, doublesHit: 0, checkout: null },
    };
    const finished = strengthOf(at, legs(COUNTED_LEGS, whole)).average;
    const left = strengthOf(at, legs(COUNTED_LEGS, cut)).average;
    expect(left).toBeLessThan(finished + 2);
    expect(left).toBeGreaterThan(finished - 8);
    // A single first dart hardly counts at all.
    const one: PlayedLeg = { ...cut, leftAt: 441, tally: { ...cut.tally, darts: 1, points: 60 } };
    const played = legs(COUNTED_LEGS, whole);
    const after = strengthOf(at, [...played, ...legs(5, one)]).average;
    expect(Math.abs(after - finished)).toBeLessThan(1);
  });

  it("has a nerve the tour can use", () => {
    expect(nerveOf(evenAttributes(40))).toBe(50);
    expect(nerveOf(evenAttributes(99))).toBeLessThan(100);
    expect(nerveOf(evenAttributes(0))).toBeGreaterThan(0);
  });
});
