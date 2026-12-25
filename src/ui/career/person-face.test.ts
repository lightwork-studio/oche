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
  it("differ in at least five of eight between any two of them, and in three without the shirt", () => {
    const all = Array.from({ length: DIFFERENT_IDS }, (_, id) => Object.values(featuresOf(id)));
    // Every difference between two IDs is the same as from the first ID to another, since the code is linear.
    const [zero = []] = all;
    const names = Object.keys(featuresOf(0));
    expect(names).toEqual(["head", "nose", "eyes", "mouth", "brows", "hair", "outfit", "shirt"]);
    let [least, bare] = [8, 6];
    for (const other of all.slice(1)) {
      const apart = other.map((part, i) => part !== zero[i]);
      least = Math.min(least, apart.filter(Boolean).length);
      bare = Math.min(bare, apart.slice(0, 6).filter(Boolean).length);
    }
    expect(least).toBe(5);
    expect(bare).toBe(3);
    // And to be sure of it, neighbours and a whole draw's worth of IDs against each other.
    for (let a = 700; a < 1100; a++) {
      for (let b = a + 1; b < 1100; b++) {
        const [one = [], two = []] = [all[a], all[b]];
        const apart = one.filter((part, i) => part !== two[i]).length;
        if (apart < 5) throw new Error(`${a} and ${b} differ in only ${apart}`);
      }
    }
  });
});

/** What can be seen of a head, one thing each: no hair has no colour. */
const seen = ({ face: f, lines, marks }: PersonFace): readonly unknown[] => [
  f.head,
  f.nose,
  f.eyes,
  f.mouth,
  f.brows,
  f.hair,
  f.beard,
  f.glasses,
  f.skin,
  f.hair === "bald" ? null : f.hairColour,
  lines,
  marks.join(),
];

describe("the faces of the tour", () => {
  it("have nothing on dark skin that makes fun of it", () => {
    let [dark, wide] = [0, 0];
    for (const seed of ["one", "two", "three", "four", "five", "six", "seven", "a", "b", "c"]) {
      for (const p of emptyWorld(seed).people) {
        const { face } = faceOfPerson(p);
        if (face.eyes === "wide") wide += 1;
        if (face.skin === "tan") expect(face.eyes).not.toBe("wide");
        if (!["bronze", "brown", "deep"].includes(face.skin)) continue;
        dark += 1;
        const who = `${seed}: ${p.id}`;
        expect(face.eyes, who).not.toBe("wide");
        expect(["grin", "gap", "beam", "lips", "hush"], who).not.toContain(face.mouth);
        if (["broad", "bulb"].includes(face.nose)) expect(face.mouth, who).not.toBe("laugh");
      }
    }
    expect(dark).toBeGreaterThan(300);
    // The others still have them.
    expect(wide).toBeGreaterThan(20);
  });

  it("differ in at least three things about the head between any two people of a world", () => {
    // Among them one where two men with a big moustache differ in the mouth, and little else.
    for (const seed of ["one", "two", "three", "four", "five", "six", "seven", "a", "b", "c"]) {
      const { people: all } = emptyWorld(seed);
      const heads = all.map((p) => seen(faceOfPerson(p)));
      heads.forEach((one, a) => {
        for (let b = a + 1; b < heads.length; b++) {
          const apart = one.filter((thing, i) => thing !== heads[b]?.[i]).length;
          if (apart < 3) throw new Error(`${seed}: ${all[a]?.id} and ${all[b]?.id}: ${apart}`);
        }
      });
    }
  });

  it("are as far apart when everybody's hair goes, by their beards and glasses", () => {
    const old = emptyWorld("one").people.map((p) => ({ p, all: faceOfPerson({ ...p, age: 75 }) }));
    const thin = old.filter(({ all }) => ["sides", "bald"].includes(all.face.hair));
    expect(thin.length).toBeGreaterThan(100);
    // With the same beard and glasses there are three differences in the features.
    for (const [i, one] of thin.entries()) {
      for (const two of thin.slice(i + 1)) {
        const [a, b] = [one.all.face, two.all.face];
        const parts = ["head", "nose", "eyes", "mouth", "brows"] as const;
        const apart = parts.filter((part) => a[part] !== b[part]).length;
        if (a.beard === b.beard && (a.beard !== "none" || a.glasses === b.glasses)) {
          expect(apart).toBeGreaterThanOrEqual(3);
        } else expect(apart).toBeGreaterThanOrEqual(2);
      }
    }
  });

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
      let less = 0;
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
        // So does what is missing of the hair, which is their own until then.
        const lessNow = { receding: 1, sides: 2, bald: 3 }[face.hair as string] ?? 0;
        expect(lessNow).toBeGreaterThanOrEqual(less);
        if (lessNow === 0) expect(face.hair).toBe(young.face.hair);
        less = lessNow;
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
    // The features never change with it. Only a few eyes and mouths aren't for dark skin.
    for (let id = 1; id < 100; id++) {
      const [a, b] = ["ENG", "JPN"].map((country) => faceOfPerson(somebody(id, { country })).face);
      const dark = [a, b].map((face) => ["bronze", "brown", "deep"].includes(face?.skin ?? ""));
      const same = dark[0] === dark[1] ? (["mouth"] as const) : [];
      const eyes = [a, b].map((face) => (face?.eyes === "wide" ? "open" : face?.eyes));
      expect(eyes[0]).toBe(eyes[1]);
      for (const part of ["head", "nose", "brows", "build", ...same] as const) {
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
