import type { ContentRegistry } from "../content/registry";
import {
  type ContentDef,
  levelOf,
  maxLevel,
  RARITIES,
  type Rarity,
  type Trait,
} from "../content/schema";
import type { ShopTable } from "../content/shop";
import { TRAIT_DEFS } from "../content/traits";
import type { Effect } from "../effects/effect";
import type { EffectStates } from "../effects/pipeline";
import { createRng } from "../rng";
import { WALLET_MAX } from "./economy";
import { legSeed, MAX_REROLLS, type RunState, type ShopVisit } from "./run";
import { type SetProgress, setEffects, setProgress } from "./sets";

/**
 * The shop: what the player can spend their gold on between legs. The numbers are data
 * (`content/shop.ts`); these are the rules that read them.
 *
 * - **When.** The shop opens after a won leg, before the next one (`openShop`), and closes when the
 *   player moves on (`closeShop`). The run holds the visit while it is open (`RunState.shop`), so a
 *   save made in the shop reloads in the shop with the same counter. Gold is only spent here,
 *   between legs, so a leg never ends with less gold than it started with.
 * - **Offers** are rolled by rarity: each pick draws a rarity by its weight among the rarities that
 *   still have an upgrade to offer, then one of its upgrades, each as likely as the others but for
 *   those that go with a set, below, without putting back, until the counter holds `offers` or nothing is
 *   left to roll. So a rarity's odds are its weight's share whatever the content holds
 *   (`rarityChances`). What can be offered (`offerPool`): every upgrade that was unlocked when the
 *   run started (`RunState.unlocked`), isn't a staple and isn't owned, and no offer is on the counter
 *   twice.
 * - **Levels.** An upgrade the player owns that has a level left is raised in the dart case, in any visit
 *   and as often as they can pay for it, to the next level in the slot it has. A counter from before this
 *   rule may still offer the next level of an owned upgrade: it can be bought there, and raising it in the
 *   case takes it off the counter, so nothing is offered that is owned at its highest level.
 * - **Sets.** An upgrade that goes with a set the player has begun, and can still add to, is `setWeight`
 *   times as likely (`goesWithSets`).
 * - **Prices.** An offer costs its rarity's price, and each level above the first `levelStep` of
 *   that price more than the one before (`priceOf`).
 * - **Seeded.** Each roll draws from a stream of its own, named after the leg the shop comes before
 *   and the roll's number in the visit (`shopSeed`): `<seed>/leg-<n>/shop-<roll>`. So the same run
 *   always rolls the same counter for the same purchases, and rolling takes nothing from the legs'
 *   streams: a run plays its legs the same however often the player rerolled.
 * - **Staples** are always in stock at their own prices, and can be bought again and again.
 * - **Slots** are the run's own (`RunState.gear`), as many as its starting style gave it.
 * - **Buying** an offer or a staple takes its price from the gold and puts the upgrade in a slot.
 *   It is refused when the player can't pay the whole price (exactly the price is enough) or every
 *   slot is taken. A bought offer leaves its place on the counter empty.
 * - **Rerolling** rolls a new counter in place of the old one. The first reroll of a visit costs
 *   `reroll.base`, and each one after it `reroll.step` more. It is refused when the player can't
 *   pay, and once the visit has rerolled `MAX_REROLLS` times, the most a save holds, so a reroll
 *   never makes a run that can't be saved. The next visit starts from `reroll.base` again.
 * - **Selling** an upgrade frees its slot and gives back `sellBack` of what it cost, all its levels
 *   together, rounded down (`refundOf`). It is sold whole: bought again, it starts at level 1.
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
  /** By its ID and not by its slot, so it is never another one that has moved into the slot since. */
  | { readonly type: "raise"; readonly id: string }
  | { readonly type: "sell"; readonly slot: number }
  | { readonly type: "reroll" };

/**
 * Why the shop said no:
 * - `closed`: the shop isn't open.
 * - `unknown`: no such offer, staple or slot, or an upgrade to raise that isn't owned.
 * - `sold`: that offer was already bought.
 * - `owned`: the player already has that upgrade at its highest level. A staple has only one.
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

/** The upgrades a run owns, with their levels. */
export type Owned = Pick<RunState, "upgrades" | "levels">;

/** What decides which upgrades a run can be offered: those it owns or has unlocked, and its style. */
export type Offerable = Owned & Pick<RunState, "unlocked" | "gear">;

