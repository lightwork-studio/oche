import type { ContentRegistry } from "../content/registry";
import { type ContentDef, RARITIES, type Rarity } from "../content/schema";
import type { ShopTable } from "../content/shop";
import type { Effect } from "../effects/effect";
import type { EffectStates } from "../effects/pipeline";
import { createRng } from "../rng";
import { WALLET_MAX } from "./economy";
import { legSeed, MAX_REROLLS, type RunState, type ShopVisit } from "./run";

/**
 * The shop: what the player can spend their gold on between legs. The numbers are data
 * (`content/shop.ts`); these are the rules that read them.
 *
 * - **When.** The shop opens after a won leg, before the next one (`openShop`), and closes when the
 *   player moves on (`closeShop`). The run holds the visit while it is open (`RunState.shop`), so a
 *   save made in the shop reloads in the shop with the same counter. Gold is only spent here,
 *   between legs, so a leg never ends with less gold than it started with.
 * - **Offers** are rolled by rarity: each pick draws a rarity by its weight among the rarities that
 *   still have an upgrade to offer, then one of its upgrades, each as likely as the others, without
 *   putting back, until the counter holds `offers` or nothing is left to roll. So a rarity's odds
 *   are its weight's share whatever the content holds (`rarityChances`). What can be offered: every upgrade in the content that
 *   isn't a staple and that the player doesn't own, so the player never sees an offer for an
 *   upgrade they already have, and no offer is on the counter twice. An offer costs its rarity's
 *   price.
 * - **Seeded.** Each roll draws from a stream of its own, named after the leg the shop comes before
 *   and the roll's number in the visit (`shopSeed`): `<seed>/leg-<n>/shop-<roll>`. So the same run
 *   always rolls the same counter for the same purchases, and rolling takes nothing from the legs'
 *   streams: a run plays its legs the same however often the player rerolled.
 * - **Staples** are always in stock at their own prices, and can be bought again and again.
 * - **Buying** an offer or a staple takes its price from the gold and puts the upgrade in a slot.
 *   It is refused when the player can't pay the whole price (exactly the price is enough) or every
 *   slot is taken. A bought offer leaves its place on the counter empty.
 * - **Rerolling** rolls a new counter in place of the old one. The first reroll of a visit costs
 *   `reroll.base`, and each one after it `reroll.step` more. It is refused when the player can't
 *   pay, and once the visit has rerolled `MAX_REROLLS` times, the most a save holds, so a reroll
 *   never makes a run that can't be saved. The next visit starts from `reroll.base` again.
 * - **Selling** an upgrade frees its slot and gives back `sellBack` of its price, rounded down.
 *   Its state slot leaves the run with it, and further copies of a staple move down to keep their
 *   slots in step (`withoutUpgrade`), so an upgrade bought again starts afresh. A sold upgrade can
 *   be rolled again on the next reroll or visit.
 *
 * Every rule is a pure function of the run, the content and the table, so the shop replays exactly.
 */

/** What the player picks at the counter: an offer by its place, or a staple by its ID. */
export type ShopItem =
  | { readonly offer: number; readonly staple?: undefined }
  | { readonly staple: string; readonly offer?: undefined };

export type ShopAction =
  | { readonly type: "buy"; readonly item: ShopItem }
  | { readonly type: "sell"; readonly slot: number }
  | { readonly type: "reroll" };

/**
 * Why the shop said no:
 * - `closed`: the shop isn't open.
 * - `unknown`: no such offer, staple or slot.
 * - `sold`: that offer was already bought.
 * - `owned`: the player already has that upgrade, and it isn't a staple.
 * - `slots`: every slot is taken.
 * - `gold`: the player can't pay the price.
 * - `rerolls`: the visit has rerolled `MAX_REROLLS` times, as often as a save can hold.
 */
export type ShopRefusal = "closed" | "unknown" | "sold" | "owned" | "slots" | "gold" | "rerolls";

export type ShopResult =
  | { readonly ok: true; readonly run: RunState }
  | { readonly ok: false; readonly reason: ShopRefusal };

