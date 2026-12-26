import {
  type BoardModifiers,
  type BoardRings,
  type ScalableRing,
  scaleRing,
  setSegmentValue,
} from "../board/geometry";
import type { Hit, Ring } from "../board/hit-test";
import { defineEffect, type EffectState, type LegSoFar, PRIORITY } from "../effects/effect";
import { wholeScore } from "../effects/pipeline";
import type { Dart } from "../match/match";
import type { ThrowParams } from "../throw/thrower";
import { EXTRA_DARTS_PRIORITY } from "./quirk-parts";
import { defineFactory, type EffectFactory, type NumberSpec } from "./schema";

/**
 * The effect factories of the upgrades (`upgrades.ts`) and the set bonuses (`traits.ts`). They are
 * the code: each one reads its numbers and builds one effect. Every number comes from content, so
 * one factory serves many upgrades, and tuning changes data, not code. Most numbers can
 * change under a saved run. A `perLeg` can't go down without a new save version: `assertState`
 * refuses a leg that has spent more (docs/plan.md, "What a save is checked against").
 *
 * All of them work for the run's player only: the player's own board, darts, hand and gold.
 */

/**
 * The state of an upgrade that keeps none: its slot holds null, and a save that holds anything else
 * there is refused as it loads.
 */
export const STATELESS = {
  initialState: null,
  assertState: (state: EffectState): void => {
    if (state !== null) {
      throw new RangeError(`this upgrade keeps no state: ${JSON.stringify(state)}`);
    }
  },
} as const;

/** Throws a `RangeError` unless `state` is a whole number from 0 to `max`. */
function assertWhole(state: EffectState, max: number, what: string): void {
  if (typeof state !== "number" || !Number.isInteger(state) || state < 0 || state > max) {
    throw new RangeError(`${what} must be a whole number from 0 to ${max}: ${String(state)}`);
  }
}

/** Every dart the player has thrown in the leg. */
function dartsOf({ visits, darts }: LegSoFar): readonly Dart[] {
  return [...visits.flatMap((v) => v.darts), ...darts];
}

/** The width scale numbers of `ring-scale`, one per ring, 1 for no change. */
const RING_SCALES = {
  bull: { min: 0.5, max: 3 },
  outerBull: { min: 0.5, max: 3 },
  treble: { min: 0.5, max: 3 },
  double: { min: 0.5, max: 3 },
} as const satisfies Record<ScalableRing, NumberSpec>;

/** Board: multiplies the width of each ring by its number (a "scale"), on the player's board. */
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
 * The band around `radiusMm` that a dart scores in on a board with `rings`: the bulls as one, the
 * treble or the double. Null in a single, and for a ring with no width.
 */
function bandAt(
  rings: BoardRings,
  radiusMm: number,
): readonly [inner: number, outer: number] | null {
  const bands = [
    [0, rings.outerBull.outer],
    [rings.treble.inner, rings.treble.outer],
    [rings.double.inner, rings.double.outer],
  ] as const;
  return bands.find(([inner, outer]) => inner <= radiusMm && radiusMm < outer) ?? null;
}

/**
 * Landing: a dart of the player's that lands in the ring at `radiusMm` from the centre, or within
 * `reachMm` of its edge, is drawn `pull` of the way to that radius, straight in or out, so it keeps
 * its segment. With the radius of a ring's middle line (103 mm for the treble) the ring catches
 * darts that would have just missed it. The reach is measured from the edge on the player's own
 * board, so a ring made wider by a style or another upgrade still catches as much around it. The
 * ring doesn't turn with the board, so it works the same on a turning one.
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
    modifyLanding: (p, { board }) => {
      const r = Math.hypot(p.x, p.y);
      const band = bandAt(board.rings, numbers.radiusMm);
      if (r === 0 || band === null) return p;
      if (r < band[0] - numbers.reachMm || r > band[1] + numbers.reachMm) return p;
      const to = numbers.radiusMm + (r - numbers.radiusMm) * (1 - numbers.pull);
      return { x: (p.x * to) / r, y: (p.y * to) / r };
    },
  }),
});

/**
 * Board: sets what the segment numbered `segment` is worth on the player's board (a "set"), wherever
 * its number sits. A double and a treble of it score twice and three times as much, as usual.
 */
export const segmentValue = defineFactory({
  type: "segment-value",
  priority: PRIORITY.set,
  scope: "player",
  numbers: {
    segment: { min: 1, max: 20, integer: true },
    value: { min: 1, max: 20, integer: true },
  },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    modifyBoard: (m) => setSegmentValue(m, numbers.segment, numbers.value),
  }),
});

