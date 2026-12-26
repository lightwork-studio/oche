import { type BoardModifiers, setSegmentOrder } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import {
  type DartInfo,
  defineEffect,
  type EffectState,
  type LegSoFar,
  PRIORITY,
} from "../effects/effect";
import { wholeScore } from "../effects/pipeline";
import type { Dart, Visit } from "../match/match";
import type { ScoredHit } from "../match/rules";
import { EXTRA_DARTS_PRIORITY, QUIRK_PRIORITY } from "./quirk-parts";
import { defineFactory, type EffectFactory } from "./schema";
import { numberHit, ringPull, STATELESS, steadied } from "./upgrade-factories";

/**
 * The effect factories of the upgrades that are about a whole visit or a whole leg rather than one
 * dart: they go by the dart before, by the dart's place in the visit, by the last visit of either
 * player, or by the order of the numbers.
 *
 * **Points.** What scores more does so only with more than `above` left, never below 170, so a finish
 * of three darts is planned with one scoring (`Effect.scoreSteps`). None of these bonuses busts the
 * player: one that would leave them nothing to finish isn't given, and the dart scores what it scores
 * without (`raised`). They run after everything that multiplies a dart (`BONUS`), so they see what it
 * is really worth.
 *
 * **State.** Each keeps only what can be told from the darts thrown, and a save that says anything else
 * is refused as it loads.
 */

/**
 * After everything else that changes what a dart scores, the leg's rules included: a twist that doubles a
 * dart after its bonus was found safe could bust the player with it. Each kind of bonus has its own place
 * from here on: which of two is still given close to a bust depends on their order, and that must not
 * hang on their IDs.
 */
const BONUS = QUIRK_PRIORITY + 20;

const ABOVE = { min: 170, max: 1000, integer: true } as const;
const FACTOR = { min: 1, max: 4 } as const;

/** `s` worth `points` instead, unless that is no more or leaves the player nothing to finish. */
function raised(s: ScoredHit, points: number, dart: DartInfo): ScoredHit {
  const better = points > s.hit.score && dart.remaining - wholeScore(points) >= 2;
  return better ? { ...s, hit: { ...s.hit, score: points } } : s;
}

/** The darts of a visit that count for something: no miss, no shut number, no forgiven bust. */
function counts(dart: Dart): boolean {
  return dart.outcome === "scored" && dart.forgiven === null && dart.hit.score > 0;
}

/** Throws a `RangeError` unless a state is what the darts thrown make it. */
function assertIs(state: EffectState, wanted: EffectState, what: string): void {
  if (JSON.stringify(state) !== JSON.stringify(wanted)) {
    throw new RangeError(
      `${what} is ${JSON.stringify(wanted)} by the darts thrown, not ${JSON.stringify(state)}`,
    );
  }
}

/** Throws a `RangeError` unless a state is true or false. */
function assertFlag(state: EffectState, what: string): void {
  if (typeof state !== "boolean") {
    throw new RangeError(`${what} must be true or false: ${JSON.stringify(state)}`);
  }
}

/** Value: the last dart of a visit scores `factor` times as much with more than `above` left. */
export const lastDartScore = defineFactory({
  type: "last-dart-score",
  priority: BONUS + 5,
  scope: "player",
  numbers: { above: ABOVE, factor: FACTOR },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    scoreSteps: [numbers.above],
    scoreHit: (s, { dart }) =>
      dart.remaining > numbers.above && dart.index === dart.dartsAllowed - 1
        ? raised(s, s.hit.score * numbers.factor, dart)
        : s,
  }),
});

/**
 * A factory whose darts score `factor` times as much, with more than `above` left, when the dart
 * before them in the visit is the right one: `follows` says so from the number it hit and the number
 * this one hits. A bull of either colour counts as 25. The state is the number the last dart hit, or
 * null at the start of a visit and after a miss.
 */
