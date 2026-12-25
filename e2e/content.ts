import { type Character, characterOf } from "../src/core/content/cast";
import { GAME_CONTENT } from "../src/core/content/game";
import { drawPeople, PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { SHOP } from "../src/core/content/shop";
import { twistDetail } from "../src/core/content/twists";
import type { Risk } from "../src/core/run/choice";
import { priceOf, refundOf, rerollCost } from "../src/core/run/shop";
import { finalScore, scoreFactor, termsOf } from "../src/core/run/terms";
import { count } from "../src/ui/count";

/**
 * The game's own numbers as the screens show them. The specs take a price, a reward or a factor from
 * here rather than hold a copy, so a change to the balance moves both, and the page still has to show
 * exactly that number.
 */

/** What `level` of the upgrade `id` costs in the shop. */
export const price = (id: string, level = 1): number => priceOf(id, GAME_CONTENT, SHOP, level);

/** What the upgrade `id` sells for at `level`. */
export const refund = (id: string, level = 1): number => refundOf(id, GAME_CONTENT, SHOP, level);

/** What the next reroll costs after `rerolls` of them in a visit. */
export const reroll = (rerolls: number): number => rerollCost(SHOP, rerolls);

/** Whom a run on `seed` meets at leg `leg`, from 0, or on its safer card. */
export const characterOn = (seed: string, leg = 0): Character =>
  characterOf(drawPeople(PLACEHOLDER_LADDER, seed)[leg]?.own ?? "");

/** Their name. */
export const foeOn = (seed: string, leg = 0): string => characterOn(seed, leg).name;

/** What a win pays on the `risk` card with `twist`. */
export function cardReward(risk: Risk, twist: string): string {
  const cards = PLACEHOLDER_LADDER.cards;
  if (cards === undefined) throw new Error("the ladder has no cards");
  const { gold, extra } = cards[risk];
  return `+${gold + (extra?.[twist] ?? 0)} gold for the win`;
}

/** What beating the boss of leg `leg`, from 0, pays. */
export function bossReward(leg: number): string {
  const purse = PLACEHOLDER_LADDER.legs[leg]?.purse;
  if (purse === undefined) throw new Error(`leg ${leg} has no purse`);
  return `+${purse} gold for the win`;
}

/** The line under a twist's name, with the numbers this leg rolled for it. */
export const twistLine = (id: string, rolled: Readonly<Record<string, number>> = {}): string =>
  twistDetail(GAME_CONTENT.get(id), rolled, 0);

/** What a night does to the run score, as its line says it. */
export const nightFactor = (night: string, hints = true): string =>
  `Run score ×${scoreFactor(termsOf(night, hints))}`;

/** The run score of `points` on `night`, as the daily run writes it. */
export const runScore = (night: string, points: number): string =>
  count(finalScore({ score: points, terms: termsOf(night) }));
