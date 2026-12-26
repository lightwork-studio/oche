import { describe, expect, it } from "vitest";
import { DEFAULT_OPPONENT } from "../play/play";
import {
  BANTER_EVENTS,
  CAST,
  CAST_LIMITS,
  type Character,
  characterOf,
  findCharacter,
  loadCast,
} from "./cast";
import { GAME_CONTENT } from "./game";
import { everyoneOn, PLACEHOLDER_LADDER } from "./ladder";

const PEOPLE = everyoneOn(PLACEHOLDER_LADDER);

describe("the cast", () => {
  it("has a character for every opponent on the ladder, rivals included, and nobody twice", () => {
    for (const id of PEOPLE) expect(CAST.has(id), id).toBe(true);
    expect(new Set(PEOPLE).size).toBe(PEOPLE.length);
    expect(new Set(PEOPLE.map((id) => characterOf(id).name)).size).toBe(PEOPLE.length);
    // The opponent of a leg outside a run is one of them too.
    expect(DEFAULT_OPPONENT.kind === "ai" && CAST.has(DEFAULT_OPPONENT.id ?? "")).toBe(true);
  });

  it("gives everyone several lines for a good visit, a bust, a win and a loss, all their own", () => {
    expect([...BANTER_EVENTS].sort()).toEqual(
      ["bust", "goodVisit", "lose", "win", "yourBust", "yourGoodVisit"].sort(),
    );
    const all: string[] = [];
    for (const { id, banter } of CAST.values()) {
      for (const event of BANTER_EVENTS) {
        expect(banter[event].length, `${id} ${event}`).toBeGreaterThanOrEqual(3);
        for (const line of banter[event]) {
          expect(line.length, line).toBeLessThanOrEqual(CAST_LIMITS.line);
          // Finished: a capital at the start and a stop at the end, or a stage whisper in brackets.
          expect(line, line).toMatch(/^([A-Z].*[.?!)]|\(.+\))$/);
          all.push(line);
        }
      }
    }
    expect(new Set(all).size).toBe(all.length);
  });

  it("keeps the IDs that saves and profiles know people by", () => {
    // Never change or remove one: a profile counts who was beaten by them.
    const known = [
      ...["regular", "pool-shark", "landlady", "deckhand", "net-mender", "ferry-captain"],
      ...["tide-caller", "harbourmaster", "lamp-keeper", "lift-attendant", "piste-basher"],
      ...["ski-instructor", "mountain-guide", "lodge-keeper", "avalanche-warden"],
      ...["quiz-host", "rule-keeper"],
    ];
    for (const id of known) expect(CAST.has(id), id).toBe(true);
  });

  it("gives nearly everyone a habit or a strength, and every one of them to at least two", () => {
    const people = [...CAST.values()];
    const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);
    const strengths = GAME_CONTENT.ofKind("strength").map((d) => d.id);
    expect(habits).toHaveLength(8);
    expect(strengths).toHaveLength(5);
    for (const id of [...habits, ...strengths]) {
      // So nobody's habit gives away who is behind it.
      expect(people.filter((c) => c.quirk === id).length, id).toBeGreaterThanOrEqual(2);
    }
    // At most one just plays, so hardly any leg is against a mere average.
    expect(people.filter((c) => c.quirk === undefined).length).toBeLessThanOrEqual(1);
    // The Back Room is where people learn: nobody there has a habit whose answer takes a good aim.
    const back = PLACEHOLDER_LADDER.venues[0]?.regulars ?? [];
    const hard = ["copycat", "quiet-please", "unlucky-number"];
    expect(back.filter((id) => hard.includes(characterOf(id).quirk ?? ""))).toEqual([]);
  });

  it("finds a character by ID, and nobody for an unknown one or none", () => {
    expect(findCharacter("landlady")).toBe(CAST.get("landlady"));
    expect(findCharacter("nobody")).toBeNull();
    expect(findCharacter(undefined)).toBeNull();
    expect(() => characterOf("nobody")).toThrow(/no character nobody/);
  });
});

describe("loadCast", () => {
  const peg = characterOf("landlady");
  const other = characterOf("regular");
  const withLines = (lines: readonly string[]): Character => ({
    ...peg,
    banter: { ...peg.banter, win: lines },
  });

  it("takes characters as data, in their order", () => {
    expect([...loadCast([peg, other]).keys()]).toEqual(["landlady", "regular"]);
  });

  const bad: [string, readonly Character[], RegExp][] = [
    ["a bad ID", [{ ...peg, id: "The Landlady" }], /bad character ID/],
    ["an ID twice", [peg, { ...other, id: "landlady" }], /listed twice/],
    ["a name twice", [peg, { ...other, name: "Peg" }], /name Peg is used twice/],
    ["a blank name", [{ ...peg, name: " " }], /name is blank/],
    ["a name too long for the scoreboard", [{ ...peg, name: "Bartholomew" }], /over 9 characters/],
    ["a name of two words", [{ ...peg, name: "Old Peg" }], /more than one word/],
    ["a role too long for the plate", [{ ...peg, role: "x".repeat(23) }], /over 22 characters/],
    ["a long about", [{ ...peg, about: "x".repeat(51) }], /over 50 characters/],
    ["too few lines", [withLines(["One.", "Two."])], /2 lines for win, not 3/],
    ["a line too long to read", [withLines(["One.", "Two.", "x".repeat(63)])], /over 62/],
    ["a line said twice", [withLines(["One.", "Two.", "One."])], /"One." is said twice/],
    [
      "a line somebody else says",
      [peg, { ...other, banter: { ...other.banter, win: peg.banter.win } }],
      /is said twice/,
    ],
    [
      "a colour that isn't one",
      [{ ...peg, look: { ...peg.look, skin: "tan" } }],
      /bad colour: tan/,
    ],
  ];
  for (const [what, characters, message] of bad) {
    it(`refuses ${what}`, () => {
      expect(() => loadCast(characters)).toThrow(RangeError);
      expect(() => loadCast(characters)).toThrow(message);
    });
  }
});