/**
 * Board and value: a trade on the treble ring, which is `width` times as wide on the player's board
 * and whose darts score `score` times as much (both "scales").
 */
export const trebleTrade = defineFactory({
  type: "treble-trade",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { width: { min: 0.3, max: 3 }, score: { min: 0.5, max: 4 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    modifyBoard: (m) => scaleRing(m, "treble", numbers.width),
    scoreHit: (s) =>
      s.hit.ring === "treble" ? { ...s, hit: { ...s.hit, score: s.hit.score * numbers.score } } : s,
  }),
});

/** The player's hand with its sway `factor` times as wide. */
export function steadied(p: ThrowParams, factor: number): ThrowParams {
  return { ...p, sway: { ...p.sway, amplitudeMm: p.sway.amplitudeMm * factor } };
}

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
    modifySway: (p) => steadied(p, numbers.factor),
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

/**
 * Sway: multiplies the sway's amplitude by `factor` while the player's next dart can win the leg
 * (`SwayContext.canWin`). Under the plain rules that is a double from 2 to 40, or the bull on 50. It
 * goes by what the player's darts are really worth and may finish on, so upgrades move it.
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
    modifySway: (p, { canWin }) => (canWin() ? steadied(p, numbers.factor) : p),
  }),
});

/** Sway: multiplies the sway's amplitude by `factor` while the player has `upTo` or less left. */
export const closingSteady = defineFactory({
  type: "closing-steady",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { upTo: { min: 2, max: 501, integer: true }, factor: { min: 0.1, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p, { dart }) =>
      dart !== null && dart.remaining <= numbers.upTo ? steadied(p, numbers.factor) : p,
  }),
});

/** Sway: multiplies the sway's amplitude by `factor` for the first dart of each visit. */
export const firstDartSteady = defineFactory({
  type: "first-dart-steady",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0.1, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p, { dart }) => (dart?.index === 0 ? steadied(p, numbers.factor) : p),
  }),
});

/**
 * Sway: every treble the player hits multiplies the sway's amplitude by `factor` for the rest of
 * the visit. The state counts the visit's trebles.
 */
export const trebleSteady = defineFactory({
  type: "treble-steady",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0.5, max: 1 } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<number>({
      id,
      priority,
      scope,
      initialState: 0,
      assertState: (state, { darts }) => {
        const hit = darts.filter((d) => d.hit.ring === "treble").length;
        if (state !== hit) {
          throw new RangeError(`the visit has ${hit} trebles, not ${JSON.stringify(state)}`);
        }
      },
      modifySway: (p, { state }) => steadied(p, numbers.factor ** state),
      onDartLanded: (landed, { state, dart }) =>
        dart.own && landed.hit.ring === "treble" ? state + 1 : state,
      onVisitEnd: (visit, { state, owner }) => (visit.player === owner ? 0 : state),
      onLegEnd: () => 0,
    }),
});

/**
 * Sway: after a visit of the player's that scored under `under`, a bust included, multiplies the
 * sway's amplitude by `factor` for their next visit. The state says whether the last visit was one.
 */
