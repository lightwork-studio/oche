import type { ContentRegistry } from "./registry";
import { RARITIES, type Rarity } from "./schema";

/**
 * The shop's numbers: how many offers it rolls and how, what things cost, what a reroll costs, what
 * selling gives back. All of it is data in one table (how many upgrades fit is the run's own,
 * `content/styles.ts`),
 * so tuning changes numbers here and no code. The rules that read it are in
 * `run/shop.ts`.
 *
 * Prices, weights and the shares can change under a saved run. Fewer `offers`, or a
 * staple taken off the list can make saves unreadable, so they need a new save version with a
 * migration (docs/plan.md, "What a save is checked against").
 */
export interface ShopTable {
  /** Random offers on the counter each visit, rolled by rarity. */
  readonly offers: number;
  /**
   * The weight of each rarity in a roll. Each pick draws a rarity first, by these weights among the
   * rarities that still have an upgrade to offer, then one of that rarity's upgrades, each as likely
   * as the others. So a rarity's chance is its weight's share, however many upgrades it has: adding
   * a common doesn't make the rares rarer. A rarity at 0 is never offered.
   */
  readonly weights: Readonly<Record<Rarity, number>>;
  /**
   * How many times as likely as another of its rarity an upgrade the player owns is to be picked,
   * while it has a level left to buy. A whole number from 1. With a large pool, an upgrade the player
   * could raise would hardly ever come back without it.
   */
  readonly ownedWeight: number;
  /**
   * How many times as likely as another of its rarity an upgrade is to be picked that goes with a set the
   * player has begun (`goesWithSets` in `run/shop.ts`). A whole number from 1. Without it, every upgrade that
   * is added to the game would make a set harder to complete.
   */
  readonly setWeight: number;
  /** What an offer costs, in whole gold, by its rarity, at its first level. */
  readonly prices: Readonly<Record<Rarity, number>>;
  /**
   * How much more each level costs than the one before it, as a share of the first level's price:
   * with 0.5, levels 1, 2 and 3 of a 20 gold upgrade cost 20, 30 and 40. Rounded to whole gold.
   */
  readonly levelStep: number;
  /**
   * What a reroll costs: `base` for the first of a visit, and `step` more for each one after it in
   * the same visit. The next visit starts again from `base`.
   */
  readonly reroll: { readonly base: number; readonly step: number };
  /**
   * The share of what an upgrade cost, every level of it, that selling it gives back, rounded down,
   * from 0 to 1.
   */
  readonly sellBack: number;
  /** Upgrades always in stock, by content ID, with their prices. They can be bought again. */
  readonly staples: readonly { readonly id: string; readonly price: number }[];
  /**
   * The upgrades that need a visit of so many darts to do anything, by content ID. They aren't offered to
   * a run whose style throws fewer. None when left out.
   */
  readonly leastDarts?: Readonly<Record<string, number>>;
}

/**
 * The shop, tuned with the balance simulator (`docs/balance/`).
 *
 * A first leg won earns 60 to 90 gold, so the player can buy a common and an uncommon, or one rare
 * with a reroll, after it. Three offers a visit, picked one at a time without putting back: the
 * rarity first, then an upgrade of it (see `weights`). The weights read as chances in 100 for each
 * pick: a common 50, an uncommon 30, a rare 15 and a legendary 5. So a fresh counter shows a
 * legendary about 14 times in 100 and a rare about 39. Rerolls cost 5, 10, 15 and so on in a visit,
 * and selling gives back half of what was paid.
 *
 * A run has four slots with most styles. A half set takes two of them and a full set all four, so the
 * player chooses between one full set, two half sets, and the best upgrades whatever their traits. A level takes no slot,
 * which is why it costs more than the level before. `ownedWeight` brings the next level of an upgrade held
 * to the counter ten times as often as another upgrade of its rarity, so gold keeps something to buy once
 * the case is full. `setWeight` brings what goes with a set the player has begun four times as often. Both go
 * by the size of the pool: with 42 upgrades five times and no lean did the same. An upgrade added to the game
 * makes neither levels nor sets rarer as long as they grow with it.
 */
