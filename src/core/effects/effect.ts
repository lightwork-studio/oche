import type { BoardGeometry, BoardModifiers } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { Dart, LegResult, LegRules, Visit } from "../match/match";
import type { ScoredHit } from "../match/rules";
import type { OcheConditions } from "../play/conditions";
import type { Rng } from "../rng";
import type { EconomyState, Reward } from "../run/economy";
import type { ThrowParams } from "../throw/thrower";
import type { Vec2 } from "../vec2";

/**
 * One effect: the shared shape of every upgrade, hazard and rule twist.
 *
 * An effect is an ID, a priority and any of the hooks below. The pipeline (`pipeline.ts`) runs
 * the hooks of all active effects in priority order, each one taking what the one before it
 * returned, so effects compose without special cases.
 *
 * **Hooks change a value.** Each takes a value and returns the changed value:
 * - `modifyBoard`: the board's `BoardModifiers` (ring widths, rotation, segment order and values),
 *   before `createBoardGeometry` resolves them. Use the helpers in `board/geometry.ts`, so width
 *   scales multiply and rotations add. Play resolves the board when it starts, and again whenever
 *   an event changes the states so that the modifiers come out different (a hazard that shrinks
 *   the bull as it builds up), so the board follows the states. A board that keeps turning isn't
 *   a board hook: it is the `spinDegPerS` condition below. Whose board it changes is a matter of
 *   scope (below).
 * - `modifyMatch`: the leg's match rules (`LegRules`: the start score, the darts per visit, the
 *   rival's head start and what a visit takes to stay at the oche), before the leg starts. The run
 *   resolves them once per leg (`legConfig` in `run/run.ts`), from the states the effects bring into
 *   the leg, and they hold for the whole leg, so a saved leg replays under the same rules. A rule
 *   twist sets a short leg of 301 or a long night of 701 here.
 * - `modifyConditions`: the conditions at the oche (`OcheConditions`): the visit time, how fast
 *   the board turns and how far it swings, how far the aim lags the mouse, how much wider the rival
 *   scatters, and what is only drawn: the flicker, smoke, dark and ice. Play reads them every step.
 * - `modifySway`: the player's `ThrowParams`: sway amplitude and frequency, the breath budget per
 *   visit and the release scatter. The sway's pattern is drawn per visit by the thrower and isn't
 *   part of it. The context has the player's next dart, whether it can win the leg and how loud the
 *   crowd is, so a hook can steady the hand on a finish, say. It also has the state in force, which
 *   a hazard goes by, so that the hand changes with the board, between visits.
 * - `modifyLanding`: where a released dart lands, before it is hit-tested (a pull, a bounce). The
 *   point is where the player sees it, from the middle of the board as it hangs when the dart
 *   sticks. It isn't a point of the board: on a turning board they differ by the board's turn, and
 *   the dart is hit-tested after it. The context has the board the dart is thrown at, so a hook
 *   that works on a ring goes by the ring's edges as they are, however wide it is by now.
 * - `scoreHit`: what the rules count for a landed dart: its score (multipliers, a set value) and
 *   its `DartRules` (whether it may finish, whether its bust is forgiven, darts it adds to the
 *   visit). The pipeline rounds the final score to a whole number. Bends stack: a hook adds to
 *   `extraDarts` rather than setting it, and offers `forgiveBust` only when no effect before it
 *   has. An effect that scores by what is left names the scores where it changes (`scoreSteps`).
 * - `modifyReward`: what one of the player's rewards pays (`run/economy.ts`): the gold and run
 *   score of a dart that scored, of a 180 or of a checkout, after the hot streak and the crowd have
 *   scaled it. A hook may change the gold and the score, not the kind. The pipeline rounds both to
 *   whole numbers from 0 once every hook has run. The context has the dart as counted, the visit
 *   for a bonus, and the meters the reward was worked out from, so a hook can pay for one
 *   segment ("bounty"), double the gold ("happy hour") or pay for a long streak.
 *
 * **Events change the effect's state.** `onDartLanded`, `onVisitEnd`, `onLegEnd`, `onRunStart` and
 * `onRunEnd` see what happened and return the effect's next state.
 *
 * **Hooks are pure.** They read their input and context and return a new value. They never change
 * their input, keep no memory of their own, and draw randomness only from the context's `rng`,
 * which only the landing hook and the events get. An effect that needs memory, such as "once per
 * leg", keeps it in its state slot: `initialState` to begin with, then whatever its events return.
 * Such an effect offers its bend in `scoreHit` and spends its charge in `onDartLanded` only when
 * `ctx.applied` says the match used its own offer, so two copies of it spend one charge between
 * them, not one each.
 * The pipeline carries every slot as plain JSON-safe data (`EffectState`), checks it and freezes it,
 * so a run can be saved and replayed. A slot from a save also goes through the effect's own
 * `assertState`, with what the player has thrown in the leg (`LegSoFar`), so a damaged one is refused
 * when it is read, not when a hook trips over it. The value hooks read the state but can't change it.
 *
 * **Scope.** The dart hooks (`modifyLanding`, `scoresAs`, `scoreHit`) and `modifyBoard` apply to the run's
 * player only, unless the effect's `scope` is `"everyone"`. So an upgrade that widens a ring widens
 * it on the board the player throws at, and the opponent throws at the board without it, while a
 * hazard changes the board for both. Only the player earns, so `modifyReward` only ever sees the
 * player's rewards, whatever the scope. The board turns for everyone. Only the player sways, aims
 * with a mouse and throws against the visit timer. The events see every player's darts and visits;
 * the context says whose they are.
 */
