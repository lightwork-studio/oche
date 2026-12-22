import { defineEffect, type EffectState, PRIORITY } from "../effects/effect";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * The rule twists: effects that change the rules of one leg, carried by the opponent card the
 * player picks (`run/choice.ts`). A twist is active for that leg only, and its state, if it keeps
 * one, starts afresh with the leg.
 *
 * Twists use the same hooks as everything else:
 * - a start score (a short leg of 301, a long night of 701) is `modifyMatch`, resolved once before
 *   the leg starts, so the checkout solver, the AI and the HUD simply see a leg of that length;
 * - extra pay (happy hour, a bounty on a segment) is `modifyReward`, on the player's rewards only.
 *
 * Each factory's numbers are the twist's data. A number a card rolls afresh for each leg (the
 * bounty's segment) is listed in the ladder's card table (`CardTable.rolls`), and the card carries
 * the value it rolled.
 */

/** Happy hour's state: the player's visits finished this leg. */
export type HappyHourState = { readonly visits: number };

const NO_VISITS: HappyHourState = Object.freeze({ visits: 0 });

/** More of the player's visits than a leg can hold: a save holds at most 20,000 darts. */
const MAX_VISITS = 20_000;

/**
 * Happy hour: for the player's first `visits` visits of the leg, every reward of theirs pays
 * `goldFactor` times the gold. A bonus at the end of the last of those visits still counts.
 */
export const happyHour = defineFactory({
  type: "happy-hour",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: {
    goldFactor: { min: 1, max: 5 },
    visits: { min: 1, max: 50, integer: true },
  },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<HappyHourState>({
      id,
      priority,
      scope,
      initialState: NO_VISITS,
      modifyReward: (reward, { state }) =>
        state.visits < numbers.visits
          ? { ...reward, gold: reward.gold * numbers.goldFactor }
          : reward,
      assertState: (state) => assertVisits(state),
      onVisitEnd: (visit, { state, owner }) =>
        owner !== null && visit.player !== owner ? state : { visits: state.visits + 1 },
      onLegEnd: () => NO_VISITS,
    }),
});

function assertVisits(state: EffectState): void {
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    throw new RangeError("happy hour's state must be an object");
  }
  const extra = Object.keys(state).find((k) => k !== "visits");
  if (extra !== undefined) throw new RangeError(`${extra} isn't a field of happy hour's state`);
  const { visits } = state as Record<string, EffectState>;
  if (
    typeof visits !== "number" ||
    !Number.isInteger(visits) ||
    visits < 0 ||
    visits > MAX_VISITS
  ) {
    throw new RangeError(`visits must be a whole number from 0 to ${MAX_VISITS}: ${visits}`);
  }
}

/** A start score: every player starts the leg on `startScore` instead of 501. */
export const startScore = defineFactory({
  type: "start-score",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: { startScore: { min: 101, max: 1001, integer: true } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<null>({
      id,
      priority,
      scope,
      initialState: null,
      modifyMatch: (rules) => ({ ...rules, startScore: numbers.startScore }),
      assertState: (state) => {
        if (state !== null) throw new RangeError("a start score keeps no state");
      },
    }),
});

/**
 * Bounty: every dart of the player's that scores in `segment`, in any of its rings, pays `gold`
 * more gold and `score` more run score, after the hot streak and the crowd.
 */
export const bounty = defineFactory({
  type: "bounty",
  priority: PRIORITY.add,
  scope: "player",
  numbers: {
    segment: { min: 1, max: 20, integer: true },
    gold: { min: 0, max: 100 },
    score: { min: 0, max: 1000 },
  },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<null>({
      id,
      priority,
      scope,
      initialState: null,
      modifyReward: (reward, { dart, visit }) =>
        reward.kind === "dart" && visit === null && dart.hit.segment === numbers.segment
          ? { ...reward, gold: reward.gold + numbers.gold, score: reward.score + numbers.score }
          : reward,
      assertState: (state) => {
        if (state !== null) throw new RangeError("a bounty keeps no state");
      },
    }),
});

export const TWIST_FACTORIES: readonly EffectFactory[] = Object.freeze([
  happyHour,
  startScore,
  bounty,
]);

/**
 * The first four rule twists. Names and copy are our own. A description never names a number: the
 * numbers live in `effect.numbers`, and the detail line (`twistDetail`) shows them.
 */
export const TWIST_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "happy-hour",
    kind: "twist",
    name: "Happy Hour",
    description: "The bar is buying. Your darts pay extra gold for your first few visits.",
    rarity: "common",
    tags: ["gold"],
    effect: { type: "happy-hour", numbers: { goldFactor: 2, visits: 5 } },
  },
  {
    id: "short-leg",
    kind: "twist",
    name: "Short Leg",
    description: "Last orders are close. The leg starts lower, so there is less time to catch up.",
    rarity: "common",
    tags: ["rules"],
    effect: { type: "start-score", numbers: { startScore: 301 } },
  },
  {
    id: "long-night",
    kind: "twist",
    name: "Long Night",
    description:
      "Nobody is going home. The leg starts higher, and the hazards have longer to build up.",
    rarity: "common",
    tags: ["rules"],
    effect: { type: "start-score", numbers: { startScore: 701 } },
  },
  {
    id: "bounty-segment",
    kind: "twist",
    name: "Side Bet",
    description: "A regular has put money on a number. Every dart in it pays extra gold.",
    rarity: "common",
    tags: ["gold"],
    effect: { type: "bounty", numbers: { segment: 20, gold: 4, score: 0 } },
  },
]);

/**
 * One line on what a twist does in this leg, with the numbers its card rolled, for the card and
 * the HUD: `701 to start`, `Money on the 17: +4 gold a dart`.
 */
export function twistDetail(def: ContentDef, rolled: Readonly<Record<string, number>>): string {
  const n = { ...def.effect.numbers, ...rolled };
  switch (def.effect.type) {
    case "start-score":
      return `${n.startScore} to start`;
    case "happy-hour":
      return `${times(n.goldFactor ?? 1)} gold for your first ${n.visits} visits`;
    case "bounty":
      return `Money on the ${n.segment}: +${n.gold} gold a dart`;
    default:
      return def.description;
  }
}

function times(factor: number): string {
  return factor === 2 ? "Double" : factor === 3 ? "Triple" : `×${factor}`;
}
