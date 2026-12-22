import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { type ContentRegistry, loadContent } from "../content/registry";
import { type ContentDef, RARITIES, type Rarity } from "../content/schema";
import { SHOP, type ShopTable } from "../content/shop";
import { UPGRADE_FACTORIES } from "../content/upgrades";
import { createPipeline } from "../effects/pipeline";
import { WALLET_MAX } from "./economy";
import { MAX_REROLLS, type RunState, startRun } from "./run";
import { decodeRunSave, encodeRunSave } from "./save";
import {
  assertShopContent,
  closeShop,
  openShop,
  rarityChances,
  refundOf,
  rerollCost,
  rollOffers,
  type ShopAction,
  type ShopResult,
  shopAct,
  shopSeed,
  shopView,
  upgradeEffects,
  upgradeSlotIds,
} from "./shop";

/** An upgrade for these tests: it changes nothing, and only its rarity matters. */
function upgrade(id: string, rarity: Rarity): ContentDef {
  return {
    id,
    kind: "upgrade",
    name: id.toUpperCase(),
    description: `The ${rarity} upgrade ${id}.`,
    rarity,
    tags: [],
    effect: { type: "sway-scale", numbers: { factor: 1 } },
  };
}

/** Two commons, one of each other rarity, and two staples. */
const CONTENT: ContentRegistry = loadContent(
  [
    upgrade("common-a", "common"),
    upgrade("common-b", "common"),
    upgrade("uncommon-a", "uncommon"),
    upgrade("rare-a", "rare"),
    upgrade("legendary-a", "legendary"),
    upgrade("staple-a", "common"),
    upgrade("staple-b", "common"),
  ],
  UPGRADE_FACTORIES,
);

/** Round numbers, so each rule's arithmetic shows. */
const TABLE: ShopTable = {
  offers: 3,
  slots: 3,
  weights: { common: 50, uncommon: 30, rare: 15, legendary: 5 },
  prices: { common: 20, uncommon: 30, rare: 50, legendary: 80 },
  reroll: { base: 4, step: 3 },
  sellBack: 0.5,
  staples: [
    { id: "staple-a", price: 15 },
    { id: "staple-b", price: 9 },
  ],
};

const LADDER = PLACEHOLDER_LADDER;

/** A run after its first leg won, with `gold` and `upgrades`, in the shop before the second. */
function inShop(
  gold: number,
  upgrades: readonly string[] = [],
  seed = "shop",
  table = TABLE,
): RunState {
  const run: RunState = {
    ...startRun(seed, LADDER),
    leg: 1,
    results: [{ won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40 }],
    gold,
    upgrades,
  };
  return openShop(run, CONTENT, table);
}

/** Does `action`, and expects the shop to take it. */
function act(run: RunState, action: ShopAction, table = TABLE): RunState {
  const result = shopAct(run, action, CONTENT, table);
  if (!result.ok) throw new Error(`the shop refused ${JSON.stringify(action)}: ${result.reason}`);
  return result.run;
}

/** Does `action` in the game's shop, with its content, and expects it to take it. */
function shopActOf(run: RunState, action: ShopAction): RunState {
  const result = shopAct(run, action, GAME_CONTENT, SHOP);
  if (!result.ok) throw new Error(`the shop refused ${JSON.stringify(action)}: ${result.reason}`);
  return result.run;
}

const buyOffer = (offer: number): ShopAction => ({ type: "buy", item: { offer } });
const buyStaple = (staple: string): ShopAction => ({ type: "buy", item: { staple } });
const refused = (reason: string): ShopResult => ({ ok: false, reason }) as ShopResult;

