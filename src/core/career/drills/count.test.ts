import { describe, expect, it } from "vitest";
import {
  codeOf,
  countBreaths,
  countDarts,
  countGoes,
  DRILL_LENGTH,
  FIRST_FINISH,
  LADDER,
  pressureDoubles,
} from "./count";

const S = (n: number): number => codeOf({ ring: "single", segment: n });
const D = (n: number): number => codeOf({ ring: "double", segment: n });
const T = (n: number): number => codeOf({ ring: "treble", segment: n });
const MISS = codeOf({ ring: "miss", segment: null });
const upTo20 = Array.from({ length: 20 }, (_, i) => i + 1);

describe("the codes of darts", () => {
  it("are different for every bed", () => {
    const all = [
      MISS,
      ...upTo20.flatMap((n) => [S(n), D(n), T(n)]),
      codeOf({ ring: "outer-bull", segment: null }),
      codeOf({ ring: "bull", segment: null }),
    ];
    expect(new Set(all).size).toBe(63);
  });
});

describe("Round the Clock", () => {
  it("counts the darts it takes from 1 to 20, whatever ring they are in", () => {
    const darts = [S(1), S(2), S(20), MISS, T(3), D(4)];
    const now = countDarts("clock", "s", darts);
    expect(now).toMatchObject({ score: 6, done: 4, over: false });
    expect(now.asked).toEqual({ ring: "any", segment: 5 });
    const home = countDarts("clock", "s", [...darts, ...upTo20.slice(4).map(S), S(1), S(1)]);
    expect(home).toMatchObject({ score: 22, done: 20, over: true, asked: null });
  });

  it("ends after its darts, with one more for every number that is missing", () => {
    const none = Array.from({ length: DRILL_LENGTH.clockDarts }, () => MISS);
    expect(countDarts("clock", "s", none)).toMatchObject({ score: 65, over: true });
    expect(countDarts("clock", "s", [...none.slice(1), S(1)])).toMatchObject({ score: 64 });
  });
});

describe("the drills that count points", () => {
  it("count nothing but the 20 at the treble 20", () => {
    const now = countDarts("hundred-at-twenty", "s", [S(20), T(20), D(20), T(19), S(1), MISS]);
    expect(now).toMatchObject({ score: 120, done: 6, over: false });
  });

  it("ask for the even doubles three times each on the ladder, and take a point for a miss", () => {
    const now = countDarts("doubles-ladder", "s", [D(2), S(2), D(4), D(4)]);
    expect(now.score).toBe(LADDER.start + 10 - 1 - 1 + 10);
    expect(now.asked).toEqual({ ring: "double", segment: 4 });
    const all = upTo20.filter((n) => n % 2 === 0).flatMap((n) => [D(n), D(n), D(n)]);
    expect(countDarts("doubles-ladder", "s", all)).toMatchObject({ score: 330, over: true });
    const none = all.map(() => MISS);
    expect(countDarts("doubles-ladder", "s", none)).toMatchObject({ score: 0, over: true });
  });

  it("make every dart under pressure worth more than the one before", () => {
    const doubles = pressureDoubles("s");
    expect(new Set(doubles).size).toBe(DRILL_LENGTH.pressureDarts);
    expect(pressureDoubles("s")).toEqual(doubles);
    expect(pressureDoubles("t")).not.toEqual(doubles);
    const all = countDarts("pressure", "s", doubles.map(D));
    expect(all).toMatchObject({ score: 120, over: true });
    const last = doubles.map((n, i) => (i === 14 ? D(n) : S(n)));
    expect(countDarts("pressure", "s", last).score).toBe(15);
  });
});

describe("121 and Long Breath", () => {
  it("go one higher for every finish", () => {
    expect(countGoes([])).toMatchObject({ score: FIRST_FINISH, over: false });
    expect(countGoes([9, 0, 3, 0])).toMatchObject({ score: 123, done: 4, over: true });
  });

  it("give a point for every tenth of a second", () => {
    expect(countBreaths([1000, 550], 1)).toMatchObject({ score: 15, done: 1, over: false });
    expect(countBreaths(Array(DRILL_LENGTH.breaths).fill(0), 12)).toMatchObject({ over: true });
  });
});
