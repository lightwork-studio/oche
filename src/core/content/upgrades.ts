import { type BoardModifiers, type ScalableRing, scaleRing } from "../board/geometry";
import type { Ring } from "../board/hit-test";
import { defineEffect, type EffectState, PRIORITY } from "../effects/effect";
import { type ContentDef, defineFactory, type EffectFactory, type NumberSpec } from "./schema";

/**
 * The upgrades the shop sells (`run/shop.ts`), as content, and the effect factories they use.
 *
 * - **Staples** (`STAPLE_CONTENT`) are always in stock (`content/shop.ts` lists them with their
 *   prices) and can be bought again and again: each copy takes a slot and stacks with the others.
 *   They are small, plain upgrades that keep the shop useful on any visit.
 * - **Upgrades** (`UPGRADE_CONTENT`) are rolled onto the counter by rarity, and the player owns
 *   each one at most once. They come in four groups, by what they work on: the rings and the board,
 *   the sway and the breath, the darts' count and value, and the gold.
 *
 * Every number an upgrade uses is in its content entry, so tuning (M4.T7) changes data, not code.
 * The factories below are the code: each one reads its numbers and builds one effect.
 *
 * **Who they help.** The board is shared, so the ring upgrades (`ring-scale`) widen the rings for
 * the opponent's darts too; the plan keeps one board for both players. Everything else works on
 * the player's own darts, hand and gold only.
 */

/**
 * The state of an upgrade that keeps none: its slot holds null, and a save that holds anything else
 * there is refused as it loads.
 */
const STATELESS = {
  initialState: null,
  assertState: (state: EffectState): void => {
    if (state !== null) {
      throw new RangeError(`this upgrade keeps no state: ${JSON.stringify(state)}`);
    }
  },
} as const;

/** The width scale numbers of `ring-scale`, one per ring, 1 for no change. */
const RING_SCALES = {
  bull: { min: 0.5, max: 3 },
  outerBull: { min: 0.5, max: 3 },
  treble: { min: 0.5, max: 3 },
  double: { min: 0.5, max: 3 },
} as const satisfies Record<ScalableRing, NumberSpec>;

/** Board: multiplies the width of each ring by its number (a "scale"), for everyone's darts. */
export const ringScale = defineFactory({
  type: "ring-scale",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: RING_SCALES,
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyBoard: (m) =>
      (Object.keys(RING_SCALES) as ScalableRing[]).reduce<BoardModifiers>(
        (board, ring) => (numbers[ring] === 1 ? board : scaleRing(board, ring, numbers[ring])),
        m,
      ),
  }),
});

/**
 * Landing: a dart of the player's that lands within `reachMm` of the circle at `radiusMm` from the
 * centre is drawn `pull` of the way to it, straight in or out, so it keeps its segment. With the
 * radius of a ring's middle line (103 mm for the treble) the ring catches darts that would have
 * just missed it. The circle doesn't turn with the board, so it works the same on a turning one.
 */
export const ringPull = defineFactory({
  type: "ring-pull",
  priority: PRIORITY.add,
  scope: "player",
  numbers: {
    radiusMm: { min: 1, max: 170 },
    reachMm: { min: 0, max: 20 },
    pull: { min: 0, max: 1 },
  },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyLanding: (p) => {
      const r = Math.hypot(p.x, p.y);
      if (r === 0 || Math.abs(r - numbers.radiusMm) > numbers.reachMm) return p;
      const to = numbers.radiusMm + (r - numbers.radiusMm) * (1 - numbers.pull);
      return { x: (p.x * to) / r, y: (p.y * to) / r };
    },
  }),
});

/** Sway: multiplies the sway's amplitude (a "scale"). Below 1 steadies the hand. */
export const swayScale = defineFactory({
  type: "sway-scale",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0.1, max: 2 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p) => ({
      ...p,
      sway: { ...p.sway, amplitudeMm: p.sway.amplitudeMm * numbers.factor },
    }),
  }),
});

