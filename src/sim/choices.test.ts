import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { createRng } from "../core/rng";
import { type RunState, startRun } from "../core/run/run";
import { rerollCost, type ShopAction, shopAct } from "../core/run/shop";
import { goShopping, pickCard } from "./choices";
import { SKILLS, type SkillPolicy, skillPolicy } from "./policy";

/** A run in the shop with `gold`, `upgrades` and the counter `offers`. */
function inShop(gold: number, upgrades: string[], offers: (string | null)[]): RunState {
  return {
    ...startRun("shop-bot", PLACEHOLDER_LADDER),
    gold,
    upgrades,
    shop: { offers, rerolls: 0 },
  };
}

function shopWith(run: RunState, policy: SkillPolicy) {
  let current = run;
  const act = (action: ShopAction) => {
    const result = shopAct(current, action, GAME_CONTENT, SHOP);
    if (result.ok) current = result.run;
    return result;
  };
  const trip = goShopping(run, act, policy, GAME_CONTENT, SHOP, createRng("shop-bot"));
  return { trip, run: current };
}

/** The skill's policy with no noise in its ratings, so it rates each upgrade by its value. */
function exact(skill: number): SkillPolicy {
  return { ...skillPolicy(skill), shopNoise: 0 };
}

describe("the bot in the shop", () => {
  it("buys the best-rated thing it can afford, then stops when it can afford nothing worth it", () => {
    const { trip, run } = shopWith(
      inShop(130, [], ["fat-wire", "top-shelf-only", "pint-money"]),
      exact(5),
    );
    // Top Shelf Only (rated 6.5, 120 gold) beats Fat Wire (5, 20 gold); 10 gold is left, which buys
    // nothing and is too little to reroll and keep 20.
    expect(trip.bought).toEqual(["top-shelf-only"]);
    expect(trip.spent).toBe(120);
    expect(run.upgrades).toEqual(["top-shelf-only"]);
    expect(run.gold).toBe(10);
  });

  it("swaps its worst upgrade for a clearly better offer once every slot is taken", () => {
    const full = ["bar-towel", "chalked-fingers", "slow-pulse", "fat-wire"];
    const { trip, run } = shopWith(inShop(115, full, ["lodestone-tips", null, null]), exact(5));
    // The bar towel (rated 1.5) goes for 6 gold, which makes the Lodestone Tips (7, 120) affordable.
    expect(trip.sold).toEqual(["bar-towel"]);
    expect(trip.bought).toEqual(["lodestone-tips"]);
    expect(run.upgrades).toEqual(["chalked-fingers", "slow-pulse", "fat-wire", "lodestone-tips"]);
    expect(run.gold).toBe(1);
  });

  it("goes for what it wants before anything else, and keeps it", () => {
    const start = inShop(130, [], ["fat-wire", "top-shelf-only", "bull-market"]);
    const shopping = (run: RunState, wants: string[]) => {
      let current = run;
      const act = (action: ShopAction) => {
        const result = shopAct(current, action, GAME_CONTENT, SHOP);
        if (result.ok) current = result.run;
        return result;
      };
      return goShopping(run, act, exact(5), GAME_CONTENT, SHOP, createRng("wants"), wants);
    };
    expect(shopping(start, ["bull-market"]).bought[0]).toBe("bull-market");
    const full = ["bull-market", "chalked-fingers", "slow-pulse", "fat-wire"];
    const swap = inShop(115, full, ["lodestone-tips", null, null]);
    expect(shopping(swap, []).sold[0]).toBe("bull-market");
    expect(shopping(swap, ["bull-market"]).sold).not.toContain("bull-market");
  });

  it("rerolls a counter with nothing worth having, at most its policy's times a visit", () => {
    const full = ["ice-in-the-veins", "lodestone-tips", "old-faithful", "top-shelf-only"];
    const poor = { ...exact(5), rerollShare: 0 };
    const { trip } = shopWith(inShop(500, full, ["pint-money", "tab-runner", "tip-jar"]), poor);
    expect(trip.rerolls).toBeGreaterThan(0);
    expect(trip.rerolls).toBeLessThanOrEqual(poor.maxRerolls);
  });

  it("goes on past that while a reroll costs only a small share of what it holds", () => {
    // Four legendaries leave nothing to swap for, and no gold is spent but on rerolls.
    const full = ["top-shelf-only", "lodestone-tips", "wild-double", "gold-watch"];
    const never = { ...exact(5), sellMargin: 100, minValue: 100, rerollBelow: 100 };
    const counter = ["pint-money", "tab-runner", "tip-jar"];
    const share = never.rerollShare;
    expect(share).toBeGreaterThan(0);
    for (const gold of [100, 400, 1000]) {
      const { trip } = shopWith(inShop(gold, full, counter), never);
      let left = gold;
      let expected = 0;
      for (;;) {
        const cost = rerollCost(SHOP, expected);
        const cheap = cost <= left * share;
        if (!(expected < never.maxRerolls || cheap) || left - cost < never.rerollKeep) break;
        left -= cost;
        expected++;
      }
      expect(trip.rerolls, `with ${gold} gold`).toBe(expected);
      expect(trip.spent).toBe(gold - left);
    }
    const rerolls = (gold: number) => shopWith(inShop(gold, full, counter), never).trip.rerolls;
    expect(rerolls(1000)).toBeGreaterThan(never.maxRerolls);
  });

  it("looks past an offer it has no room for, unless it is worth a swap or raises one it holds", () => {
    // Second Wind is good, but with every slot taken it is no better than the worst held.
    const full = ["ice-in-the-veins", "lodestone-tips", "old-faithful", "top-shelf-only"];
    const once = { ...exact(5), rerollBelow: 4, maxRerolls: 1, rerollShare: 0, minValue: 100 };
    const rerolls = (upgrades: string[], offer: string) =>
      shopWith(inShop(60, upgrades, [offer, null, null]), once).trip.rerolls;
    expect(rerolls(full, "second-wind")).toBe(1);
    // The same counter with a slot free, or with the offer held a level below, is one to come back for.
    expect(rerolls(full.slice(0, 3), "second-wind")).toBe(0);
  });

  it("raises an upgrade it holds a level, with every slot taken too", () => {
    const full = ["ice-in-the-veins", "lodestone-tips", "old-faithful", "chalked-fingers"];
    const { trip, run } = shopWith(inShop(35, full, ["chalked-fingers", null, null]), exact(5));
    // Level 2 of a common costs 30.
    expect(trip).toMatchObject({ bought: [], raised: ["chalked-fingers"], sold: [], spent: 30 });
    expect(run.levels).toEqual({ "chalked-fingers": 2 });
    expect(run.upgrades).toEqual(full);
  });

  it("rates an upgrade higher when it makes a set, if its skill sees sets", () => {
    // Both are rated 3.5. Silver Service makes a pair of the Treble Club with Brass Barrels, and the
    // Crowd Pleaser makes none.
    const run = inShop(
      60,
      ["wide-lane", "brass-barrels"],
      ["silver-service", "crowd-pleaser", null],
    );
    expect(shopWith(run, exact(5)).trip.bought[0]).toBe("silver-service");
    expect(shopWith(run, { ...exact(5), setSense: 0 }).trip.bought[0]).toBe("crowd-pleaser");
  });

  it("never sells or rerolls at skill 1", () => {
    const full = ["bar-towel", "bar-towel", "bar-towel", "bar-towel"];
    const { trip } = shopWith(inShop(500, full, ["ice-in-the-veins", null, null]), exact(1));
    expect(trip).toEqual({ bought: [], raised: [], sold: [], rerolls: 0, spent: 0 });
  });

  it("never asks the shop for something it refuses", () => {
    // Every action the bot takes must be one the shop allows: refusals would mean a broken policy.
    for (const policy of SKILLS) {
      for (const gold of [0, 15, 40, 120, 400]) {
        const run = inShop(gold, ["fresh-flights"], ["fat-wire", "spare-flight", "tip-jar"]);
        let current = run;
        const refused: ShopAction[] = [];
        goShopping(
          run,
          (action) => {
            const result = shopAct(current, action, GAME_CONTENT, SHOP);
            if (result.ok) current = result.run;
            else refused.push(action);
            return result;
          },
          policy,
          GAME_CONTENT,
          SHOP,
          createRng(`refusals-${gold}`),
        );
        expect(refused).toEqual([]);
      }
    }
  });
});

describe("the bot's card pick", () => {
  it("picks the riskier card about as often as its policy says", () => {
    for (const policy of SKILLS) {
      const rng = createRng(`cards-${policy.skill}`);
      const picks = Array.from({ length: 4000 }, () => pickCard(policy, rng));
      const riskier = picks.filter((p) => p === "riskier").length / picks.length;
      expect(Math.abs(riskier - policy.riskierChance)).toBeLessThan(0.03);
    }
  });
});
