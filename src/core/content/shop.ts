import type { ContentRegistry } from "./registry";
import { RARITIES, type Rarity } from "./schema";

/**
 * The shop's numbers: how many offers it rolls and how, what things cost, what a reroll costs, what
 * selling gives back, and how many upgrades the player can hold. All of it is data in one table,
 * so tuning (M4.T7) changes numbers here and no code. The rules that read it are in
 * `run/shop.ts`.
 */
export interface ShopTable {
  /** Random offers on the counter each visit, rolled by rarity. */
  readonly offers: number;
  /** Upgrades the player can hold at once, staples included. */
  readonly slots: number;
  /**
   * The weight of each rarity in a roll. Each pick draws a rarity first, by these weights among the
   * rarities that still have an upgrade to offer, then one of that rarity's upgrades, each as likely
   * as the others. So a rarity's chance is its weight's share, however many upgrades it has: adding
   * a common doesn't make the rares rarer. A rarity at 0 is never offered.
   */
  readonly weights: Readonly<Record<Rarity, number>>;
  /** What an offer costs, in whole gold, by its rarity. */
  readonly prices: Readonly<Record<Rarity, number>>;
  /**
   * What a reroll costs: `base` for the first of a visit, and `step` more for each one after it in
   * the same visit. The next visit starts again from `base`.
   */
  readonly reroll: { readonly base: number; readonly step: number };
  /** The share of an upgrade's price that selling it gives back, rounded down, from 0 to 1. */
  readonly sellBack: number;
  /** Upgrades always in stock, by content ID, with their prices. They can be bought again. */
  readonly staples: readonly { readonly id: string; readonly price: number }[];
}

/**
 * The shop for M2, placeholder numbers to be tuned with the balance simulator (M2.T9, M4.T7).
 *
 * A first leg won earns 60 to 90 gold, so the player can buy a common and an uncommon, or one rare
 * with a reroll, after it. Three offers a visit, picked one at a time without putting back: the
 * rarity first, then an upgrade of it (see `weights`). The weights read as chances in 100 for each
 * pick: a common 50, an uncommon 30, a rare 15 and a legendary 5. With the fifteen upgrades of
 * M2.T5 (four commons, five uncommons, four rares and two legendaries), a fresh counter shows a
 * legendary about 14 times in 100 and a rare about 39. Four slots. Rerolls cost 5, 10, 15 and so
 * on in a visit, and selling gives back half the price.
 */
export const SHOP: ShopTable = deepFreeze({
  offers: 3,
  slots: 4,
  weights: { common: 50, uncommon: 30, rare: 15, legendary: 5 },
  prices: { common: 20, uncommon: 35, rare: 55, legendary: 90 },
  reroll: { base: 5, step: 5 },
  sellBack: 0.5,
  staples: [
    { id: "fresh-flights", price: 15 },
    { id: "bar-towel", price: 12 },
  ],
});

/** The most offers and slots a shop may have, which saves check against. */
export const SHOP_LIMITS = Object.freeze({ offers: 16, slots: 64, gold: 1_000_000 });

/**
 * Throws a `RangeError` listing every problem with `table` against `content`: counts that aren't
 * whole or are out of range, weights or prices that are negative or not finite, no rarity that can
 * be rolled, prices that aren't whole gold, a sell-back share outside 0 to 1, and staples that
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
  check(table.slots, "slots", 1, SHOP_LIMITS.slots, true);
  for (const rarity of RARITIES) {
    check(table.weights[rarity], `weights.${rarity}`, 0, SHOP_LIMITS.gold);
    check(table.prices[rarity], `prices.${rarity}`, 0, SHOP_LIMITS.gold, true);
  }
  if (!RARITIES.some((r) => table.weights[r] > 0)) {
    problems.push("weights: at least one rarity must have a weight above 0");
  }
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