function chainScore(
  type: string,
  priority: number,
  follows: (before: number, now: number) => boolean,
): EffectFactory {
  /** No dart leaves this: it is what the hint takes for the best there could be (`Effect.atBest`). */
  const ANY = "any";
  return defineFactory({
    type,
    priority,
    scope: "player",
    numbers: { above: ABOVE, factor: FACTOR },
    create: ({ id, priority, scope, numbers }) =>
      defineEffect<number | typeof ANY | null>({
        id,
        priority,
        scope,
        initialState: null,
        changesPoints: true,
        scoreSteps: [numbers.above],
        assertState: (state, { darts }) => {
          const last = darts.at(-1);
          assertIs(state, last === undefined ? null : numberHit(last.hit), "the last number hit");
        },
        scoreHit: (s, { state, dart }) => {
          const now = numberHit(s.hit);
          return state !== null &&
            now !== null &&
            dart.remaining > numbers.above &&
            (state === ANY || follows(state, now))
            ? raised(s, s.hit.score * numbers.factor, dart)
            : s;
        },
        stateAfter: (hit) => numberHit(hit),
        stateCountsAbove: numbers.above,
        atBest: ANY,
        onDartLanded: (landed, { state, dart }) => (dart.own ? numberHit(landed.hit) : state),
        onVisitEnd: (visit, { state, owner }) => (visit.player === owner ? null : state),
        onLegEnd: () => null,
      }),
  });
}

/** Value: a dart in the same number as the one before it scores more. */
export const sameNumberScore = chainScore(
  "same-number-score",
  BONUS + 2,
  (before, now) => now === before,
);
/** Value: a dart in a lower number than the one before it scores more. */
export const lowerNumberScore = chainScore(
  "lower-number-score",
  BONUS + 3,
  (before, now) => now < before,
);
/** Value: the dart after a bull of either colour scores more. */
export const afterBullScore = chainScore("after-bull-score", BONUS + 1, (before) => before === 25);

/** The most any dart of the visit has scored so far. */
function bestOf(darts: readonly Dart[]): number {
  return darts.filter(counts).reduce((best, d) => Math.max(best, d.hit.score), 0);
}

/**
 * Value: with more than `above` left, the last dart of a visit scores as much as the visit's best dart
 * before it, when it scores at all and less. The state is what that best dart scored. It runs after the
 * other bonuses, so it compares what the darts were counted for.
 */
export const bestAgain = defineFactory({
  type: "best-again",
  priority: BONUS + 10,
  scope: "player",
  numbers: { above: ABOVE },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<number>({
      id,
      priority,
      scope,
      initialState: 0,
      changesPoints: true,
      scoreSteps: [numbers.above],
      assertState: (state, { darts }) => assertIs(state, bestOf(darts), "the visit's best dart"),
      scoreHit: (s, { state, dart }) =>
        s.hit.score > 0 && dart.remaining > numbers.above && dart.index === dart.dartsAllowed - 1
          ? raised(s, state, dart)
          : s,
      onDartLanded: (landed, { state, dart }) =>
        dart.own ? Math.max(state, bestOf([landed])) : state,
      onVisitEnd: (visit, { state, owner }) => (visit.player === owner ? 0 : state),
      onLegEnd: () => 0,
    }),
});

/**
 * Value: with more than `above` left, the bull scores `bull` times as much and the outer bull nothing.
 * Where that would leave the player nothing to finish, the bull scores as usual.
 */
export const bullBet = defineFactory({
  type: "bull-bet",
  priority: BONUS,
  scope: "player",
  numbers: { above: ABOVE, bull: FACTOR },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    scoreSteps: [numbers.above],
    scoreHit: (s, { dart }) => {
      if (dart.remaining <= numbers.above) return s;
      if (s.hit.ring === "outer-bull") return { ...s, hit: { ...s.hit, score: 0 } };
      return s.hit.ring === "bull" ? raised(s, s.hit.score * numbers.bull, dart) : s;
    },
  }),
});

/**
 * Value: after a visit of a rival's that scored `atLeast` or more, the player's trebles score `factor`
 * times as much in their next visit, with more than `above` left. The state says whether there is one to
 * answer. It waits for the player's own next visit, also when the rival throws several in a row.
 */
