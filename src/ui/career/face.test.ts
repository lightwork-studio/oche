import { describe, expect, it } from "vitest";
import { createRng } from "../../core/rng";
import { anyFace, type Face, faceFrom, faceText } from "./face";
import { lookOfPerson } from "./person-face";

const faces = (age: number) =>
  Array.from({ length: 300 }, (_, i) => anyFace(createRng(`face ${i}`), age));

describe("the faces of a career", () => {
  it("are written and read back whole", () => {
    for (const face of faces(40)) expect(faceFrom(faceText(face), 40)).toEqual(face);
  });

  it("come from any text, and are always the same for it", () => {
    expect(faceFrom("sam")).toEqual(faceFrom("sam"));
    expect(faceFrom("head=nonsense hair=toString")).toEqual(
      faceFrom("head=nonsense hair=toString"),
    );
  });

  it("fit the age: nobody young is grey or bearded like a sailor, and the old mostly are grey", () => {
    for (const { hairColour, beard } of faces(18)) {
      expect(["grey", "white"]).not.toContain(hairColour);
      expect(beard).toBe("none");
    }
    const old = faces(70).filter(({ hairColour }) => ["grey", "white"].includes(hairColour));
    expect(old.length).toBeGreaterThan(290);
  });

  it("get older without becoming somebody else's", () => {
    for (let i = 0; i < 100; i++) {
      const [young, old] = [20, 65].map((age) => anyFace(createRng(`life ${i}`), age));
      for (const part of ["head", "build", "skin", "eyes", "nose", "mouth"] as const) {
        expect(old?.[part]).toBe(young?.[part]);
      }
    }
  });

  it("have no wide eyes, wide grin, gapped teeth or red lips on dark skin, unless the player picks them", () => {
    const dark = faces(30).filter(({ skin }) => ["bronze", "brown", "deep"].includes(skin));
    expect(dark.length).toBeGreaterThan(60);
    for (const { eyes, mouth } of dark) {
      expect(eyes).not.toBe("wide");
      expect(["grin", "gap", "beam", "lips", "hush"]).not.toContain(mouth);
    }
    const picked = faceText({ ...(dark[0] as Face), eyes: "wide" });
    expect(faceFrom(picked).eyes).toBe("wide");
  });

  it("belong to a person, not to a place in a list", () => {
    const person = { id: 12, first: "Tom", last: "Oakes", country: "ENG", age: 31 } as const;
    expect(lookOfPerson({ ...person })).toEqual(lookOfPerson(person));
    expect(lookOfPerson({ ...person, id: 13 })).not.toEqual(lookOfPerson(person));
  });
});