export interface Effect<S extends EffectState = EffectState> {
  /** Unique among the active effects. Ties in priority run in ID order. */
  readonly id: string;
  /** Lower runs first, so the effect with the highest priority has the last word. See `PRIORITY`. */
  readonly priority: number;
  /** Whose darts and board the dart and board hooks apply to. By default only the run's player's. */
  readonly scope?: EffectScope;
  /**
   * True for an effect that follows from others and keeps nothing of its own, such as a set bonus,
   * which is there because of the upgrades owned. It gets no state slot, so no save names it, and
   * a save goes on when its content changes. Its `initialState` must be null and it can't have
   * events, which would need a slot.
   */
  readonly slotless?: boolean;
  /**
   * True for an effect the player owns: an upgrade's or a set bonus's. The base pay leaves it out
   * (`run/base-pay.ts`).
   */
  readonly owned?: boolean;
  /**
   * True for an effect that keeps the leg's hazards away: a run plays the leg it is active in
   * without them (`legEffects` in `run/run.ts`).
   */
  readonly clearsHazards?: boolean;
  /**
   * True for an effect that can change how many points the player's darts take off, by `scoreHit` or by
   * what the board's numbers are worth. While one is active the scene shows what the aimed field scores
   * (`play/aimed-points.ts`). An effect that only bends the rules of a dart leaves it out.
   */
  readonly changesPoints?: boolean;
  /** True for a hazard: its state has the level it has built up to (`RewardContext.hazards`). */
  readonly hazard?: boolean;
  /**
   * True for a `scoreHit` that goes by the dart's place in the visit where that matters for a finish, so
   * the checkout hint works out each dart of a route by its own (`routePlan` in `play/play.ts`).
   */
  readonly scoresByDart?: boolean;
  /** The state slot when the effect becomes active. `null` for an effect without memory. */
  readonly initialState: S;
  /**
   * Checks a state slot that comes from outside play, such as a save, and throws a `RangeError`
   * saying what is wrong unless it is a state the effect's events could have made in the leg so far.
   * Without it, any plain data is taken as it is.
   *
   * A check against one of the effect's numbers makes saves depend on that number: once it changes, a
   * leg saved before may be refused (docs/plan.md, "What a save is checked against").
   */
  assertState?(state: EffectState, leg: LegSoFar): void;
  /**
   * For a `scoreHit` that looks at what is left: the scores where it changes. It scores and finishes
   * darts one way at such a score and below, and another way above it, down to the next one. The
   * checkout solver plans a route across them. Between two of them it may hold back what would leave
   * nothing to finish, so a dart may score less further down, but never more. Left out by an effect that
   * scores the same whatever is left.
   */
  readonly scoreSteps?: readonly number[];
  modifyBoard?(m: BoardModifiers, ctx: BoardContext<S>): BoardModifiers;
  modifyMatch?(rules: LegRules, ctx: StateContext<S>): LegRules;
  modifyConditions?(c: OcheConditions, ctx: StateContext<S>): OcheConditions;
  modifySway?(params: ThrowParams, ctx: SwayContext<S>): ThrowParams;
  modifyLanding?(point: Vec2, ctx: LandingContext<S>): Vec2;
  /**
   * The bed a dart is scored as instead of the one it is in, before any `scoreHit`: every effect then
   * makes of it what it makes of that bed, its points and whether it finishes. The dart still counts as
   * one in the ring it hit.
   */
  scoresAs?(hit: Hit, ctx: DartContext<S>): Hit;
  scoreHit?(scored: ScoredHit, ctx: ScoreContext<S>): ScoredHit;
  /**
   * For a `scoreHit` that goes by the darts of the visit: the state after a dart that is counted as `hit`,
   * as `onDartLanded` will have it. The checkout hint plans a route with it, dart by dart. It can go by
   * what the dart hits and its place in the visit, but not by the score left: many routes share it.
   */
  stateAfter?(hit: Hit, ctx: RouteContext<S>): S;
  /**
   * For an effect with `stateAfter` whose state changes nothing with this much left or less: the checkout
   * hint then needs no scoring of its own there for each state. 0 when left out.
   */
  readonly stateCountsAbove?: number;
  /**
   * For an effect with `stateAfter`: the state in which every bed scores as much as it can in any, and
   * may finish if it may in any. The checkout hint looks for no route from a score that is out of reach
   * even then.
   */
  readonly atBest?: S;
  /**
   * For an effect that makes the beds worth something else: how much dearer than usual a treble, a double or the
   * bull is to the checkout hint on the way to a finish (`DearBeds`). 0 when left out.
   */
  readonly dearSetups?: number;
  /** Whether the bull is what a visit opens on, so that it is no dearer to the hint as the first dart. */
  readonly opensOnBull?: boolean;
  modifyReward?(reward: Reward, ctx: RewardContext<S>): Reward;
  /** After the match has counted a dart, including a dart the visit timer counted as a miss. */
  onDartLanded?(dart: Dart, ctx: LandedContext<S>): S;
  /** After a visit ends, for every player's visits. */
  onVisitEnd?(visit: Visit, ctx: VisitContext<S>): S;
  /** After a leg is won. */
  onLegEnd?(result: LegResult, ctx: EventContext<S>): S;
  onRunStart?(ctx: EventContext<S>): S;
  onRunEnd?(ctx: EventContext<S>): S;
}