export const answerBack = defineFactory({
  type: "answer-back",
  priority: BONUS + 4,
  scope: "player",
  numbers: { above: ABOVE, atLeast: { min: 1, max: 180, integer: true }, factor: FACTOR },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<boolean>({
      id,
      priority,
      scope,
      initialState: false,
      changesPoints: true,
      scoreSteps: [numbers.above],
      assertState: (state, { rival }) => {
        assertFlag(state, "whether there is a visit to answer");
        if (state === true && rival.visits.length === 0) {
          throw new RangeError("there was no visit yet to answer");
        }
      },
      scoreHit: (s, { state, dart }) =>
        state && s.hit.ring === "treble" && dart.remaining > numbers.above
          ? raised(s, s.hit.score * numbers.factor, dart)
          : s,
      onVisitEnd: (visit, { state, owner }) =>
        visit.player !== owner && (state || visit.scored >= numbers.atLeast),
      onLegEnd: () => false,
    }),
});

/** Sway: multiplies the sway's amplitude by `factor` from the second dart of each visit on. */
export const laterDartsSteady = defineFactory({
  type: "later-darts-steady",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0.1, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p, { dart }) =>
      dart !== null && dart.index > 0 ? steadied(p, numbers.factor) : p,
  }),
});

/** Sway: the fuller the crowd, the smaller the sway, down to `factor` of it with a full one. */
export const crowdSteady = defineFactory({
  type: "crowd-steady",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { factor: { min: 0.1, max: 1 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifySway: (p, { crowd }) => steadied(p, 1 - (1 - numbers.factor) * Math.min(1, crowd / 100)),
  }),
});

const hasTreble = (darts: readonly Dart[]): boolean => darts.some((d) => d.hit.ring === "treble");

/** The player's visits in a row without a treble, up to the last one. */
function dryVisits(visits: readonly Visit[]): number {
  return visits.reduce((dry, v) => (hasTreble(v.darts) ? 0 : dry + 1), 0);
}

/**
 * Board: every visit of the player's in a row without a treble widens their treble ring by `step`, up
 * to `most`, until one hits it. The state counts those visits.
 */
