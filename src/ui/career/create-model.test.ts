import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { firstNameKind } from "../../core/career/world/names";
import { createRng } from "../../core/rng";
import { COUNTRY_CHOICES } from "./countries";
import {
  anyName,
  NAME_LENGTH,
  NICKNAME_LENGTH,
  nextSeed,
  problemsOf,
  startingPlayer,
  tidy,
} from "./create-model";
import { DARK_SKINS, faceFrom, type Skin } from "./face";

describe("making a player", () => {
  it("starts with somebody a career can begin with, the same for the same seed", () => {
    const player = startingPlayer("seed");
    expect(problemsOf(player)).toEqual({});
    expect(startingPlayer("seed")).toEqual(player);
    const you = CAREER.player(CAREER.create(tidy(player)));
    expect(you).toMatchObject({ first: player.first, last: player.last, age: 18, card: null });
  });

  it("asks for both names, and takes spaces for nothing", () => {
    const player = { ...startingPlayer("seed"), first: "  ", last: "" };
    expect(Object.keys(problemsOf(player))).toEqual(["first", "last"]);
    expect(problemsOf({ ...player, first: "Robin", last: "Oakes", nickname: "" })).toEqual({});
  });

  it("puts names in order before they go on a licence", () => {
    const player = { ...startingPlayer("seed"), first: " Mary  Ann ", nickname: " The  Clerk" };
    expect(tidy(player)).toMatchObject({ first: "Mary Ann", nickname: "The Clerk" });
  });

  it("makes somebody else, in another world, for every career after the first", () => {
    const seeds = [nextSeed("ada", "ada")];
    for (let i = 0; i < 3; i++) seeds.push(nextSeed("ada", seeds.at(-1) ?? null));
    // Also after the game was started again, with the career of last time still there.
    expect(new Set(["ada", ...seeds]).size).toBe(5);
    const people = ["ada", ...seeds].map((s) => JSON.stringify(startingPlayer(s)));
    expect(new Set(people).size).toBe(5);
    expect(startingPlayer(seeds[0] ?? "").seed).toBe(seeds[0]);
  });

  it("suggests nobody with wide eyes on tan or dark skin", () => {
    const faces = Array.from({ length: 400 }, (_, i) =>
      faceFrom(startingPlayer(`seed ${i}`).look.face),
    );
    const careful: readonly Skin[] = ["tan", ...DARK_SKINS];
    const dark = faces.filter(({ skin }) => careful.includes(skin));
    expect(dark.length).toBeGreaterThan(100);
    expect(dark.filter(({ eyes }) => eyes === "wide")).toEqual([]);
    // The others may have them, and so may whoever picks them.
    expect(faces.some(({ eyes }) => eyes === "wide")).toBe(true);
  });

  it("draws names that fit into the fields, for every country, and of the kind that is asked for", () => {
    const rng = createRng("names");
    for (const { id } of COUNTRY_CHOICES) {
      for (let i = 0; i < 60; i++) {
        const kind = i % 2 === 0 ? "man" : "woman";
        const { first, last, nickname } = anyName(id, rng, kind);
        expect(firstNameKind(first), first).toBe(kind);
        expect(first.length, first).toBeLessThanOrEqual(NAME_LENGTH);
        expect(last.length, last).toBeLessThanOrEqual(NAME_LENGTH);
        expect(nickname.length, nickname).toBeLessThanOrEqual(NICKNAME_LENGTH);
      }
    }
  });
});