/** Sway: multiplies how fast the sway drifts (a "scale"). Below 1 slows it, so it is easier to time. */
export const swayPace = defineFactory({
  type: "sway-pace",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0.1, max: 2 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p) => ({
      ...p,
      sway: { ...p.sway, frequencyHz: p.sway.frequencyHz * numbers.factor },
    }),
  }),
});

/** Whether `remaining` can be checked out with one dart under the plain rules: a double or the bull. */
export function isOneDartFinish(remaining: number): boolean {
  return remaining === 50 || (remaining % 2 === 0 && remaining >= 2 && remaining <= 40);
}

/**
 * Sway: multiplies the sway's amplitude by `factor` while the player's next dart can finish the
 * leg on its own (`isOneDartFinish`): a double from 2 to 40, or the bull on 50.
 */
export const finishSteady = defineFactory({
  type: "finish-steady",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p, { dart }) =>
      dart !== null && isOneDartFinish(dart.remaining)
        ? { ...p, sway: { ...p.sway, amplitudeMm: p.sway.amplitudeMm * numbers.factor } }
        : p,
  }),
});

/** Sway: adds `ms` to the breath budget of each visit (an "add"). */
export const breathBonus = defineFactory({
  type: "breath-bonus",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { ms: { min: 0, max: 5000 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p) => ({
      ...p,
      breathe: { ...p.breathe, budgetMs: p.breathe.budgetMs + numbers.ms },
    }),
  }),
});

/** One number per ring a dart can score in, with the same range. */
function perRing(spec: NumberSpec) {
  return { single: spec, double: spec, treble: spec, outerBull: spec, bull: spec } as const;
}

type PerRing = Readonly<Record<keyof ReturnType<typeof perRing>, number>>;

/** A per-ring number for `ring`, or null for a miss. */
function ofRing(numbers: PerRing, ring: Ring): number | null {
  switch (ring) {
    case "miss":
      return null;
    case "outer-bull":
      return numbers.outerBull;
    default:
      return numbers[ring];
  }
}

/**
 * Value: multiplies the score of a dart of the player's by its ring's number (a "scale"): 1.5 for
 * trebles makes a treble 20 score 90, and 0 for singles makes every single score nothing. The
 * pipeline rounds the result to a whole number.
 */
export const ringScore = defineFactory({
  type: "ring-score",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: perRing({ min: 0, max: 4 }),
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    scoreHit: (s) => {
      const factor = ofRing(numbers, s.hit.ring);
      return factor === null || factor === 1
        ? s
        : { ...s, hit: { ...s.hit, score: s.hit.score * factor } };
    },
  }),
});

/**
 * Count: adds `darts` to a visit of the player's, at most `perLeg` times a leg. It offers them on
 * the last dart of a visit that scores points (a score above 0) while it has a charge left, and
 * the match adds them only when that dart leaves the visit going, so a visit that ends on a miss,
 * a dart that scores nothing, a bust or a checkout spends nothing. The state counts the charges
 * spent this leg, and starts again from 0 when a leg ends.
 */
export const extraDart = defineFactory({
  type: "extra-dart",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: {
    darts: { min: 1, max: 3, integer: true },
    perLeg: { min: 1, max: 9, integer: true },
  },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<number>({
      id,
      priority,
      scope,
      initialState: 0,
      assertState: (state: EffectState) => {
        if (
          typeof state !== "number" ||
          !Number.isInteger(state) ||
          state < 0 ||
          state > numbers.perLeg
        ) {
          throw new RangeError(
            `the darts added this leg must be a whole number from 0 to ${numbers.perLeg}: ${String(state)}`,
          );
        }
      },
      scoreHit: (s, { state, dart }) =>
        state < numbers.perLeg && dart.index === dart.dartsAllowed - 1 && s.hit.score > 0
          ? { ...s, extraDarts: s.extraDarts + numbers.darts }
          : s,
      onDartLanded: (_dart, { state, applied }) => (applied.extraDarts > 0 ? state + 1 : state),
      onLegEnd: () => 0,
    }),
});

