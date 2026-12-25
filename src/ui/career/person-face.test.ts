import { describe, expect, it } from "vitest";
import { emptyWorld } from "../../core/career/world/create";
import { COUNTRIES, firstNameKind } from "../../core/career/world/names";
import { CARDS } from "../../core/career/world/people";
import { portraitShapes } from "../portrait";
import {
  DIFFERENT_IDS,
  faceOfPerson,
  featuresOf,
  lookOfPerson,
  mixOf,
  type PersonFace,
  type Somebody,
} from "./person-face";

const somebody = (id: number, more: Partial<Somebody> = {}): Somebody => ({
  id,
  first: "Tom",
  last: "Oakes",
  country: "ENG",
  age: 31,
  ...more,
});
/** Many people of a country at an age. */
const people = (more: Partial<Somebody>, count = 600): PersonFace[] =>
  Array.from({ length: count }, (_, i) => faceOfPerson(somebody(i, { last: `Name${i}`, ...more })));
const share = (faces: readonly PersonFace[], is: (face: PersonFace) => boolean): number =>
  faces.filter(is).length / faces.length;
const drawingOf = (who: Somebody): string => JSON.stringify(portraitShapes(lookOfPerson(who)));

describe("the features of an ID", () => {
  it("differ in at least four of seven between any two of them", () => {
    const all = Array.from({ length: DIFFERENT_IDS }, (_, id) => Object.values(featuresOf(id)));
    // Every difference between two IDs is the same as from the first ID to another, since the code is linear.
    const [zero = []] = all;
    let least = 7;
    for (const other of all.slice(1)) {
      least = Math.min(least, other.filter((part, i) => part !== zero[i]).length);
    }
    expect(least).toBe(4);
    // And to be sure of it, neighbours and a whole draw's worth of IDs against each other.
    for (let a = 700; a < 1100; a++) {
      for (let b = a + 1; b < 1100; b++) {
        const [one = [], two = []] = [all[a], all[b]];
        const apart = one.filter((part, i) => part !== two[i]).length;
        if (apart < 4) throw new Error(`${a} and ${b} differ in only ${apart}`);
      }
    }
  });
});

