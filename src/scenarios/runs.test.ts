import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { runStats } from "../core/run/run";
import { shopView } from "../core/run/shop";
import { CHOICE_SEED, choiceRun, shopRun, summaryRun } from "./runs";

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
    expect(run.upgrades).toEqual(["fat-wire", "fresh-flights"]);
    const view = shopView(run, GAME_CONTENT, SHOP);
    expect(view?.offers.map((o) => o && [o.id, o.blocked])).toEqual([
      ["top-shelf-only", "gold"],
      null,
      ["deep-lungs", null],
    ]);
  });
});

describe("the run-choice scenario", () => {
  it("waits at the fourth leg's cards: a rival on a long night, or the Deckhand with a bounty", () => {
    const run = choiceRun();
    expect(run).toMatchObject({ seed: CHOICE_SEED, status: "playing", leg: 3 });
    expect(run.results.map((r) => r.won)).toEqual([true, true, true]);
    expect(run.choice).toMatchObject({
      riskier: { opponent: { name: "Net Mender" }, twist: { id: "long-night" }, gold: 40 },
      safer: {
        opponent: { name: "Deckhand" },
        twist: { id: "bounty-segment", numbers: { segment: 11 } },
        gold: 10,
      },
      picked: null,
    });
    expect(run.gold).toBeGreaterThan(50);
  });
});
