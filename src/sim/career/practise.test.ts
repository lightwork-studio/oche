import { describe, expect, it } from "vitest";
import {
  ATTRIBUTES,
  evenAttributes,
  STARTING_ATTRIBUTES,
} from "../../core/career/player/attributes";
import { DIFFICULTIES, type Difficulty, FRESH } from "../../core/career/player/hand";
import { PRACTISED, practiseCareer, type Thrower } from "./practise";

/**
 * The balance of the hand, on fewer darts than `pnpm sim:career` throws, so the bounds leave room for
 * chance: about 3 points of average.
 */
const DARTS = 3000;
const BIG_STAGE = { crowd: 1, television: true, stake: 1 };

const average = (skill: Thrower, level: number | "start", difficulty: Difficulty, seed = "a") =>
  practiseCareer({
    skill,
    attributes: level === "start" ? STARTING_ATTRIBUTES : evenAttributes(level),
    darts: DARTS,
    seed,
    shape: { ...FRESH, difficulty },
  }).stats.average;

describe("the hand of a career, thrown by the test bots", () => {
  // Alone at the board somebody who can't finish yet throws on until they do, so this is far below what
  // the same hand averages in a match (about 45). It is the hand that loses two thirds of the first ten
  // matches on semi-pro. Over six seeds it is 33.1 on amateur, 30.9 on semi-pro, 31.4 on professional and
  // 31.0 on world class, and a single one is up to 2.5 away from that. That is too much chance to tell it
  // from a slightly better start, which throws 35 here and wins half of them. `hand.test.ts` holds the
  // start exactly.
  it("lets an average player start at about 32, and stay close to it on every difficulty", () => {
    for (const difficulty of DIFFICULTIES) {
      const now = average(3, "start", difficulty);
      expect(now, difficulty).toBeGreaterThan(difficulty === "world-class" ? 27 : 28);
      expect(now, difficulty).toBeLessThan(38);
    }
  }, 90_000);

  it("takes an average player to about 90 with 90 in everything", () => {
    expect(average(3, 60, "professional")).toBeGreaterThan(55);
    const now = average(3, 90, "professional");
    expect(now).toBeGreaterThan(84);
    expect(now).toBeLessThan(96);
  }, 90_000);

  it("holds the best to about 105 at the very top, however well they point", () => {
    for (const best of [5, PRACTISED] as const) {
      const top = average(best, 99, "professional");
      expect(top, String(best)).toBeGreaterThan(97);
      expect(top, String(best)).toBeLessThan(109);
    }
  }, 90_000);

  it("pays for everybody, a first-timer too, and more skill always throws better", () => {
    let before: number[] = [];
    for (const level of [20, 50, 80]) {
      const now = [1, 3, 5].map((skill) => average(skill, level, "professional"));
      now.forEach((a, i) => {
        expect(a, `skill ${2 * i + 1} at ${level}`).toBeGreaterThan((before[i] ?? 0) + 4);
      });
      expect(now).toEqual([...now].sort((a, b) => a - b));
      before = now;
    }
  }, 90_000);

  it("makes every attribute worth training, where it counts", () => {
    for (const a of ATTRIBUTES) {
      // Nerve is for the big stage, so there every leg decides a match.
      const where = a === "nerve" ? { stage: BIG_STAGE, deciders: true as const } : {};
      const at = (level: number): number =>
        practiseCareer({
          skill: 4,
          attributes: { ...evenAttributes(60), [a]: level },
          darts: 6000,
          seed: "each",
          ...where,
        }).stats.average;
      expect(at(90) - at(30), a).toBeGreaterThan(1);
    }
  }, 180_000);

  it("can be thrown in a leg that starts on a double", () => {
    const at = { skill: 3, attributes: evenAttributes(50), darts: 1500, seed: "d" };
    const { legs, stats } = practiseCareer({ ...at, doubleIn: true });
    expect(legs.length).toBeGreaterThan(5);
    const starts = legs.reduce((n, l) => n + l.tallies[0].starts, 0);
    expect(starts).toBeGreaterThan(legs.length);
    expect(stats.average).toBeLessThan(practiseCareer(at).stats.average);
  }, 90_000);
});