export const SHOP: ShopTable = deepFreeze({
  offers: 3,
  weights: { common: 50, uncommon: 30, rare: 15, legendary: 5 },
  ownedWeight: 10,
  setWeight: 4,
  prices: { common: 20, uncommon: 35, rare: 55, legendary: 120 },
  levelStep: 0.5,
  reroll: { base: 5, step: 5 },
  sellBack: 0.5,
  staples: [
    { id: "fresh-flights", price: 15 },
    { id: "bar-towel", price: 12 },
  ],
  // A single, a double and a treble in a visit take three darts.
  leastDarts: { shanghai: 3 },
});

/** The most each number of a shop may be. Saves check their offers and slots against it. */
export const SHOP_LIMITS = Object.freeze({
  offers: 16,
  slots: 64,
  gold: 1_000_000,
  ownedWeight: 100,
  setWeight: 100,
  levelStep: 10,
});

/**
 * Throws a `RangeError` listing every problem with `table` against `content`: counts that aren't
 * whole or are out of range, weights or prices that are negative or not finite, a level step below
 * 0, no rarity that can be rolled, prices that aren't whole gold, a sell-back share outside 0 to 1, and staples that
 * aren't upgrades in `content` or are listed twice.
 */
export function assertShopTable(table: ShopTable, content: ContentRegistry): void {
  const problems: string[] = [];
  const check = (value: unknown, path: string, min: number, max: number, whole = false): void => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      problems.push(`${path} must be a finite number: ${String(value)}`);
    } else if (value < min || value > max) {
      problems.push(`${path} must be from ${min} to ${max}: ${value}`);
    } else if (whole && !Number.isInteger(value)) {
      problems.push(`${path} must be a whole number: ${value}`);
    }
  };
  check(table.offers, "offers", 0, SHOP_LIMITS.offers, true);
  for (const rarity of RARITIES) {
    check(table.weights[rarity], `weights.${rarity}`, 0, SHOP_LIMITS.gold);
    check(table.prices[rarity], `prices.${rarity}`, 0, SHOP_LIMITS.gold, true);
  }
  if (!RARITIES.some((r) => table.weights[r] > 0)) {
    problems.push("weights: at least one rarity must have a weight above 0");
  }
  check(table.ownedWeight, "ownedWeight", 1, SHOP_LIMITS.ownedWeight, true);
  check(table.setWeight, "setWeight", 1, SHOP_LIMITS.setWeight, true);
  check(table.levelStep, "levelStep", 0, SHOP_LIMITS.levelStep);
  check(table.reroll.base, "reroll.base", 0, SHOP_LIMITS.gold, true);
  check(table.reroll.step, "reroll.step", 0, SHOP_LIMITS.gold, true);
  check(table.sellBack, "sellBack", 0, 1);
  const seen = new Set<string>();
  table.staples.forEach((staple, i) => {
    const path = `staples[${i}]`;
    if (seen.has(staple.id)) problems.push(`${path}: ${staple.id} is listed twice`);
    seen.add(staple.id);
    if (!content.has(staple.id) || content.get(staple.id).kind !== "upgrade") {
      problems.push(`${path}: ${staple.id} is no upgrade`);
    }
    check(staple.price, `${path}.price`, 0, SHOP_LIMITS.gold, true);
  });
  for (const [id, darts] of Object.entries(table.leastDarts ?? {})) {
    if (!content.has(id)) problems.push(`leastDarts: ${id} is no upgrade`);
    check(darts, `leastDarts.${id}`, 1, SHOP_LIMITS.slots, true);
  }
  if (problems.length > 0) {
    throw new RangeError(`the shop table has problems:\n- ${problems.join("\n- ")}`);
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
