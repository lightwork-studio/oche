import { describe, expect, it } from "vitest";
import { checksum } from "../../checksum";
import { createRng } from "../../rng";
import { CLASHES, COUNTRIES, countryOf, drawName, isClash } from "./names";
import { ageGap, createPeople, NEXT_SERIES_AGE, nextGeneration, POPULATION } from "./people";
import { opponentProfile, typicalFinishing } from "./strength";

describe("names", () => {
  it("never make somebody known in the real sport", () => {
    // Only their checksums are kept, so the test looks at what comes out of the lists.
    expect(CLASHES.size).toBeGreaterThan(300);
    for (const seed of ["a", "b", "c", "d", "e"]) {
      for (const p of createPeople(seed).people) expect(isClash(p.first, p.last)).toBe(false);
    }
  });

  it("are drawn again when they clash or are taken", () => {
    const rng = () => createRng("names");
    const first = drawName("ENG", new Set(), rng());
    const refused = drawName(
      "ENG",
      new Set(),
      rng(),
      (a, b) => a === first.first && b === first.last,
    );
    expect(refused).not.toEqual(first);
    const taken = drawName("ENG", new Set([`${first.first} ${first.last}`]), rng());
    expect(taken).toEqual(refused);
    expect(CLASHES.has(checksum("nobody at all"))).toBe(false);
  });

  it("exist for every country", () => {
    for (const { code } of COUNTRIES) {
      const { first, last } = drawName(code, new Set(), createRng(code));
      expect(first.length * last.length).toBeGreaterThan(0);
      expect(countryOf(code).code).toBe(code);
    }
    expect(() => countryOf("XXX")).toThrow(RangeError);
  });
});

describe("the people", () => {
  const { people, nextId } = createPeople("world");

  it("are 400 with names, ages and numbers that fit", () => {
    expect(people).toHaveLength(POPULATION);
    expect(new Set(people.map((p) => p.id)).size).toBe(POPULATION);
    expect(new Set(people.map((p) => `${p.first} ${p.last}`)).size).toBe(POPULATION);
    const nicknames = people.map((p) => p.nickname).filter((n) => n !== "");
    expect(new Set(nicknames).size).toBe(nicknames.length);
    for (const p of people) {
      expect(p.age).toBeGreaterThanOrEqual(16);
      expect(p.average).toBeGreaterThanOrEqual(26);
      expect(p.average).toBeLessThanOrEqual(103);
      expect(Math.abs(p.finishing - typicalFinishing(p.average))).toBeLessThan(0.08);
    }
  });

  it("have enough young ones for a full Next Series, for many years", () => {
    for (const seed of ["a", "b", "c"]) {
      let now = createPeople(seed);
      for (let season = 1; season <= 20; season++) {
        now = nextGeneration(now.people, now.nextId, null, seed, season);
        const living = now.people.filter((p) => p.retired === null);
        expect(living).toHaveLength(POPULATION);
        const young = living.filter((p) => p.age <= NEXT_SERIES_AGE);
        expect(young.length).toBeGreaterThan(80);
      }
    }
  });

  it("rise while they are young, fall when they are old, and stop at last", () => {
    expect(ageGap(17)).toBeLessThan(ageGap(21));
    expect(ageGap(35)).toBe(0);
    expect(ageGap(55)).toBeLessThan(ageGap(48));
    let now = { people, nextId };
    for (let season = 1; season <= 6; season++) {
      now = nextGeneration(now.people, now.nextId, null, "world", season);
    }
    const later = new Map(now.people.map((p) => [p.id, p]));
    const change = (from: number, to: number): number => {
      const some = people.filter((p) => p.age >= from && p.age <= to);
      const both = some.flatMap((p) => {
        const then = later.get(p.id);
        return then === undefined || then.retired !== null ? [] : [then.average - p.average];
      });
      return both.reduce((a, b) => a + b, 0) / both.length;
    };
    expect(change(16, 19)).toBeGreaterThan(5);
    expect(change(44, 60)).toBeLessThan(-1);
    const stopped = now.people.filter((p) => p.retired !== null).length;
    expect(stopped).toBeGreaterThan(60);
    expect(now.people.filter((p) => p.age > 60 && p.retired === null).length).toBeLessThan(12);
  });

  it("leave the player's strength to the career", () => {
    const player = people[0]?.id ?? 0;
    const before = people[0];
    const after = nextGeneration(people, nextId, player, "world", 1).people[0];
    expect(after).toEqual({ ...before, age: (before?.age ?? 0) + 1 });
  });
});

describe("the opponent AI's numbers for somebody", () => {
  it("rise with the average and carry the finishing rate", () => {
    let last = 0;
    for (let average = 30; average <= 105; average += 5) {
      const profile = opponentProfile({ average, finishing: typicalFinishing(average) });
      expect(profile.average).toBeGreaterThan(last);
      // Whole matches have slow darts at the doubles in them. Playing for score doesn't.
      expect(profile.average).toBeGreaterThan(average);
      last = profile.average;
    }
    expect(opponentProfile({ average: 90, finishing: 0.41 }).checkoutRate).toBe(0.41);
    const better = opponentProfile({ average: 90, finishing: 0.38 }, 3);
    expect(better.average).toBeGreaterThan(
      opponentProfile({ average: 90, finishing: 0.38 }).average,
    );
  });

  it("stay within what the AI can be, for anybody", () => {
    for (const average of [10, 30, 120]) {
      for (const finishing of [0.01, 0.3, 0.7]) {
        const p = opponentProfile({ average, finishing });
        expect(p.average).toBeGreaterThan(20);
        expect(p.average).toBeLessThan(130);
      }
    }
  });
});
