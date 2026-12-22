import type { ContentRegistry } from "../core/content/registry";
import type { ShopTable } from "../core/content/shop";
import type { Rng } from "../core/rng";
import type { Risk } from "../core/run/choice";
import type { RunState } from "../core/run/run";
import { priceOf, refundOf, rerollCost, type ShopAction, type ShopResult } from "../core/run/shop";
import { type SkillPolicy, upgradeValue } from "./policy";

/**
 * The bot between legs: its shopping and its pick of opponent card, by its skill's policy
 * (`policy.ts` documents both). Its randomness comes from its own `Rng`.
 */

/** What the bot did in one shop visit. */
export interface ShopTrip {
  readonly bought: readonly string[];
  readonly sold: readonly string[];
  readonly rerolls: number;
  /** Gold spent on purchases and rerolls, less the refunds of what it sold. */
  readonly spent: number;
}

/** The most actions one visit takes, far more than any wallet pays for. */
const MAX_ACTIONS = 64;

/**
 * Shops in the open shop of `run`, acting through `act` (the session's `shop`), and returns what it
 * did. Leaves the shop open.
 */
export function goShopping(
  start: RunState,
  act: (action: ShopAction) => ShopResult,
  policy: SkillPolicy,
  content: ContentRegistry,
  table: ShopTable,
  rng: Rng,
): ShopTrip {
  let run = start;
  const bought: string[] = [];
  const sold: string[] = [];
  let rerolls = 0;
  // Each upgrade's rating for this visit: its value plus noise drawn once, in the order seen.
  const ratings = new Map<string, number>();
  const rate = (id: string): number => {
    let r = ratings.get(id);
    if (r === undefined) {
      r = upgradeValue(id) + rng.gaussian(0, policy.shopNoise);
      ratings.set(id, r);
    }
    return r;
  };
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
    const items = [
      ...offers.map((o) => ({ id: o.id, item: { offer: o.offer } as const })),
      ...table.staples.map((s) => ({ id: s.id, item: { staple: s.id } as const })),
    ].sort((a, b) => rate(b.id) - rate(a.id) || (a.id < b.id ? -1 : 1));

    // 1. A slot free: buy the best-rated thing it can afford.
    if (run.upgrades.length < table.slots) {
      const pick = items.find(
        (i) => rate(i.id) >= policy.minValue && run.gold >= priceOf(i.id, content, table),
      );
      if (pick !== undefined && apply({ type: "buy", item: pick.item })) {
        bought.push(pick.id);
        continue;
      }
    } else if (policy.sells && run.upgrades.length > 0) {
      // 2. Every slot taken: swap the worst-rated upgrade held for a clearly better offer.
      const worstSlot = run.upgrades.reduce(
        (worst, id, slot) => (rate(id) < rate(run.upgrades[worst] ?? id) ? slot : worst),
        0,
      );
      const worst = run.upgrades[worstSlot];
      if (worst !== undefined) {
        const refund = refundOf(worst, content, table);
        const better = offers
          .filter(
            (o) =>
              rate(o.id) - rate(worst) >= policy.sellMargin &&
              run.gold + refund >= priceOf(o.id, content, table),
          )
          .sort((a, b) => rate(b.id) - rate(a.id))[0];
        if (better !== undefined && apply({ type: "sell", slot: worstSlot })) {
          sold.push(worst);
          if (apply({ type: "buy", item: { offer: better.offer } })) bought.push(better.id);
          continue;
        }
      }
    }
    // 3. Nothing on the counter worth having: reroll, if it keeps enough gold.
    const good = offers.some((o) => rate(o.id) >= policy.rerollBelow);
    const cost = rerollCost(table, shop.rerolls);
    if (
      !good &&
      rerolls < policy.maxRerolls &&
      run.gold - cost >= policy.rerollKeep &&
      apply({ type: "reroll" })
    ) {
      rerolls++;
      continue;
    }
    break;
  }
  return { bought, sold, rerolls, spent: start.gold - run.gold };
}

/** The card the bot picks: the riskier one with the policy's `riskierChance`. */
export function pickCard(policy: SkillPolicy, rng: Rng): Risk {
  return rng.next() < policy.riskierChance ? "riskier" : "safer";
}