describe("the counter", () => {
  it("rolls the same offers for the same run and leg, and others for another seed or leg", () => {
    const a = inShop(0, [], "same").shop?.offers;
    expect(inShop(0, [], "same").shop?.offers).toEqual(a);
    expect(a).toHaveLength(3);
    const others = ["other-1", "other-2", "other-3", "other-4"].map((s) => inShop(0, [], s));
    expect(others.some((r) => JSON.stringify(r.shop?.offers) !== JSON.stringify(a))).toBe(true);
    const legs = [1, 2, 3, 4].map((leg) =>
      JSON.stringify(rollOffers({ seed: "same", leg, upgrades: [] }, CONTENT, TABLE, 0)),
    );
    expect(new Set(legs).size).toBeGreaterThan(1);
  });

  it("names each roll's stream after the run's seed, the leg and the roll", () => {
    // Saves hold the counter, not a stream position, but a roll must stay the same for a run.
    expect(shopSeed({ seed: "s", leg: 2 }, 0)).toBe("s/leg-2/shop-0");
    expect(shopSeed({ seed: "s", leg: 2 }, 3)).toBe("s/leg-2/shop-3");
  });

  it("picks by rarity weight", () => {
    // One offer from one upgrade of each rarity: each rarity should come up as often as its
    // weight's share, 50, 30, 15 and 5 in 100.
    const one = loadContent(
      RARITIES.map((r) => upgrade(`only-${r}`, r)),
      UPGRADE_FACTORIES,
    );
    const table = { ...TABLE, offers: 1, staples: [] };
    const counts: Record<string, number> = {};
    const runs = 8000;
    for (let i = 0; i < runs; i++) {
      const [id] = rollOffers({ seed: `w${i}`, leg: 1, upgrades: [] }, one, table, 0);
      counts[id ?? "none"] = (counts[id ?? "none"] ?? 0) + 1;
    }
    const share = (r: Rarity): number => (counts[`only-${r}`] ?? 0) / runs;
    // Within 2 points of each weight's share.
    for (const [r, want] of [
      ["common", 0.5],
      ["uncommon", 0.3],
      ["rare", 0.15],
      ["legendary", 0.05],
    ] as const) {
      expect(Math.abs(share(r) - want), r).toBeLessThan(0.02);
    }
    expect(counts.none).toBeUndefined();
  });

  it("draws the rarity first, so a rarity with more upgrades comes up no more often", () => {
    // Six commons and one of each other rarity: per upgrade, the commons would take 300 of 350
    // parts. Drawn by rarity, they still take the common's weight's share, 50 in 100.
    const many = loadContent(
      [
        ...["a", "b", "c", "d", "e", "f"].map((n) => upgrade(`common-${n}`, "common")),
        upgrade("only-uncommon", "uncommon"),
        upgrade("only-rare", "rare"),
        upgrade("only-legendary", "legendary"),
      ],
      UPGRADE_FACTORIES,
    );
    const table = { ...TABLE, offers: 1, staples: [] };
    const counts: Record<string, number> = {};
    const runs = 8000;
    for (let i = 0; i < runs; i++) {
      const [id] = rollOffers({ seed: `m${i}`, leg: 1, upgrades: [] }, many, table, 0);
      counts[id ?? "none"] = (counts[id ?? "none"] ?? 0) + 1;
    }
    const commons = Object.entries(counts).filter(([id]) => id.startsWith("common-"));
    const share = (n: number) => n / runs;
    expect(Math.abs(share(commons.reduce((sum, [, n]) => sum + n, 0)) - 0.5)).toBeLessThan(0.02);
    expect(Math.abs(share(counts["only-uncommon"] ?? 0) - 0.3)).toBeLessThan(0.02);
    expect(Math.abs(share(counts["only-rare"] ?? 0) - 0.15)).toBeLessThan(0.02);
    expect(Math.abs(share(counts["only-legendary"] ?? 0) - 0.05)).toBeLessThan(0.02);
    // Within the rarity, each common as likely as the others: 50 in 600 each.
    expect(commons).toHaveLength(6);
    for (const [id, n] of commons) expect(Math.abs(share(n) - 0.5 / 6), id).toBeLessThan(0.015);
  });

  it("gives each rarity its weight's share of a pick, shared out again when one runs dry", () => {
    const pool = CONTENT.ofKind("upgrade").filter((d) => !d.id.startsWith("staple"));
    expect(rarityChances(pool, TABLE)).toEqual({
      common: 0.5,
      uncommon: 0.3,
      rare: 0.15,
      legendary: 0.05,
    });
    // No rare left: the others share its 15 by their weights.
    const noRare = pool.filter((d) => d.rarity !== "rare");
    expect(rarityChances(noRare, TABLE)).toEqual({
      common: 50 / 85,
      uncommon: 30 / 85,
      legendary: 5 / 85,
    });
    // A rarity weighted 0 never comes up, and nothing left means no chances.
    const noCommon = { ...TABLE, weights: { ...TABLE.weights, common: 0 } };
    expect(Object.keys(rarityChances(pool, noCommon))).toEqual(["uncommon", "rare", "legendary"]);
    expect(rarityChances([], TABLE)).toEqual({});
  });

  it("rolls the game's own counter by the game's weights", () => {
    // The first pick of a fresh counter in the game: each rarity at its weight's share.
    const table = { ...SHOP, offers: 1 };
    const total = RARITIES.reduce((sum, r) => sum + SHOP.weights[r], 0);
    const counts: Partial<Record<Rarity, number>> = {};
    const runs = 6000;
    for (let i = 0; i < runs; i++) {
      const [id] = rollOffers({ seed: `g${i}`, leg: 1, upgrades: [] }, GAME_CONTENT, table, 0);
      const rarity = GAME_CONTENT.get(id ?? "").rarity;
      counts[rarity] = (counts[rarity] ?? 0) + 1;
    }
    for (const rarity of RARITIES) {
      const want = SHOP.weights[rarity] / total;
      expect(Math.abs((counts[rarity] ?? 0) / runs - want), rarity).toBeLessThan(0.02);
    }
  });

  it("never offers a rarity weighted 0", () => {
    const table = { ...TABLE, weights: { ...TABLE.weights, common: 0, legendary: 0 } };
    for (let i = 0; i < 200; i++) {
      const offers = rollOffers({ seed: `z${i}`, leg: 1, upgrades: [] }, CONTENT, table, 0);
      expect(offers.sort()).toEqual(["rare-a", "uncommon-a"]);
    }
  });

  it("never offers a staple, an owned upgrade, or the same upgrade twice", () => {
    for (let i = 0; i < 300; i++) {
      const owned = i % 2 === 0 ? ["common-a", "rare-a"] : [];
      const offers = rollOffers(
        { seed: `d${i}`, leg: 1 + (i % 5), upgrades: owned },
        CONTENT,
        TABLE,
        i % 4,
      );
      expect(new Set(offers).size).toBe(offers.length);
      for (const id of offers) {
        expect(id.startsWith("staple")).toBe(false);
        expect(owned).not.toContain(id);
      }
      expect(offers).toHaveLength(3);
    }
  });

  it("offers fewer when fewer can be offered, and none once the player owns them all", () => {
    expect(
      [...(inShop(0, ["common-a", "common-b", "uncommon-a"]).shop?.offers ?? [])].sort(),
    ).toEqual(["legendary-a", "rare-a"]);
    const all = ["common-a", "common-b", "uncommon-a", "rare-a", "legendary-a"];
    expect(inShop(0, all, "shop", { ...TABLE, slots: 9 }).shop).toEqual({ offers: [], rerolls: 0 });
  });

  it("rolls as many offers as the table says", () => {
    expect(inShop(0, [], "shop", { ...TABLE, offers: 1 }).shop?.offers).toHaveLength(1);
    expect(inShop(0, [], "shop", { ...TABLE, offers: 5 }).shop?.offers).toHaveLength(5);
    expect(inShop(0, [], "shop", { ...TABLE, offers: 0 }).shop?.offers).toEqual([]);
  });

  it("opens with no rerolls and closes again, and doesn't open for a run that is over", () => {
    const run = inShop(10);
    expect(run.shop?.rerolls).toBe(0);
    expect(closeShop(run).shop).toBeNull();
    expect(shopAct(closeShop(run), { type: "reroll" }, CONTENT, TABLE)).toEqual(refused("closed"));
    expect(() => openShop({ ...run, status: "lost" }, CONTENT, TABLE)).toThrow(/over/);
  });
});

