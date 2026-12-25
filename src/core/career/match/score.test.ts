import { describe, expect, it } from "vitest";
import type { MatchLength } from "../tour/types";
import { assertLength, bestOf, lengthText, readLength, sized } from "./format";
import {
  allLegsWon,
  isDecidingLeg,
  isDecidingSet,
  legStarter,
  legsWon,
  playsForMatch,
  playsForSet,
  type Side,
  scoreOf,
  startScore,
  winLeg,
} from "./score";

/** The score after these legs: "0" for one of the player's, "1" for one of the opponent's. */
const scoreOfLegs = (length: MatchLength, legs: string, first: Side = 0) =>
  scoreOf(
    length,
    first,
    [...legs].map((l) => Number(l) as Side),
  );

describe("a match of legs", () => {
  const bestOf7: MatchLength = { legs: bestOf(7) };

  it("is won by the first to more than half of them", () => {
    expect(scoreOfLegs(bestOf7, "010100").winner).toBe(0);
    expect(scoreOfLegs(bestOf7, "01010").winner).toBeNull();
    expect(scoreOfLegs(bestOf7, "0101011").winner).toBe(1);
    expect(() => scoreOfLegs(bestOf7, "00001")).toThrow("over");
  });

  it("goes back and forth between who throws first", () => {
    expect(["", "0", "01", "011"].map((l) => legStarter(scoreOfLegs(bestOf7, l, 1)))).toEqual([
      1, 0, 1, 0,
    ]);
  });

  it("knows its deciding leg and whose match leg it is", () => {
    const level = scoreOfLegs(bestOf7, "010101");
    expect(isDecidingLeg(bestOf7, level)).toBe(true);
    const ahead = scoreOfLegs(bestOf7, "0010");
    expect(isDecidingLeg(bestOf7, ahead)).toBe(false);
    expect([0, 1].map((s) => playsForMatch(bestOf7, ahead, s as Side))).toEqual([true, false]);
  });
});

describe("two clear legs", () => {
  const length: MatchLength = { legs: 4, clear: 2 };

  it("go on until somebody leads by two", () => {
    expect(scoreOfLegs(length, "0101010").winner).toBeNull();
    expect(scoreOfLegs(length, "01010100").winner).toBe(0);
    expect(scoreOfLegs(length, "0000").winner).toBe(0);
    expect(scoreOfLegs(length, "01000").winner).toBe(0);
  });

  it("end with one leg after the extra ones", () => {
    const level = scoreOfLegs(length, "0101010101");
    expect(legsWon(level)).toEqual([5, 5]);
    expect(isDecidingLeg(length, level)).toBe(true);
    expect(winLeg(length, level, 1).winner).toBe(1);
    // One leg at 3–3 decides nothing yet.
    expect(isDecidingLeg(length, scoreOfLegs(length, "010101"))).toBe(false);
  });
});

describe("a match of sets", () => {
  const length: MatchLength = { legs: 3, sets: 2 };

  it("counts legs afresh in each set", () => {
    const score = scoreOfLegs(length, "0010" + "1");
    expect(score.setsWon).toEqual([1, 0]);
    expect(score.sets).toEqual([
      [3, 1],
      [0, 1],
    ]);
    expect(allLegsWon(score)).toEqual([3, 2]);
  });

  it("changes who starts from set to set, however many legs the last one had", () => {
    expect(legStarter(scoreOfLegs(length, "000"))).toBe(1);
    expect(legStarter(scoreOfLegs(length, "0010"))).toBe(1);
    expect(legStarter(scoreOfLegs(length, "0010" + "1"))).toBe(0);
    expect(legStarter(scoreOfLegs(length, "000111"))).toBe(0);
  });

  it("asks for two clear legs in the last possible set only", () => {
    const clear: MatchLength = { ...length, clear: 3 };
    expect(scoreOfLegs(clear, "00110").setsWon).toEqual([1, 0]);
    const last = scoreOfLegs(clear, "000111" + "0101");
    expect(isDecidingSet(clear, last)).toBe(true);
    expect(winLeg(clear, last, 0).winner).toBeNull();
    expect(winLeg(clear, winLeg(clear, last, 0), 0).winner).toBe(0);
    // 5–5: the sixth leg settles it.
    expect(scoreOfLegs(clear, "000111" + "0101010101" + "1").winner).toBe(1);
  });

  it("knows a leg for a set from one for the match", () => {
    const score = scoreOfLegs(length, "00");
    expect(playsForSet(length, score, 0)).toBe(true);
    expect(playsForMatch(length, score, 0)).toBe(false);
    expect(playsForMatch(length, scoreOfLegs(length, "00000"), 0)).toBe(true);
    expect(playsForSet({ legs: 1 }, startScore(0), 0)).toBe(false);
  });
});

describe("the sizes of a match", () => {
  const legsAt = (real: number, size: "normal" | "short") =>
    2 * sized({ legs: bestOf(real) }, size).legs - 1;
  const setsAt = (real: number, size: "normal" | "short") =>
    sized({ legs: 3, sets: real }, size).sets;

  it("shortens the tour's matches as the career promises", () => {
    expect([11, 9, 19, 21, 35].map((n) => legsAt(n, "normal"))).toEqual([7, 7, 11, 11, 19]);
    expect([11, 9, 19, 21, 35].map((n) => legsAt(n, "short"))).toEqual([5, 5, 7, 7, 11]);
    expect([3, 3, 4, 4, 5, 6, 7].map((n) => setsAt(n, "normal"))).toEqual([2, 2, 3, 3, 3, 4, 4]);
    expect([3, 3, 4, 4, 5, 6, 7].map((n) => setsAt(n, "short"))).toEqual([2, 2, 2, 2, 2, 3, 3]);
  });

  it("never makes a match longer, a later round shorter, or another kind of match", () => {
    for (const size of ["normal", "short"] as const) {
      for (let n = 1; n < 40; n++) {
        const [a, b] = [sized({ legs: n }, size), sized({ legs: n + 1 }, size)];
        expect(a.legs).toBeLessThanOrEqual(n);
        expect(b.legs).toBeGreaterThanOrEqual(a.legs);
        expect(sized({ legs: 3, sets: n }, size).sets).toBeLessThanOrEqual(n);
      }
      const doubles = sized({ legs: 3, sets: 5, doubleIn: true }, size);
      expect(doubles).toMatchObject({ legs: 3, doubleIn: true });
    }
    const real: MatchLength = { legs: 10, clear: 3 };
    expect(sized(real, "real")).toBe(real);
    expect(sized(real, "short")).toEqual({ legs: 4, clear: 1 });
  });

  it("says them in words", () => {
    expect(lengthText({ legs: 4 })).toBe("Best of 7 legs");
    expect(lengthText({ legs: 3, sets: 2 })).toBe("First to 2 sets");
    expect(lengthText({ legs: 1 })).toBe("One leg");
  });

  it("refuses what can't be played", () => {
    expect(() => assertLength({ legs: 0 })).toThrow(RangeError);
    expect(() => assertLength({ legs: 3, sets: 1.5 })).toThrow(RangeError);
    expect(() => bestOf(4)).toThrow(RangeError);
    expect(() => readLength({ legs: 3, best: 5 }, "l")).toThrow("l.best");
    const full: MatchLength = { legs: 3, sets: 4, clear: 3, doubleIn: true };
    expect(readLength(JSON.parse(JSON.stringify(full)), "l")).toEqual(full);
  });
});