/** The seed of a visit's roll number `roll`: 0 when the shop opens, then one more per reroll. */
export function shopSeed(run: Pick<RunState, "seed" | "leg">, roll: number): string {
  return `${legSeed(run, run.leg)}/shop-${roll}`;
}

/** Whether `id` is one of the table's staples. */
export function isStaple(table: ShopTable, id: string): boolean {
  return table.staples.some((s) => s.id === id);
}

/** What the upgrade `id` costs: a staple's own price, or its rarity's. */
export function priceOf(id: string, content: ContentRegistry, table: ShopTable): number {
  const staple = table.staples.find((s) => s.id === id);
  return staple?.price ?? table.prices[content.get(id).rarity];
}

/** What selling the upgrade `id` gives back: `sellBack` of its price, rounded down. */
export function refundOf(id: string, content: ContentRegistry, table: ShopTable): number {
  return Math.floor(priceOf(id, content, table) * table.sellBack);
}

/** What the visit's next reroll costs, after `rerolls` of them. */
export function rerollCost(table: ShopTable, rerolls: number): number {
  return table.reroll.base + table.reroll.step * rerolls;
}

/**
 * The chance of each rarity for the next pick, from the upgrades still in `pool`: each rarity that
 * has an upgrade left and a weight above 0 gets its weight's share. A rarity with nothing left
 * drops out, and the others share its chance by their weights. Empty when nothing can be picked.
 */
export function rarityChances(
  pool: readonly Pick<ContentDef, "rarity">[],
  table: ShopTable,
): Partial<Record<Rarity, number>> {
  const open = RARITIES.filter((r) => table.weights[r] > 0 && pool.some((d) => d.rarity === r));
  const total = open.reduce((sum, r) => sum + table.weights[r], 0);
  return Object.fromEntries(open.map((r) => [r, table.weights[r] / total]));
}

/**
 * Rolls a counter for `run`'s shop: up to `table.offers` upgrades from those that can be offered
 * (see above), from the stream of roll number `roll`. Each pick draws a rarity by
 * `rarityChances`, then one of that rarity's upgrades left, each as likely as the others, in the
 * content's order.
 */
export function rollOffers(
  run: Pick<RunState, "seed" | "leg" | "upgrades">,
  content: ContentRegistry,
  table: ShopTable,
  roll: number,
): string[] {
  const owned = new Set(run.upgrades);
  const pool: ContentDef[] = content
    .ofKind("upgrade")
    .filter((d) => !isStaple(table, d.id) && !owned.has(d.id) && table.weights[d.rarity] > 0);
  const rng = createRng(shopSeed(run, roll));
  const offers: string[] = [];
  while (offers.length < table.offers && pool.length > 0) {
    const chances = Object.entries(rarityChances(pool, table)) as [Rarity, number][];
    let at = rng.next();
    let rarity = chances[chances.length - 1]?.[0];
    for (const [r, chance] of chances) {
      at -= chance;
      if (at < 0) {
        rarity = r;
        break;
      }
    }
    const within = pool.filter((d) => d.rarity === rarity);
    const def = within[Math.floor(rng.next() * within.length)];
    if (def === undefined) break;
    pool.splice(pool.indexOf(def), 1);
    offers.push(def.id);
  }
  return offers;
}

/** The run with the shop open on a freshly rolled counter, before the leg in play. */
export function openShop(run: RunState, content: ContentRegistry, table: ShopTable): RunState {
  if (run.status !== "playing") throw new Error("the run is over");
  const shop: ShopVisit = { offers: rollOffers(run, content, table, 0), rerolls: 0 };
  return { ...run, shop };
}

/** The run with the shop closed. */
export function closeShop(run: RunState): RunState {
  return run.shop === null ? run : { ...run, shop: null };
}

