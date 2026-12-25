import { scaleRing } from "../board/geometry";
import { defineEffect, type EffectState, PRIORITY } from "../effects/effect";
import { RULE_TWIST_CONTENT, RULE_TWIST_FACTORIES, ruleTwistDetail } from "./rule-twists";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";

/**
 * The rule twists: effects that change the rules of one leg, carried by the opponent card the
 * player picks (`run/choice.ts`). A twist is active for that leg only, and its state, if it keeps
 * one, starts afresh with the leg.
 *
 * Twists use the same hooks as everything else:
 * - a rule of the match (a start score, the rival's head start, a visit that keeps a player at the
 *   oche) is `modifyMatch`, resolved once before the leg starts, so the checkout solver, the AI and
 *   the HUD simply see a leg played that way;
 * - extra pay (happy hour, a bounty on a segment, a rowdy house) is `modifyReward`, on the player's
 *   rewards only;
 * - a shorter visit timer is `modifyConditions`, a narrower board `modifyBoard`, a shaking hand
 *   `modifySway`, and a finish from any ring `scoreHit` (the upgrades' `ring-finish`, for everyone).
 *
 * **No twist makes a leg impossible,** alone or with any upgrades and hazards: every start score is
 * at least 2, no ring disappears, and the timer never goes below what the hazards leave of it by
 * itself, nor below the floor every leg has (`leastVisitMs`). A twist that makes the finish
 * harder to hit says so (`twists.test.ts` holds them to it).
 *
 * Each factory's numbers are the twist's data. A leg in play keeps the numbers it started with, in
 * its save too (`run/deal.ts`), so they can change without breaking one. A number a card rolls
 * afresh for each leg (the bounty's segment) is listed in the ladder's card table
 * (`CardTable.rolls`), and the card carries the value it rolled.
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

/** The state of a twist that keeps none: its slot holds null, and a save's anything else is refused. */
const STATELESS = {
  initialState: null,
  assertState: (state: EffectState): void => {
    if (state !== null) throw new RangeError("this twist keeps no state");
  },
} as const;

/**
 * Short clock: a visit of the player's never has more than `ms` of aiming time. It caps the time
 * rather than scaling it, after the hazards that scale it: last call bites only once it leaves less
 * than the cap, so together they never leave less time than last call does by itself. An upgrade
 * that adds time (the Gold Watch) adds it on top. The rival has no timer.
 */
export const shortClock = defineFactory({
  type: "short-clock",
  priority: PRIORITY.scale + 25,
  scope: "player",
  numbers: { ms: { min: 6000, max: 60_000 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyConditions: (c) => ({ ...c, visitTimeMs: Math.min(c.visitTimeMs, numbers.ms) }),
  }),
});

/** Head start: the rival starts the leg `points` ahead of the player, but never on less than 2. */
export const headStart = defineFactory({
  type: "head-start",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: { points: { min: 1, max: 400, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyMatch: (rules) => ({
      ...rules,
      rivalHeadStart: Math.min(numbers.points, rules.startScore - 2),
    }),
  }),
});

/**
 * Stay on: whoever scores `points` or more in a visit throws the next one too. Each such visit takes
 * that much off, so nobody stays for ever.
 */
export const stayOn = defineFactory({
  type: "stay-on",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: { points: { min: 60, max: 180, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyMatch: (rules) => ({ ...rules, stayFrom: numbers.points }),
  }),
});

/**
 * Quiet leg: the leg's hazards stay away (`Effect.clearsHazards`), and the treble and double rings
 * are `width` times as wide for everyone. It scales, so ring upgrades still widen the player's.
 */
export const quietLeg = defineFactory({
  type: "quiet-leg",
  priority: PRIORITY.scale,
  scope: "everyone",
  numbers: { width: { min: 0.5, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    clearsHazards: true,
    modifyBoard: (m) => scaleRing(scaleRing(m, "treble", numbers.width), "double", numbers.width),
  }),
});

/**
 * Rowdy house: the fuller the crowd meter, the more the player's darts pay and the more their hand
 * sways, from no change when it is empty up to `gold` times the gold and `sway` times the sway once
 * it is at `full`. The bonuses (a 180, a checkout) already follow the crowd, so it leaves them be.
 */
export const rowdyHouse = defineFactory({
  type: "rowdy-house",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: {
    full: { min: 1, max: 100, integer: true },
    gold: { min: 1, max: 5 },
    sway: { min: 1, max: 2 },
  },
  create: ({ id, priority, scope, numbers }) => {
    const atCrowd = (crowd: number, factor: number): number =>
      1 + (factor - 1) * Math.min(1, crowd / numbers.full);
    return {
      id,
      priority,
      scope,
      ...STATELESS,
      modifySway: (p, { crowd }) => ({
        ...p,
        sway: { ...p.sway, amplitudeMm: p.sway.amplitudeMm * atCrowd(crowd, numbers.sway) },
      }),
      modifyReward: (r, { economy }) =>
        r.kind === "dart" ? { ...r, gold: r.gold * atCrowd(economy.crowd, numbers.gold) } : r,
    };
  },
});