/** Gold: a dart of the player's that pays gold pays its ring's number more (an "add"). */
export const ringGold = defineFactory({
  type: "ring-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: perRing({ min: 0, max: 100 }),
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r, { dart }) =>
      r.kind === "dart" ? { ...r, gold: r.gold + (ofRing(numbers, dart.hit.ring) ?? 0) } : r,
  }),
});

/**
 * Gold: a dart of the player's that pays gold pays `goldPerLevel` more for each level of the hot
 * streak it was thrown on (an "add").
 */
export const streakGold = defineFactory({
  type: "streak-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { goldPerLevel: { min: 0, max: 100 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r, { economy }) =>
      r.kind === "dart" ? { ...r, gold: r.gold + numbers.goldPerLevel * economy.streak } : r,
  }),
});

/**
 * Gold: a checkout pays interest on the gold the player holds when it lands: `rate` of it, rounded
 * down, and at most `max` (an "add").
 */
export const checkoutInterest = defineFactory({
  type: "checkout-interest",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { rate: { min: 0, max: 1 }, max: { min: 0, max: 1000, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r, { economy }) =>
      r.kind === "checkout"
        ? { ...r, gold: r.gold + Math.min(numbers.max, Math.floor(economy.gold * numbers.rate)) }
        : r,
  }),
});

export const UPGRADE_FACTORIES: readonly EffectFactory[] = Object.freeze([
  ringScale,
  ringPull,
  swayScale,
  swayPace,
  finishSteady,
  breathBonus,
  ringScore,
  extraDart,
  ringGold,
  streakGold,
  checkoutInterest,
]);

/** The staples: always in stock, and they stack. */
export const STAPLE_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "fresh-flights",
    kind: "upgrade",
    name: "Fresh Flights",
    description: "A crisp new set of flights: the aim sways 5% less. Stacks.",
    rarity: "common",
    tags: ["staple", "sway"],
    effect: { type: "sway-scale", numbers: { factor: 0.95 } },
  },
  {
    id: "bar-towel",
    kind: "upgrade",
    name: "Bar Towel",
    description: "Dry hands hold a breath 150 ms longer each visit. Stacks.",
    rarity: "common",
    tags: ["staple", "breath"],
    effect: { type: "breath-bonus", numbers: { ms: 150 } },
  },
]);

const NO_RING_SCALE = { bull: 1, outerBull: 1, treble: 1, double: 1 } as const;
const NO_RING_FACTOR = { single: 1, double: 1, treble: 1, outerBull: 1, bull: 1 } as const;
const NO_RING_GOLD = { single: 0, double: 0, treble: 0, outerBull: 0, bull: 0 } as const;

/**
 * The first fifteen upgrades, by group: five for the rings and the board, four for the sway and
 * the breath, three for the darts' count and value, and three for the gold. Each carries its group
 * as a tag (`board`, `hand`, `darts`, `economy`).
 */
