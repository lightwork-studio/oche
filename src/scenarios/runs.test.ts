import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { runStats } from "../core/run/run";
import { shopView } from "../core/run/shop";
import { CHOICE_SEED, choiceRun, fullShopRun, shopRun, summaryRun } from "./runs";

describe("the run-summary scenario", () => {
  it("is a run lost on its fifth leg, at the second venue, after four wins", () => {
    const run = summaryRun();
    expect(run).toMatchObject({ status: "lost", leg: 4 });
    expect(run.results.map((r) => r.won)).toEqual([true, true, true, true, false]);
    expect(runStats(run, PLACEHOLDER_LADDER)).toMatchObject({
      legsWon: 4,
      legsPlayed: 5,
      venue: { id: "harbour-bar", index: 1 },
      bestVisit: 180,
      checkouts: 4,
      bestCheckout: 56,
    });
    // It earned as the player's darts would have in play.
    expect(run.gold).toBeGreaterThan(100);
    expect(run.score).toBeGreaterThan(2000);
  });
});

describe("the run-shop scenario", () => {
  it("is in the shop before the second leg, with an offer sold, one to buy and one too dear", () => {
    const run = shopRun();
    expect(run).toMatchObject({ status: "playing", leg: 1 });
    expect(run.upgrades).toEqual(["wide-lane", "fresh-flights"]);
    const view = shopView(run, GAME_CONTENT, SHOP);
    expect(view?.offers.map((o) => o && [o.id, o.blocked])).toEqual([
      ["wild-double", "gold"],
      null,
      ["deep-lungs", null],
    ]);
  });
});

describe("the run-shop-full scenario", () => {
  it("has a full case with a raised upgrade and two sets on the go, and levels on the counter", () => {
    const run = fullShopRun();
    expect(run).toMatchObject({ status: "playing", leg: 4, levels: { "wide-lane": 2 } });
    const view = shopView(run, GAME_CONTENT, SHOP);
    expect(view?.slots).toEqual({ used: 4, total: 4 });
    expect(view?.owned.map((o) => [o.id, o.level])).toEqual([
      ["second-wind", 1],
      ["wide-lane", 2],
      ["pint-money", 1],
      ["ice-in-the-veins", 1],
    ]);
    expect(view?.offers.map((o) => o && [o.id, o.level, o.blocked])).toEqual([
      ["tip-jar", 1, "slots"],
      ["pint-money", 2, null],
      ["wide-lane", 3, null],
    ]);
    expect(view?.sets.filter((s) => s.owned > 1).map((s) => [s.trait, s.owned])).toEqual([
      ["double", 3],
      ["nerves", 2],
    ]);
  });
});

describe("the run-choice scenario", () => {
  it("waits at the fourth leg's cards: a rival on a long night, or the deckhand with a bounty", () => {
    const run = choiceRun();
    expect(run).toMatchObject({ seed: CHOICE_SEED, status: "playing", leg: 3 });
    expect(run.results.map((r) => r.won)).toEqual([true, true, true]);
    expect(run.choice).toMatchObject({
      riskier: { opponent: "net-mender", twist: { id: "long-night" }, gold: 40 },
      safer: {
        opponent: "deckhand",
        twist: { id: "bounty-segment", numbers: { segment: 11 } },
        gold: 10,
      },
      picked: null,
    });
    expect(run.gold).toBeGreaterThan(50);
  });
});