describe("buying", () => {
  it("takes an offer's price by its rarity, puts it in a slot and empties its place", () => {
    const run = inShop(100);
    const offers = run.shop?.offers ?? [];
    const id = offers[1] ?? "";
    const price = TABLE.prices[CONTENT.get(id).rarity];
    const after = act(run, buyOffer(1));
    expect(after.gold).toBe(100 - price);
    expect(after.upgrades).toEqual([id]);
    expect(after.shop?.offers).toEqual([offers[0], null, offers[2]]);
    expect(after.shop?.rerolls).toBe(0);
  });

  it("sells for exactly the gold the player has, down to 0", () => {
    const run = inShop(15);
    const after = act(run, buyStaple("staple-a"));
    expect(after.gold).toBe(0);
    expect(after.upgrades).toEqual(["staple-a"]);
  });

  it("refuses when the player is one gold short, and changes nothing", () => {
    const run = inShop(14);
    expect(shopAct(run, buyStaple("staple-a"), CONTENT, TABLE)).toEqual(refused("gold"));
    const cheapest = Math.min(
      ...(run.shop?.offers ?? []).map((id) => TABLE.prices[CONTENT.get(id ?? "").rarity]),
    );
    const poor = inShop(cheapest - 1);
    for (let i = 0; i < 3; i++) {
      expect(shopAct(poor, buyOffer(i), CONTENT, TABLE)).toEqual(refused("gold"));
    }
  });

  it("refuses when every slot is taken, whatever the gold", () => {
    const full = inShop(1000, ["staple-a", "staple-b", "staple-a"]);
    expect(full.upgrades).toHaveLength(TABLE.slots);
    expect(shopAct(full, buyOffer(0), CONTENT, TABLE)).toEqual(refused("slots"));
    expect(shopAct(full, buyStaple("staple-b"), CONTENT, TABLE)).toEqual(refused("slots"));
    // One slot fewer and it sells.
    expect(act(inShop(1000, ["staple-a", "staple-b"]), buyOffer(0)).upgrades).toHaveLength(3);
  });

  it("refuses an offer already bought, and anything not for sale", () => {
    const run = act(inShop(100), buyOffer(0));
    expect(shopAct(run, buyOffer(0), CONTENT, TABLE)).toEqual(refused("sold"));
    expect(shopAct(run, buyOffer(3), CONTENT, TABLE)).toEqual(refused("unknown"));
    expect(shopAct(run, buyOffer(-1), CONTENT, TABLE)).toEqual(refused("unknown"));
    expect(shopAct(run, buyOffer(0.5), CONTENT, TABLE)).toEqual(refused("unknown"));
    expect(shopAct(run, buyStaple("common-a"), CONTENT, TABLE)).toEqual(refused("unknown"));
    // An upgrade the player has can't be bought again, even if a counter offered it.
    const odd: RunState = { ...run, shop: { offers: [run.upgrades[0] ?? ""], rerolls: 0 } };
    expect(shopAct(odd, buyOffer(0), CONTENT, TABLE)).toEqual(refused("owned"));
  });

  it("keeps staples in stock, and they stack", () => {
    let run = inShop(100);
    run = act(run, buyStaple("staple-b"));
    run = act(run, buyStaple("staple-b"));
    expect(run.gold).toBe(100 - 9 - 9);
    expect(run.upgrades).toEqual(["staple-b", "staple-b"]);
    expect(shopView(run, CONTENT, TABLE)?.staples.map((s) => s.id)).toEqual([
      "staple-a",
      "staple-b",
    ]);
    // Each copy is its own effect.
    expect(upgradeEffects(run.upgrades, CONTENT).map((e) => e.id)).toEqual([
      "staple-b",
      "staple-b#2",
    ]);
  });
});