export const UPGRADE_CONTENT: readonly ContentDef[] = Object.freeze([
  // The rings and the board.
  {
    id: "fat-wire",
    kind: "upgrade",
    name: "Fat Wire",
    description:
      "The landlord rewired the board with thick wire: the treble ring is 25% wider, for both of you.",
    rarity: "common",
    tags: ["board", "treble"],
    effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, treble: 1.25 } },
  },
  {
    id: "wide-lane",
    kind: "upgrade",
    name: "Wide Lane",
    description: "A roomier outer lane: the double ring is 30% wider, for both of you.",
    rarity: "common",
    tags: ["board", "double"],
    effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, double: 1.3 } },
  },
  {
    id: "bullseye-lens",
    kind: "upgrade",
    name: "Bullseye Lens",
    description:
      "Squint through the bottle glass: the bull is 60% wider and the outer bull 25%, for both of you.",
    rarity: "uncommon",
    tags: ["board", "bull"],
    effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, bull: 1.6, outerBull: 1.25 } },
  },
  {
    id: "old-faithful",
    kind: "upgrade",
    name: "Old Faithful",
    description:
      "The club's worn old board, soft from years of darts: every ring is 20% wider, for both of you.",
    rarity: "rare",
    tags: ["board", "treble", "double", "bull"],
    effect: {
      type: "ring-scale",
      numbers: { bull: 1.2, outerBull: 1.2, treble: 1.2, double: 1.2 },
    },
  },
  {
    id: "lodestone-tips",
    kind: "upgrade",
    name: "Lodestone Tips",
    description:
      "Your darts find the treble: one landing within 6 mm of the ring's middle line is pulled 50% of the way onto it.",
    rarity: "rare",
    tags: ["board", "treble"],
    effect: { type: "ring-pull", numbers: { radiusMm: 103, reachMm: 6, pull: 0.5 } },
  },
  // The sway and the breath.
  {
    id: "chalked-fingers",
    kind: "upgrade",
    name: "Chalked Fingers",
    description: "A pinch of chalk from the cue rack: the aim sways 15% less.",
    rarity: "common",
    tags: ["hand", "sway"],
    effect: { type: "sway-scale", numbers: { factor: 0.85 } },
  },
  {
    id: "deep-lungs",
    kind: "upgrade",
    name: "Deep Lungs",
    description: "Years of shouting last orders: hold a breath 600 ms longer each visit.",
    rarity: "uncommon",
    tags: ["hand", "breath"],
    effect: { type: "breath-bonus", numbers: { ms: 600 } },
  },
  {
    id: "slow-pulse",
    kind: "upgrade",
    name: "Slow Pulse",
    description: "Decaf only tonight: the aim drifts 25% slower, so it is easier to time.",
    rarity: "uncommon",
    tags: ["hand", "sway"],
    effect: { type: "sway-pace", numbers: { factor: 0.75 } },
  },
  {
    id: "ice-in-the-veins",
    kind: "upgrade",
    name: "Ice in the Veins",
    description: "When one dart can win the leg, the aim sways 75% less.",
    rarity: "legendary",
    tags: ["hand", "sway", "finish"],
    effect: { type: "finish-steady", numbers: { factor: 0.25 } },
  },
  // The darts' count and value.
  {
    id: "brass-barrels",
    kind: "upgrade",
    name: "Brass Barrels",
    description: "Heavy darts that bite deep: your trebles score 20% more, rounded.",
    rarity: "uncommon",
    tags: ["darts", "treble"],
    effect: { type: "ring-score", numbers: { ...NO_RING_FACTOR, treble: 1.2 } },
  },
  {
    id: "spare-flight",
    kind: "upgrade",
    name: "Spare Flight",
    description: "Once a leg, a visit of yours whose last dart scores points gets one more dart.",
    rarity: "rare",
    tags: ["darts", "count"],
    effect: { type: "extra-dart", numbers: { darts: 1, perLeg: 1 } },
  },
  {
    id: "top-shelf-only",
    kind: "upgrade",
    name: "Top Shelf Only",
    description:
      "No cheap stuff: your trebles score 50% more and your singles score nothing, so some small finishes become impossible.",
    rarity: "legendary",
    tags: ["darts", "treble"],
    effect: { type: "ring-score", numbers: { ...NO_RING_FACTOR, treble: 1.5, single: 0 } },
  },
  // The gold.
  {
    id: "pint-money",
    kind: "upgrade",
    name: "Pint Money",
    description: "The regulars stand you a round: every double and bull you hit pays 3 more gold.",
    rarity: "common",
    tags: ["economy", "double", "bull"],
    effect: { type: "ring-gold", numbers: { ...NO_RING_GOLD, double: 3, bull: 3 } },
  },
  {
    id: "tab-runner",
    kind: "upgrade",
    name: "Tab Runner",
    description:
      "Put it on the tab: each dart that pays gold pays 1 more gold for every streak level.",
    rarity: "uncommon",
    tags: ["economy", "streak"],
    effect: { type: "streak-gold", numbers: { goldPerLevel: 1 } },
  },
  {
    id: "tip-jar",
    kind: "upgrade",
    name: "Tip Jar",
    description: "A checkout pays 10% of the gold you hold, up to 30 more.",
    rarity: "rare",
    tags: ["economy", "checkout"],
    effect: { type: "checkout-interest", numbers: { rate: 0.1, max: 30 } },
  },
]);