/** Does `action` at the shop, or says why not. The run is left as it is when refused. */
export function shopAct(
  run: RunState,
  action: ShopAction,
  content: ContentRegistry,
  table: ShopTable,
): ShopResult {
  const { shop } = run;
  if (shop === null) return refuse("closed");
  switch (action.type) {
    case "buy": {
      const found = itemAt(shop, action.item, table);
      if (typeof found !== "string") return refuse(found.reason);
      const id = found;
      if (!isStaple(table, id) && run.upgrades.includes(id)) return refuse("owned");
      if (run.upgrades.length >= table.slots) return refuse("slots");
      const price = priceOf(id, content, table);
      if (run.gold < price) return refuse("gold");
      const offers =
        action.item.offer === undefined
          ? shop.offers
          : shop.offers.map((o, i) => (i === action.item.offer ? null : o));
      return accept({
        ...run,
        gold: run.gold - price,
        upgrades: [...run.upgrades, id],
        shop: { ...shop, offers },
      });
    }
    case "sell": {
      const id = Number.isInteger(action.slot) ? run.upgrades[action.slot] : undefined;
      if (id === undefined) return refuse("unknown");
      return accept({
        ...run,
        gold: Math.min(WALLET_MAX, run.gold + refundOf(id, content, table)),
        upgrades: run.upgrades.filter((_, i) => i !== action.slot),
        effects: withoutUpgrade(run.effects, run.upgrades, action.slot),
      });
    }
    case "reroll": {
      if (shop.rerolls >= MAX_REROLLS) return refuse("rerolls");
      const cost = rerollCost(table, shop.rerolls);
      if (run.gold < cost) return refuse("gold");
      const rerolls = shop.rerolls + 1;
      return accept({
        ...run,
        gold: run.gold - cost,
        shop: { offers: rollOffers(run, content, table, rerolls), rerolls },
      });
    }
  }
}

/** The upgrade at `item`, or why there is none. */
function itemAt(
  shop: ShopVisit,
  item: ShopItem,
  table: ShopTable,
): string | { readonly reason: ShopRefusal } {
  if (item.offer !== undefined) {
    if (!Number.isInteger(item.offer) || item.offer < 0 || item.offer >= shop.offers.length) {
      return { reason: "unknown" };
    }
    return shop.offers[item.offer] ?? { reason: "sold" };
  }
  return isStaple(table, item.staple) ? item.staple : { reason: "unknown" };
}

function accept(run: RunState): ShopResult {
  return { ok: true, run };
}

function refuse(reason: ShopRefusal): ShopResult {
  return { ok: false, reason };
}

/**
 * The effect IDs of `upgrades`, by slot: the first copy of an upgrade takes its content ID, and
 * further copies of a staple `<id>#2`, `<id>#3` and so on, so every effect's state slot has its own
 * key.
 */
export function upgradeSlotIds(upgrades: readonly string[]): string[] {
  const copies = new Map<string, number>();
  return upgrades.map((id) => {
    const n = (copies.get(id) ?? 0) + 1;
    copies.set(id, n);
    return n === 1 ? id : `${id}#${n}`;
  });
}

/**
 * The effects of `upgrades`, built from `content`, one per upgrade, with the IDs `upgradeSlotIds`
 * gives them. Throws a `RangeError` for an ID that isn't an upgrade in `content`.
 */
export function upgradeEffects(upgrades: readonly string[], content: ContentRegistry): Effect[] {
  const ids = upgradeSlotIds(upgrades);
  return upgrades.map((id, i) => {
    if (!content.has(id) || content.get(id).kind !== "upgrade") {
      throw new RangeError(`${id} isn't an upgrade`);
    }
    return content.createEffect(id, ids[i]);
  });
}

/**
 * The run's state slots `effects` once the upgrade in `slot` of `upgrades` is sold: its slot is
 * dropped, and the slots of the copies after it move down a number (`<id>#3` becomes `<id>#2`), so
 * the slots again match the upgrades left. Slots of the run's other effects stay as they are.
 */
export function withoutUpgrade(
  effects: EffectStates,
  upgrades: readonly string[],
  slot: number,
): EffectStates {
  const before = upgradeSlotIds(upgrades);
  const after = upgradeSlotIds(upgrades.filter((_, i) => i !== slot));
  const kept = before.filter((_, i) => i !== slot);
  const moved = new Map(kept.map((id, i) => [id, after[i] ?? id]));
  const next: Record<string, EffectStates[string]> = {};
  for (const [id, state] of Object.entries(effects)) {
    if (id !== before[slot]) next[moved.get(id) ?? id] = state;
  }
  return Object.freeze(next);
}

