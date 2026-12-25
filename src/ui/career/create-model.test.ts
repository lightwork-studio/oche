import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { createRng } from "../../core/rng";
import { COUNTRY_CHOICES } from "./countries";
import {
  anyName,
  NAME_LENGTH,
  NICKNAME_LENGTH,
  problemsOf,
  seedAfter,
  startingPlayer,
  tidy,
} from "./create-model";

describe("the seed of the next career", () => {
  it("is the page's, unless the career before had it", () => {
    expect(seedAfter("page", "another")).toBe("page");
    expect(seedAfter("page", "page")).toBe("page-1");
    expect(seedAfter("page", "page-1")).toBe("page-2");
    expect(seedAfter("page", "page-one")).toBe("page");
  });
});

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