export const comebackSteady = defineFactory({
  type: "comeback-steady",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { under: { min: 1, max: 180, integer: true }, factor: { min: 0.1, max: 1 } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<boolean>({
      id,
      priority,
      scope,
      initialState: false,
      assertState: (state, { visits }) => {
        if (typeof state !== "boolean") {
          throw new RangeError(`whether the last visit was poor must be true or false: ${state}`);
        }
        if (state && visits.length === 0) {
          throw new RangeError("there was no visit yet to come back from");
        }
      },
      modifySway: (p, { state }) => (state ? steadied(p, numbers.factor) : p),
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner ? visit.scored < numbers.under : state,
      onLegEnd: () => false,
    }),
});

/** Release: multiplies how far a dart strays from the reticle as it leaves the hand (a "scale"). */
export const scatterScale = defineFactory({
  type: "scatter-scale",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0, max: 2 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p) => ({ ...p, scatterMm: p.scatterMm * numbers.factor }),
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

/**
 * Conditions: adds `ms` to the player's time for each visit. It runs after the scales, so a hazard
 * that shortens the timer (last call) doesn't shorten what this adds.
 */
export const visitTimeBonus = defineFactory({
  type: "visit-time",
  priority: PRIORITY.scale + 50,
  scope: "player",
  numbers: { ms: { min: 0, max: 60_000 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyConditions: (c) => ({ ...c, visitTimeMs: c.visitTimeMs + numbers.ms }),
  }),
});

/**
 * Conditions: multiplies how fast the board turns and how far the aim trails the mouse (a "scale"),
 * so it eases what the hazards added before it. The board turns for everyone, so it slows down for
 * the opponent too, who aims ahead of it and gains nothing.
 */
export const hazardEase = defineFactory({
  type: "hazard-ease",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { spin: { min: 0, max: 1 }, lag: { min: 0, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyConditions: (c) => ({
      ...c,
      spinDegPerS: c.spinDegPerS * numbers.spin,
      aimLagMs: c.aimLagMs * numbers.lag,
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
    changesPoints: true,
    scoreHit: (s) => {
      const factor = ofRing(numbers, s.hit.ring);
      return factor === null || factor === 1
        ? s
        : { ...s, hit: { ...s.hit, score: s.hit.score * factor } };
    },
  }),
});

/**
 * Value: like `ringScore`, but only while the player has more than `above` left, so it helps to get
 * down to a finish and leaves the finish alone.
 */
export const earlyScore = defineFactory({
  type: "early-score",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { above: { min: 170, max: 1000, integer: true }, ...perRing({ min: 0, max: 4 }) },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    scoreSteps: [numbers.above],
    scoreHit: (s, { dart }) => {
      const factor = dart.remaining > numbers.above ? ofRing(numbers, s.hit.ring) : null;
      return factor === null || factor === 1
        ? s
        : { ...s, hit: { ...s.hit, score: s.hit.score * factor } };
    },
  }),
});

/** Rules: the player's darts in each ring whose number is 1 may finish the leg too. */
export const ringFinish = defineFactory({
  type: "ring-finish",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: perRing({ min: 0, max: 1, integer: true }),
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    scoreHit: (s) =>
      !s.canFinish && ofRing(numbers, s.hit.ring) === 1 ? { ...s, canFinish: true } : s,
  }),
});

/** Rules: with `upTo` or less left, the player's darts in every ring may finish the leg. */
export const lowFinish = defineFactory({
  type: "low-finish",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: { upTo: { min: 1, max: 60, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    scoreSteps: [numbers.upTo],
    scoreHit: (s, { dart }) =>
      !s.canFinish && s.hit.score > 0 && dart.remaining <= numbers.upTo
        ? { ...s, canFinish: true }
        : s,
  }),
});

/**
 * Rules: forgives a bust of the player's, at most `perLeg` times a leg: the dart scores nothing and
 * the visit goes on if it has darts left. The state counts the busts forgiven this leg.
 */
export const bustGuard = defineFactory({
  type: "bust-guard",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: { perLeg: { min: 1, max: 9, integer: true } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<number>({
      id,
      priority,
      scope,
      initialState: 0,
      assertState: (state, leg) => {
        // Another effect may have forgiven some of them, so there can be more than this one's.
        const forgiven = dartsOf(leg).filter((d) => d.forgiven !== null).length;
        const most = Math.min(numbers.perLeg, forgiven);
        assertWhole(state, most, "the busts forgiven this leg");
      },
      scoreHit: (s, { state }) =>
        state < numbers.perLeg && !s.forgiveBust ? { ...s, forgiveBust: true } : s,
      onDartLanded: (_dart, { state, applied }) => (applied.forgiveBust ? state + 1 : state),
      onLegEnd: () => 0,
    }),
});

/**
 * Count: adds `darts` to a visit of the player's, at most `perLeg` times a leg. It offers them on
 * the last dart of a visit while it has a charge left, if that dart takes points off and leaves
 * something to finish: at least 2, or 1 where the leg lets it be left (`DartInfo.canLeaveOne`). So
 * a visit that ends on a miss, a dart that scores nothing, a checkout or a bust, forgiven or not,
 * spends nothing. The state counts the charges spent this leg, and starts again from 0 when a leg
 * ends.
 */
export const extraDart = defineFactory({
  type: "extra-dart",
  priority: EXTRA_DARTS_PRIORITY,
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
      assertState: (state, leg) => {
        // Another effect may have added some of them, so there can be more than this one's.
        const added = dartsOf(leg).filter((d) => d.addedDarts > 0).length;
        assertWhole(state, Math.min(numbers.perLeg, added), "the darts added this leg");
      },
      scoreHit: (s, { state, dart }) => {
        const last = dart.index === dart.dartsAllowed - 1;
        const points = wholeScore(s.hit.score);
        const least = dart.canLeaveOne === true ? 1 : 2;
        return state < numbers.perLeg && last && points > 0 && dart.remaining - points >= least
          ? { ...s, extraDarts: s.extraDarts + numbers.darts }
          : s;
      },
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

/** Gold: a checkout pays `checkout` more (an "add"). */
export const checkoutGold = defineFactory({
  type: "checkout-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { checkout: { min: 0, max: 1000, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r) => (r.kind === "checkout" ? { ...r, gold: r.gold + numbers.checkout } : r),
  }),
});

/**
 * Gold: a visit of the player's that scores `atLeast` or more, however many darts it had, pays `gold`
 * (an "add"). A bust scores nothing, so it pays nothing.
 */
export const visitGold = defineFactory({
  type: "visit-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: {
    atLeast: { min: 1, max: 1000, integer: true },
    gold: { min: 0, max: 1000, integer: true },
  },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r, { visit }) =>
      r.kind === "visit" && visit !== null && visit.scored >= numbers.atLeast
        ? { ...r, gold: r.gold + numbers.gold }
        : r,
  }),
});

