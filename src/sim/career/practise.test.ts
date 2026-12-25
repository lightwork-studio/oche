import { describe, expect, it } from "vitest";
import { evenAttributes, STARTING_ATTRIBUTES } from "../../core/career/player/attributes";
import { DIFFICULTIES, type Difficulty, FRESH } from "../../core/career/player/hand";
import { PRACTISED, practiseCareer, type Thrower } from "./practise";

/**
 * The balance of the hand, on fewer darts than `pnpm sim:career` throws, so the bounds leave room for
 * chance: about 3 points of average.
 */
const DARTS = 3000;

const average = (skill: Thrower, level: number | "start", difficulty: Difficulty, seed = "a") =>
  practiseCareer({
    skill,
    attributes: level === "start" ? STARTING_ATTRIBUTES : evenAttributes(level),
    darts: DARTS,
    seed,
    shape: { ...FRESH, difficulty },
  }).stats.average;

describe("the hand of a career, thrown by the test bots", () => {
  it("lets an average player average 35 to 45 at the start on every difficulty", () => {
    for (const difficulty of DIFFICULTIES) {
      const now = average(3, "start", difficulty);
      expect(now, difficulty).toBeGreaterThan(32);
      expect(now, difficulty).toBeLessThan(48);
    }
  }, 90_000);

  it("holds somebody practised at the mouse to about 105 at the very top", () => {
    const top = average(PRACTISED, 99, "professional");
    expect(top).toBeGreaterThan(97);
    expect(top).toBeLessThan(108);
  }, 90_000);

  it("pays for everybody, a first-timer too, and more skill always throws better", () => {
    let before: number[] = [];
    for (const level of [20, 50, 80]) {
      const now = [1, 3, 5].map((skill) => average(skill, level, "professional"));
      now.forEach((a, i) => {
        expect(a, `skill ${2 * i + 1} at ${level}`).toBeGreaterThan((before[i] ?? 0) + 2);
      });
      expect(now).toEqual([...now].sort((a, b) => a - b));
      before = now;
    }
  }, 90_000);

  it("can be thrown in a leg that starts on a double", () => {
    const at = { skill: 3, attributes: evenAttributes(50), darts: 1500, seed: "d" };
    const { legs, stats } = practiseCareer({ ...at, doubleIn: true });
    expect(legs.length).toBeGreaterThan(5);
    const starts = legs.reduce((n, l) => n + l.tallies[0].starts, 0);
    expect(starts).toBeGreaterThan(legs.length);
    expect(stats.average).toBeLessThan(practiseCareer(at).stats.average);
  }, 90_000);
});
