import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { type ContentRegistry, loadContent } from "../content/registry";
import { type ContentDef, RARITIES, type Rarity, type Trait } from "../content/schema";
import { assertShopTable, SHOP, type ShopTable } from "../content/shop";
import { PLAIN_GEAR } from "../content/styles";
import { UPGRADE_FACTORIES } from "../content/upgrade-factories";
import { createPipeline } from "../effects/pipeline";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { WALLET_MAX } from "./economy";
import { MAX_REROLLS, type RunState, startRun } from "./run";
import { decodeRunSave, encodeRunSave } from "./save";
import { setProgress } from "./sets";
import {
  assertShopContent,
  closeShop,
  type Owned,
  offerPool,
  openShop,
  priceOf,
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

/** An upgrade of `rarity` with three levels: factors 0.9, 0.8 and 0.7. */
function levelled(id: string, rarity: Rarity): ContentDef {
  return {
    ...upgrade(id, rarity),
    effect: { type: "sway-scale", numbers: { factor: 0.9 } },
    levels: [
      { description: `${id} at level 2.`, numbers: { factor: 0.8 } },
      { description: `${id} at level 3.`, numbers: { factor: 0.7 } },
    ],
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

/** The same with an uncommon that has levels. */
const LEVELLED: ContentRegistry = loadContent(
  [...CONTENT.all, levelled("grower", "uncommon")],
  UPGRADE_FACTORIES,
);

/** Round numbers, so each rule's arithmetic shows. */
const TABLE: ShopTable = {
  offers: 3,
  weights: { common: 50, uncommon: 30, rare: 15, legendary: 5 },
  setWeight: 3,
  prices: { common: 20, uncommon: 30, rare: 50, legendary: 80 },
  levelStep: 0.5,
  reroll: { base: 4, step: 3 },
  sellBack: 0.5,
  staples: [
    { id: "staple-a", price: 15 },
    { id: "staple-b", price: 9 },
  ],
};

/** How many upgrades fit in these runs' cases. */
const SLOTS = 3;

const LADDER = PLACEHOLDER_LADDER;

/** Every upgrade of `content`, as unlocked for a run. */
const allOf = (content: ContentRegistry): string[] => content.ofKind("upgrade").map((d) => d.id);

/** `rollOffers` for a run with every upgrade of `content` unlocked. */
const roll = (
  run: Omit<Parameters<typeof rollOffers>[0], "unlocked" | "gear">,
  content: ContentRegistry,
  table: ShopTable,
  n: number,
): string[] =>
  rollOffers({ ...run, unlocked: allOf(content), gear: PLAIN_GEAR }, content, table, n);

/** A run after its first leg won, with `gold` and `upgrades`, in the shop before the second. */
function inShop(
  gold: number,
  upgrades: readonly string[] = [],
  seed = "shop",
  table = TABLE,
  slots = SLOTS,
  content = CONTENT,
): RunState {
  const start = startRun(seed, LADDER);
  const run: RunState = {
    ...start,
    gear: { ...start.gear, slots },
    leg: 1,
    results: [
      { leg: 0, won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null },
    ],
    gold,
    upgrades,
    unlocked: allOf(CONTENT),
  };
  return openShop(run, content, table);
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
      JSON.stringify(roll({ seed: "same", leg, upgrades: [], levels: {} }, CONTENT, TABLE, 0)),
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
      const [id] = roll({ seed: `w${i}`, leg: 1, upgrades: [], levels: {} }, one, table, 0);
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
      const [id] = roll({ seed: `m${i}`, leg: 1, upgrades: [], levels: {} }, many, table, 0);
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
      const [id] = roll(
        { seed: `g${i}`, leg: 1, upgrades: [], levels: {} },
        GAME_CONTENT,
        table,
        0,
      );
      const rarity = GAME_CONTENT.get(id ?? "").rarity;
      counts[rarity] = (counts[rarity] ?? 0) + 1;
    }
    for (const rarity of RARITIES) {
      const want = SHOP.weights[rarity] / total;
      expect(Math.abs((counts[rarity] ?? 0) / runs - want), rarity).toBeLessThan(0.02);
    }
  });

  it("leans towards the sets the player has begun, within a rarity", () => {
    const set = (id: string, rarity: Rarity, ...traits: Trait[]): ContentDef => ({
      ...upgrade(id, rarity),
      traits,
    });
    const content = loadContent(
      [
        ...["a", "b", "c", "d"].map((n) => set(`bull-${n}`, "common", "bull")),
        set("goes", "uncommon", "bull", "gold"),
        set("other", "uncommon", "double"),
        set("rare-one", "rare", "bull"),
      ],
      UPGRADE_FACTORIES,
    );
    const table = { ...TABLE, offers: 1, setWeight: 4 };
    const upgrades = (n: number): string[] =>
      ["a", "b", "c", "d"].slice(0, n).map((c) => `bull-${c}`);
    const near = (got: number, want: number): void =>
      expect(Math.abs(got - want)).toBeLessThan(0.04);
    /** How often the pick is the uncommon that goes with the set, of the picks that are an uncommon. */
    const share = (n: number, over: Partial<ShopTable> = {}, slots = 4): number => {
      let goes = 0;
      let other = 0;
      for (let i = 0; i < 6000; i++) {
        const run = {
          seed: `lean${i}`,
          leg: 1,
          upgrades: upgrades(n),
          levels: {},
          unlocked: allOf(content),
          gear: { ...PLAIN_GEAR, slots },
        };
        const [id] = rollOffers(run, content, { ...table, ...over }, 0);
        if (id === "goes") goes += 1;
        if (id === "other") other += 1;
      }
      // The rarity comes up as often as ever: 30 in 95, or in 45 with no common left.
      near((goes + other) / 6000, n === 4 ? 30 / 45 : 30 / 95);
      return goes / (goes + other);
    };
    // One upgrade is no set yet, and a full one needs nothing more.
    near(share(1), 1 / 2);
    near(share(2), 4 / 5);
    near(share(3), 4 / 5);
    near(share(4), 1 / 2);
    near(share(2, { setWeight: 1 }), 1 / 2);
    // With three slots the first bonus is all there is to get.
    near(share(2, {}, 3), 1 / 2);
  });

  it("never offers a rarity weighted 0", () => {
    const table = { ...TABLE, weights: { ...TABLE.weights, common: 0, legendary: 0 } };
    for (let i = 0; i < 200; i++) {
      const offers = roll({ seed: `z${i}`, leg: 1, upgrades: [], levels: {} }, CONTENT, table, 0);
      expect(offers.sort()).toEqual(["rare-a", "uncommon-a"]);
    }
  });

  it("never offers a staple, an owned upgrade, or the same upgrade twice", () => {
    for (let i = 0; i < 300; i++) {
      const owned = i % 2 === 0 ? ["common-a", "rare-a"] : [];
      const offers = roll(
        { seed: `d${i}`, leg: 1 + (i % 5), upgrades: owned, levels: {} },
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
    expect(inShop(0, all, "shop", TABLE, 9).shop).toEqual({ offers: [], rerolls: 0 });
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
    expect(full.upgrades).toHaveLength(SLOTS);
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

describe("levels", () => {
  /** In the shop with `upgrades` and `levels`, and the levelled upgrade on the counter. */
  const shopWith = (gold: number, upgrades: readonly string[], levels = {}): RunState => ({
    ...inShop(gold, upgrades, "shop", TABLE, SLOTS, LEVELLED),
    unlocked: allOf(LEVELLED),
    levels,
    shop: { offers: ["grower", "rare-a", null], rerolls: 0 },
  });
  const buy = (run: RunState, offer = 0): ShopResult =>
    shopAct(run, buyOffer(offer), LEVELLED, TABLE);
  const bought = (run: RunState): RunState => {
    const result = buy(run);
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return { ...result.run, shop: run.shop };
  };

  const raise = (run: RunState, id = "grower"): ShopResult =>
    shopAct(run, { type: "raise", id }, LEVELLED, TABLE);
  const raised = (run: RunState, id?: string): RunState => {
    const result = raise(run, id);
    if (!result.ok) throw new Error(`refused: ${result.reason}`);
    return result.run;
  };

  it("raises an owned upgrade in the slot it has, as often as the player can pay, for more each time", () => {
    const first = bought(shopWith(200, ["staple-a"]));
    expect(first).toMatchObject({ gold: 170, upgrades: ["staple-a", "grower"], levels: {} });
    // 30, then half of 30 more for each level: 45 and 60.
    const second = raised(first);
    expect(second).toMatchObject({ gold: 125, upgrades: first.upgrades, levels: { grower: 2 } });
    const third = raised(second);
    expect(third).toMatchObject({ gold: 65, upgrades: first.upgrades, levels: { grower: 3 } });
    // It takes nothing else from the shop.
    expect(third.shop?.rerolls).toBe(0);
    expect(third.shop?.offers.slice(1)).toEqual(first.shop?.offers.slice(1));
    expect(raise(third)).toEqual(refused("owned"));
  });

  it("raises with every slot taken, because it needs none, but never without the gold", () => {
    const full = shopWith(45, ["staple-a", "grower", "staple-b"]);
    expect(full.upgrades).toHaveLength(SLOTS);
    expect(buy(full, 1)).toEqual(refused("slots"));
    expect(raised(full)).toMatchObject({ gold: 0, levels: { grower: 2 } });
    expect(raise({ ...full, gold: 44 })).toEqual(refused("gold"));
  });

  it("raises nothing that isn't owned or has no levels, and nothing with the shop shut", () => {
    const run = shopWith(500, ["staple-a", "rare-a", "grower"]);
    expect(raise(run, "common-a")).toEqual(refused("unknown"));
    expect(raise(run, "nothing")).toEqual(refused("unknown"));
    expect(raise(run, "rare-a")).toEqual(refused("owned"));
    expect(raise(run, "staple-a")).toEqual(refused("owned"));
    // Nor does a staple the content has given levels: its copies stack instead.
    const table = { ...TABLE, staples: [{ id: "grower", price: 30 }] };
    const staple = shopAct(run, { type: "raise", id: "grower" }, LEVELLED, table);
    expect(staple).toEqual(refused("owned"));
    const bare = { ...run, shop: { offers: [null], rerolls: 0 } };
    expect(shopView(bare, LEVELLED, table)?.owned[2]?.raise).toBeNull();
    expect(raise({ ...run, shop: null })).toEqual(refused("closed"));
  });

  it("still sells the next level from a counter rolled before levels were raised in the case", () => {
    const old = shopWith(200, ["staple-a", "grower", "staple-b"], { grower: 2 });
    expect(() => assertShopContent(old, LEVELLED, TABLE)).not.toThrow();
    // Bought there, or raised in the case: the same, and it is off the counter.
    const there = buy(old);
    const inCase = raise(old);
    expect(there).toEqual(inCase);
    expect(there).toMatchObject({
      ok: true,
      run: { gold: 140, levels: { grower: 3 }, shop: { offers: [null, "rare-a", null] } },
    });
    if (!inCase.ok) throw new Error("refused");
    expect(() => assertShopContent(inCase.run, LEVELLED, TABLE)).not.toThrow();
    // An upgrade without levels can't be bought twice.
    expect(buy(shopWith(200, ["rare-a"]), 1)).toEqual(refused("owned"));
    // With the gold for it, a full case is no reason not to.
    expect(shopView(old, LEVELLED, TABLE)?.offers.map((o) => o?.blocked)).toEqual([
      null,
      "slots",
      undefined,
    ]);
  });

  it("gives back its share of every level paid for when the upgrade is sold, and forgets the levels", () => {
    // 30 + 45 + 60 is 135, and half of it, rounded down, is 67.
    const run = shopWith(0, ["staple-a", "grower"], { grower: 3 });
    const sold = shopAct(run, { type: "sell", slot: 1 }, LEVELLED, TABLE);
    expect(sold).toMatchObject({ ok: true, run: { gold: 67, upgrades: ["staple-a"], levels: {} } });
    expect(refundOf("grower", LEVELLED, TABLE)).toBe(15);
    expect(refundOf("grower", LEVELLED, TABLE, 2)).toBe(37);
    // Selling another upgrade leaves the level alone.
    const other = shopAct(run, { type: "sell", slot: 0 }, LEVELLED, TABLE);
    expect(other).toMatchObject({ ok: true, run: { upgrades: ["grower"], levels: { grower: 3 } } });
    // Buying and selling never makes gold, at any level.
    for (const id of ["grower", "rare-a"]) {
      let paid = 0;
      for (let level = 1; level <= 3; level++) {
        paid += priceOf(id, LEVELLED, TABLE, level);
        expect(refundOf(id, LEVELLED, TABLE, level)).toBeLessThan(paid);
      }
    }
  });

  it("never rolls an upgrade the player owns, at any level", () => {
    for (let i = 0; i < 200; i++) {
      const run = { seed: `once${i}`, leg: 1, upgrades: ["grower"], levels: {} };
      const offers = roll(run, LEVELLED, { ...TABLE, offers: 6 }, 0);
      expect(offers).not.toContain("grower");
      expect(offers).toHaveLength(5);
      expect(new Set(offers).size).toBe(5);
    }
    const pawned = { seed: "once", leg: 1, upgrades: [], levels: {} };
    expect(roll(pawned, LEVELLED, { ...TABLE, offers: 6 }, 0)).toContain("grower");
  });

  it("plays an upgrade with the numbers of the level it has", () => {
    const amplitude = (levels: Record<string, number>): number => {
      const pipeline = createPipeline(upgradeEffects(["grower"], LEVELLED, levels));
      return pipeline.throwParams(DEFAULT_THROW_PARAMS, {}, null).sway.amplitudeMm;
    };
    const base = DEFAULT_THROW_PARAMS.sway.amplitudeMm;
    expect(amplitude({})).toBeCloseTo(base * 0.9, 9);
    expect(amplitude({ grower: 2 })).toBeCloseTo(base * 0.8, 9);
    expect(amplitude({ grower: 3 })).toBeCloseTo(base * 0.7, 9);
    expect(() => amplitude({ grower: 4 })).toThrow(RangeError);
  });

  it("shows the level each offer gives and each upgrade has, with what it does there", () => {
    const run = shopWith(200, ["grower"], { grower: 2 });
    const view = shopView(run, LEVELLED, TABLE);
    expect(view?.offers[0]).toMatchObject({
      level: 3,
      maxLevel: 3,
      price: 60,
      description: "grower at level 3.",
    });
    expect(view?.offers[1]).toMatchObject({ level: 1, maxLevel: 1, price: 50 });
    expect(view?.owned[0]).toMatchObject({
      level: 2,
      maxLevel: 3,
      refund: 37,
      description: "grower at level 2.",
      raise: { level: 3, description: "grower at level 3.", price: 60, blocked: null },
    });
    const owned = (gold: number, level: number) =>
      shopView(
        { ...shopWith(gold, ["grower"], { grower: level }), shop: { offers: [null], rerolls: 0 } },
        LEVELLED,
        TABLE,
      )?.owned[0];
    expect(owned(59, 2)?.raise).toMatchObject({ price: 60, blocked: "gold" });
    expect(owned(500, 3)?.raise).toBeNull();
  });

  it("refuses a saved level the upgrade doesn't have, and an offer past its top", () => {
    const run = shopWith(0, ["grower", "staple-a"], { grower: 2 });
    const check = (changed: Partial<RunState>) => () =>
      assertShopContent({ ...run, ...changed }, LEVELLED, TABLE);
    expect(check({})).not.toThrow();
    expect(check({ levels: { grower: 3 } })).toThrow(/offers grower/);
    expect(check({ levels: { grower: 4 }, shop: null })).toThrow(/level 4 of 3/);
    expect(check({ levels: { "staple-a": 2 } })).toThrow(/level 2 of 1/);
  });
});

describe("what the counter can offer", () => {
  it("is every upgrade but the staples, those owned and those never rolled", () => {
    const ids = (run: Partial<Owned>, table = TABLE) =>
      offerPool(
        { upgrades: [], levels: {}, unlocked: allOf(LEVELLED), gear: PLAIN_GEAR, ...run },
        LEVELLED,
        table,
      ).map((d) => d.id);
    const all = ["common-a", "common-b", "uncommon-a", "rare-a", "legendary-a", "grower"];
    expect(ids({})).toEqual(all);
    expect(ids({ upgrades: ["rare-a", "grower"], levels: { grower: 2 } })).toEqual(
      all.filter((id) => id !== "rare-a" && id !== "grower"),
    );
    expect(ids({}, { ...TABLE, weights: { ...TABLE.weights, common: 0 } })).toEqual(all.slice(2));
  });

  it("leaves out what needs more darts than the run's style throws", () => {
    const offered = (table: ShopTable, darts: number) => {
      const run = { upgrades: [], levels: {}, unlocked: allOf(GAME_CONTENT) };
      const pool = offerPool({ ...run, gear: { ...PLAIN_GEAR, darts } }, GAME_CONTENT, table);
      return pool.map((d) => d.id);
    };
    // Two darts are never a single, a double and a treble. Nothing else is missing.
    expect(offered(SHOP, 3)).toContain("shanghai");
    expect(offered(SHOP, 2)).toEqual(offered(SHOP, 3).filter((id) => id !== "shanghai"));
    expect(offered({ ...SHOP, leastDarts: {} }, 2)).toContain("shanghai");
    const wrong = { ...SHOP, leastDarts: { nothing: 3, shanghai: 0 } };
    expect(() => assertShopTable(wrong, GAME_CONTENT)).toThrow(
      /nothing is no upgrade[\s\S]*shanghai/,
    );
  });

  it("is only what was unlocked when the run started, on every counter the run rolls", () => {
    const unlocked = ["common-a", "rare-a", "staple-a"];
    const run = { ...inShop(500), unlocked };
    expect(offerPool(run, CONTENT, TABLE).map((d) => d.id)).toEqual(["common-a", "rare-a"]);
    const seen = new Set<string>();
    for (let n = 0; n < 50; n++) {
      const offers = rollOffers({ ...run, seed: `locked-${n}` }, CONTENT, TABLE, 0);
      // Two upgrades can't fill three places, and a locked one never fills the third.
      expect(offers).toHaveLength(2);
      for (const id of offers) seen.add(id);
    }
    expect([...seen].sort()).toEqual(["common-a", "rare-a"]);
    const rerolled = shopAct(openShop(run, CONTENT, TABLE), { type: "reroll" }, CONTENT, TABLE);
    expect(rerolled.ok && rerolled.run.shop?.offers.filter((o) => o !== null).sort()).toEqual([
      "common-a",
      "rare-a",
    ]);
    // A staple is always there, whatever is unlocked.
    const staple = shopAct(run, { type: "buy", item: { staple: "staple-b" } }, CONTENT, TABLE);
    expect(staple).toMatchObject({ ok: true, run: { upgrades: ["staple-b"] } });
  });

  it("refuses a saved run that owns or is offered what it hasn't unlocked, or unlocked no upgrade", () => {
    const run = { ...inShop(0, ["common-a", "staple-b"]), unlocked: ["common-a", "rare-a"] };
    const check = (changed: Partial<RunState>) => () =>
      assertShopContent(
        { ...run, shop: { offers: ["rare-a"], rerolls: 0 }, ...changed },
        CONTENT,
        TABLE,
      );
    expect(check({})).not.toThrow();
    expect(check({ upgrades: ["common-b"] })).toThrow(/owns common-b, which it hasn't unlocked/);
    expect(check({ shop: { offers: ["common-b"], rerolls: 0 } })).toThrow(
      /offers common-b, which the run hasn't unlocked/,
    );
    expect(check({ unlocked: [...run.unlocked, "nothing"] })).toThrow(/unlocked nothing/);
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
    expect(run.shop?.offers).toEqual(roll(run, CONTENT, TABLE, 1));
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
    // One reroll short of the most, with gold to spare. No hazards, as before there were any.
    const open = { ...inShop(WALLET_MAX), hazards: [], deal: null };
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
  it("refuses more upgrades than the run has slots, and a counter longer than it rolls", () => {
    const run = inShop(0, ["staple-a", "staple-a", "staple-b"]);
    expect(run.upgrades).toHaveLength(SLOTS);
    expect(run.shop?.offers).toHaveLength(TABLE.offers);
    expect(() => assertShopContent(run, CONTENT, TABLE)).not.toThrow();
    const more = { ...run, upgrades: [...run.upgrades, "staple-b"] };
    expect(() => assertShopContent(more, CONTENT, TABLE)).toThrow(/4 upgrades, but only 3 slots/);
    // The same upgrades are fine for a run with a slot more.
    const roomier = { ...more, gear: { ...more.gear, slots: 4 } };
    expect(() => assertShopContent(roomier, CONTENT, TABLE)).not.toThrow();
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
    let run = inShop(100, [...others, "rare-a"], "shop", TABLE, 9);
    expect(run.shop?.offers).toEqual([]);
    run = act(run, { type: "sell", slot: 4 });
    run = act(run, { type: "reroll" });
    expect(run.shop?.offers).toEqual(["rare-a"]);
  });

  it("drops the sold upgrade's state slot, so one bought again starts afresh", () => {
    // Spare Flight keeps a count of the darts it added: say one, left from an earlier leg.
    const owned: RunState = {
      ...inShop(100, ["spare-flight"], "shop", SHOP, SLOTS, GAME_CONTENT),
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
          level: 1,
          maxLevel: 1,
          traits: [],
          price: 20,
          blocked: null,
        },
        {
          id: "rare-a",
          name: "RARE-A",
          description: "The rare upgrade rare-a.",
          rarity: "rare",
          level: 1,
          maxLevel: 1,
          traits: [],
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
          level: 1,
          maxLevel: 1,
          traits: [],
          refund: 7,
          raise: null,
        },
      ],
      sets: setProgress([], CONTENT, 3),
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
    const run = openShop(
      { ...inShop(0), unlocked: allOf(GAME_CONTENT), shop: null },
      GAME_CONTENT,
      SHOP,
    );
    expect(run.shop?.offers).toHaveLength(SHOP.offers);
    for (const id of run.shop?.offers ?? []) {
      expect(GAME_CONTENT.get(id ?? "").kind).toBe("upgrade");
      expect(SHOP.staples.map((s) => s.id)).not.toContain(id);
    }
  });
});
