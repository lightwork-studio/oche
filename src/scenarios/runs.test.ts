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
      ["top-me-up", "gold"],
      null,
      ["answer-back", null],
    ]);
  });
});

describe("the run-shop-full scenario", () => {
  it("has a full case with a raised upgrade and two sets on the go, and gold for a level of each that has one", () => {
    const run = fullShopRun();
    expect(run).toMatchObject({ status: "playing", leg: 4, levels: { "wide-lane": 2 } });
    const view = shopView(run, GAME_CONTENT, SHOP);
    expect(view?.slots).toEqual({ used: 4, total: 4 });
    expect(view?.owned.map((o) => [o.id, o.level])).toEqual([
      ["danger-money", 1],
      ["wide-lane", 2],
      ["pint-money", 1],
      ["follow-your-nose", 1],
    ]);
    expect(view?.owned.map((o) => o.raise && [o.raise.level, o.raise.blocked])).toEqual([
      null,
      [3, null],
      [2, null],
      [2, null],
    ]);
    expect(view?.offers.map((o) => o && [o.id, o.blocked])).toEqual([
      ["chalked-fingers", "slots"],
      ["fat-wire", "slots"],
      ["top-me-up", "slots"],
    ]);
    expect(view?.sets.filter((s) => s.owned > 1).map((s) => [s.trait, s.owned])).toEqual([
      ["double", 2],
      ["gold", 2],
    ]);
  });
});

describe("the run-choice scenario", () => {
  it("waits at the fourth leg's cards: a rival on a short leg, or the deckhand with a bounty", () => {
    const run = choiceRun();
    expect(run).toMatchObject({ seed: CHOICE_SEED, status: "playing", leg: 3 });
    expect(run.results.map((r) => r.won)).toEqual([true, true, true]);
    expect(run.choice).toMatchObject({
      riskier: { opponent: "net-mender", twist: { id: "short-leg" }, gold: 65 },
      safer: {
        opponent: "deckhand",
        twist: { id: "bounty-segment", numbers: { segment: 15 } },
        gold: 10,
      },
      picked: null,
    });
    expect(run.gold).toBeGreaterThan(50);
  });
});