/**
 * Throws a `RangeError` when the run holds more upgrades than `table` has slots or its counter more
 * places than `table` rolls offers, when the run's upgrades or its shop's counter name content that
 * isn't an upgrade, when an upgrade that isn't a staple is owned twice, or when the counter offers
 * a staple, an owned upgrade, or one upgrade twice. Saves are checked with it when they resume.
 */
export function assertShopContent(run: RunState, content: ContentRegistry, table: ShopTable): void {
  // The reader holds these to the most any table may have; the game's table holds them to its own.
  if (run.upgrades.length > table.slots) {
    throw new RangeError(
      `the run has ${run.upgrades.length} upgrades, but only ${table.slots} slots`,
    );
  }
  if ((run.shop?.offers.length ?? 0) > table.offers) {
    throw new RangeError(
      `the shop's counter has ${run.shop?.offers.length} places, but the shop rolls ${table.offers}`,
    );
  }
  const isUpgrade = (id: string): boolean => content.has(id) && content.get(id).kind === "upgrade";
  run.upgrades.forEach((id, i) => {
    if (!isUpgrade(id)) throw new RangeError(`the run's upgrade ${id} isn't an upgrade`);
    if (!isStaple(table, id) && run.upgrades.indexOf(id) !== i) {
      throw new RangeError(`the run owns ${id} twice`);
    }
  });
  const offers = (run.shop?.offers ?? []).filter((o): o is string => o !== null);
  offers.forEach((id, i) => {
    if (!isUpgrade(id) || isStaple(table, id)) throw new RangeError(`the shop can't offer ${id}`);
    if (run.upgrades.includes(id) || offers.indexOf(id) !== i) {
      throw new RangeError(`the shop offers ${id}, which is owned or on offer twice`);
    }
  });
}

/** Why an item can't be bought now, or null when it can. */
export type ShopBlock = "slots" | "gold" | null;

/** One thing for sale, as the shop shows it. */
export interface ShopOfferView {
  readonly id: string;
  readonly name: string;
  readonly description: string;
  readonly rarity: Rarity;
  readonly price: number;
  /** Why it can't be bought now, or null. */
  readonly blocked: ShopBlock;
}

/** The shop as the HUD and the test hook read it. */
export interface ShopView {
  readonly gold: number;
  readonly slots: { readonly used: number; readonly total: number };
  /** The counter, in order. A bought offer is null. */
  readonly offers: readonly (ShopOfferView | null)[];
  readonly staples: readonly ShopOfferView[];
  /** The player's upgrades, by slot, with what selling each gives back. */
  readonly owned: readonly (Omit<ShopOfferView, "price" | "blocked"> & {
    readonly refund: number;
  })[];
  readonly reroll: { readonly cost: number; readonly blocked: "gold" | "rerolls" | null };
}

/** The open shop as the player sees it, or null when it isn't open. */
export function shopView(
  run: RunState,
  content: ContentRegistry,
  table: ShopTable,
): ShopView | null {
  const { shop } = run;
  if (shop === null) return null;
  const full = run.upgrades.length >= table.slots;
  const offer = (id: string): ShopOfferView => {
    const def = content.get(id);
    const price = priceOf(id, content, table);
    return {
      id,
      name: def.name,
      description: def.description,
      rarity: def.rarity,
      price,
      blocked: full ? "slots" : run.gold < price ? "gold" : null,
    };
  };
  const cost = rerollCost(table, shop.rerolls);
  return {
    gold: run.gold,
    slots: { used: run.upgrades.length, total: table.slots },
    offers: shop.offers.map((id) => (id === null ? null : offer(id))),
    staples: table.staples.map((s) => offer(s.id)),
    owned: run.upgrades.map((id) => {
      const def = content.get(id);
      return {
        id,
        name: def.name,
        description: def.description,
        rarity: def.rarity,
        refund: refundOf(id, content, table),
      };
    }),
    reroll: {
      cost,
      blocked: shop.rerolls >= MAX_REROLLS ? "rerolls" : run.gold < cost ? "gold" : null,
    },
  };
}