describe("rerolling", () => {
  it("costs more with each reroll in a visit, and starts again at the next visit", () => {
    let run = inShop(100);
    const costs: number[] = [];
    for (let i = 0; i < 4; i++) {
      const before = run.gold;
      run = act(run, { type: "reroll" });
      costs.push(before - run.gold);
    }
    expect(costs).toEqual([4, 7, 10, 13]);
    expect(run.shop?.rerolls).toBe(4);
    expect(rerollCost(TABLE, 4)).toBe(16);
    // The next visit, before the third leg, starts at the base again.
    const next = openShop({ ...closeShop(run), leg: 2 }, CONTENT, TABLE);
    expect(next.shop?.rerolls).toBe(0);
    expect(act(next, { type: "reroll" }).gold).toBe(run.gold - 4);
  });

  it("rolls a new counter from the next roll's stream, without what the player bought", () => {
    let run = inShop(200, [], "reroll");
    const bought = run.shop?.offers[0] ?? "";
    run = act(run, buyOffer(0));
    run = act(run, { type: "reroll" });
    expect(run.shop?.offers).toEqual(rollOffers(run, CONTENT, TABLE, 1));
    expect(run.shop?.offers).not.toContain(bought);
    expect(run.shop?.offers).not.toContain(null);
    expect(run.shop?.offers).toHaveLength(3);
  });

  it("refuses when the player can't pay, and changes nothing; exactly the cost is enough", () => {
    const run = act(inShop(4 + 6), { type: "reroll" });
    // 6 left, and the second reroll costs 7.
    expect(run.gold).toBe(6);
    expect(shopAct(run, { type: "reroll" }, CONTENT, TABLE)).toEqual(refused("gold"));
    expect(shopView(run, CONTENT, TABLE)?.reroll).toEqual({ cost: 7, blocked: "gold" });
    const exact = act(inShop(4 + 7), { type: "reroll" });
    expect(act(exact, { type: "reroll" }).gold).toBe(0);
  });

  it("stops at the most rerolls a save holds, so the run can always be saved", () => {
    // One reroll short of the most, with gold to spare. No hazards, so the run reads back as is.
    const open = { ...inShop(WALLET_MAX), hazards: [] };
    const near: RunState = {
      ...open,
      shop: { offers: open.shop?.offers ?? [], rerolls: MAX_REROLLS - 1 },
    };
    const run = act(near, { type: "reroll" });
    expect(run.shop?.rerolls).toBe(MAX_REROLLS);
    expect(shopAct(run, { type: "reroll" }, CONTENT, TABLE)).toEqual(refused("rerolls"));
    expect(shopView(run, CONTENT, TABLE)?.reroll.blocked).toBe("rerolls");
    // The run at the most still saves and reads back.
    expect(decodeRunSave(encodeRunSave({ run, leg: null }), LADDER).run).toEqual(run);
  });
});