export const TWIST_FACTORIES: readonly EffectFactory[] = Object.freeze([
  happyHour,
  startScore,
  bounty,
  shortClock,
  headStart,
  stayOn,
  quietLeg,
  rowdyHouse,
  ...RULE_TWIST_FACTORIES,
]);

/**
 * The seventeen rule twists, the last seven from `rule-twists.ts`. Names and copy are our own. A description never names a number: the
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
    effect: { type: "happy-hour", numbers: { goldFactor: 2, visits: 3 } },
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
  {
    id: "closing-time",
    kind: "twist",
    name: "Closing Time",
    description: "The landlord wants to go home. You get less time to throw each visit.",
    rarity: "common",
    tags: ["timer"],
    effect: { type: "short-clock", numbers: { ms: 9000 } },
  },
  {
    id: "head-start",
    kind: "twist",
    name: "Head Start",
    description: "Your rival has had a word with the scorer. They start the leg ahead of you.",
    rarity: "common",
    tags: ["rules"],
    effect: { type: "head-start", numbers: { points: 40 } },
  },
  {
    id: "stay-on",
    kind: "twist",
    name: "Winner Stays On",
    description: "House rule: whoever has a big visit throws again. That goes for your rival too.",
    rarity: "common",
    tags: ["rules", "order"],
    effect: { type: "stay-on", numbers: { points: 100 } },
  },
  {
    id: "quiet-night",
    kind: "twist",
    name: "Quiet Night",
    description:
      "Nobody in, so no hazards. But trebles and doubles are narrower for you both, so the finish is harder to hit.",
    rarity: "common",
    tags: ["board", "hazards"],
    effect: { type: "quiet-leg", numbers: { width: 0.75 } },
  },
  {
    id: "any-way-home",
    kind: "twist",
    name: "Any Way Home",
    description:
      "It's late and nobody is fussy. You and your rival can finish in any bed, however low you leave it.",
    rarity: "common",
    tags: ["rules", "finish"],
    effect: {
      type: "ring-finish",
      scope: "everyone",
      numbers: { single: 1, double: 1, treble: 1, outerBull: 1, bull: 1 },
    },
  },
  {
    id: "rowdy-house",
    kind: "twist",
    name: "Rowdy House",
    description:
      "A coach party has come in. The louder the crowd, the more your darts pay and your hand shakes.",
    rarity: "common",
    tags: ["crowd", "gold"],
    effect: { type: "rowdy-house", numbers: { full: 100, gold: 2, sway: 1.4 } },
  },
  ...RULE_TWIST_CONTENT,
]);

/**
 * One line on what a twist does in this leg, with the numbers its card rolled, for the card and
 * the HUD: `701 to start`, `Money on the 17: +4 gold a dart`. `visitTimeMs` is the time the player
 * really has for a visit, when it is known: upgrades and hazards change the clock too, and a twist
 * about the clock shows what is left of it after all of them.
 */
export function twistDetail(
  def: ContentDef,
  rolled: Readonly<Record<string, number>>,
  visitTimeMs?: number,
): string {
  const n = { ...def.effect.numbers, ...rolled };
  switch (def.effect.type) {
    case "start-score":
      return `${n.startScore} to start`;
    case "happy-hour":
      return `${times(n.goldFactor ?? 1)} gold for your first ${n.visits} visits`;
    case "bounty":
      return `Money on the ${n.segment}: +${n.gold} gold a dart`;
    case "short-clock":
      return `${seconds(visitTimeMs ?? n.ms ?? 0)} seconds a visit`;
    case "head-start":
      return `Your rival starts ${n.points} points ahead`;
    case "stay-on":
      return `Score ${n.points} or more to throw again`;
    case "quiet-leg":
      return `Trebles, doubles ${percent(1 - (n.width ?? 1))} narrower`;
    case "ring-finish":
      return "Any bed can finish the leg";
    case "rowdy-house":
      return `Full crowd: ×${n.gold} gold, +${percent((n.sway ?? 1) - 1)} sway`;
    default:
      return ruleTwistDetail(def.effect.type, n) ?? def.description;
  }
}

/** Milliseconds as seconds, to a tenth: `9`, `7.5`. */
function seconds(ms: number): string {
  return String(Math.round(ms / 100) / 10);
}

function percent(share: number): string {
  return `${Math.round(share * 100)}%`;
}

function times(factor: number): string {
  return factor === 2 ? "Double" : factor === 3 ? "Triple" : `×${factor}`;
}
