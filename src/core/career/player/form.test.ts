import { describe, expect, it } from "vitest";
import type { LegTally } from "../match/tally";
import { evenAttributes, STARTING_ATTRIBUTES } from "./attributes";
import { COUNTED_LEGS, expectedOf, nerveOf, type PlayedLeg, strengthOf } from "./form";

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
  return { tally, attributes: evenAttributes(level) };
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
    expect(gain).toBeCloseTo(expected);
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

  it("has a nerve the tour can use", () => {
    expect(nerveOf(evenAttributes(40))).toBe(50);
    expect(nerveOf(evenAttributes(99))).toBeLessThan(100);
    expect(nerveOf(evenAttributes(0))).toBeGreaterThan(0);
  });
});