describe("a saved shop", () => {
  it("refuses more upgrades than the table has slots, and a counter longer than it rolls", () => {
    const run = inShop(0, ["staple-a", "staple-a", "staple-b"]);
    expect(run.upgrades).toHaveLength(TABLE.slots);
    expect(run.shop?.offers).toHaveLength(TABLE.offers);
    expect(() => assertShopContent(run, CONTENT, TABLE)).not.toThrow();
    const more = { ...run, upgrades: [...run.upgrades, "staple-b"] };
    expect(() => assertShopContent(more, CONTENT, TABLE)).toThrow(/4 upgrades, but only 3 slots/);
    // The same run is fine for a table with a slot more.
    expect(() => assertShopContent(more, CONTENT, { ...TABLE, slots: 4 })).not.toThrow();
    const longer = { ...run, shop: { offers: [...(run.shop?.offers ?? []), null], rerolls: 0 } };
    expect(() => assertShopContent(longer, CONTENT, TABLE)).toThrow(
      /4 places, but the shop rolls 3/,
    );
    expect(() => assertShopContent(longer, CONTENT, { ...TABLE, offers: 4 })).not.toThrow();
  });
});

describe("selling", () => {
  it("gives back the table's share of the price, rounded down, and frees the slot", () => {
    let run = inShop(0, ["staple-a", "rare-a", "staple-b"]);
    run = act(run, { type: "sell", slot: 1 });
    expect(run.gold).toBe(25);
    expect(run.upgrades).toEqual(["staple-a", "staple-b"]);
    // 15 × 0.5 is 7.5, which gives 7.
    run = act(run, { type: "sell", slot: 0 });
    expect(run.gold).toBe(25 + 7);
    expect(refundOf("staple-b", CONTENT, TABLE)).toBe(4);
    expect(refundOf("legendary-a", CONTENT, { ...TABLE, sellBack: 0.25 })).toBe(20);
    expect(refundOf("legendary-a", CONTENT, { ...TABLE, sellBack: 0 })).toBe(0);
  });

  it("frees a slot to buy into when every slot was taken", () => {
    let run = inShop(30, ["staple-a", "staple-b", "rare-a"]);
    expect(shopAct(run, buyStaple("staple-b"), CONTENT, TABLE)).toEqual(refused("slots"));
    run = act(run, { type: "sell", slot: 2 });
    expect(run.gold).toBe(55);
    run = act(run, buyStaple("staple-b"));
    expect(run.gold).toBe(46);
    expect(run.upgrades).toEqual(["staple-a", "staple-b", "staple-b"]);
  });

  it("puts a sold upgrade back among what can be rolled", () => {
    // Owning everything but one, the counter offers only that one.
    const others = ["common-a", "common-b", "uncommon-a", "legendary-a"];
    const table = { ...TABLE, slots: 9 };
    let run = inShop(100, [...others, "rare-a"], "shop", table);
    expect(run.shop?.offers).toEqual([]);
    run = act(run, { type: "sell", slot: 4 }, table);
    run = act(run, { type: "reroll" }, table);
    expect(run.shop?.offers).toEqual(["rare-a"]);
  });

  it("drops the sold upgrade's state slot, so one bought again starts afresh", () => {
    // Spare Flight keeps a count of the darts it added: say one, left from an earlier leg.
    const owned: RunState = {
      ...inShop(100, ["spare-flight"], "shop", SHOP),
      effects: { "spare-flight": 1, "run-own": 7 },
    };
    const sold = shopActOf(owned, { type: "sell", slot: 0 });
    expect(sold.effects).toEqual({ "run-own": 7 });
    // Bought again from the counter, it has no slot, so its next leg starts it from 0.
    const offered = { ...sold, shop: { offers: ["spare-flight"], rerolls: 0 } };
    const bought = shopActOf(offered, buyOffer(0));
    expect(bought.upgrades).toEqual(["spare-flight"]);
    expect(bought.effects).toEqual({ "run-own": 7 });
    const pipeline = createPipeline(upgradeEffects(bought.upgrades, GAME_CONTENT));
    expect(pipeline.initialStates(bought.effects)).toEqual({ "spare-flight": 0 });
  });

  it("moves the slots of the copies after a sold staple down, so they match the copies left", () => {
    const run: RunState = {
      ...inShop(0, ["staple-a", "rare-a", "staple-a", "staple-a"]),
      effects: {
        "staple-a": "first",
        "rare-a": "rare",
        "staple-a#2": "second",
        "staple-a#3": "third",
        "run-own": 7,
      },
    };
    // The second copy sold: the third becomes the second.
    const middle = act(run, { type: "sell", slot: 2 });
    expect(middle.upgrades).toEqual(["staple-a", "rare-a", "staple-a"]);
    expect(middle.effects).toEqual({
      "staple-a": "first",
      "rare-a": "rare",
      "staple-a#2": "third",
      "run-own": 7,
    });
    // The first copy sold: the others move down one each.
    const first = act(run, { type: "sell", slot: 0 });
    expect(first.effects).toEqual({
      "rare-a": "rare",
      "staple-a": "second",
      "staple-a#2": "third",
      "run-own": 7,
    });
    // Every time, the upgrades' slots are those of the upgrades left.
    for (const sold of [middle, first, act(run, { type: "sell", slot: 1 })]) {
      expect(
        Object.keys(sold.effects)
          .filter((id) => id !== "run-own")
          .sort(),
      ).toEqual(upgradeSlotIds(sold.upgrades).sort());
    }
    // A run with no slots yet, the upgrades bought this visit, keeps none.
    expect(act(inShop(0, ["staple-a", "staple-a"]), { type: "sell", slot: 0 }).effects).toEqual({});
  });

  it("refuses a slot the player doesn't have, and stops at the wallet's top", () => {
    const run = inShop(0, ["staple-a"]);
    expect(shopAct(run, { type: "sell", slot: 1 }, CONTENT, TABLE)).toEqual(refused("unknown"));
    expect(shopAct(run, { type: "sell", slot: -1 }, CONTENT, TABLE)).toEqual(refused("unknown"));
    const rich = { ...run, gold: WALLET_MAX - 2 };
    expect(act(rich, { type: "sell", slot: 0 }).gold).toBe(WALLET_MAX);
  });
});