export const dueTreble = defineFactory({
  type: "due-treble",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: { step: { min: 0, max: 1 }, most: { min: 0, max: 2 } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<number>({
      id,
      priority,
      scope,
      initialState: 0,
      assertState: (state, { visits }) =>
        assertIs(state, dryVisits(visits), "the visits without a treble"),
      modifyBoard: (m: BoardModifiers, { state }) =>
        state === 0
          ? m
          : {
              ...m,
              ringScale: {
                ...m.ringScale,
                treble: m.ringScale.treble * (1 + Math.min(numbers.most, numbers.step * state)),
              },
            },
      onVisitEnd: (visit, { state, owner }) =>
        visit.player !== owner ? state : hasTreble(visit.darts) ? 0 : state + 1,
      onLegEnd: () => 0,
    }),
});

/**
 * Landing: once a visit has a treble, its darts within `reachMm` of the treble ring are drawn `pull` of
 * the way to its middle, as `ringPull` draws them. The state says whether it has one. It runs after the
 * other pulls, whatever its ID.
 */
export const treblePull = defineFactory({
  type: "treble-pull",
  priority: PRIORITY.add + 10,
  scope: "player",
  numbers: { reachMm: { min: 0, max: 20 }, pull: { min: 0, max: 1 } },
  create: ({ id, priority, scope, numbers }) => {
    const pull = ringPull.create({
      id,
      priority,
      scope,
      numbers: { ...numbers, radiusMm: 103 },
    });
    return defineEffect<boolean>({
      id,
      priority,
      scope,
      initialState: false,
      assertState: (state, { darts }) =>
        assertIs(state, hasTreble(darts), "whether the visit has a treble"),
      modifyLanding: (point, ctx) =>
        ctx.state ? (pull.modifyLanding?.(point, { ...ctx, state: null }) ?? point) : point,
      onDartLanded: (landed, { state, dart }) => (dart.own ? state || hasTreble([landed]) : state),
      onVisitEnd: (visit, { state, owner }) => (visit.player === owner ? false : state),
      onLegEnd: () => false,
    });
  },
});

/**
 * Board: the numbers `left` and `right` sit on either side of `middle` on the player's board, as they
 * see it. Each changes places with the number that was there. It runs after everything else that moves
 * numbers, so they stay together on a board that shuffles them too.
 */
export const seating = defineFactory({
  type: "seating",
  priority: PRIORITY.set + 50,
  scope: "player",
  numbers: {
    middle: { min: 1, max: 20, integer: true },
    left: { min: 1, max: 20, integer: true },
    right: { min: 1, max: 20, integer: true },
  },
  create: ({ id, priority, scope, numbers }) => {
    const { middle, left, right } = numbers;
    if (new Set([middle, left, right]).size !== 3) {
      throw new RangeError(`three different numbers sit together: ${left}, ${middle}, ${right}`);
    }
    return {
      id,
      priority,
      scope,
      ...STATELESS,
      modifyBoard: (m) => {
        const order = [...m.order];
        const seat = (number: number, place: number): void => {
          const from = order.indexOf(number);
          order[from] = order[place] ?? number;
          order[place] = number;
        };
        const at = order.indexOf(middle);
        seat(left, (at + order.length - 1) % order.length);
        seat(right, (at + 1) % order.length);
        return setSegmentOrder(m, order);
      },
    };
  },
});

/** Rules: the last dart of a visit may finish the leg in any bed that scores. */
export const lastDartFinish = defineFactory({
  type: "last-dart-finish",
  priority: PRIORITY.rules,
  scope: "player",
  numbers: { upTo: { min: 1, max: 1000, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    scoresByDart: true,
    scoreSteps: [numbers.upTo, 1],
    // Any dart may finish from 1. Otherwise a player left on it would have to miss twice first.
    scoreHit: (s, { dart }) =>
      !s.canFinish &&
      s.hit.score > 0 &&
      dart.remaining <= numbers.upTo &&
      (dart.index === dart.dartsAllowed - 1 || dart.remaining === 1)
        ? { ...s, canFinish: true }
        : s,
  }),
});

/** The beds a visit has hit that count towards a Shanghai, in the order thrown: `S20`, `T20`. */
function bedsOf(darts: readonly Dart[]): string[] {
  return darts.filter(counts).flatMap((d) => bedName(d.hit) ?? []);
}

function bedName({ ring, segment }: Hit): string | null {
  if (segment === null || ring === "miss") return null;
  return `${ring === "single" ? "S" : ring === "double" ? "D" : "T"}${segment}`;
}

/**
 * Rules: a visit with a single, a double and a treble of the same number wins the leg. The dart that
 * makes it takes off all that is left, and may finish. The state is the beds the visit has hit. It has
 * the last word on what a dart scores, after the leg's rules too, so nothing makes a bust of a leg it has
 * won. It gives nothing for a number that is shut, nor on 1, which a player could otherwise be left on. It goes by the
 * beds the darts are in, so a treble that a rule counts as a single is still no single.
 */
export const shanghai = defineFactory({
  type: "shanghai",
  priority: QUIRK_PRIORITY + 50,
  scope: "player",
  numbers: {},
  create: ({ id, priority, scope }) =>
    defineEffect<readonly string[]>({
      id,
      priority,
      scope,
      initialState: [],
      changesPoints: true,
      assertState: (state, { darts }) => assertIs(state, bedsOf(darts), "what the visit has hit"),
      scoreHit: (s, { state, dart, bed }) => {
        // A number that is shut has no name here, whatever bed the dart is in.
        if (s.hit.score <= 0 || dart.remaining < 2 || bedName(s.hit) === null) return s;
        const beds = [...state, bedName(bed)];
        const all = ["S", "D", "T"].every((ring) => beds.includes(`${ring}${bed.segment}`));
        // One that ends on the double the player needed is a checkout like any other.
        if (!all || (s.canFinish && wholeScore(s.hit.score) === dart.remaining)) return s;
        return {
          ...s,
          hit: { ...s.hit, score: dart.remaining },
          canFinish: true,
          outright: true,
        };
      },
      onDartLanded: (landed, { state, dart }) =>
        dart.own ? [...state, ...bedsOf([landed])] : state,
      onVisitEnd: (visit, { state, owner }) => (visit.player === owner ? [] : state),
      onLegEnd: () => [],
    }),
});

/**
 * Count: after a visit of the player's that scored under `under`, a bust included, their next visit
 * gets one more dart. The first dart of that visit brings it, whatever it hits, a shut number included. So
 * the state says whether one is owed.
 */
export const makeUpDart = defineFactory({
  type: "make-up-dart",
  priority: EXTRA_DARTS_PRIORITY,
  scope: "player",
  numbers: { under: { min: 1, max: 180, integer: true } },
  create: ({ id, priority, scope, numbers }) =>
    defineEffect<boolean>({
      id,
      priority,
      scope,
      initialState: false,
      assertState: (state, { visits }) => {
        assertFlag(state, "whether a dart is owed");
        if (state === true && visits.length === 0) {
          throw new RangeError("there was no visit yet to make up for");
        }
      },
      scoreHit: (s, { state, dart }) =>
        state && dart.index === 0 ? { ...s, extraDarts: s.extraDarts + 1 } : s,
      onDartLanded: (_dart, { state, dart }) => (dart.own ? false : state),
      onVisitEnd: (visit, { state, owner }) =>
        visit.player === owner ? visit.scored < numbers.under : state,
      onLegEnd: () => false,
    }),
});

/**
 * Count and value: the player throws `darts` more in every visit, however many they have, and with more
 * than `above` left their trebles score only `treble` times the number. Below that they score in full, so
 * the finishes stay where they are.
 */
export const oneMoreDart = defineFactory({
  type: "one-more-dart",
  priority: PRIORITY.scale,
  scope: "player",
  numbers: {
    above: ABOVE,
    darts: { min: 1, max: 3, integer: true },
    treble: { min: 1, max: 3 },
  },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    changesPoints: true,
    modifyMatch: (rules) => ({
      ...rules,
      ownDarts: (rules.ownDarts ?? rules.dartsPerVisit) + numbers.darts,
    }),
    scoreSteps: [numbers.above],
    scoreHit: (s, { dart }) =>
      s.hit.ring === "treble" && dart.remaining > numbers.above
        ? { ...s, hit: { ...s.hit, score: (s.hit.score * numbers.treble) / 3 } }
        : s,
  }),
});

