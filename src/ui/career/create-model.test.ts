import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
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

  it("draws names that fit into the fields, for every country", () => {
    const rng = createRng("names");
    for (const { id } of COUNTRY_CHOICES) {
      for (let i = 0; i < 60; i++) {
        const { first, last, nickname } = anyName(id, rng);
        expect(first.length, first).toBeLessThanOrEqual(NAME_LENGTH);
        expect(last.length, last).toBeLessThanOrEqual(NAME_LENGTH);
        expect(nickname.length, nickname).toBeLessThanOrEqual(NICKNAME_LENGTH);
      }
    }
  });
});