/**
 * Gold: multiplies what a dart, a 180 and a checkout pay by the number of each (a "scale"), so what
 * other upgrades add is multiplied too. What an upgrade pays for a visit stays as it is.
 */
export const goldScale = defineFactory({
  type: "gold-scale",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: {
    dart: { min: 1, max: 5 },
    maximum: { min: 1, max: 5 },
    checkout: { min: 1, max: 5 },
  },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r) => (r.kind === "visit" ? r : { ...r, gold: r.gold * numbers[r.kind] }),
  }),
});

/** Gold: a dart that pays gold pays `gold` more while the crowd is at `atLeast` or more (an "add"). */
export const crowdGold = defineFactory({
  type: "crowd-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { atLeast: { min: 0, max: 100, integer: true }, gold: { min: 0, max: 100 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r, { economy }) =>
      r.kind === "dart" && economy.crowd >= numbers.atLeast
        ? { ...r, gold: r.gold + numbers.gold }
        : r,
  }),
});

/** The number `repeatGold` keeps for a dart in the bull or the outer bull. */
const BULL_NUMBER = 25;

/**
 * Gold: a dart that pays gold pays `gold` more when it hits the same number as the visit's dart
 * before it (an "add"). The bull and the outer bull count as one number. The state is the number
 * the last dart hit, or null at the start of a visit and after a dart off the board.
 */
export const repeatGold = defineFactory({
  type: "repeat-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { gold: { min: 0, max: 100 } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<number | null>({
      id,
      priority,
      scope,
      initialState: null,
      assertState: (state, { darts }) => {
        const last = darts.at(-1);
        const number = last === undefined ? null : numberHit(last.hit);
        if (state !== number) {
          throw new RangeError(`the last number hit is ${number}, not ${JSON.stringify(state)}`);
        }
      },
      modifyReward: (r, { state, dart }) =>
        r.kind === "dart" && state !== null && numberHit(dart.hit) === state
          ? { ...r, gold: r.gold + numbers.gold }
          : r,
      onDartLanded: (landed, { state, dart }) => (dart.own ? numberHit(landed.hit) : state),
      onVisitEnd: (visit, { state, owner }) => (visit.player === owner ? null : state),
      onLegEnd: () => null,
    }),
});

/** The number a dart hit, `BULL_NUMBER` for either bull, or null for a miss. */
export function numberHit(hit: Hit): number | null {
  return hit.ring === "miss" ? null : (hit.segment ?? BULL_NUMBER);
}

export const UPGRADE_FACTORIES: readonly EffectFactory[] = Object.freeze([
  ringScale,
  ringPull,
  segmentValue,
  trebleTrade,
  swayScale,
  swayPace,
  finishSteady,
  closingSteady,
  firstDartSteady,
  trebleSteady,
  comebackSteady,
  scatterScale,
  breathBonus,
  visitTimeBonus,
  hazardEase,
  ringScore,
  earlyScore,
  ringFinish,
  lowFinish,
  bustGuard,
  extraDart,
  ringGold,
  streakGold,
  checkoutInterest,
  checkoutGold,
  visitGold,
  goldScale,
  crowdGold,
  repeatGold,
]);

/** The numbers of a `ringScale` that changes nothing, to spread and change some of. */
export const NO_RING_SCALE = { bull: 1, outerBull: 1, treble: 1, double: 1 } as const;
/** The same for the per-ring factors of `ringScore` and `earlyScore`. */
export const NO_RING_FACTOR = { single: 1, double: 1, treble: 1, outerBull: 1, bull: 1 } as const;
/** The same for the per-ring amounts of `ringGold` and the per-ring switches of `ringFinish`. */
export const NO_RING_AMOUNT = { single: 0, double: 0, treble: 0, outerBull: 0, bull: 0 } as const;
