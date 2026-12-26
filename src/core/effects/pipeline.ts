import { type BoardGeometry, type BoardModifiers, createBoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import {
  assertLegRules,
  type Dart,
  type LegRules,
  legRulesOf,
  type MatchEvent,
} from "../match/match";
import {
  assertDartRules,
  assertHit,
  type HitScorer,
  type ScoredHit,
  scoredHit,
  staysOnOne,
} from "../match/rules";
import { assertConditions, type OcheConditions } from "../play/conditions";
import type { Rng } from "../rng";
import type { Reward } from "../run/economy";
import { assertThrowParams, type ThrowParams } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import {
  type AppliedBends,
  type DartInfo,
  type Effect,
  type EffectState,
  freezeState,
  LEG_START,
  type LegSoFar,
  type RewardContext,
} from "./effect";

/**
 * The effect pipeline: runs the hooks of the active effects in a fixed order and carries their
 * state.
 *
 * **Order.** Effects run by ascending `priority`. Effects with the same priority run in the order
 * of their IDs, compared code unit by code unit (as `<` compares strings), never in the order
 * they were added. So the same set of effects always runs the same way, and the effect with the
 * highest priority has the last word:
 * - Effects that scale stack: the helpers multiply ring widths and the scoring hooks multiply
 *   scores, so ×1.5 and ×2 make ×3 in either order.
 * - Effects that conflict are settled by priority: a "set" at a higher priority than a "scale"
 *   overrides it, and of two effects that set the same thing the later one wins.
 *
 * **Scores are whole numbers.** After every scoring hook has run, the pipeline rounds the dart's
 * score to the nearest whole number, halves rounding up (`wholeScore`: 31.5 → 32, −2.5 → −2). A
 * stack of multipliers is rounded once, at the end, and a product that is a half on paper counts as
 * one, though floating point may put it just below. So every score the match counts in play is
 * whole, a start score of 301, 501 or 701 can always be finished, and the checkout solver, given
 * `scorer`, plans with exactly the scores the match will count.
 *
 * **Who bent the rules.** While it scores a dart, the pipeline records which effects' offers made
 * the dart's bends (`BendSources`): the effect that turned `forgiveBust` on, and each effect that
 * added to `extraDarts`. A later hook that takes a bend back takes it from the latest offers
 * first. After the match has counted the dart, each effect's `onDartLanded` gets `ctx.applied`:
 * what the match used of its own offers. So of two "once per leg" effects that offer the same
 * bend, only the one whose offer was used spends its charge.
 *
 * **Rewards are whole numbers too.** After every reward hook has run, the pipeline rounds the
 * reward's gold and run score the same way and clamps them at 0, so a run's gold and score are
 * always whole and never go down by a reward.
 *
 * **State.** Each effect has a state slot, keyed by its ID in `EffectStates`. The value hooks read
 * it, and the events return the next one. The pipeline checks that every slot is plain JSON-safe
 * data and freezes it. `EffectStates` is the part of a run to save: the effects themselves are
 * rebuilt from content. A `slotless` effect has no slot and always sees null.
 *
 * **Frozen inputs.** Every hit and scored hit a hook is handed is frozen (a frozen copy, unless
 * it already is frozen, as the solver's targets are), so a hook that changes its input throws
 * instead of corrupting a cache or a caller that holds the same object.
 *
 * Errors from a hook, or a hook that returns something malformed, throw a `RangeError` that names
 * the effect.
 */
export type EffectStates = Readonly<Record<string, EffectState>>;

/** What the events need from the game. */
export interface EventEnv {
  /** The run's seeded `Rng`. */
  readonly rng: Rng;
  /** The match player whose run this is, or null when no player is the run's. */
  readonly owner: number | null;
  /** As in `VisitContext`, for the visit the dart ends. */
  readonly followedAim?: () => boolean;
  readonly stuck?: readonly Hit[];
}

/** Which effects' offers made a scored dart's bends. Plain data. */
export interface BendSources {
  /** The effect that turned `forgiveBust` on, or null. */
  readonly forgiveBust: string | null;
  /** The effects that added to `extraDarts`, with how many each, in the order they ran. */
  readonly extraDarts: readonly (readonly [id: string, darts: number])[];
}

/** A dart as the pipeline scored it: the rules count it, and its bends' sources. */
export interface ScoredDart extends ScoredHit {
  readonly sources: BendSources;
}

export const NO_SOURCES: BendSources = Object.freeze({
  forgiveBust: null,
  extraDarts: Object.freeze([]),
});

export interface EffectPipeline {
  /** The active effects, in the order their hooks run. */
  readonly effects: readonly Effect[];
  /**
   * A state slot for every active effect but the slotless: the slot in `saved` when it has one,
   * otherwise the effect's `initialState`. Slots of effects that aren't active are dropped. Throws a
   * `RangeError` for a saved slot its effect's `assertState` refuses after `leg`, by default the start
   * of a leg.
   */
  initialStates(saved?: EffectStates, leg?: LegSoFar): EffectStates;
  /**
   * `base` changed by every `modifyBoard` that applies: the board the run's player throws at, or,
   * with `own` false, the board everyone else does, which only `"everyone"` effects change.
   */
  board(base: BoardModifiers, states: EffectStates, own?: boolean): BoardModifiers;
  /**
   * `base` changed by every `modifyMatch`: the leg's rules, resolved before it starts. Throws a
   * `RangeError` naming the effect for rules outside `LEG_RULE_LIMITS`.
   */
  match(base: LegRules, states: EffectStates): LegRules;
  /**
   * `base` changed by every `modifyConditions`, with the visit time held at `base.leastVisitMs` or
   * more, or at `base`'s own when that is shorter.
   */
  conditions(base: OcheConditions, states: EffectStates): OcheConditions;
  /**
   * `base` changed by every `modifySway`. `dart` is the player's next dart, or null when it isn't
   * the player's visit. `canWin` says whether that dart can win the leg (`SwayContext`), and is only
   * called by an effect that asks. Without it, it can't. `crowd` is the crowd meter's level, 0
   * without it. `inForce` are the states in force (`SwayContext.inForce`), `states` without it.
   */
  throwParams(
    base: ThrowParams,
    states: EffectStates,
    dart: DartInfo | null,
    canWin?: () => boolean,
    crowd?: number,
    inForce?: EffectStates,
  ): ThrowParams;
  /**
   * Where a dart released towards `point` lands, after every `modifyLanding` that applies. Both are
   * from the middle of `board`, the one it is thrown at.
   */
  landing(point: Vec2, states: EffectStates, dart: DartInfo, rng: Rng, board: BoardGeometry): Vec2;
  /**
   * What the rules count for `hit`: every `scoreHit` that applies to the bed it is scored as
   * (`Effect.scoresAs`), then the whole-number round.
   */
  score(hit: Hit, states: EffectStates, dart: DartInfo): ScoredDart;
  /**
   * What one of the player's rewards pays: `base` after every `modifyReward`, with its gold and
   * score rounded to whole numbers from 0. `ctx` is the context each hook gets, less its state.
   */
  reward(
    base: Reward,
    states: EffectStates,
    ctx: Omit<RewardContext<EffectState>, "state" | "hazards">,
  ): Reward;
  /**
   * `score` as a `HitScorer` for the dart in hand, for the checkout solver and the AI. The same
   * states object and dart give the same scorer object, so the solver's cache finds it at once.
   */
  scorer(states: EffectStates, dart: DartInfo): HitScorer;
  /**
   * The states a dart that is counted as `hit` leaves for scoring the next one, by the effects that say so
   * beforehand (`Effect.stateAfter`). The same `states` object when it changes nothing.
   */
  statesAfter(states: EffectStates, hit: Hit, dart: DartInfo): EffectStates;
  /**
   * `states` with every effect that has a `stateAfter` at its best for scoring (`Effect.atBest`), or null
   * when one doesn't say what that is.
   */
  statesAtBest(states: EffectStates): EffectStates | null;
  /** The scores left where the scoring changes (`Effect.scoreSteps`), highest first, each once. */
  readonly scoreSteps: readonly number[];
  /**
   * The states after one dart: `events` are what the match's `reduce` returned for it, `dart` is
   * the dart as it was before, and `sources` are the bends' sources from `score`. Runs
   * `onDartLanded`, then `onVisitEnd` and `onLegEnd` for the visit and leg the dart ended, in
   * event order.
   */
  afterDart(
    events: readonly MatchEvent[],
    states: EffectStates,
    dart: DartInfo,
    env: EventEnv,
    sources?: BendSources,
  ): EffectStates;
  /** The states after every `onRunStart`. */
  runStarted(states: EffectStates, env: EventEnv): EffectStates;
  /** The states after every `onRunEnd`. */
  runEnded(states: EffectStates, env: EventEnv): EffectStates;
}

/** The hooks that return an effect's next state. */
const EVENT_HOOKS = [
  "onDartLanded",
  "onVisitEnd",
  "onLegEnd",
  "onRunStart",
  "onRunEnd",
] as const satisfies readonly (keyof Effect)[];

/** Orders effects as the pipeline runs them: by priority, then by ID. */
export function compareEffects(a: Effect, b: Effect): number {
  if (a.priority !== b.priority) return a.priority - b.priority;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Six decimals: far coarser than floating point noise, and finer than anyone could count by hand. */
const SCORE_PARTS = 1e6;

/**
 * Rounds a score to a whole number as the pipeline does: to the nearest, halves up. 57 × 1.2 × 1.25 is
 * 85.5 and counts as 86, though in floating point it comes to 85.49999999999999.
 */
export function wholeScore(score: number): number {
  const exact = Math.round(score * SCORE_PARTS) / SCORE_PARTS;
  return Math.round(exact) + 0; // + 0 turns -0 into 0
}

/**
 * Builds the pipeline for a set of active effects. Throws a `RangeError` for an empty or repeated
 * ID, a priority that isn't a finite number, an unknown scope, an initial state that isn't plain
 * data, or a slotless effect that would need a slot.
 */
export function createPipeline(active: readonly Effect[]): EffectPipeline {
  const initial = new Map<string, EffectState>();
  for (const effect of active) {
    if (typeof effect.id !== "string" || effect.id === "") {
      throw new RangeError(`an effect needs an ID: ${String(effect.id)}`);
    }
    if (initial.has(effect.id)) throw new RangeError(`two effects have the ID "${effect.id}"`);
    if (typeof effect.priority !== "number" || !Number.isFinite(effect.priority)) {
      throw new RangeError(`effect "${effect.id}": priority must be finite: ${effect.priority}`);
    }
    const scope: unknown = effect.scope;
    if (scope !== undefined && scope !== "player" && scope !== "everyone") {
      throw new RangeError(`effect "${effect.id}": unknown scope ${String(scope)}`);
    }
    if (effect.slotless === true) {
      const event = EVENT_HOOKS.find((hook) => effect[hook] !== undefined);
      if (effect.initialState !== null || event !== undefined) {
        throw new RangeError(
          `effect "${effect.id}": a slotless effect keeps no state, but has ${event ?? "one"}`,
        );
      }
    }
    for (const step of effect.scoreSteps ?? []) {
      if (!Number.isFinite(step)) {
        throw new RangeError(`effect "${effect.id}": a score step must be finite: ${step}`);
      }
    }
    initial.set(
      effect.id,
      freezeState(effect.initialState, `effect "${effect.id}": initial state`),
    );
  }
  const effects = Object.freeze([...active].sort(compareEffects));
  const scoring = effects.some((e) => e.scoreHit !== undefined || e.scoresAs !== undefined);
  const scoreSteps = Object.freeze(
    [...new Set(effects.flatMap((e) => e.scoreSteps ?? []))].sort((a, b) => b - a),
  );

  /** The effect's slot, or its frozen initial state when `states` has none. */
  const stateOf = (states: EffectStates, effect: Effect): EffectState =>
    Object.hasOwn(states, effect.id)
      ? (states[effect.id] ?? null)
      : (initial.get(effect.id) ?? null);
  const applies = (effect: Effect, { own }: Pick<DartInfo, "own">): boolean =>
    own || effect.scope === "everyone";

  /** The bed `hit` is scored as: its own, unless an effect says otherwise (`Effect.scoresAs`). */
  const bedOf = (hit: Hit, states: EffectStates, dart: DartInfo): Hit => {
    let bed = hit;
    for (const effect of effects) {
      if (effect.scoresAs === undefined || !applies(effect, dart)) continue;
      const hook = effect.scoresAs.bind(effect);
      const input = bed;
      bed = guard(effect, "scoresAs", () => {
        const out = hook(input, { state: stateOf(states, effect), dart });
        assertScoredHit(scoredHit(out));
        return out;
      });
    }
    return bed;
  };

  const score = (hit: Hit, states: EffectStates, dart: DartInfo): ScoredDart => {
    const bed = bedOf(hit, states, dart);
    let scored = freezeScored(scoredHit(bed));
    let forgiveBy: string | null = null;
    const added: [string, number][] = [];
    for (const effect of effects) {
      if (effect.scoreHit === undefined || !applies(effect, dart)) continue;
      const hook = effect.scoreHit.bind(effect);
      const input = scored;
      scored = guard(effect, "scoreHit", () => {
        const out = hook(input, { state: stateOf(states, effect), dart, bed: hit });
        assertScoredHit(out);
        return freezeScored(out);
      });
      if (scored.forgiveBust !== input.forgiveBust) {
        forgiveBy = scored.forgiveBust ? effect.id : null;
      }
      const change = scored.extraDarts - input.extraDarts;
      if (change > 0) added.push([effect.id, change]);
      for (let taken = -change; taken > 0; ) {
        const last = added.pop();
        if (last === undefined) break;
        const keep = last[1] - taken;
        taken -= last[1];
        if (keep > 0) added.push([last[0], keep]);
      }
    }
    const sources: BendSources =
      forgiveBy === null && added.length === 0
        ? NO_SOURCES
        : Object.freeze({
            forgiveBust: forgiveBy,
            extraDarts: Object.freeze(added.map((a) => Object.freeze(a))),
          });
    // Not an effect's to change: it follows from what the beds score and may finish.
    const points = wholeScore(scored.hit.score);
    const canLeaveOne = dart.canLeaveOne === true || staysOnOne(dart.remaining, points);
    return Object.freeze({
      hit: Object.freeze({
        // It is a dart in the ring it hit, whatever it is scored as, unless an effect has shut it.
        ring: scored.hit.ring === bed.ring ? hit.ring : scored.hit.ring,
        segment: scored.hit.segment,
        score: points,
      }),
      canFinish: scored.canFinish,
      forgiveBust: scored.forgiveBust,
      extraDarts: scored.extraDarts,
      canLeaveOne,
      ...(scored.outright ? { outright: true } : {}),
      sources,
    });
  };

  /** Without scoring hooks a scorer depends on nothing, so there is just the one. */
  const plainScorer: HitScorer = (hit) => score(hit, {}, NO_DART);
  const scorers = new WeakMap<EffectStates, Map<string, HitScorer>>();

  /** Whether a dart of the run's player in the number `segment` counts for it (`VisitContext.counts`). */
  const counts = (segment: number, states: EffectStates): boolean =>
    score({ ring: "single", segment, score: segment }, states, NO_DART).hit.segment === segment;

  /** Runs one event hook of every effect that has it, and keeps what each returns. */
  const dispatch = (
    states: EffectStates,
    hook: (typeof EVENT_HOOKS)[number],
    call: (effect: Effect, state: EffectState, now: EffectStates) => EffectState | undefined,
  ): EffectStates => {
    let next: Record<string, EffectState> | null = null;
    for (const effect of effects) {
      if (effect[hook] === undefined) continue;
      const before = stateOf(next ?? states, effect);
      const after = guard(effect, hook, () =>
        freezeState(call(effect, before, next ?? states), `the state ${hook} returned`),
      );
      next ??= { ...states };
      next[effect.id] = after;
    }
    return next === null ? states : Object.freeze(next);
  };

  /** How many hazards have built up: every hazard's state has its level. */
  const hazardsUp = (states: EffectStates): number =>
    effects.filter((e) => {
      const level = (stateOf(states, e) as { readonly level?: EffectState } | null)?.level;
      return e.hazard === true && typeof level === "number" && level > 0;
    }).length;

  const scorerOf = (states: EffectStates, dart: DartInfo): HitScorer => {
    if (!scoring) return plainScorer;
    let byKey = scorers.get(states);
    if (byKey === undefined) {
      byKey = new Map();
      scorers.set(states, byKey);
    }
    const key = `${dart.player}|${dart.own}|${dart.leg}|${dart.index}|${dart.dartsAllowed}|${dart.remaining}|${dart.canLeaveOne === true}`;
    let scorer = byKey.get(key);
    if (scorer === undefined) {
      scorer = (hit) => score(hit, states, dart);
      byKey.set(key, scorer);
    }
    return scorer;
  };

  return {
    effects,
    scoreSteps,
    initialStates(saved = {}, leg = LEG_START) {
      const states: Record<string, EffectState> = {};
      for (const effect of effects) {
        if (effect.slotless === true) continue;
        if (!Object.hasOwn(saved, effect.id)) {
          states[effect.id] = stateOf({}, effect);
          continue;
        }
        const state = freezeState(saved[effect.id], `the state of effect "${effect.id}"`);
        if (effect.assertState !== undefined) {
          const check = effect.assertState.bind(effect);
          guard(effect, "assertState", () => check(state, leg));
        }
        states[effect.id] = state;
      }
      return Object.freeze(states);
    },
    board(base, states, own = true) {
      let m = base;
      for (const effect of effects) {
        if (effect.modifyBoard === undefined || !applies(effect, { own })) continue;
        const hook = effect.modifyBoard.bind(effect);
        const input = m;
        m = guard(effect, "modifyBoard", () => {
          const out = hook(input, { state: stateOf(states, effect), own });
          createBoardGeometry(out);
          return out;
        });
      }
      return m;
    },
    match(base, states) {
      let rules = legRulesOf(base);
      for (const effect of effects) {
        if (effect.modifyMatch === undefined) continue;
        const hook = effect.modifyMatch.bind(effect);
        const input = Object.freeze({ ...rules });
        rules = guard(effect, "modifyMatch", () => {
          const out = hook(input, { state: stateOf(states, effect) });
          assertLegRules(out);
          return legRulesOf(out);
        });
      }
      return Object.freeze(rules);
    },
    conditions(base, states) {
      let c = base;
      for (const effect of effects) {
        if (effect.modifyConditions === undefined) continue;
        const hook = effect.modifyConditions.bind(effect);
        const input = c;
        c = guard(effect, "modifyConditions", () => {
          const out = hook(input, { state: stateOf(states, effect) });
          assertConditions(out);
          return out;
        });
      }
      const least = Math.min(base.visitTimeMs, base.leastVisitMs);
      return c.visitTimeMs < least ? { ...c, visitTimeMs: least } : c;
    },
    throwParams(base, states, dart, canWin = () => false, crowd = 0, inForce = states) {
      let params = base;
      for (const effect of effects) {
        if (effect.modifySway === undefined) continue;
        const hook = effect.modifySway.bind(effect);
        const input = params;
        params = guard(effect, "modifySway", () => {
          const out = hook(input, {
            state: stateOf(states, effect),
            inForce: stateOf(inForce, effect),
            dart,
            canWin,
            crowd,
          });
          assertThrowParams(out);
          return out;
        });
      }
      return params;
    },
    landing(point, states, dart, rng, board) {
      let p = point;
      for (const effect of effects) {
        if (effect.modifyLanding === undefined || !applies(effect, dart)) continue;
        const hook = effect.modifyLanding.bind(effect);
        const input = p;
        p = guard(effect, "modifyLanding", () => {
          const out = hook(input, { state: stateOf(states, effect), dart, rng, board });
          if (!Number.isFinite(out?.x) || !Number.isFinite(out?.y)) {
            throw new RangeError(`the landing point must be finite: (${out?.x}, ${out?.y})`);
          }
          return out;
        });
      }
      return p;
    },
    score,
    reward(base, states, ctx) {
      let reward: Reward = Object.freeze({ ...base });
      const hazards = hazardsUp(states);
      for (const effect of effects) {
        if (effect.modifyReward === undefined) continue;
        const hook = effect.modifyReward.bind(effect);
        const input = reward;
        reward = guard(effect, "modifyReward", () => {
          const out = hook(input, { ...ctx, hazards, state: stateOf(states, effect) });
          if (out?.kind !== input.kind) {
            throw new RangeError(`a reward hook can't change the kind: ${String(out?.kind)}`);
          }
          if (!Number.isFinite(out.gold) || !Number.isFinite(out.score)) {
            throw new RangeError(`a reward must be finite: ${out.gold} gold, ${out.score} score`);
          }
          return Object.freeze({ kind: out.kind, gold: out.gold, score: out.score });
        });
      }
      return Object.freeze({
        kind: reward.kind,
        gold: Math.max(0, wholeScore(reward.gold)),
        score: Math.max(0, wholeScore(reward.score)),
      });
    },
    scorer: scorerOf,
    statesAfter(states, hit, dart) {
      let next = states;
      for (const effect of effects) {
        if (effect.stateAfter === undefined || !applies(effect, dart)) continue;
        const hook = effect.stateAfter.bind(effect);
        const before = stateOf(states, effect);
        const after = guard(effect, "stateAfter", () => hook(hit, { state: before, dart }));
        if (after !== before) next = Object.freeze({ ...next, [effect.id]: after });
      }
      return next;
    },
    statesAtBest(states) {
      const planned = effects.filter((e) => e.stateAfter !== undefined);
      if (planned.some((e) => e.atBest === undefined)) return null;
      const best = Object.fromEntries(planned.map((e) => [e.id, e.atBest ?? null]));
      return Object.freeze({ ...states, ...best });
    },
    afterDart(events, states, dart, env, sources = NO_SOURCES) {
      let next = states;
      for (const event of events) {
        switch (event.type) {
          case "dartThrown": {
            const landed: Dart = event.dart;
            next = dispatch(next, "onDartLanded", (e, state) =>
              e.onDartLanded?.(landed, {
                state,
                rng: env.rng,
                owner: env.owner,
                dart,
                applied: appliedTo(e.id, landed, sources),
              }),
            );
            break;
          }
          case "visitEnded":
            next = dispatch(next, "onVisitEnd", (e, state, now) =>
              e.onVisitEnd?.(event.visit, { ...env, state, counts: (n) => counts(n, now) }),
            );
            break;
          case "legWon":
            next = dispatch(next, "onLegEnd", (e, state) =>
              e.onLegEnd?.(event.result, { state, rng: env.rng, owner: env.owner }),
            );
            break;
          default:
            break;
        }
      }
      return next;
    },
    runStarted: (states, env) =>
      dispatch(states, "onRunStart", (e, state) =>
        e.onRunStart?.({ state, rng: env.rng, owner: env.owner }),
      ),
    runEnded: (states, env) =>
      dispatch(states, "onRunEnd", (e, state) =>
        e.onRunEnd?.({ state, rng: env.rng, owner: env.owner }),
      ),
  };
}

/** The pipeline with no effects: plain rules, apart from the whole-number scores. */
export const NO_EFFECTS: EffectPipeline = createPipeline([]);

/** A dart of the run's player that stands for any, where no hook reads more of it. */
const NO_DART: DartInfo = Object.freeze({
  player: 0,
  own: true,
  leg: 0,
  index: 0,
  dartsAllowed: 1,
  remaining: 0,
});

const NOTHING_APPLIED: AppliedBends = Object.freeze({ forgiveBust: false, extraDarts: 0 });

/** What the match used of `id`'s offers for the counted `dart`. */
function appliedTo(id: string, dart: Dart, sources: BendSources): AppliedBends {
  const forgiveBust = dart.forgiven !== null && sources.forgiveBust === id;
  let extraDarts = 0;
  if (dart.addedDarts > 0) {
    for (const [source, darts] of sources.extraDarts) if (source === id) extraDarts += darts;
  }
  return forgiveBust || extraDarts > 0 ? { forgiveBust, extraDarts } : NOTHING_APPLIED;
}

/** A frozen copy of a scored hit and its hit, so the next hook can't change them in place. */
function freezeScored(s: ScoredHit): ScoredHit {
  return Object.freeze({
    hit: Object.isFrozen(s.hit) ? s.hit : Object.freeze({ ...s.hit }),
    canFinish: s.canFinish,
    forgiveBust: s.forgiveBust,
    extraDarts: s.extraDarts,
    canLeaveOne: s.canLeaveOne,
    ...(s.outright ? { outright: true } : {}),
  });
}

function assertScoredHit(scored: ScoredHit): void {
  if (typeof scored !== "object" || scored === null || typeof scored.hit !== "object") {
    throw new RangeError(`a scored hit must have a hit: ${String(scored)}`);
  }
  assertHit(scored.hit);
  assertDartRules(scored);
}

/** Runs one hook, and names the effect and hook in any error it throws. */
function guard<T>(effect: Effect, hook: string, run: () => T): T {
  try {
    return run();
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    throw new RangeError(`effect "${effect.id}" (${hook}): ${message}`, { cause: error });
  }
}