/**
 * Gold: the player's first visit of a leg that scores exactly `points` pays `gold` (an "add"). The state
 * says whether the leg has had it. `points` can't change under a saved leg.
 */
export const exactGold = defineFactory({
  type: "exact-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: {
    points: { min: 1, max: 180, integer: true },
    gold: { min: 0, max: 1000, integer: true },
  },
  create: ({ id, priority, scope, numbers }) => {
    const exact = (visit: Visit): boolean => visit.scored === numbers.points;
    return defineEffect<boolean>({
      id,
      priority,
      scope,
      initialState: false,
      assertState: (state, { visits }: LegSoFar) =>
        assertIs(state, visits.some(exact), `whether the leg had a visit of ${numbers.points}`),
      modifyReward: (r, { state, visit }) =>
        r.kind === "visit" && !state && visit !== null && exact(visit)
          ? { ...r, gold: r.gold + numbers.gold }
          : r,
      onVisitEnd: (visit, { state, owner }) => state || (visit.player === owner && exact(visit)),
      onLegEnd: () => false,
    });
  },
});

/** Gold: a visit whose score is a multiple of `of` pays `gold` (an "add"). One of 0 pays nothing. */
export const roundGold = defineFactory({
  type: "round-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { of: { min: 2, max: 180, integer: true }, gold: { min: 0, max: 1000, integer: true } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r, { visit }) =>
      r.kind === "visit" && visit !== null && visit.scored > 0 && visit.scored % numbers.of === 0
        ? { ...r, gold: r.gold + numbers.gold }
        : r,
  }),
});

/** Gold: a dart that pays gold pays `gold` more for every hazard that has built up (an "add"). */
export const hazardGold = defineFactory({
  type: "hazard-gold",
  priority: PRIORITY.add,
  scope: "player",
  numbers: { gold: { min: 0, max: 100 } },
  create: ({ id, priority, scope, numbers }) => ({
    id,
    priority,
    scope,
    ...STATELESS,
    modifyReward: (r, { hazards }) =>
      r.kind === "dart" ? { ...r, gold: r.gold + numbers.gold * hazards } : r,
  }),
});

export const VISIT_FACTORIES: readonly EffectFactory[] = Object.freeze([
  lastDartScore,
  sameNumberScore,
  lowerNumberScore,
  afterBullScore,
  bestAgain,
  bullBet,
  answerBack,
  laterDartsSteady,
  crowdSteady,
  dueTreble,
  treblePull,
  seating,
  lastDartFinish,
  shanghai,
  makeUpDart,
  oneMoreDart,
  exactGold,
  roundGold,
  hazardGold,
]);