/**
 * Types an effect by its state, so its hooks see `state` as `S`, and returns it as a plain
 * `Effect` for the pipeline.
 */
export function defineEffect<S extends EffectState>(effect: Effect<S>): Effect {
  return effect;
}

/**
 * Plain data an effect keeps between events. It survives `JSON.stringify` and `structuredClone`
 * unchanged: numbers are finite, and objects are plain.
 */
export type EffectState =
  | null
  | boolean
  | number
  | string
  | readonly EffectState[]
  | { readonly [key: string]: EffectState };

/** `"player"`: only the run's player's darts and board. `"everyone"`: every player's. */
export type EffectScope = "player" | "everyone";

/**
 * Suggested priorities, so effects that work the same way line up without knowing about each
 * other. Lower runs first and a later effect sees what the earlier ones did:
 * - `add`: adds to a value (more breath, a flat bonus),
 * - `scale`: multiplies a value (a wider ring, ×1.5 on trebles),
 * - `set`: sets a value outright, so it beats every add and scale (singles score 0),
 * - `rules`: bends the rules of a dart that is already scored (it may finish, a bust is forgiven).
 *
 * Any finite number is allowed, so content can sit between the bands.
 */
export const PRIORITY = Object.freeze({ add: 100, scale: 200, set: 300, rules: 400 });

/** The dart being thrown or counted. */
export interface DartInfo {
  /** The match player who throws it. */
  readonly player: number;
  /** Whether that is the run's player, whose effects these are. */
  readonly own: boolean;
  /** The leg's index in the match. */
  readonly leg: number;
  /** The dart's place in its visit, 0 for the first. */
  readonly index: number;
  /** Darts in the visit before this dart is counted. */
  readonly dartsAllowed: number;
  /** The player's score before this dart. */
  readonly remaining: number;
  /**
   * Whether the dart may leave 1, because one of the player's beds scores exactly 1 and may finish
   * (`finishesFromOne`). False when left out, as in every leg without a twist for it.
   */
  readonly canLeaveOne?: boolean;
}

export interface StateContext<S> {
  /** This effect's own state slot. */
  readonly state: S;
}

export interface BoardContext<S> extends StateContext<S> {
  /** Whether it is the board the run's player throws at, rather than everyone else's. */
  readonly own: boolean;
}

export interface DartContext<S> extends StateContext<S> {
  readonly dart: DartInfo;
}

export interface ScoreContext<S> extends DartContext<S> {
  /** The bed the dart is in, also when it is scored as another (`Effect.scoresAs`). */
  readonly bed: Hit;
}

/** A dart of a route that isn't thrown yet (`Effect.stateAfter`). */
export interface RouteContext<S> extends StateContext<S> {
  readonly dart: Omit<DartInfo, "remaining" | "canLeaveOne">;
}

export interface SwayContext<S> extends StateContext<S> {
  /**
   * The slot as it was when the darts were last pulled out (`PlayState.inForce`). A change that
   * mustn't take hold before the next visit goes by this one: when the last dart of a visit lands,
   * `state` is already the next visit's, while the reticle is still on show.
   */
  readonly inForce: S;
  /**
   * The next dart of the player's visit in play, or null when it isn't the player's visit (the
   * opponent's turn, or the leg is over).
   */
  readonly dart: DartInfo | null;
  /**
   * Whether that dart can win the leg: whether a bed of the player's board takes what is left to
   * exactly 0 and may finish, with every effect counted in. False without a dart.
   */
  canWin(): boolean;
  /** The crowd meter's level, as in `EconomyState.crowd`. */
  readonly crowd: number;
}

