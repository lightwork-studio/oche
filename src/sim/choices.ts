import type { ContentRegistry } from "../core/content/registry";
import { maxLevel } from "../core/content/schema";
import type { ShopTable } from "../core/content/shop";
import type { Rng } from "../core/rng";
import type { Risk } from "../core/run/choice";
import type { RunState } from "../core/run/run";
import {
  ownedLevel,
  priceOf,
  refundOf,
  rerollCost,
  type ShopAction,
  type ShopResult,
} from "../core/run/shop";
import { LEVEL_SHARE, SET_VALUES, type SkillPolicy, upgradeValue, WANTED_VALUE } from "./policy";

/**
 * The bot between legs: its shopping and its pick of opponent card, by its skill's policy
 * (`policy.ts` documents both). Its randomness comes from its own `Rng`.
 */

/** What the bot did in one shop visit. */
export interface ShopTrip {
  /** The upgrades bought, each into a slot of its own. */
  readonly bought: readonly string[];
  /** The upgrades raised a level, once for each level. */
  readonly raised: readonly string[];
  readonly sold: readonly string[];
  readonly rerolls: number;
  /** Gold spent on purchases and rerolls, less the refunds of what it sold. */
  readonly spent: number;
}

/** The most actions one visit takes, far more than any wallet pays for. */
const MAX_ACTIONS = 64;

/**
 * Shops in the open shop of `run`, acting through `act` (the session's `shop`), and returns what it
 * did. Leaves the shop open. It rates what it `wants` above everything else (`WANTED_VALUE`).
 */
export function goShopping(
  start: RunState,
  act: (action: ShopAction) => ShopResult,
  policy: SkillPolicy,
  content: ContentRegistry,
  table: ShopTable,
  rng: Rng,
  wants: readonly string[] = [],
): ShopTrip {
  let run = start;
  const bought: string[] = [];
  const raised: string[] = [];
  const sold: string[] = [];
  let rerolls = 0;
  // Each upgrade's rating for this visit: its value plus noise drawn once, in the order seen, and
  // what it adds to the sets of the other upgrades held.
  const noise = new Map<string, number>();
  const rate = (id: string): number => {
    let n = noise.get(id);
    if (n === undefined) {
      n = rng.gaussian(0, policy.shopNoise);
      noise.set(id, n);
    }
    const value = wants.includes(id) ? WANTED_VALUE : upgradeValue(id);
    return value + n + policy.setSense * setValue(id, run.upgrades, content);
  };
  const isStaple = (id: string): boolean => table.staples.some((s) => s.id === id);
  /** The level that buying `id` gives: 1 for a new upgrade, and for any copy of a staple. */
  const levelFor = (id: string): number => (isStaple(id) ? 1 : ownedLevel(run, id) + 1);
  const affords = (id: string, refund = 0): boolean =>
    run.gold + refund >= priceOf(id, content, table, levelFor(id));
  const apply = (action: ShopAction): boolean => {
    const result = act(action);
    if (result.ok) run = result.run;
    return result.ok;
  };

  for (let n = 0; n < MAX_ACTIONS && run.shop !== null; n++) {
    const shop = run.shop;
    const offers = shop.offers
      .map((id, offer) => ({ id, offer }))
      .filter((o): o is { id: string; offer: number } => o.id !== null);
    for (const o of offers) rate(o.id);
    for (const s of table.staples) rate(s.id);
    const worth = (id: string): number => rate(id) * (levelFor(id) > 1 ? LEVEL_SHARE : 1);
    // A counter from an old save can have the next level of something held, which the case has anyway.
    const raises = run.upgrades.filter(
      (id) => !isStaple(id) && levelFor(id) <= maxLevel(content.get(id)),
    );
    const items: { readonly id: string; readonly action: ShopAction }[] = [
      ...offers
        .filter((o) => levelFor(o.id) === 1)
        .map((o) => ({ id: o.id, action: { type: "buy", item: { offer: o.offer } } as const })),
      ...table.staples.map((s) => ({
        id: s.id,
        action: { type: "buy", item: { staple: s.id } } as const,
      })),
      ...raises.map((id) => ({ id, action: { type: "raise", id } as const })),
    ];
    items.sort((a, b) => worth(b.id) - worth(a.id) || (a.id < b.id ? -1 : 1));
    const buyBest = (from: typeof items): boolean => {
      const pick = from.find((i) => worth(i.id) >= policy.minValue && affords(i.id));
      if (pick === undefined) return false;
      if (!apply(pick.action)) return false;
      (pick.action.type === "raise" ? raised : bought).push(pick.id);
      return true;
    };

    // 1. A slot free: buy or raise the best-rated thing it can afford.
    if (run.upgrades.length < run.gear.slots) {
      if (buyBest(items)) continue;
    } else if (policy.sells && run.upgrades.length > 0) {
      // 2. Every slot taken: swap the worst-rated upgrade held for a clearly better offer.
      const worstSlot = run.upgrades.reduce(
        (worst, id, slot) => (rate(id) < rate(run.upgrades[worst] ?? id) ? slot : worst),
        0,
      );
      const worst = run.upgrades[worstSlot];
      if (worst !== undefined) {
        const refund = refundOf(worst, content, table, ownedLevel(run, worst));
        const better = offers
          .filter(
            (o) =>
              levelFor(o.id) === 1 &&
              rate(o.id) - rate(worst) >= policy.sellMargin &&
              affords(o.id, refund),
          )
          .sort((a, b) => rate(b.id) - rate(a.id))[0];
        if (better !== undefined && apply({ type: "sell", slot: worstSlot })) {
          sold.push(worst);
          if (apply({ type: "buy", item: { offer: better.offer } })) bought.push(better.id);
          continue;
        }
      }
    }
    // Nothing to swap: a level needs no slot.
    if (
      run.upgrades.length >= run.gear.slots &&
      buyBest(items.filter((i) => i.action.type === "raise"))
    ) {
      continue;
    }
    // 3. Nothing on the counter to come back for: reroll, if it keeps enough gold.
    const full = run.upgrades.length >= run.gear.slots;
    const worstHeld = Math.min(...run.upgrades.map(rate));
    const good = offers.some(
      ({ id }) =>
        worth(id) >= policy.rerollBelow &&
        levelFor(id) === 1 &&
        (!full || (policy.sells && rate(id) - worstHeld >= policy.sellMargin)),
    );
    const cost = rerollCost(table, shop.rerolls);
    const spare = cost <= run.gold * policy.rerollShare;
    if (
      !good &&
      (rerolls < policy.maxRerolls || spare) &&
      run.gold - cost >= policy.rerollKeep &&
      apply({ type: "reroll" })
    ) {
      rerolls++;
      continue;
    }
    break;
  }
  return { bought, raised, sold, rerolls, spent: start.gold - run.gold };
}

/** What `id` adds to the sets of the other upgrades in `held`, as `SET_VALUES` rates them. */
function setValue(id: string, held: readonly string[], content: ContentRegistry): number {
  const others = held.filter((h) => h !== id);
  return (content.get(id).traits ?? []).reduce((sum, trait) => {
    const count = 1 + others.filter((h) => content.get(h).traits?.includes(trait)).length;
    return sum + (SET_VALUES[count] ?? 0);
  }, 0);
}

/** The card the bot picks: the riskier one with the policy's `riskierChance`. */
export function pickCard(policy: SkillPolicy, rng: Rng): Risk {
  return rng.next() < policy.riskierChance ? "riskier" : "safer";
}