/** The level the run has the upgrade `id` at: 0 when it doesn't own it. */
export function ownedLevel(run: Owned, id: string): number {
  if (!run.upgrades.includes(id)) return 0;
  return Object.hasOwn(run.levels, id) ? (run.levels[id] ?? 1) : 1;
}

/** The highest level the upgrade `id` can have. A staple's copies stack instead, so it has only the first. */
function topLevel(id: string, content: ContentRegistry, table: ShopTable): number {
  return isStaple(table, id) ? 1 : maxLevel(content.get(id));
}

/**
 * What the upgrade `id` costs: a staple's own price, or its rarity's. `level` is the level it buys:
 * each one above the first costs `levelStep` of that price more than the one before it.
 */
export function priceOf(id: string, content: ContentRegistry, table: ShopTable, level = 1): number {
  const staple = table.staples.find((s) => s.id === id);
  const first = staple?.price ?? table.prices[content.get(id).rarity];
  return Math.round(first * (1 + table.levelStep * (level - 1)));
}

/**
 * What selling the upgrade `id` at `level` gives back: `sellBack` of the prices of all its levels
 * together, rounded down.
 */
export function refundOf(
  id: string,
  content: ContentRegistry,
  table: ShopTable,
  level = 1,
): number {
  let paid = 0;
  for (let l = 1; l <= level; l++) paid += priceOf(id, content, table, l);
  return Math.floor(paid * table.sellBack);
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
 * The upgrades that can be on the counter for a run that owns `run`'s, in the content's order: those
 * that were unlocked when it started, but the staples, those it owns (they are raised in the case), those of a
 * rarity that is never rolled, and those that need more darts than its style throws. Everything that is
 * rolled comes from here, so what else narrows the pool is one more condition in this one place.
 */
export function offerPool(
  run: Offerable,
  content: ContentRegistry,
  table: ShopTable,
): ContentDef[] {
  return content
    .ofKind("upgrade")
    .filter(
      (d) =>
        !isStaple(table, d.id) &&
        run.unlocked.includes(d.id) &&
        !run.upgrades.includes(d.id) &&
        table.weights[d.rarity] > 0 &&
        run.gear.darts >= (table.leastDarts?.[d.id] ?? 0),
    );
}

/**
 * Whether an upgrade goes with a set that `run` has begun: one of its traits has a bonus in force and
 * another to come that the dart case has the slots for.
 */
export function goesWithSets(
  run: Pick<Offerable, "upgrades" | "gear">,
  content: ContentRegistry,
): (def: Pick<ContentDef, "traits">) => boolean {
  const begun = new Set(
    setProgress(run.upgrades, content, run.gear.slots)
      .filter((s) => s.bonuses.some((b) => b.active) && s.bonuses.some((b) => !b.active && b.fits))
      .map((s) => s.trait),
  );
  return (def) => (def.traits ?? []).some((trait) => begun.has(trait));
}

/**
 * Rolls a counter for `run`'s shop: up to `table.offers` upgrades from those that can be offered
 * (`offerPool`), from the stream of roll number `roll`. Each pick draws a rarity by
 * `rarityChances`, then one of that rarity's upgrades left, in the content's order, each as likely
 * as the others, and one that goes with a set the player has begun (`goesWithSets`) `setWeight` times.
 */
export function rollOffers(
  run: Pick<RunState, "seed" | "leg"> & Offerable,
  content: ContentRegistry,
  table: ShopTable,
  roll: number,
): string[] {
  const pool = offerPool(run, content, table);
  const rng = createRng(shopSeed(run, roll));
  const offers: string[] = [];
  const goes = goesWithSets(run, content);
  const weightOf = (d: ContentDef): number => (goes(d) ? table.setWeight : 1);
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
    const within = pool
      .filter((d) => d.rarity === rarity)
      .flatMap((d) => Array.from({ length: weightOf(d) }, () => d));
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
      // A staple is always a new copy. Anything else owned goes up a level, in the slot it has.
      const level = isStaple(table, id) ? 1 : ownedLevel(run, id) + 1;
      if (level > maxLevel(content.get(id))) return refuse("owned");
      if (level === 1 && run.upgrades.length >= run.gear.slots) return refuse("slots");
      const price = priceOf(id, content, table, level);
      if (run.gold < price) return refuse("gold");
      const offers =
        action.item.offer === undefined
          ? shop.offers
          : shop.offers.map((o, i) => (i === action.item.offer ? null : o));
      return accept({
        ...run,
        gold: run.gold - price,
        upgrades: level === 1 ? [...run.upgrades, id] : run.upgrades,
        levels: level === 1 ? run.levels : { ...run.levels, [id]: level },
        shop: { ...shop, offers },
      });
    }
    case "raise": {
      const { id } = action;
      if (!run.upgrades.includes(id)) return refuse("unknown");
      const level = ownedLevel(run, id) + 1;
      if (level > topLevel(id, content, table)) return refuse("owned");
      const price = priceOf(id, content, table, level);
      if (run.gold < price) return refuse("gold");
      return accept({
        ...run,
        gold: run.gold - price,
        levels: { ...run.levels, [id]: level },
        // Only a counter from before upgrades were raised in the case has it too.
        shop: { ...shop, offers: shop.offers.map((o) => (o === id ? null : o)) },
      });
    }
    case "sell": {
      const id = Number.isInteger(action.slot) ? run.upgrades[action.slot] : undefined;
      if (id === undefined) return refuse("unknown");
      const refund = refundOf(id, content, table, ownedLevel(run, id));
      return accept({
        ...run,
        gold: Math.min(WALLET_MAX, run.gold + refund),
        upgrades: run.upgrades.filter((_, i) => i !== action.slot),
        levels: Object.fromEntries(Object.entries(run.levels).filter(([key]) => key !== id)),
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
 * The effects of `upgrades`, built from `content` at their `levels`, one per upgrade, with the IDs
 * `upgradeSlotIds` gives them. Throws a `RangeError` for an ID that isn't an upgrade in `content`,
 * or a level it doesn't have.
 */
export function upgradeEffects(
  upgrades: readonly string[],
  content: ContentRegistry,
  levels: Readonly<Record<string, number>> = {},
): Effect[] {
  const ids = upgradeSlotIds(upgrades);
  return upgrades.map((id, i) => {
    if (!content.has(id) || content.get(id).kind !== "upgrade") {
      throw new RangeError(`${id} isn't an upgrade`);
    }
    const { numbers } = levelOf(content.get(id), ownedLevel({ upgrades, levels }, id));
    return { ...content.createEffect(id, ids[i], numbers), owned: true };
  });
}

/**
 * Every effect of the upgrades `run` owns: one for each upgrade (`upgradeEffects`), and the set
 * bonuses they give together (`setEffects`).
 */
export function ownedEffects(run: Owned, content: ContentRegistry): Effect[] {
  return [
    ...upgradeEffects(run.upgrades, content, run.levels),
    ...setEffects(run.upgrades, content),
  ];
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
 * Throws a `RangeError` when the run holds more upgrades than it has slots or its counter more
 * places than `table` rolls offers, when the run's upgrades or its shop's counter name content that
 * isn't an upgrade, when an upgrade that isn't a staple is owned twice, when an upgrade is at a
 * level it doesn't have, or when the counter offers a staple, an upgrade owned at its highest level,
 * or one upgrade twice. So does an upgrade the run has unlocked that isn't one, and one it owns or is
 * offered, staples aside, that it hasn't unlocked. Saves are checked with it when they resume.
 */
export function assertShopContent(run: RunState, content: ContentRegistry, table: ShopTable): void {
  // The reader holds these to the most there may be; here they are held to the run's own slots and the
  // game's table.
  if (run.upgrades.length > run.gear.slots) {
    throw new RangeError(
      `the run has ${run.upgrades.length} upgrades, but only ${run.gear.slots} slots`,
    );
  }
  if ((run.shop?.offers.length ?? 0) > table.offers) {
    throw new RangeError(
      `the shop's counter has ${run.shop?.offers.length} places, but the shop rolls ${table.offers}`,
    );
  }
  const isUpgrade = (id: string): boolean => content.has(id) && content.get(id).kind === "upgrade";
  for (const id of run.unlocked) {
    if (!isUpgrade(id)) throw new RangeError(`the run unlocked ${id}, which isn't an upgrade`);
  }
  const unlocked = (id: string): boolean => isStaple(table, id) || run.unlocked.includes(id);
  run.upgrades.forEach((id, i) => {
    if (!isUpgrade(id)) throw new RangeError(`the run's upgrade ${id} isn't an upgrade`);
    if (!unlocked(id)) throw new RangeError(`the run owns ${id}, which it hasn't unlocked`);
    if (!isStaple(table, id) && run.upgrades.indexOf(id) !== i) {
      throw new RangeError(`the run owns ${id} twice`);
    }
    const top = topLevel(id, content, table);
    const level = ownedLevel(run, id);
    if (level > top) throw new RangeError(`the run has ${id} at level ${level} of ${top}`);
  });
  const offers = (run.shop?.offers ?? []).filter((o): o is string => o !== null);
  offers.forEach((id, i) => {
    if (!isUpgrade(id) || isStaple(table, id)) throw new RangeError(`the shop can't offer ${id}`);
    if (!unlocked(id)) throw new RangeError(`the shop offers ${id}, which the run hasn't unlocked`);
    if (ownedLevel(run, id) >= maxLevel(content.get(id)) || offers.indexOf(id) !== i) {
      throw new RangeError(`the shop offers ${id}, which is owned or on offer twice`);
    }
  });
}

/** Why an item can't be bought now, or null when it can. */
export type ShopBlock = "slots" | "gold" | null;

/** An upgrade as the shop shows it, on the counter or owned. */
interface ShopUpgradeView {
  readonly id: string;
  readonly name: string;
  /** What it does at `level`. */
  readonly description: string;
  readonly rarity: Rarity;
  /** Its level: the one it has, or for an offer the one buying it gives. */
  readonly level: number;
  /** The highest level it has. */
  readonly maxLevel: number;
  /** Its set traits. */
  readonly traits: readonly { readonly id: Trait; readonly name: string }[];
}

/** One thing for sale, as the shop shows it. */
export interface ShopOfferView extends ShopUpgradeView {
  readonly price: number;
  /** Why it can't be bought now, or null. */
  readonly blocked: ShopBlock;
}

/** What the next level of an owned upgrade costs, and what it does there. */
export interface ShopRaiseView {
  readonly level: number;
  readonly description: string;
  readonly price: number;
  readonly blocked: "gold" | null;
}

/** An upgrade in the dart case. */
export interface ShopOwnedView extends ShopUpgradeView {
  /** What selling it gives back. */
  readonly refund: number;
  /** The level it can be raised to, or null at its highest. */
  readonly raise: ShopRaiseView | null;
}

/** The shop as the HUD and the test hook read it. */
export interface ShopView {
  readonly gold: number;
  readonly slots: { readonly used: number; readonly total: number };
  /** The counter, in order. A bought offer is null. */
  readonly offers: readonly (ShopOfferView | null)[];
  readonly staples: readonly ShopOfferView[];
  /** The player's upgrades, by slot. */
  readonly owned: readonly ShopOwnedView[];
  /** Every set trait, with how far the player's upgrades have come to its bonuses. */
  readonly sets: readonly SetProgress[];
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
  const full = run.upgrades.length >= run.gear.slots;
  const upgrade = (id: string, level: number): ShopUpgradeView => {
    const def = content.get(id);
    return {
      id,
      name: def.name,
      description: levelOf(def, level).description,
      rarity: def.rarity,
      level,
      maxLevel: maxLevel(def),
      traits: TRAIT_DEFS.filter((t) => def.traits?.includes(t.id)).map(({ id, name }) => ({
        id,
        name,
      })),
    };
  };
  const offer = (id: string): ShopOfferView => {
    const level = isStaple(table, id) ? 1 : ownedLevel(run, id) + 1;
    const price = priceOf(id, content, table, level);
    return {
      ...upgrade(id, level),
      price,
      blocked: full && level === 1 ? "slots" : run.gold < price ? "gold" : null,
    };
  };
  const raise = (id: string, level: number): ShopRaiseView | null => {
    if (level > topLevel(id, content, table)) return null;
    const { description } = levelOf(content.get(id), level);
    const price = priceOf(id, content, table, level);
    return { level, description, price, blocked: run.gold < price ? "gold" : null };
  };
  const cost = rerollCost(table, shop.rerolls);
  return {
    gold: run.gold,
    slots: { used: run.upgrades.length, total: run.gear.slots },
    offers: shop.offers.map((id) => (id === null ? null : offer(id))),
    staples: table.staples.map((s) => offer(s.id)),
    owned: run.upgrades.map((id) => {
      const level = ownedLevel(run, id);
      const refund = refundOf(id, content, table, level);
      return { ...upgrade(id, level), refund, raise: raise(id, level + 1) };
    }),
    sets: setProgress(run.upgrades, content, run.gear.slots),
    reroll: {
      cost,
      blocked: shop.rerolls >= MAX_REROLLS ? "rerolls" : run.gold < cost ? "gold" : null,
    },
  };
}