describe("the shop as the player sees it", () => {
  it("prices everything, and says why what can't be bought can't", () => {
    let run = inShop(25, ["staple-a"], "view");
    run = { ...run, shop: { offers: ["common-a", "rare-a", null], rerolls: 2 } };
    expect(shopView(run, CONTENT, TABLE)).toEqual({
      gold: 25,
      slots: { used: 1, total: 3 },
      offers: [
        {
          id: "common-a",
          name: "COMMON-A",
          description: "The common upgrade common-a.",
          rarity: "common",
          price: 20,
          blocked: null,
        },
        {
          id: "rare-a",
          name: "RARE-A",
          description: "The rare upgrade rare-a.",
          rarity: "rare",
          price: 50,
          blocked: "gold",
        },
        null,
      ],
      staples: [
        expect.objectContaining({ id: "staple-a", price: 15, blocked: null }),
        expect.objectContaining({ id: "staple-b", price: 9, blocked: null }),
      ],
      owned: [
        {
          id: "staple-a",
          name: "STAPLE-A",
          description: "The common upgrade staple-a.",
          rarity: "common",
          refund: 7,
        },
      ],
      reroll: { cost: 10, blocked: null },
    });
    const full = { ...run, upgrades: ["staple-a", "staple-a", "staple-a"] };
    expect(shopView(full, CONTENT, TABLE)?.offers[0]?.blocked).toBe("slots");
    expect(shopView(closeShop(run), CONTENT, TABLE)).toBeNull();
  });
});

describe("upgrades as effects", () => {
  it("builds one effect per upgrade, and refuses content that isn't an upgrade", () => {
    expect(upgradeEffects([], CONTENT)).toEqual([]);
    expect(
      upgradeEffects(["staple-a", "rare-a", "staple-a", "staple-a"], CONTENT).map((e) => e.id),
    ).toEqual(["staple-a", "rare-a", "staple-a#2", "staple-a#3"]);
    expect(() => upgradeEffects(["no-such-thing"], CONTENT)).toThrow(/isn't an upgrade/);
  });
});

describe("the game's shop", () => {
  it("rolls its counter from the game's own upgrades, by the game's table", () => {
    const run = openShop({ ...inShop(0), shop: null }, GAME_CONTENT, SHOP);
    expect(run.shop?.offers).toHaveLength(SHOP.offers);
    for (const id of run.shop?.offers ?? []) {
      expect(GAME_CONTENT.get(id ?? "").kind).toBe("upgrade");
      expect(SHOP.staples.map((s) => s.id)).not.toContain(id);
    }
  });
});
