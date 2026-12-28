import { describe, expect, it } from "vitest";
import { ATTRIBUTES, evenAttributes, overallOf } from "../player/attributes";
import { DRILLS } from "../types";
import {
  addGains,
  DRILL_TRAINS,
  drillFactor,
  gainsFrom,
  type Learner,
  learningAt,
  lessonOf,
  trainingWhen,
} from "./training";

const learner = (level: number, more: Partial<Learner> = {}): Learner => ({
  attributes: evenAttributes(level),
  age: 18,
  freshness: 100,
  speed: "normal",
  belongings: { room: "pub", coach: null },
  ...more,
});

const clock = (l: Learner, factor = 1): number =>
  gainsFrom(l, DRILL_TRAINS.clock, factor).steadiness ?? 0;

describe("training", () => {
  it("costs more for every point: a point at 80 takes three times what it takes at 30", () => {
    const at = [0, 20, 40, 60, 80, 95].map((level) => clock(learner(level)));
    for (let i = 1; i < at.length; i++) expect(at[i]).toBeLessThan(at[i - 1] ?? 0);
    expect(clock(learner(30))).toBeGreaterThan(3 * clock(learner(80)));
    expect(clock(learner(95))).toBeGreaterThan(0);
  });

  it("takes an attribute from 15 to 60 in 33 slots, for a young player who does nothing special", () => {
    // The pace of a whole career hangs on it (the table over `POINTS_PER_SLOT`), so it is held exactly.
    let level = 15;
    let slots = 0;
    for (; level < 60; slots++) level += clock(learner(level));
    expect(slots).toBe(33);
  });

  it("never goes past 99", () => {
    const top = evenAttributes(98.99);
    const gains = gainsFrom(learner(98.99, { speed: "fast" }), DRILL_TRAINS.clock, 1000);
    expect(addGains(top, gains).steadiness).toBe(99);
  });

  it("gives every drill the same to share out", () => {
    for (const drill of DRILLS) {
      const sum = ATTRIBUTES.reduce((n, a) => n + (DRILL_TRAINS[drill][a] ?? 0), 0);
      expect(sum).toBeCloseTo(1);
    }
  });

  it("goes by age, option, freshness, room and coach", () => {
    const base = clock(learner(40));
    expect(clock(learner(40, { age: 24 }))).toBe(base);
    expect(clock(learner(40, { age: 35 }))).toBeLessThan(base);
    expect(learningAt(60)).toBe(0.5);
    expect(clock(learner(40, { speed: "slow" }))).toBeLessThan(base);
    expect(clock(learner(40, { speed: "fast" }))).toBeGreaterThan(base);
    expect(clock(learner(40, { freshness: 50 }))).toBe(base);
    expect(clock(learner(40, { freshness: 10 }))).toBeLessThan(base);
    expect(trainingWhen(0)).toBe(0.5);
    expect(clock(learner(40, { belongings: { room: "own", coach: null } }))).toBeGreaterThan(base);
    const coached = (attribute: "steadiness" | "nerve") =>
      clock(learner(40, { belongings: { room: "pub", coach: { level: 2, attribute } } }));
    expect(coached("steadiness")).toBeGreaterThan(base);
    expect(coached("nerve")).toBe(base);
  });

  it("counts a played drill up to 1.5 times, and never less than one that goes by itself", () => {
    expect([0, 0.5, 1].map(drillFactor)).toEqual([1, 1.25, 1.5]);
    expect(drillFactor(-3)).toBe(1);
    expect(drillFactor(7)).toBe(1.5);
  });

  it("teaches in a match what it asked for", () => {
    const tally = {
      darts: 30,
      points: 501,
      firstDarts: 9,
      firstPoints: 120,
      doubles: 6,
      doublesHit: 1,
      starts: 0,
      s180: 0,
      s140: 0,
      s100: 1,
      checkout: 32,
    };
    const calm = lessonOf([tally, tally], 0, 0);
    const tight = lessonOf([tally, tally], 1, 0);
    expect(calm.nerve).toBe(0);
    expect(tight.nerve).toBeGreaterThan(0);
    expect(tight.finishing).toBe(calm.finishing);
    const none = lessonOf([{ ...tally, doubles: 0 }], 0, 0);
    expect(none.finishing).toBe(0);
    // Less than half of what a slot of training brings.
    const l = learner(40);
    const after = addGains(l.attributes, gainsFrom(l, tight, 1, false));
    expect(overallOf(after) - 40).toBeLessThan(0.5 * clock(l));
  });
});
