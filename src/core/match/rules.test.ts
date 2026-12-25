import { describe, expect, it } from "vitest";
import type { Hit } from "../board/hit-test";
import { assertDartRules, isFinishingRing, scoreDart, scoredHit, staysOnOne } from "./rules";

const single = (n: number): Hit => ({ ring: "single", segment: n, score: n });
const double = (n: number): Hit => ({ ring: "double", segment: n, score: 2 * n });
const treble = (n: number): Hit => ({ ring: "treble", segment: n, score: 3 * n });
const BULL: Hit = { ring: "bull", segment: null, score: 50 };
const OUTER_BULL: Hit = { ring: "outer-bull", segment: null, score: 25 };
const MISS: Hit = { ring: "miss", segment: null, score: 0 };

describe("scoreDart", () => {
  it("takes the score off the remaining score", () => {
    expect(scoreDart(501, treble(20))).toEqual({ kind: "scored", remaining: 441 });
    expect(scoreDart(100, single(5))).toEqual({ kind: "scored", remaining: 95 });
    expect(scoreDart(100, OUTER_BULL)).toEqual({ kind: "scored", remaining: 75 });
  });

  it("scores 0 for a miss, which never busts", () => {
    for (const remaining of [2, 3, 40, 501]) {
      expect(scoreDart(remaining, MISS)).toEqual({ kind: "scored", remaining });
    }
  });

  it("busts below 0, by one point or more, whatever the ring", () => {
    expect(scoreDart(19, single(20))).toEqual({ kind: "bust", reason: "below-zero" });
    expect(scoreDart(10, treble(20))).toEqual({ kind: "bust", reason: "below-zero" });
    expect(scoreDart(2, double(2))).toEqual({ kind: "bust", reason: "below-zero" });
    expect(scoreDart(39, double(20))).toEqual({ kind: "bust", reason: "below-zero" });
    expect(scoreDart(49, BULL)).toEqual({ kind: "bust", reason: "below-zero" });
    expect(scoreDart(24, OUTER_BULL)).toEqual({ kind: "bust", reason: "below-zero" });
  });

  it("busts on exactly 1 left, from any ring", () => {
    expect(scoreDart(2, single(1))).toEqual({ kind: "bust", reason: "one-left" });
    expect(scoreDart(21, single(20))).toEqual({ kind: "bust", reason: "one-left" });
    expect(scoreDart(41, double(20))).toEqual({ kind: "bust", reason: "one-left" });
    expect(scoreDart(61, treble(20))).toEqual({ kind: "bust", reason: "one-left" });
    expect(scoreDart(26, OUTER_BULL)).toEqual({ kind: "bust", reason: "one-left" });
    expect(scoreDart(51, BULL)).toEqual({ kind: "bust", reason: "one-left" });
  });

  it("allows 2 and 3 left, just above the bust on 1", () => {
    expect(scoreDart(3, single(1))).toEqual({ kind: "scored", remaining: 2 });
    expect(scoreDart(4, single(1))).toEqual({ kind: "scored", remaining: 3 });
  });

  it("busts on reaching 0 with a single, a treble or the outer bull", () => {
    expect(scoreDart(20, single(20))).toEqual({ kind: "bust", reason: "no-double" });
    expect(scoreDart(1, single(1))).toEqual({ kind: "bust", reason: "no-double" });
    expect(scoreDart(60, treble(20))).toEqual({ kind: "bust", reason: "no-double" });
    expect(scoreDart(3, treble(1))).toEqual({ kind: "bust", reason: "no-double" });
    expect(scoreDart(25, OUTER_BULL)).toEqual({ kind: "bust", reason: "no-double" });
  });

  it("checks out on reaching 0 with a double or the bull", () => {
    expect(scoreDart(2, double(1))).toEqual({ kind: "checkout" });
    expect(scoreDart(40, double(20))).toEqual({ kind: "checkout" });
    expect(scoreDart(50, BULL)).toEqual({ kind: "checkout" });
  });

  it("decides a double by its ring, not its score", () => {
    // A double 20 whose segment value was set to 7 scores 14 and checks out from 14.
    const modifiedDouble: Hit = { ring: "double", segment: 20, score: 14 };
    expect(scoreDart(14, modifiedDouble)).toEqual({ kind: "checkout" });
    expect(scoreDart(40, modifiedDouble)).toEqual({ kind: "scored", remaining: 26 });
    // A single worth 40 is still not a double.
    expect(scoreDart(40, { ring: "single", segment: 20, score: 40 })).toEqual({
      kind: "bust",
      reason: "no-double",
    });
  });

  it("only lets the double ring and the bull finish", () => {
    expect(isFinishingRing("double")).toBe(true);
    expect(isFinishingRing("bull")).toBe(true);
    expect(isFinishingRing("outer-bull")).toBe(false);
    expect(isFinishingRing("single")).toBe(false);
    expect(isFinishingRing("treble")).toBe(false);
    expect(isFinishingRing("miss")).toBe(false);
  });

  it("lets any ring finish when the dart's rules say it can, and no ring when they say it can't", () => {
    expect(scoreDart(60, treble(20), true)).toEqual({ kind: "checkout" });
    expect(scoreDart(20, single(20), true)).toEqual({ kind: "checkout" });
    expect(scoreDart(40, double(20), false)).toEqual({ kind: "bust", reason: "no-double" });
    expect(scoreDart(50, BULL, false)).toEqual({ kind: "bust", reason: "no-double" });
    // The other busts don't depend on it.
    expect(scoreDart(59, treble(20), true)).toEqual({ kind: "bust", reason: "below-zero" });
    expect(scoreDart(61, treble(20), true)).toEqual({ kind: "bust", reason: "one-left" });
  });

  it("replays a dart that stayed on 1 by the rules it was saved with", () => {
    expect([staysOnOne(1, 0), staysOnOne(1, 1), staysOnOne(2, 0)]).toEqual([true, false, false]);
    expect(scoreDart(1, MISS, false, true)).toEqual({ kind: "scored", remaining: 1 });
    // A leg saved before such a dart was let off has it without the rule, as the bust it was then.
    expect(scoreDart(1, MISS)).toEqual({ kind: "bust", reason: "one-left" });
  });

  it("busts on leaving 1, unless the dart's rules say that 1 can be finished", () => {
    expect(scoreDart(21, single(20))).toEqual({ kind: "bust", reason: "one-left" });
    expect(scoreDart(21, single(20), true)).toEqual({ kind: "bust", reason: "one-left" });
    expect(scoreDart(21, single(20), true, true)).toEqual({ kind: "scored", remaining: 1 });
    expect(scoreDart(1, single(1), true, true)).toEqual({ kind: "checkout" });
    // From 1, everything else is a bust as ever.
    expect(scoreDart(1, single(2), true, true)).toEqual({ kind: "bust", reason: "below-zero" });
    expect(scoreDart(1, single(1), false, true)).toEqual({ kind: "bust", reason: "no-double" });
  });

  it("gives plain rules for a hit: a finishing ring finishes, nothing forgiven or added", () => {
    expect(scoredHit(double(20))).toEqual({
      hit: double(20),
      canFinish: true,
      forgiveBust: false,
      extraDarts: 0,
      canLeaveOne: false,
    });
    expect(scoredHit(treble(20)).canFinish).toBe(false);
    expect(scoredHit(BULL).canFinish).toBe(true);
    expect(scoredHit(OUTER_BULL).canFinish).toBe(false);
  });

  it("rejects malformed dart rules", () => {
    const plain = scoredHit(single(5));
    expect(() => assertDartRules(plain)).not.toThrow();
    expect(() => assertDartRules({ ...plain, extraDarts: -1 })).toThrow(RangeError);
    expect(() => assertDartRules({ ...plain, extraDarts: 0.5 })).toThrow(RangeError);
    expect(() => assertDartRules({ ...plain, canFinish: 1 as unknown as boolean })).toThrow(
      RangeError,
    );
    expect(() => assertDartRules({ ...plain, forgiveBust: "yes" as unknown as boolean })).toThrow(
      RangeError,
    );
    expect(() => assertDartRules({ ...plain, canLeaveOne: 1 as unknown as boolean })).toThrow(
      /canLeaveOne/,
    );
  });

  it("rejects malformed hits and scores", () => {
    expect(() => scoreDart(100, { ...single(5), score: Number.NaN })).toThrow(RangeError);
    expect(() => scoreDart(100, { ...single(5), score: Number.POSITIVE_INFINITY })).toThrow(
      RangeError,
    );
    expect(() => scoreDart(100, { ...single(5), ring: "triple" } as unknown as Hit)).toThrow(
      RangeError,
    );
    expect(() => scoreDart(Number.NaN, single(5))).toThrow(RangeError);
  });
});