export interface LandingContext<S> extends DartContext<S> {
  /** The board the dart is thrown at, with every ring as wide as the effects make it. */
  readonly board: BoardGeometry;
  /** The run's seeded `Rng`. */
  readonly rng: Rng;
}

export interface EventContext<S> extends StateContext<S> {
  /** The run's seeded `Rng`. */
  readonly rng: Rng;
  /** The match player whose run this is, or null when no player is the run's. */
  readonly owner: number | null;
}

export interface VisitContext<S> extends EventContext<S> {
  /**
   * Whether the AI threw a dart of the visit at the number an effect gave it
   * (`OcheConditions.rivalAim`), and not only at beds of its own choice. False for the player's visits.
   * Left out where nobody asked an AI.
   */
  readonly followedAim?: () => boolean;
  /**
   * Whether a dart of the run's player in the number `segment` counts for it now that the visit is over, and
   * isn't shut out by an effect. The effects that ran before this one have taken the visit in already. Left out, every number counts.
   */
  readonly counts?: (segment: number) => boolean;
  /**
   * The beds the visit's darts stuck in, as the board has them, in order: also those the rules counted as
   * a miss, because an effect had shut them. Left out where there was no board, only the match.
   */
  readonly stuck?: readonly Hit[];
}

export interface LandedContext<S> extends EventContext<S> {
  /** The dart as it was before the match counted it. */
  readonly dart: DartInfo;
  /** What this effect's own offers in `scoreHit` did for the dart. */
  readonly applied: AppliedBends;
}

export interface RewardContext<S> extends StateContext<S> {
  /** The dart as the match counted it: the dart that paid, or the last dart of a bonus's visit. */
  readonly dart: Dart;
  /** The finished visit for a bonus (a 180, a checkout), or null for a dart's own reward. */
  readonly visit: Visit | null;
  /**
   * The economy the reward was worked out from: for a dart, as it was before the dart; for a
   * bonus, after the visit's darts.
   */
  readonly economy: EconomyState;
  /** How many of the leg's hazards have built up to a level. */
  readonly hazards: number;
}

/** The bends an effect offered for a dart that the match used. */
export interface AppliedBends {
  /** Whether the match forgave the dart's bust on this effect's offer. */
  readonly forgiveBust: boolean;
  /** Darts the match added to the visit on this effect's offer. */
  readonly extraDarts: number;
}

/** What was thrown in a leg, for `assertState` to hold a saved state against. */
export interface LegSoFar {
  /** The run's player's finished visits, in order. */
  readonly visits: readonly Visit[];
  /** The darts counted in their visit in play. Empty when it isn't their visit. */
  readonly darts: readonly Dart[];
  /**
   * `visits` by round: the first has those before anyone else's first visit was over, the next those before
   * their second was, and the last those since. A round has none or several where a rule lets somebody throw
   * twice running, so what goes by the order of the visits goes by this and never takes them to alternate.
   */
  readonly rounds: readonly (readonly Visit[])[];
  /** The same of everyone else's. */
  readonly rival: { readonly visits: readonly Visit[]; readonly darts: readonly Dart[] };
}

/** The start of a leg, which is also what the run keeps between legs. */
export const LEG_START: LegSoFar = Object.freeze({
  visits: Object.freeze([]),
  darts: Object.freeze([]),
  rounds: Object.freeze([Object.freeze([])]),
  rival: Object.freeze({ visits: Object.freeze([]), darts: Object.freeze([]) }),
});

/**
 * Checks that `value` is an `EffectState` and returns a deeply frozen copy of it, so a hook that
 * tries to change the state it was given throws. `what` names it in the error.
 */
export function freezeState(value: unknown, what: string): EffectState {
  if (value === null || typeof value === "boolean" || typeof value === "string") return value;
  if (typeof value === "number") {
    if (!Number.isFinite(value)) throw new RangeError(`${what} must be a finite number: ${value}`);
    return value + 0; // -0 doesn't survive JSON
  }
  if (Array.isArray(value)) {
    return Object.freeze(value.map((v, i) => freezeState(v, `${what}[${i}]`)));
  }
  if (typeof value === "object") {
    const proto = Object.getPrototypeOf(value);
    if (proto !== Object.prototype && proto !== null) {
      throw new RangeError(`${what} must be plain data, not a ${proto?.constructor?.name}`);
    }
    const copy: Record<string, EffectState> = {};
    for (const [key, v] of Object.entries(value)) {
      if (v === undefined) throw new RangeError(`${what}.${key} must not be undefined`);
      copy[key] = freezeState(v, `${what}.${key}`);
    }
    return Object.freeze(copy);
  }
  throw new RangeError(`${what} must be plain data: ${String(value)}`);
}