describe("the faces of the tour", () => {
  it("are no two alike in any draw of 128, in any world", () => {
    for (const seed of ["one", "two", "three", "four", "five", "six", "seven", "eight"]) {
      const { people: all } = emptyWorld(seed);
      expect(all).toHaveLength(400);
      const best = [...all].sort((a, b) => b.average - a.average).slice(0, CARDS);
      expect(new Set(best.map(drawingOf)).size).toBe(CARDS);
      expect(new Set(all.map(drawingOf)).size).toBe(all.length);
      // Nor do any two differ only in a shirt: the faces alone are apart.
      const bare = all.map((p) => {
        const { face } = faceOfPerson(p);
        return JSON.stringify(face);
      });
      expect(new Set(bare).size).toBe(all.length);
    }
  });

  it("are always the same for the same person, whoever else there is", () => {
    for (let id = 1; id < 60; id++) {
      const one = somebody(id);
      expect(lookOfPerson({ ...one })).toEqual(lookOfPerson(one));
      expect(lookOfPerson(somebody(id, { last: "Elm" }))).not.toEqual(lookOfPerson(one));
    }
  });

  it("get older without becoming somebody else's", () => {
    const greys = ["steel", "grey", "white"];
    for (let id = 1; id < 200; id++) {
      const life = Array.from({ length: 55 }, (_, i) =>
        faceOfPerson(somebody(id, { age: 18 + i })),
      );
      const [young] = life;
      if (young === undefined) throw new Error("nobody");
      let grey = -1;
      let lines = 0;
      for (const { face, shirt, outfit, marks, lines: now } of life) {
        for (const part of ["head", "build", "skin", "eyes", "nose", "mouth", "brows"] as const) {
          expect(face[part]).toBe(young.face[part]);
        }
        expect({ shirt, outfit, marks }).toEqual({
          shirt: young.shirt,
          outfit: young.outfit,
          marks: young.marks,
        });
        // Grey and lines only ever get more.
        const [greyNow, linesNow] = [
          greys.indexOf(face.hairColour),
          [null, "few", "many"].indexOf(now),
        ];
        expect(greyNow).toBeGreaterThanOrEqual(grey);
        expect(linesNow).toBeGreaterThanOrEqual(lines);
        [grey, lines] = [greyNow, linesNow];
      }
    }
  });

  it("fit the age", () => {
    const grey = ({ face }: PersonFace): boolean =>
      ["steel", "grey", "white"].includes(face.hairColour);
    const thin = ({ face }: PersonFace): boolean =>
      ["receding", "sides", "bald"].includes(face.hair);
    const lined = ({ lines }: PersonFace): boolean => lines !== null;
    const [young, middle, old] = [19, 45, 66].map((age) => people({ age }));
    if (!young || !middle || !old) throw new Error("no ages");
    expect(share(young, grey) + share(young, thin) + share(young, lined)).toBe(0);
    expect(share(middle, grey)).toBeGreaterThan(0.3);
    expect(share(middle, grey)).toBeLessThan(0.8);
    expect(share(old, grey)).toBe(1);
    expect(share(old, thin)).toBeGreaterThan(share(middle, thin));
    expect(share(old, lined)).toBe(1);
    // Nobody of 19 has more than a shadow on the chin.
    expect(share(young, ({ face }) => !["none", "stubble"].includes(face.beard))).toBe(0);
  });

  it("only shift with the country: skin and hair colours, and every country has all skins", () => {
    const { skin: skins } = mixOf("ENG");
    for (const { code } of COUNTRIES) {
      const { skin, hair } = mixOf(code);
      expect(Object.keys(skin)).toEqual(Object.keys(skins));
      expect(Math.min(...Object.values(skin)), code).toBeGreaterThan(0);
      const most = Math.max(...Object.values(skin));
      const all = Object.values(skin).reduce((sum, weight) => sum + weight, 0);
      expect(most / all, code).toBeLessThan(0.5);
      expect(Object.values(hair).some((weight) => weight > 0)).toBe(true);
    }
    // Head, nose, eyes and mouth never change with it.
    for (let id = 1; id < 100; id++) {
      const [a, b] = ["ENG", "JPN"].map((country) => faceOfPerson(somebody(id, { country })).face);
      for (const part of ["head", "nose", "eyes", "mouth", "brows", "build"] as const) {
        expect(a?.[part]).toBe(b?.[part]);
      }
    }
  });

  it("are women's where the name is one: no beard, no hair going, and still no two alike", () => {
    let women = 0;
    for (const seed of ["one", "two", "three", "four"]) {
      const theirs = emptyWorld(seed).people.filter((p) => firstNameKind(p.first) === "woman");
      women += theirs.length;
      expect(theirs.length).toBeGreaterThan(20);
      expect(new Set(theirs.map((p) => JSON.stringify(faceOfPerson(p).face))).size).toBe(
        theirs.length,
      );
      for (const p of theirs) {
        for (const age of [p.age, 45, 70]) {
          const { face, marks } = faceOfPerson({ ...p, age });
          expect(face.beard).toBe("none");
          expect(["receding", "sides", "bald"]).not.toContain(face.hair);
          expect(marks).toContain("lashes");
        }
      }
    }
    expect(women).toBeGreaterThan(120);
    // A man has none of the parts that are drawn for them.
    for (const { face, marks } of people({}, 1000)) {
      expect(["ponytail", "long", "pixie", "shoulder"]).not.toContain(face.hair);
      expect(face.head).not.toBe("heart");
      expect(marks).not.toContain("lashes");
    }
  });

  it("can be any for a name that nobody else has", () => {
    expect(firstNameKind("Zzyx")).toBeNull();
    const all = people({ first: "Zzyx", age: 30 }, 1000);
    for (const hair of ["ponytail", "long", "fade", "crop"]) {
      expect(share(all, ({ face }) => face.hair === hair)).toBeGreaterThan(0.01);
    }
  });

  it("have the odd ones rarely: a gap in the teeth or wide eyes", () => {
    const all = people({}, 2000);
    for (const is of [
      ({ face }: PersonFace) => face.mouth === "gap",
      ({ face }: PersonFace) => face.eyes === "wide",
    ]) {
      expect(share(all, is)).toBeGreaterThan(0.01);
      expect(share(all, is)).toBeLessThan(1 / 15);
    }
  });

  it("are plain paths, and cheap to draw", () => {
    for (let id = 1; id < 500; id++) {
      const shapes = portraitShapes(lookOfPerson(somebody(id, { age: 18 + (id % 60) })));
      expect(shapes.length).toBeLessThan(60);
      for (const { d, fill, stroke } of shapes) {
        expect(d).toMatch(/^M[-\d.MLHVQTAZ ]+$/);
        for (const colour of [fill, stroke]) {
          if (colour !== null) expect(colour).toMatch(/^#[0-9a-f]{6}([0-9a-f]{2})?$/);
        }
      }
    }
  });
});
