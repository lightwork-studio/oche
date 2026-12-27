import {
  type CheckoutRoute,
  type DearBeds,
  findCheckout,
  findCheckoutAcross,
  finishesFromOne,
  MAX_CHECKOUT_DARTS,
  type ScoringPlan,
} from "../ai/checkout";
import {
  followsFavour,
  type OpponentProfile,
  opponentAim,
  opponentScatter,
  opponentThrow,
  prepareOpponent,
  prepareWeighing,
} from "../ai/opponent";
import {
  type BoardGeometry,
  type BoardModifiers,
  createBoardGeometry,
  normalizeDeg,
} from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import { characterOf } from "../content/cast";
import { assertEconomyTable, ECONOMY, type EconomyTable } from "../content/economy";
import { type DartInfo, type EffectState, LEG_START, type LegSoFar } from "../effects/effect";
import { type EffectPipeline, type EffectStates, NO_EFFECTS } from "../effects/pipeline";
import {
  currentLeg,
  currentPlayer,
  type Dart,
  DEFAULT_MATCH_CONFIG,
  dartsLeft,
  type MatchAction,
  type MatchConfig,
  type MatchEvent,
  type MatchState,
  matchActions,
  type OpenVisit,
  type ReplayDart,
  reduce,
  replay,
  startMatch,
  startScoreOf,
  type Visit,
  visitDartsOf,
  visitTotal,
} from "../match/match";
import type { HitScorer, ScoredHit } from "../match/rules";
import { type LegStats, legStats } from "../match/stats";
import type { Rng } from "../rng";
import { type BasePay, earnBase, startBasePay } from "../run/base-pay";
import {
  type EconomyState,
  type EconomySummary,
  earn,
  type Reward,
  startEconomy,
  summarizeEconomy,
  type Wallet,
} from "../run/economy";
import {
  assertThrowParams,
  releaseDart,
  reticleAt,
  startThrower,
  stepThrower,
  type ThrowerState,
  type ThrowParams,
} from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { type BoardPose, inFront, NO_SHIFT, onBoard, rockAt, swellShift } from "./board-motion";
import { assertConditions, calmConditions, NO_AIM, type OcheConditions } from "./conditions";
import { blockerAt } from "./obstacles";
import { startledSway } from "./startle";
import { againstDrag, dragged } from "./tide";

/**
 * A leg at the oche: the player's throws and the opponent's fed into the leg's match, one fixed
 * step at a time.
 *
 * Each player sits in a seat, a human or the AI, and the match decides whose visit it is.
 * - **The human** aims and clicks. A click while aiming releases a dart where the reticle is
 *   (`releaseDart`). Each of their visits runs against a visit timer of `visitTimeMs`. It only
 *   runs while they are aiming, not while a dart is in the air. When it runs out, the darts left
 *   in the visit count as misses and the visit ends.
 * - **The AI** has no timer. It waits `opponentBeatMs` before each dart, so its visit reads at a
 *   glance, then throws where `opponentThrow` puts the dart.
 *
 * One dart is in the air at a time. Every dart, the human's or the AI's, flies for `flightMs`,
 * then sticks, and only then does the match count it, so the score changes when the dart hits.
 * When the visit ends (its last dart, a bust, a checkout or the timer), the darts stay in the
 * board for `visitPauseMs` and are then pulled out, and the next visit starts with a new sway
 * pattern and a full breath. When the match is won, the leg is over: the darts stay in and the
 * result stands until a rematch, which starts a new leg with the other player starting.
 *
 * **Effects.** The config's effect pipeline (`src/core/effects`) acts on the leg, and the state
 * carries each effect's state slot (`effects`):
 * - what the player sees of the effects (the board, the conditions, the hazards' levels and what
 *   the hazards do to the player's hand) comes from the states in force (`inForce`): `effects` as they were when play started or the darts
 *   were last pulled out. A change to the states (a hazard that builds up at the end of a visit,
 *   or starts again when the leg ends) takes hold when the darts are pulled out, so the board
 *   never changes under the darts on show, and the finished leg keeps its board and levels;
 * - every player throws at a board of their own (`boards`): `config.board` after the board effects
 *   that apply to them, so the player's ring upgrades widen the player's rings only, and the
 *   hazards change both boards. The board on show (`board`, `geometry`) is that of the player
 *   whose visit it is (`turn`), and changes with the turn, when the darts are pulled out. The boards
 *   are resolved when play starts, and again when the darts are pulled out, if the states in force
 *   make different ones. Only then: an unchanged board keeps its geometry object, and the solver's
 *   and the AI's caches are kept per board, so nothing is worked out again. The AI is fitted to a
 *   new board then, while the board is empty, not when its dart is due;
 * - the conditions (`conditions.ts`) are the config's visit time after the condition effects,
 *   read every step: the visit timer, how fast the board turns, how far it swings, how far the aim
 *   lags the mouse, how much wider the AI scatters, and what only the renderer reads (the lights'
 *   flicker, smoke, the dark, ice);
 * - the player's sway, breath and scatter are `config.throw` after the sway effects, applied every
 *   step, so an upgrade that changes during a visit takes hold at once. A hazard's change waits
 *   until the darts are pulled out, as above, so the reticle doesn't jump as the last dart lands;
 * - a released dart, the player's or the AI's, lands where the landing effects put it, and is
 *   hit-tested there when it sticks;
 * - when a dart sticks, the scoring effects decide what the match counts and with which rules;
 * - after every counted dart, the effects see the dart, and the visit and leg it ended.
 * The checkout hint and the AI plan with the same scoring the match will use, on the board they
 * throw at.
 *
 * **A turning board.** The board turns as a whole by `spinDeg`, which grows every step by the
 * `spinDegPerS` condition. It stays the same board, only turned: its geometry is the board at
 * rest, and play turns points instead (`turnPoint`). The aim, the reticle and where a dart lands
 * are where the player sees them, in front of the board. A dart is hit-tested where it sticks,
 * turned back by the board's turn at that moment, so a dart scores the bed it is drawn in. Once it
 * has stuck it turns with the board (`dartPoint`). The AI aims at its bed where the bed will be
 * when its dart sticks, and the checkout hint's aim points lead the same way (`leadAim`).
 *
 * **A swinging board.** In a heavy swell the board's centre moves too, by a wave of the leg's clock
 * (`swellShift`). Turn and swing together are the board's pose (`board-motion.ts`): everything above
 * goes through it, so the two work together as each does alone.
 *
 * **A crooked board** hangs on one nail (`tiltDeg`, `rockDeg`): a turn like any other, on top of
 * `spinDeg`, and part of the pose.
 *
 * **In the way.** A sign or a microphone can be in front of the board (`obstacles.ts`): a dart that
 * arrives where it is counts as a miss and drops to the floor (`dropped`). The AI holds its dart while its
 * bed is behind one. High water drags a dart down (`tide.ts`), which the AI and the checkout hint allow
 * for. A cuckoo startles the player's hand (`startle.ts`).
 *
 * **Economy.** The state carries the player's economy (`run/economy.ts`): the gold and run score,
 * which play starts from what the run brings, and the crowd and the hot streak, which start fresh
 * with every leg, a rematch's included. Every dart the match counts for the player pays and moves
 * the meters by the config's economy table, through the effects' reward hooks, and the `landed`
 * and `timedOut` events carry the rewards it paid. Darts given as history pay nothing. Beside it, the
 * state keeps what the leg would have paid without the player's upgrades (`run/base-pay.ts`).
 *
 * The state is plain data and `stepPlay` is deterministic: the same config, seed and inputs give
 * the same leg, the AI's darts included.
 */

/** Who throws for a player: the person at the keyboard or the opponent AI. */
export type Seat =
  | { readonly kind: "human"; readonly name: string }
  | {
      readonly kind: "ai";
      /** The character in the cast (`content/cast.ts`), for one who has a face and lines there. */
      readonly id?: string;
      readonly name: string;
      readonly profile: OpponentProfile;
    };

/** A hazard of the leg as the HUD names it. Its level is in its effect's state slot. */
export interface HazardInfo {
  /** The hazard's effect ID. Its state slot keeps its level as `level` (`hazardLevel`). */
  readonly id: string;
  /** The name players see. */
  readonly name: string;
  /** The level it builds up to in this leg. */
  readonly cap: number;
}

/** The player. */
export const HUMAN_SEAT: Seat = Object.freeze({ kind: "human", name: "You" });

/**
 * The opponent until the run brings its own (M2): a bar-league regular who averages 55 points a
 * visit and hits a quarter of their darts at a finishing double. That is a club player on a good
 * night. A new player who times their throws beats them more often than not, but has to keep
 * scoring to do it, and a slow finish gives them time to catch up. Their scatter is about 18 mm
 * when scoring and 12 mm at a double (see `opponent.ts`).
 */
export const DEFAULT_OPPONENT: Seat = Object.freeze({
  kind: "ai",
  id: "regular",
  name: characterOf("regular").name,
  profile: Object.freeze({ average: 55, checkoutRate: 0.25 }),
});

export interface PlayConfig {
  /** The board before effects. */
  readonly board: BoardModifiers;
  /** The player's hand before effects. */
  readonly throw: ThrowParams;
  /** The active effects. None when left out. */
  readonly effects?: EffectPipeline;
  /** What the player's darts earn. `ECONOMY` when left out. */
  readonly economy?: EconomyTable;
  /** The leg's hazards among the effects, for the HUD. None when left out. */
  readonly hazards?: readonly HazardInfo[];
  /** Who throws for each player, in player order. Player 0 sits in seat 0. */
  readonly seats: readonly Seat[];
  /** The match rules. The number of players comes from `seats`. */
  readonly match: Partial<Omit<MatchConfig, "players">>;
  /** How long a dart is in the air, in milliseconds. */
  readonly flightMs: number;
  /** How long the darts stay in the board after a visit ends, in milliseconds. */
  readonly visitPauseMs: number;
  /** The aim point stays within this distance of the board centre, in millimetres. */
  readonly aimLimitMm: number;
  /** How long the AI lines up each dart before it throws, in milliseconds. */
  readonly opponentBeatMs: number;
  /**
   * The human's time to throw a visit, in milliseconds of aiming, before the condition effects.
   * Play reads the conditions every step, so an effect that shortens it (the "last call" hazard)
   * takes hold at once.
   */
  readonly visitTimeMs: number;
  /**
   * How long after a rematch the player's clicks throw nothing, in milliseconds, so the second
   * click of a double click on the rematch button doesn't throw the new leg's first dart. The
   * default covers Windows' default double-click time of 500 ms.
   */
  readonly rematchGuardMs: number;
}

/** What the player does during one step. */
export interface PlayInput {
  /**
   * Where the player points, in board millimetres, or null to keep the last aim. The aim follows
   * it, at once or with the `aimLagMs` condition's lag.
   */
  readonly aim: Vec2 | null;
  /** Whether the breathe key is held. */
  readonly breathe: boolean;
  /** Whether the player asked to throw since the last step. */
  readonly throw: boolean;
  /**
   * How far off the reticle the throw itself sends the dart, in board millimetres: what the Flick controls
   * make of a push that leans or is too slow. Nothing when left out. Only counts with `throw`.
   */
  readonly push?: Vec2;
  /**
   * The share of the sway that is left, from 0 to 1: what a player's sway assist leaves of it. All of it
   * when left out. It is the player's own choice and no part of the leg: play keeps no trace of it.
   */
  readonly swayLeft?: number;
  /** Whether the player asked for a rematch since the last step. Only counts once the leg is over. */
  readonly rematch?: boolean;
}

/**
 * - `aiming`: the player in turn lines up a dart: the human aims, the AI takes its beat.
 * - `flight`: a dart is in the air.
 * - `visit-over`: the visit has ended and its darts are still in the board.
 * - `leg-over`: the match is won, and the result stands until a rematch.
 */
export type PlayPhase = "aiming" | "flight" | "visit-over" | "leg-over";

/** A dart of the visit in play. */
export interface ThrownDart {
  /** Where the reticle was when the dart left the hand. For the AI, where it aimed. */
  readonly reticle: Vec2;
  /** Where the dart lands in front of the player, after the landing effects. */
  readonly landing: Vec2;
  /**
   * How far the board had turned when the dart stuck (`PlayState.spinDeg`), so `landing` turned
   * back by it is where the dart is in the board. While the dart is in the air, how far the board
   * will have turned when it sticks, if it keeps turning as it does.
   */
  readonly turnDeg: number;
  /**
   * How far the board had swung when the dart stuck, or will have while it is in the air, as
   * `turnDeg` is for its turn. Left out on a board that hangs straight, so only a leg with a swell
   * has it in its save.
   */
  readonly shift?: Vec2;
  /**
   * What the board scores where the dart is in the board. While it is in the air, what it will
   * score if the board keeps turning as it does.
   */
  readonly hit: Hit;
  /**
   * What the match counted for the dart once it stuck: its score after the scoring effects, 0 for
   * a forgiven bust, and for a bust the score that bust. Null while the dart is in the air.
   */
  readonly points: number | null;
  /** False while the dart is in the air. */
  readonly stuck: boolean;
  /** How the match counted it, once it has stuck. */
  readonly outcome: "scored" | "checkout" | "bust" | null;
  /**
   * True for a dart the visit timer counted as a miss. It was never thrown, so it isn't in the
   * board, and `landing` is just the aim point at the time.
   */
  readonly timedOut: boolean;
}

/** The board one player throws at. */
export interface SeatBoard {
  /** `PlayConfig.board` after the board effects that apply to the player. */
  readonly board: BoardModifiers;
  /** `board`, resolved: the board at rest. */
  readonly geometry: BoardGeometry;
}

export interface PlayState {
  /** The board on show: the one the player in `turn` throws at (`boards[turn]`). */
  readonly board: BoardModifiers;
  /** `board`, resolved: the board at rest. */
  readonly geometry: BoardGeometry;
  /** The board each player throws at, in player order. Players with equal boards share the object. */
  readonly boards: readonly SeatBoard[];
  /** How far the board has turned, clockwise, in degrees from 0 up to 360. */
  readonly spinDeg: number;
  /** Each active effect's state slot, by effect ID. */
  readonly effects: EffectStates;
  /** The player's gold, run score, crowd and hot streak. */
  readonly economy: EconomyState;
  /** What the leg would have paid without the player's upgrades (`run/base-pay.ts`). */
  readonly basePay: BasePay;
  /**
   * The states in force: `effects` as they were when play started or the darts were last pulled
   * out. The board, the conditions, the hazards' levels and what they do to the hand come from
   * these.
   */
  readonly inForce: EffectStates;
  readonly match: MatchState;
  readonly thrower: ThrowerState;
  /** Where the player aims, in front of the board. */
  readonly aim: Vec2;
  /** The darts thrown this visit, in order, until they are pulled out of the board. */
  readonly darts: readonly ThrownDart[];
  /** The player whose visit is on show: the one throwing, or whose darts are still in. */
  readonly turn: number;
  readonly phase: PlayPhase;
  /** Time spent in the current phase, in milliseconds. */
  readonly phaseMs: number;
  /** Aiming time the human has used of this visit's timer, in milliseconds. */
  readonly visitClockMs: number;
  /** Time left in which the player's clicks throw nothing, after a rematch, in milliseconds. */
  readonly guardMs: number;
  /** Legs each player has won since play started, across rematches. */
  readonly record: readonly number[];
  readonly timeMs: number;
}

export type PlayEvent =
  | { readonly type: "released"; readonly player: number; readonly dart: ThrownDart }
  | {
      readonly type: "landed";
      readonly dart: ThrownDart;
      readonly match: readonly MatchEvent[];
      /** What the dart paid the player, and the bonuses of the visit it ended, in order. */
      readonly rewards: readonly Reward[];
    }
  | {
      readonly type: "timedOut";
      readonly player: number;
      /** The darts counted as misses. */
      readonly misses: number;
      readonly match: readonly MatchEvent[];
      readonly rewards: readonly Reward[];
    }
  | { readonly type: "cleared" }
  | { readonly type: "legOver"; readonly winner: number }
  | { readonly type: "rematch"; readonly starter: number };

export interface PlayStep {
  readonly state: PlayState;
  readonly events: readonly PlayEvent[];
}

export const DEFAULT_PLAY_TIMING = Object.freeze({
  flightMs: 260,
  visitPauseMs: 1400,
  aimLimitMm: 320,
  opponentBeatMs: 650,
  visitTimeMs: 15_000,
  rematchGuardMs: 500,
});

const MISS: Hit = Object.freeze({ ring: "miss", segment: null, score: 0 });

/**
 * Starts play: a match between the seats, with every AI's scatter fitted for the board up front,
 * so its first dart doesn't stall a frame.
 *
 * `history` is thrown into the match first, as if those darts had already been played, so a
 * scenario can start mid-leg. It must end on a finished visit. Its darts count as they are,
 * without running the effects again: give them as `throw` actions to keep their rule bends
 * (`dartAction` rebuilds them from a match's recorded darts). A saved game picks up exactly where
 * it was, mid-visit or not, with `restorePlay` instead.
 *
 * `effects` are the effects' state slots carried over, from an earlier leg of the run or a save.
 * Effects without a slot there start from their initial state. `wallet` is the gold and run score
 * the player brings, from the run's earlier legs. History darts pay nothing.
 */
export function startPlay(
  config: PlayConfig,
  rng: Rng,
  history: readonly ReplayDart[] = [],
  effects?: EffectStates,
  wallet?: Wallet,
): PlayState {
  assertPlayConfig(config);
  const pipeline = pipelineOf(config);
  const { state: match } = replay(matchOptions(config), history);
  const states = pipeline.initialStates(effects, legSoFar(match, config));
  const boards = resolveBoards(config, states);
  const leg = currentLeg(match);
  if (leg.current !== null && leg.current.darts.length > 0) {
    throw new RangeError("the history must end on a finished visit");
  }
  const turn = currentPlayer(match) ?? leg.winner ?? 0;
  const economy = startEconomy(economyOf(config), wallet);
  return {
    ...boardFor(boards, turn),
    boards,
    spinDeg: 0,
    effects: states,
    economy,
    basePay: startBasePay(economyOf(config)),
    inForce: states,
    match,
    thrower: startThrower(handOf(config, match, states, states, boards, economy.crowd), rng),
    aim: { x: 0, y: 0 },
    darts: [],
    turn,
    phase: match.winner === null ? "aiming" : "leg-over",
    phaseMs: 0,
    visitClockMs: 0,
    guardMs: 0,
    record: [...match.legsWon],
    timeMs: 0,
  };
}

/** Moves play on by one step of `dtMs`. */
export function stepPlay(
  state: PlayState,
  config: PlayConfig,
  input: PlayInput,
  dtMs: number,
  rng: Rng,
): PlayStep {
  const conditions = conditionsOf(state, config);
  const aim =
    input.aim === null
      ? state.aim
      : followAim(state.aim, clampAim(input.aim, config.aimLimitMm), conditions.aimLagMs, dtMs);
  const params = steadied(throwParamsOf(state, config), input.swayLeft);
  const thrower = stepThrower(state.thrower, params, input.breathe, dtMs);
  const next: PlayState = {
    ...state,
    aim,
    thrower,
    spinDeg: turnedBy(state.spinDeg, conditions.spinDegPerS, dtMs),
    phaseMs: state.phaseMs + dtMs,
    guardMs: Math.max(0, state.guardMs - dtMs),
    timeMs: state.timeMs + dtMs,
  };

  prepareRivals(next, config);

  switch (next.phase) {
    case "aiming": {
      const player = currentPlayer(next.match);
      if (player === null) return { state: next, events: [] };
      const seat = seatOf(config, player);
      if (seat.kind === "ai") {
        if (next.phaseMs < config.opponentBeatMs) return { state: next, events: [] };
        const scorer = scorerFor(next, config, player);
        const favour = favourOf(next, conditions);
        // It aims at its bed where the bed will be when the dart sticks.
        const lead = poseIn(next, conditions, config.flightMs);
        const landsMs = next.timeMs + config.flightMs;
        // It holds its dart while something is in the way, and draws nothing until it throws.
        if (conditions.sign > 0 || conditions.mic > 0) {
          const { target } = opponentAim(next.match, next.geometry, seat.profile, scorer, favour);
          if (blockerAt(inFront(target.aim, lead), conditions, landsMs) !== null) {
            return { state: next, events: [] };
          }
        }
        const thrown = opponentThrow(
          next.match,
          next.geometry,
          seat.profile,
          rng,
          scorer,
          conditions.rivalScatter,
          favour,
          conditions.rivalAimScatter,
        );
        // In high water it throws as much higher as its bed needs.
        const bed = inFront(thrown.aim, lead);
        const aimed = againstDrag(bed, conditions.tide, landsMs);
        const { x, y } = inFront(thrown.landing, lead);
        const towards = aimed === bed ? { x, y } : { x, y: y + (aimed.y - bed.y) };
        return release(next, config, conditions, player, aimed, towards, rng);
      }
      const clocked: PlayState = { ...next, visitClockMs: next.visitClockMs + dtMs };
      if (clocked.visitClockMs >= conditions.visitTimeMs) {
        return timeOut(clocked, config, player, rng);
      }
      if (!input.throw || clocked.guardMs > 0) return { state: clocked, events: [] };
      const push = clampPush(input.push);
      const thrownAt = { x: aim.x + push.x, y: aim.y + push.y };
      const released = releaseDart(thrower, params, thrownAt, rng, next.geometry);
      return release(clocked, config, conditions, player, released.reticle, released.landing, rng);
    }
    case "flight": {
      if (next.phaseMs < config.flightMs) return { state: next, events: [] };
      return land(next, config, rng);
    }
    case "visit-over": {
      if (next.phaseMs < config.visitPauseMs) return { state: next, events: [] };
      if (next.match.winner !== null) {
        return {
          state: { ...next, phase: "leg-over", phaseMs: 0 },
          events: [{ type: "legOver", winner: next.match.winner }],
        };
      }
      return {
        state: nextVisit(next, next.match, config, rng),
        events: [{ type: "cleared" }],
      };
    }
    case "leg-over": {
      if (!input.rematch) return { state: next, events: [] };
      const { players } = next.match.config;
      const starter = (currentLeg(next.match).starter + 1) % players;
      const match = startMatch({ ...matchOptions(config), firstStarter: starter }).state;
      const economy = startEconomy(economyOf(config), next.economy);
      // A new leg starts on a board at rest, as the first did.
      const basePay = startBasePay(economyOf(config));
      const fresh = nextVisit({ ...next, economy, basePay, spinDeg: 0 }, match, config, rng);
      return {
        state: { ...fresh, guardMs: config.rematchGuardMs },
        events: [{ type: "cleared" }, { type: "rematch", starter }],
      };
    }
  }
}

function matchOptions(config: PlayConfig): Partial<MatchConfig> {
  return { ...config.match, players: config.seats.length };
}

function pipelineOf(config: PlayConfig): EffectPipeline {
  return config.effects ?? NO_EFFECTS;
}

function economyOf(config: PlayConfig): EconomyTable {
  return config.economy ?? ECONOMY;
}

/** The last answer of `conditionsOf` for each leg's config, by the states in force it was worked out with. */
const lastConditions = new WeakMap<
  PlayConfig,
  { readonly inForce: EffectStates; readonly conditions: OcheConditions }
>();

/**
 * The conditions at the oche now: the config's after the condition effects. A step asks for them several
 * times, and they stay the same until the darts are pulled out, so they are only worked out then.
 */
export function conditionsOf({ inForce }: PlayState, config: PlayConfig): OcheConditions {
  const known = lastConditions.get(config);
  if (known?.inForce === inForce) return known.conditions;
  const conditions = pipelineOf(config).conditions(baseConditions(config), inForce);
  lastConditions.set(config, { inForce, conditions });
  return conditions;
}

/**
 * The number the AI goes for with its next dart when it plays for score: the one an effect gives it, or
 * with the first dart of a visit the one worth opening at.
 */
function favourOf({ match }: PlayState, conditions: OcheConditions): number {
  const index = currentLeg(match).current?.darts.length ?? 0;
  const given = givenAim(conditions, index);
  if (given !== NO_AIM) return given;
  return index === 0 ? conditions.openingAim : NO_AIM;
}

/** The number an effect gives the AI for dart `index` of its visit, or `NO_AIM` (`OcheConditions.rivalAim`). */
function givenAim({ rivalAim, rivalAimDarts }: OcheConditions, index: number): number {
  return index < rivalAimDarts ? rivalAim : NO_AIM;
}

/** The last answer of `followsAim` for each match, by the states and boards it was worked out with. */
const follows = new WeakMap<
  MatchState,
  Pick<PlayState, "effects" | "boards"> & { readonly answer: boolean }
>();

/**
 * Whether the AI's next dart goes at the number an effect gives it (`OcheConditions.rivalAim`), with
 * what it has left and the effects as they are. It doesn't once it goes for a finish.
 */
export function followsAim(state: PlayState, config: PlayConfig): boolean {
  const { match, effects, boards } = state;
  const known = follows.get(match);
  if (known?.effects === effects && known.boards === boards) return known.answer;
  const answer = worksOutAim(state, config);
  follows.set(match, { effects, boards, answer });
  return answer;
}

function worksOutAim({ match, effects, boards }: PlayState, config: PlayConfig): boolean {
  const pipeline = pipelineOf(config);
  const player = config.seats.findIndex((s) => s.kind === "ai");
  const seat = config.seats[player];
  const conditions = pipeline.conditions(baseConditions(config), effects);
  const { index: leg, scores, current, winner } = currentLeg(match);
  const remaining = scores[player];
  if (seat?.kind !== "ai" || remaining === undefined || winner !== null) return false;
  const visit = current?.player === player ? current : null;
  const index = visit?.darts.length ?? 0;
  const dartsAllowed = visit?.dartsAllowed ?? visitDartsOf(match.config, player);
  const info = { player, own: false, leg, index, dartsAllowed, remaining };
  return followsFavour(
    remaining,
    Math.max(1, dartsAllowed - index),
    boardFor(boards, player).geometry,
    opponentScatter(seat.profile),
    pipeline.scorer(effects, info),
    givenAim(conditions, index),
  );
}

/**
 * Whether the AI threw a dart of the visit it finished in `state` at the number an effect gave it, as
 * `followsAim` says of the next dart. `visit` is that visit, and `state` is from before its last dart
 * was counted: no dart of the AI's changes its own board or conditions within the visit.
 */
function followedAim(state: PlayState, config: PlayConfig, visit: Visit): boolean {
  const { player } = visit;
  const seat = seatOf(config, player);
  const conditions = conditionsOf(state, config);
  if (seat.kind !== "ai" || conditions.rivalAim === NO_AIM) return false;
  const pipeline = pipelineOf(config);
  const scatter = opponentScatter(seat.profile);
  const { geometry } = boardFor(state.boards, player);
  const leg = currentLeg(state.match).index;
  // The visit was this long at each of its darts: only the player's upgrades add darts to one.
  const { dartsAllowed } = visit;
  return visit.darts.some(({ scoreBefore: remaining }, index) => {
    const info = { player, own: false, leg, index, dartsAllowed, remaining };
    const scorer = pipeline.scorer(state.effects, info);
    const aim = givenAim(conditions, index);
    return followsFavour(remaining, dartsAllowed - index, geometry, scatter, scorer, aim);
  });
}

/** How much of the treble's and the double's width ice has taken on the board `player` throws at. */
export function iceOn(conditions: OcheConditions, config: PlayConfig, player: number): number {
  return player === ownerOf(config) ? conditions.ice : conditions.rivalIce;
}

/** The conditions at the oche before any effect. */
export function baseConditions(
  config: Pick<PlayConfig, "visitTimeMs" | "match" | "seats">,
): OcheConditions {
  const match = { ...DEFAULT_MATCH_CONFIG, ...config.match };
  const owner = ownerOf(config) ?? 0;
  const rival = config.seats.findIndex((s, player) => s.kind === "ai" && player !== owner);
  return {
    ...calmConditions(config.visitTimeMs, visitDartsOf(match, owner)),
    headStart: rival < 0 ? 0 : startScoreOf(match, owner) - startScoreOf(match, rival),
  };
}

/** `deg` turned on by `degPerS` for `dtMs`, wrapped into [0, 360). */
function turnedBy(deg: number, degPerS: number, dtMs: number): number {
  return degPerS === 0 ? deg : normalizeDeg(deg + (degPerS * dtMs) / 1000);
}

/** Where the board will hang in `delayMs`, if it keeps turning as it does. */
function poseIn(state: PlayState, conditions: OcheConditions, delayMs: number): BoardPose {
  return poseAfter(state, conditions, delayMs);
}

/**
 * Where a board that has turned by `spinDeg` at `timeMs` of the leg will hang `delayMs` later: it turns on,
 * hangs as crooked as it does, rocks and swings.
 */
export function poseAfter(
  { spinDeg, timeMs }: Pick<PlayState, "spinDeg" | "timeMs">,
  { spinDegPerS, tiltDeg, rockDeg, swellMm }: OcheConditions,
  delayMs: number,
): BoardPose {
  const spun = turnedBy(spinDeg, spinDegPerS, delayMs);
  const crooked = tiltDeg + rockAt(rockDeg, timeMs + delayMs);
  return {
    turnDeg: crooked === 0 ? spun : normalizeDeg(spun + crooked),
    shift: swellShift(swellMm, timeMs + delayMs),
  };
}

/** Where the board hangs now: how far it has turned and swung. */
export function boardPose(state: PlayState, config: PlayConfig): BoardPose {
  return poseIn(state, conditionsOf(state, config), 0);
}

/** The board's pose when `dart` stuck. */
export function poseOf(dart: Pick<ThrownDart, "turnDeg" | "shift">): BoardPose {
  return { turnDeg: dart.turnDeg, shift: dart.shift ?? NO_SHIFT };
}

/** `pose` as a dart keeps it. */
function stuckIn({ turnDeg, shift }: BoardPose): Pick<ThrownDart, "turnDeg" | "shift"> {
  return shift === NO_SHIFT ? { turnDeg } : { turnDeg, shift };
}

/**
 * Where to aim, in front of the board, to hit `point` of the board at rest with a dart released
 * now, or `delayMs` from now: the point moved to where it will be when the dart sticks, and as much
 * higher as a dart is dragged down in high water. On a board that doesn't move and is dry, the point
 * itself.
 */
export function leadAim(state: PlayState, config: PlayConfig, point: Vec2, delayMs = 0): Vec2 {
  const conditions = conditionsOf(state, config);
  const landsInMs = delayMs + config.flightMs;
  const bed = inFront(point, poseIn(state, conditions, landsInMs));
  return againstDrag(bed, conditions.tide, state.timeMs + landsInMs);
}

/**
 * Where a dart of the visit is now, in front of the board: where it landed, moved on with the
 * board since it stuck. A dart in the air is on its way to where it lands. The renderer moves the
 * dart models in the board the same way (`moveWithBoard`), leaving a dart that missed the board
 * where it is.
 */
export function dartPoint(state: PlayState, config: PlayConfig, dart: ThrownDart): Vec2 {
  if (!dart.stuck) return dart.landing;
  return movedOn(dart.landing, poseOf(dart), boardPose(state, config));
}

/** Where `point` of a board in pose `from` is once the board is in pose `to`. */
export function movedOn(point: Vec2, from: BoardPose, to: BoardPose): Vec2 {
  // One turn by the difference, so a board that hasn't turned since moves nothing.
  const { shift } = from;
  const still = { turnDeg: 0, shift };
  return inFront(onBoard(point, still), { turnDeg: to.turnDeg - from.turnDeg, shift: to.shift });
}

/**
 * The aim after a step of `dtMs` towards where the player points, `target`: there at once without
 * a lag, otherwise the share of the way an exponential lag with time constant `lagMs` covers.
 */
function followAim(aim: Vec2, target: Vec2, lagMs: number, dtMs: number): Vec2 {
  if (lagMs <= 0) return target;
  const share = 1 - Math.exp(-dtMs / lagMs);
  return { x: aim.x + (target.x - aim.x) * share, y: aim.y + (target.y - aim.y) * share };
}

/** A hazard's level, as its effect's state slot keeps it: `level`, or 0 without one. */
export function hazardLevel(state: EffectState | undefined): number {
  if (typeof state !== "object" || state === null || Array.isArray(state)) return 0;
  const level = (state as { readonly level?: EffectState }).level;
  return typeof level === "number" ? level : 0;
}

/**
 * The board each player throws at with `states` in force, in player order: the run's player's with
 * every board effect, everyone else's with those for everyone. A board that comes out as one of
 * `before` is that object again. Fits each AI seat's scatter and ranks its own board's beds for it,
 * ahead of its darts.
 */
function resolveBoards(
  config: PlayConfig,
  states: EffectStates,
  before: readonly SeatBoard[] = [],
): readonly SeatBoard[] {
  const owner = ownerOf(config);
  const known = new Map(before.map((b) => [JSON.stringify(b.board), b]));
  const boardWith = (own: boolean): SeatBoard => {
    const board = pipelineOf(config).board(config.board, states, own);
    const key = JSON.stringify(board);
    let resolved = known.get(key);
    if (resolved === undefined) {
      resolved = { board, geometry: createBoardGeometry(board) };
      known.set(key, resolved);
    }
    return resolved;
  };
  const others = boardWith(false);
  const boards = config.seats.map((_, i) => (i === owner ? boardWith(true) : others));
  config.seats.forEach((seat, i) => {
    if (seat.kind === "ai") prepareOpponent(seat.profile, boardFor(boards, i).geometry);
  });
  return boards;
}

/**
 * Has every AI seat work out a little of what its next dart takes to aim, where the leg's rules change what
 * a bed is worth (`prepareWeighing`). So a step never does all of it: not the one an AI throws in, nor the
 * first on a new board.
 */
function prepareRivals({ match, effects, boards }: PlayState, config: PlayConfig): void {
  if (match.winner !== null) return;
  const pipeline = pipelineOf(config);
  if (!pipeline.effects.some((e) => e.scope === "everyone" && e.changesPoints === true)) return;
  const { index: leg, scores, current } = currentLeg(match);
  config.seats.forEach((seat, player) => {
    if (seat.kind !== "ai") return;
    const visit = current?.player === player ? current : null;
    const info: DartInfo = {
      player,
      own: false,
      leg,
      index: visit?.darts.length ?? 0,
      dartsAllowed: visit?.dartsAllowed ?? visitDartsOf(match.config, player),
      remaining: scores[player] ?? 0,
    };
    const { geometry } = boardFor(boards, player);
    prepareWeighing(seat.profile, geometry, pipeline.scorer(effects, info));
  });
}

/** The board `player` throws at. */
export function boardFor(boards: readonly SeatBoard[], player: number): SeatBoard {
  const board = boards[player];
  if (board === undefined) throw new RangeError(`no board for player ${player}`);
  return board;
}

/** The player's hand now: `config.throw` after the sway effects, and as startled as it is. */
export function throwParamsOf(state: PlayState, config: PlayConfig): ThrowParams {
  const { match, effects, inForce, boards, economy, timeMs } = state;
  const hand = handOf(config, match, effects, inForce, boards, economy.crowd);
  const jump = startledSway(conditionsOf(state, config).cuckoo, timeMs);
  if (jump === 1) return hand;
  return { ...hand, sway: { ...hand.sway, amplitudeMm: hand.sway.amplitudeMm * jump } };
}

/** `params` with only `swayLeft` of the sway's size. The tempo, the breath and the scatter stay. */
function steadied(params: ThrowParams, swayLeft = 1): ThrowParams {
  if (swayLeft === 1) return params;
  const { sway } = params;
  return { ...params, sway: { ...sway, amplitudeMm: sway.amplitudeMm * swayLeft } };
}

/**
 * The player's hand for the next dart of `match`, thrown at their one of `boards` with the crowd
 * meter at `crowd`.
 */
function handOf(
  config: PlayConfig,
  match: MatchState,
  effects: EffectStates,
  inForce: EffectStates,
  boards: readonly SeatBoard[],
  crowd: number,
): ThrowParams {
  const pipeline = pipelineOf(config);
  const dart = ownDartInfo(match, config);
  const canWin = (): boolean =>
    dart !== null &&
    findCheckout(
      dart.remaining,
      1,
      boardFor(boards, dart.player).geometry,
      pipeline.scorer(effects, dart),
    ) !== null;
  return pipeline.throwParams(config.throw, effects, dart, canWin, crowd, inForce);
}

/** The run's player's next dart, or null when the visit in play isn't theirs. */
function ownDartInfo(match: MatchState, config: PlayConfig): DartInfo | null {
  const player = currentPlayer(match);
  if (player === null || player !== ownerOf(config)) return null;
  return dartInfoOf(match, config, player);
}

/** The player whose run the effects belong to: the first human seat, or null. */
function ownerOf(config: Pick<PlayConfig, "seats">): number | null {
  const index = config.seats.findIndex((s) => s.kind === "human");
  return index < 0 ? null : index;
}

/** The next dart of the visit in play, which `player` throws. */
function dartInfo(state: PlayState, config: PlayConfig, player: number): DartInfo {
  return dartInfoOf(state.match, config, player);
}

function dartInfoOf(match: MatchState, config: PlayConfig, player: number): DartInfo {
  const leg = currentLeg(match);
  const visit = leg.current;
  const remaining = leg.scores[player];
  if (visit === null || visit.player !== player || remaining === undefined) {
    throw new Error(`player ${player} has no visit in play`);
  }
  return {
    player,
    own: player === ownerOf(config),
    leg: leg.index,
    index: visit.darts.length,
    dartsAllowed: visit.dartsAllowed,
    remaining,
  };
}

/**
 * Whether the dart `info` may leave its player 1: whether they could finish from 1 on the board they
 * throw at, scored as it would be with 1 left.
 */
function mayLeaveOne(
  config: PlayConfig,
  effects: EffectStates,
  geometry: BoardGeometry,
  info: DartInfo,
): boolean {
  return finishesFromOne(geometry, pipelineOf(config).scorer(effects, { ...info, remaining: 1 }));
}

/**
 * Whether the player's own legs end by the plain rules now: on a double or the bull and nothing else, so
 * that 1 can't be left either. Some twists and upgrades bend that.
 */
export function endsOnDoubles(state: PlayState, config: PlayConfig): boolean {
  const player = ownerOf(config);
  if (player === null) return true;
  // The first dart of a visit and the last, which some upgrades let finish on more.
  const scorers = [0, 2].map((index) =>
    pipelineOf(config).scorer(state.effects, {
      player,
      own: true,
      leg: currentLeg(state.match).index,
      index,
      dartsAllowed: 3,
      remaining: 2,
    }),
  );
  const beds: readonly Hit[] = [
    { ring: "single", segment: 1, score: 1 },
    { ring: "treble", segment: 1, score: 3 },
    { ring: "outer-bull", segment: null, score: 25 },
  ];
  return beds.every((hit) => scorers.every((score) => !score(hit).canFinish));
}

/** Whether a dart may score otherwise than the one before it, by what that hit or by its own place in the visit. */
function plansAhead({ effects }: EffectPipeline): boolean {
  return effects.some((e) => e.stateAfter !== undefined || e.scoresByDart === true);
}

/** What the small beds cost the checkout hint on top for dart `index` of a visit (`Effect.dearSetups`). */
function dearBedsIn({ effects }: EffectPipeline, index: number): DearBeds {
  const ring = Math.max(0, ...effects.map((e) => e.dearSetups ?? 0));
  const opens = index === 0 && effects.some((e) => e.opensOnBull === true);
  return { ring, bull: opens ? 0 : ring };
}

/** The darts that the next dart adds to its visit whatever it hits, scored by `scorer`: a miss adds them too. */
const dartsOwed = (scorer: HitScorer): number => scorer(MISS).extraDarts;

/** What `findCheckoutAcross` needs beyond how the dart in hand scores. */
export type RoutePlan = Omit<ScoringPlan, "scorer">;

/**
 * How the darts of a route score that starts with the dart `info`, with the effects in `states`: an effect
 * may score by what is left (`Effect.scoreSteps`), by the dart's place in the visit
 * (`Effect.scoresByDart`), and by what each dart before it hits (`Effect.stateAfter`), whose states advance
 * dart by dart along the route. A dart that the first one brings whatever it hits is in the visit from then on.
 */
export function routePlan(
  pipeline: EffectPipeline,
  states: EffectStates,
  info: DartInfo,
): ScoringPlan {
  const planned = pipeline.effects.filter((e) => e.stateAfter !== undefined);
  // The same object for the same states, so that scorings that don't differ are one (`EffectPipeline.scorer`).
  const counting = new Map<string, EffectStates>();
  /** `now` with the states that count for nothing with `left` or less as they were at the start. */
  const countingAt = (now: EffectStates, left: number): EffectStates => {
    const idle = planned.filter((e) => left <= (e.stateCountsAbove ?? 0));
    if (idle.length === 0) return now;
    const before = Object.fromEntries(idle.map((e) => [e.id, states[e.id] ?? null]));
    const made: EffectStates = Object.freeze({ ...now, ...before });
    const key = JSON.stringify(planned.map((e) => made[e.id]));
    const known = counting.get(key) ?? made;
    counting.set(key, known);
    return known;
  };
  const scoredWith = (now: EffectStates, dart: DartInfo) => ({
    scorer: rememberedScorer(pipeline.scorer(countingAt(now, info.remaining), dart)),
    steps: pipeline.scoreSteps
      .filter((upTo) => upTo < info.remaining)
      .map((upTo) => ({
        upTo,
        scorer: rememberedScorer(
          pipeline.scorer(countingAt(now, upTo), { ...dart, remaining: upTo }),
        ),
      })),
  });
  const more = dartsOwed(pipeline.scorer(states, info));
  const allowed = info.dartsAllowed + more;
  // The first dart goes ahead of what it brings, but leaves room for it.
  const lastOfRoute = Math.min(allowed, info.index + MAX_CHECKOUT_DARTS);
  const room = Math.max(info.dartsAllowed, lastOfRoute);
  // Many beds leave the same states, and darts that do share their plan.
  const plans = new Map<string, ScoringPlan>();
  const planFor = (now: EffectStates, index: number): ScoringPlan => {
    const key = `${index}|${JSON.stringify(planned.map((e) => now[e.id]))}`;
    const known = plans.get(key);
    if (known !== undefined) return known;
    const first = index === info.index;
    const dart = { ...info, index, dartsAllowed: first ? info.dartsAllowed : allowed };
    const ahead = { ...dart, dartsAllowed: room };
    const plan: ScoringPlan = {
      ...scoredWith(now, dart),
      at: (left) =>
        rememberedScorer(pipeline.scorer(countingAt(now, left), { ...dart, remaining: left })),
      dear: dearBedsIn(pipeline, index),
      ...(first && more > 0 && { more }),
      ...(plansAhead(pipeline) && {
        after: (hit: Hit) => planFor(pipeline.statesAfter(now, hit, ahead), index + 1),
      }),
    };
    plans.set(key, plan);
    return plan;
  };
  const atBest = plansAhead(pipeline) ? pipeline.statesAtBest(states) : null;
  const plan = planFor(states, info.index);
  if (atBest === null) return plan;
  // At its best by its place in the visit too, where that counts.
  const byDart = pipeline.effects.some((e) => e.scoresByDart === true);
  const places = byDart ? Math.max(1, room - info.index) : 1;
  const at = (left: number): HitScorer =>
    bestScorer(
      Array.from({ length: places }, (_, n) => {
        const place = {
          index: info.index + n,
          dartsAllowed: n === 0 ? info.dartsAllowed : allowed,
        };
        const dart = { ...info, ...place, remaining: left };
        return rememberedScorer(pipeline.scorer(countingAt(atBest, left), dart));
      }),
    );
  const steps = plan.steps.map(({ upTo }) => ({ upTo, scorer: at(upTo) }));
  return { ...plan, most: { scorer: at(info.remaining), steps, at } };
}

/** The scorers that remember what they made of a bed, by the scorer that works it out. */
const remembered = new WeakMap<HitScorer, HitScorer>();

/**
 * `scorer` with each bed scored once: a route's last dart is looked up for one score after another, with the
 * same few beds. The same one again for the same scorer.
 */
function rememberedScorer(scorer: HitScorer): HitScorer {
  let found = remembered.get(scorer);
  if (found === undefined) {
    const beds = new WeakMap<Hit, ScoredHit>();
    found = (hit) => {
      const scored = beds.get(hit) ?? scorer(hit);
      beds.set(hit, scored);
      return scored;
    };
    remembered.set(scorer, found);
  }
  return found;
}

/** Scores a bed the most that any of `scorers` does, and lets it finish if any of them does. */
function bestScorer(scorers: readonly HitScorer[]): HitScorer {
  const [only, ...others] = scorers;
  if (only !== undefined && others.length === 0) return only;
  return (hit) => {
    const all = scorers.map((score) => score(hit));
    const [best] = [...all].sort((a, b) => b.hit.score - a.hit.score);
    if (best === undefined) throw new Error("no scorer to be the best");
    return { ...best, canFinish: all.some((s) => s.canFinish) };
  };
}

/**
 * The last answer of `checkoutRoute` for each dart in hand, by its scorer: play asks every frame,
 * and a route across a change of scoring is worked out only once per dart.
 */
const routes = new WeakMap<
  HitScorer,
  { readonly geometry: BoardGeometry; readonly route: CheckoutRoute | null }
>();

/**
 * The preferred route for `player` to finish `remaining` with `left` darts, or null, with every
 * dart of it scored as it will be when it is thrown (`routePlan`).
 */
function checkoutRoute(
  state: PlayState,
  config: PlayConfig,
  player: number,
  remaining: number,
  left: number,
): CheckoutRoute | null {
  const { geometry } = state;
  const scorer = scorerFor(state, config, player);
  const pipeline = pipelineOf(config);
  const bends = plansAhead(pipeline) || pipeline.scoreSteps.some((s) => s < remaining);
  if (!bends) {
    const { index } = dartInfo(state, config, player);
    const darts = left + dartsOwed(scorer);
    return findCheckout(remaining, darts, geometry, scorer, dearBedsIn(pipeline, index));
  }
  const known = routes.get(scorer);
  if (known?.geometry === geometry) return known.route;
  const plan = routePlan(pipeline, state.effects, dartInfo(state, config, player));
  const route = findCheckoutAcross(remaining, left, geometry, plan);
  routes.set(scorer, { geometry, route });
  return route;
}

/** How `player`'s next dart will be scored, for the checkout hint and the AI. */
function scorerFor(state: PlayState, config: PlayConfig, player: number): HitScorer {
  return pipelineOf(config).scorer(state.effects, dartInfo(state, config, player));
}

function seatOf(config: PlayConfig, player: number): Seat {
  const seat = config.seats[player];
  if (seat === undefined) throw new RangeError(`no seat for player ${player}`);
  return seat;
}

/**
 * Pulls the darts out and starts the visit in play in `match`. The effects' states take hold now,
 * with the boards they make, and the board on show is the next thrower's.
 */
function nextVisit(state: PlayState, match: MatchState, config: PlayConfig, rng: Rng): PlayState {
  const boards = nextBoards(state, config);
  const turn = currentPlayer(match) ?? state.turn;
  const { effects, economy } = state;
  return {
    ...state,
    ...boardFor(boards, turn),
    boards,
    inForce: effects,
    match,
    thrower: startThrower(handOf(config, match, effects, effects, boards, economy.crowd), rng),
    darts: [],
    turn,
    phase: "aiming",
    phaseMs: 0,
    visitClockMs: 0,
  };
}

/**
 * A dart leaves the hand, aimed through `reticle` and headed for `sent`. The water it goes into and the
 * landing effects decide where it lands.
 */
function release(
  state: PlayState,
  config: PlayConfig,
  conditions: OcheConditions,
  player: number,
  reticle: Vec2,
  sent: Vec2,
  rng: Rng,
): PlayStep {
  const info = dartInfo(state, config, player);
  const pose = poseIn(state, conditions, config.flightMs);
  const landsMs = state.timeMs + config.flightMs;
  const towards = dragged(sent, conditions.tide, landsMs);
  // The landing effects work on the board where it hangs, so a swinging one takes them along.
  const { x, y } = pose.shift;
  const from = pose.shift === NO_SHIFT ? towards : { x: towards.x - x, y: towards.y - y };
  const lands = pipelineOf(config).landing(from, state.effects, info, rng, state.geometry);
  // A dart nothing moved stays where it was headed, bit for bit.
  const landing =
    lands === from ? towards : pose.shift === NO_SHIFT ? lands : { x: lands.x + x, y: lands.y + y };
  const dart: ThrownDart = {
    reticle,
    landing,
    ...stuckIn(pose),
    hit: hitAt(landing, pose, state.geometry, conditions, landsMs),
    points: null,
    stuck: false,
    outcome: null,
    timedOut: false,
  };
  return {
    state: { ...state, darts: [...state.darts, dart], phase: "flight", phaseMs: 0 },
    events: [{ type: "released", player, dart }],
  };
}

/** What a dart that arrives at `landing` at `timeMs` of the leg hits: nothing when something is in the way. */
function hitAt(
  landing: Vec2,
  pose: BoardPose,
  geometry: BoardGeometry,
  conditions: OcheConditions,
  timeMs: number,
): Hit {
  if (blockerAt(landing, conditions, timeMs) !== null) return MISS;
  return hitTest(onBoard(landing, pose), geometry);
}

/**
 * Whether a dart of the visit met something on its way to the board and dropped to the floor
 * (`obstacles.ts`), or will if it is still in the air: it is over a bed and the board still scores it as
 * a miss.
 */
export function dropped(
  dart: Pick<ThrownDart, "landing" | "turnDeg" | "shift" | "hit" | "timedOut">,
  geometry: BoardGeometry,
): boolean {
  if (dart.timedOut || dart.hit.ring !== "miss") return false;
  return hitTest(onBoard(dart.landing, poseOf(dart)), geometry).ring !== "miss";
}

/**
 * How the next dart of the visit in play counts if it hits `hit`: the scoring effects score it and the
 * match counts it. It changes nothing: `countDart` plays the dart with it, and `aimedPoints` asks it
 * about a dart that hasn't been thrown. `points` is as in `ThrownDart`.
 */
export function countHit(state: PlayState, config: PlayConfig, hit: Hit, noExtraDarts = false) {
  const player = currentPlayer(state.match);
  if (player === null) throw new Error("no visit is in play");
  const next = dartInfo(state, config, player);
  const canLeaveOne = mayLeaveOne(config, state.effects, state.geometry, next);
  const info: DartInfo = { ...next, canLeaveOne };
  const scored = pipelineOf(config).score(hit, state.effects, info);
  const step = reduce(state.match, {
    type: "throw",
    hit: scored.hit,
    rules: {
      canFinish: scored.canFinish,
      canLeaveOne: scored.canLeaveOne,
      forgiveBust: scored.forgiveBust,
      extraDarts: noExtraDarts ? 0 : scored.extraDarts,
      ...(scored.outright ? { outright: true } : {}),
    },
  });
  const thrown = step.events.find((e) => e.type === "dartThrown");
  if (thrown?.type !== "dartThrown") throw new Error("the match counted no dart");
  const { outcome, hit: counted, scoreBefore, scoreAfter } = thrown.dart;
  const points = outcome === "bust" ? counted.score : scoreBefore - scoreAfter;
  return { info, sources: scored.sources, step, points, outcome };
}

/**
 * Counts one dart of the player in turn: the match counts it as `countHit` says, the economy pays for
 * it, and the effects see what happened. With `noExtraDarts`, the dart adds no darts to the visit.
 */
function countDart(
  state: PlayState,
  config: PlayConfig,
  hit: Hit,
  rng: Rng,
  noExtraDarts = false,
): {
  state: PlayState;
  events: readonly MatchEvent[];
  rewards: readonly Reward[];
  points: number;
  outcome: Dart["outcome"];
} {
  const pipeline = pipelineOf(config);
  const { info, sources, step, points, outcome } = countHit(state, config, hit, noExtraDarts);
  // The rewards see the effects' states as the dart's scoring did, before its events.
  const earned = earn(state.economy, economyOf(config), step.events, {
    owner: ownerOf(config),
    pipeline,
    states: state.effects,
  });
  const basePay = earnBase(state.basePay, economyOf(config), step.events, {
    owner: ownerOf(config),
    pipeline,
    states: state.effects,
    dartsPerVisit: visitDartsOf(state.match.config, info.player),
  });
  const ended = step.events.find((e) => e.type === "visitEnded");
  const stuck = [...state.darts.filter((d) => d.stuck).map((d) => d.hit), hit];
  const effects = pipeline.afterDart(
    step.events,
    state.effects,
    info,
    {
      rng,
      owner: ownerOf(config),
      followedAim: () => ended !== undefined && followedAim(state, config, ended.visit),
      stuck,
    },
    sources,
  );
  return {
    state: {
      ...state,
      match: step.state,
      effects,
      economy: earned.economy,
      basePay,
      record: countLegs(state.record, step.events),
    },
    events: step.events,
    rewards: earned.rewards,
    points,
    outcome,
  };
}

/**
 * The players' boards once `state.effects` are in force: the same objects as before unless the
 * board effects make different boards of them.
 */
function nextBoards(state: PlayState, config: PlayConfig): readonly SeatBoard[] {
  const changes = pipelineOf(config).effects.some((e) => e.modifyBoard !== undefined);
  if (state.effects === state.inForce || !changes) return state.boards;
  return resolveBoards(config, state.effects, state.boards);
}

/** The dart in the air sticks, and the match counts it. */
function land(state: PlayState, config: PlayConfig, rng: Rng): PlayStep {
  const flying = state.darts[state.darts.length - 1];
  if (flying === undefined || flying.stuck) throw new Error("no dart is in the air");
  // It stuck when its flight was over, which is mostly within this step: the board has moved on since, and
  // the dart with it. So it scores what `release` saw it flying to, whatever the length of a step.
  const landedMs = state.timeMs - state.phaseMs + config.flightMs;
  const conditions = conditionsOf(state, config);
  const hit = hitAt(flying.landing, poseOf(flying), state.geometry, conditions, landedMs);
  const counted = countDart(state, config, hit, rng);
  const dart: ThrownDart = {
    ...flying,
    hit,
    points: counted.points,
    stuck: true,
    outcome: counted.outcome,
  };
  const visitOver = counted.events.some((e) => e.type === "visitEnded");
  return {
    state: {
      ...counted.state,
      darts: [...state.darts.slice(0, -1), dart],
      phase: visitOver ? "visit-over" : "aiming",
      phaseMs: 0,
    },
    events: [{ type: "landed", dart, match: counted.events, rewards: counted.rewards }],
  };
}

/**
 * The visit timer ran out: every dart left in the visit counts as a miss, through the scoring
 * effects like any dart. The time is up, so these darts add no darts to the visit.
 */
function timeOut(state: PlayState, config: PlayConfig, player: number, rng: Rng): PlayStep {
  let next = state;
  const darts = [...state.darts];
  const events: MatchEvent[] = [];
  const rewards: Reward[] = [];
  let misses = 0;
  const pose = stuckIn(boardPose(state, config));
  while (dartsLeft(next.match) > 0 && !events.some((e) => e.type === "visitEnded")) {
    const counted = countDart(next, config, MISS, rng, true);
    next = counted.state;
    events.push(...counted.events);
    rewards.push(...counted.rewards);
    misses++;
    darts.push({
      reticle: state.aim,
      landing: state.aim,
      ...pose,
      hit: MISS,
      points: counted.points,
      stuck: true,
      outcome: counted.outcome,
      timedOut: true,
    });
  }
  return {
    state: { ...next, darts, phase: "visit-over", phaseMs: 0 },
    events: [{ type: "timedOut", player, misses, match: events, rewards }],
  };
}

function countLegs(record: readonly number[], events: readonly MatchEvent[]): readonly number[] {
  let next = record;
  for (const e of events) {
    if (e.type === "legWon") next = next.map((n, i) => (i === e.result.winner ? n + 1 : n));
  }
  return next;
}

/** The furthest a push sends a dart off the reticle, in millimetres. */
export const PUSH_LIMIT_MM = 150;

function clampPush(push: Vec2 | undefined): Vec2 {
  return push === undefined ? { x: 0, y: 0 } : clampAim(push, PUSH_LIMIT_MM);
}

function clampAim(aim: Vec2, limit: number): Vec2 {
  const r = Math.hypot(aim.x, aim.y);
  if (!Number.isFinite(r)) throw new RangeError(`aim must be finite: (${aim.x}, ${aim.y})`);
  return r <= limit ? { x: aim.x, y: aim.y } : { x: (aim.x * limit) / r, y: (aim.y * limit) / r };
}

function assertPlayConfig(config: PlayConfig): void {
  assertThrowParams(config.throw);
  assertEconomyTable(economyOf(config));
  for (const [value, what] of [
    [config.flightMs, "flight time"],
    [config.visitPauseMs, "visit pause"],
    [config.aimLimitMm, "aim limit"],
    [config.opponentBeatMs, "opponent beat"],
    [config.rematchGuardMs, "rematch guard"],
  ] as const) {
    if (!Number.isFinite(value) || value < 0) {
      throw new RangeError(`${what} must be finite and at least 0: ${value}`);
    }
  }
  if (config.seats.length === 0) throw new RangeError("a leg needs at least one seat");
  const ids = new Set<string>();
  for (const hazard of config.hazards ?? []) {
    if (ids.has(hazard.id)) throw new RangeError(`the hazard ${hazard.id} is listed twice`);
    ids.add(hazard.id);
    if (!Number.isInteger(hazard.cap) || hazard.cap < 0) {
      throw new RangeError(`the hazard ${hazard.id} needs a whole cap from 0: ${hazard.cap}`);
    }
  }
  assertConditions(baseConditions(config));
}

/**
 * Play as plain data, to save it and pick it up again later (`restorePlay`), at any step.
 *
 * The match is kept as the actions that replay it rather than as its state, so a save can't hold a
 * match the rules wouldn't reach: replaying the actions checks every dart again. Everything else is
 * the state as it is. The boards are rebuilt from the config and the states in force. The `Rng` isn't part of play: the caller saves its position next to the snapshot.
 * `readPlaySnapshot` (`snapshot.ts`) reads one back from data of unknown shape.
 */
export interface PlaySnapshot {
  /** Who started the match's first leg: the config's starter, or another after a rematch. */
  readonly firstStarter: number;
  /** The actions that replay every dart of the match (`matchActions`). */
  readonly actions: readonly MatchAction[];
  readonly effects: EffectStates;
  readonly economy: EconomyState;
  readonly basePay: BasePay;
  readonly inForce: EffectStates;
  readonly thrower: ThrowerState;
  readonly aim: Vec2;
  readonly spinDeg: number;
  readonly darts: readonly ThrownDart[];
  readonly turn: number;
  readonly phase: PlayPhase;
  readonly phaseMs: number;
  readonly visitClockMs: number;
  readonly guardMs: number;
  readonly record: readonly number[];
  readonly timeMs: number;
}

/** Play as plain data that survives `JSON.stringify`. */
export function snapshotPlay(state: PlayState): PlaySnapshot {
  // A JSON round trip copies it, and drops nothing: the state is plain data.
  return JSON.parse(
    JSON.stringify({
      firstStarter: state.match.config.firstStarter,
      actions: matchActions(state.match),
      effects: state.effects,
      economy: state.economy,
      basePay: state.basePay,
      inForce: state.inForce,
      thrower: state.thrower,
      aim: state.aim,
      spinDeg: state.spinDeg,
      darts: state.darts,
      turn: state.turn,
      phase: state.phase,
      phaseMs: state.phaseMs,
      visitClockMs: state.visitClockMs,
      guardMs: state.guardMs,
      record: state.record,
      timeMs: state.timeMs,
    } satisfies PlaySnapshot),
  ) as PlaySnapshot;
}

/**
 * Picks play up from a snapshot, as it was when `snapshotPlay` took it: with the same config and
 * the `Rng` at the same position, the next steps are the ones play would have taken.
 *
 * It replays the match from the snapshot's actions, rebuilds the boards from the config and the
 * states in force, and fits the AI as `startPlay` does. Throws if the snapshot doesn't fit the
 * config: an action the rules reject, a player who doesn't exist, a phase that doesn't match
 * the match (a dart in the air with none thrown, a finished leg still being aimed at), a player on 1
 * in a leg where 1 can never be finished, or a meter past the economy table's top.
 */
export function restorePlay(config: PlayConfig, snapshot: PlaySnapshot): PlayState {
  assertPlayConfig(config);
  const players = config.seats.length;
  const pipeline = pipelineOf(config);
  const { state: match } = replay(
    { ...matchOptions(config), firstStarter: snapshot.firstStarter },
    snapshot.actions,
  );
  const effects = pipeline.initialStates(snapshot.effects, legSoFar(match, config));
  const inForce = pipeline.initialStates(
    snapshot.inForce,
    legBeforeShown(match, config, snapshot.phase),
  );
  const boards = resolveBoards(config, inForce);
  const leg = currentLeg(match);
  leg.scores.forEach((remaining, player) => {
    if (remaining !== 1) return;
    const own = player === ownerOf(config);
    const dartsAllowed = visitDartsOf(match.config, player);
    const info = { player, own, leg: leg.index, index: 0, dartsAllowed, remaining };
    // They may have left it before a state shut their way out for a while (a quirk's does), so a way
    // out with every state as at the start of a leg is enough.
    const { geometry } = boardFor(boards, player);
    const ways = [effects, pipeline.initialStates()];
    if (!ways.some((states) => mayLeaveOne(config, states, geometry, info))) {
      throw new RangeError(`player ${player} has 1 left, which no bed of theirs finishes`);
    }
  });
  assertThrowParams(handOf(config, match, effects, inForce, boards, snapshot.economy.crowd));

  if (snapshot.turn >= players) throw new RangeError(`no player ${snapshot.turn} in this leg`);
  const table = economyOf(config);
  for (const { crowd, streak } of [snapshot.economy, snapshot.basePay]) {
    if (crowd > table.crowd.max) {
      throw new RangeError(`the crowd is past its top of ${table.crowd.max}`);
    }
    if (streak > table.streak.cap) {
      throw new RangeError(`the hot streak is past its cap of ${table.streak.cap}`);
    }
  }
  if (snapshot.record.length !== players) {
    throw new RangeError(`the record must have a count for each of the ${players} players`);
  }
  const { phase, darts } = snapshot;
  const visit = currentLeg(match).current;
  const thrown = darts.filter((d) => d.stuck).length;
  const flying = darts.length - thrown;
  const inVisit = (phase === "aiming" || phase === "flight") && visit !== null;
  if (phase === "aiming" || phase === "flight") {
    if (visit === null || visit.player !== snapshot.turn) {
      throw new RangeError(`play is ${phase} but it isn't player ${snapshot.turn}'s visit`);
    }
  }
  if (phase === "leg-over" && match.winner === null) {
    throw new RangeError("play is over but the match has no winner");
  }
  if (flying !== (phase === "flight" ? 1 : 0) || (flying === 1 && darts.at(-1)?.stuck !== false)) {
    throw new RangeError(`play is ${phase} with ${flying} darts in the air`);
  }
  if (inVisit && thrown !== visit.darts.length) {
    throw new RangeError(
      `the visit has ${visit.darts.length} darts counted but ${thrown} in the board`,
    );
  }
  if (!(snapshot.spinDeg >= 0 && snapshot.spinDeg < 360)) {
    throw new RangeError(`the board's turn must be from 0 up to 360: ${snapshot.spinDeg}`);
  }
  for (const { id } of config.hazards ?? []) {
    // Every hazard of the leg has its slots: they are made when play starts and never dropped.
    if (!Object.hasOwn(snapshot.effects, id) || !Object.hasOwn(snapshot.inForce, id)) {
      throw new RangeError(`the hazard ${id} has no state in the leg`);
    }
    // A hazard's state only changes when a visit or the leg ends, and takes hold when the darts
    // are pulled out, so while a visit is thrown the states in force are the states.
    const same = JSON.stringify(effects[id]) === JSON.stringify(inForce[id]);
    if ((phase === "aiming" || phase === "flight") && !same) {
      throw new RangeError(`the hazard ${id} has changed mid-visit, but its change isn't in force`);
    }
  }
  return {
    ...boardFor(boards, snapshot.turn),
    boards,
    spinDeg: snapshot.spinDeg,
    effects,
    economy: { ...snapshot.economy },
    basePay: { ...snapshot.basePay },
    inForce,
    match,
    thrower: snapshot.thrower,
    aim: { ...snapshot.aim },
    darts: snapshot.darts,
    turn: snapshot.turn,
    phase,
    phaseMs: snapshot.phaseMs,
    visitClockMs: snapshot.visitClockMs,
    guardMs: snapshot.guardMs,
    record: snapshot.record,
    timeMs: snapshot.timeMs,
  };
}

/** What the run's player has thrown in the leg in play. A finished leg leaves the states as at the start. */
function legSoFar(match: MatchState, config: PlayConfig): LegSoFar {
  const { visits, current, winner } = currentLeg(match);
  if (winner !== null) return LEG_START;
  return thrownBy(ownerOf(config), visits, current);
}

/** The same as it was when the visit on show started, which is when the states in force took hold. */
function legBeforeShown(match: MatchState, config: PlayConfig, phase: PlayPhase): LegSoFar {
  const over = phase === "visit-over" || phase === "leg-over";
  // The visit on show has ended, and may have won its leg: the match is on the next one then.
  const leg = over ? match.legs.filter((l) => l.visits.length > 0).at(-1) : currentLeg(match);
  const before = over ? leg?.visits.slice(0, -1) : leg?.visits;
  return thrownBy(ownerOf(config), before ?? [], null);
}

/** The visits of `owner` among `visits`, by how many of anyone else's were over (`LegSoFar.rounds`). */
export function roundsOf(visits: readonly Visit[], owner: number | null): Visit[][] {
  const rounds: Visit[][] = [[]];
  for (const visit of visits) {
    if (visit.player === owner) rounds.at(-1)?.push(visit);
    else rounds.push([]);
  }
  return rounds;
}

function thrownBy(
  owner: number | null,
  visits: readonly Visit[],
  current: OpenVisit | null,
): LegSoFar {
  const by = (own: boolean) => ({
    visits: visits.filter((v) => (v.player === owner) === own),
    darts: current !== null && (current.player === owner) === own ? current.darts : [],
  });
  return { ...by(true), rounds: roundsOf(visits, owner), rival: by(false) };
}

/** A JSON-safe summary of play, for the HUD and the test hook. */
export interface PlaySummary {
  readonly phase: PlayPhase;
  /** Who throws for each player. */
  readonly seats: readonly {
    readonly kind: Seat["kind"];
    /** The character in the cast, for a seat that has one. */
    readonly id?: string;
    readonly name: string;
  }[];
  /** Each player's remaining score in the leg in play. */
  readonly scores: readonly number[];
  /** The player to throw next, or null when the match is over. */
  readonly player: number | null;
  /** The player whose visit is on show: the one throwing, or whose darts are still in. */
  readonly turn: number;
  /**
   * Whose board is on show: `own` is the player's, widened by their upgrades, and `house` the one
   * the opponent throws at. Null while both are the same board.
   */
  readonly board: "own" | "house" | null;
  /** Darts left in the match's visit in play. A dart in the air still counts as left. */
  readonly dartsLeft: number;
  /** Points scored so far in the match's visit in play. */
  readonly visitTotal: number;
  /** Legs each player has won since play started, across rematches. */
  readonly legsWon: readonly number[];
  /**
   * The preferred route to finish for the player throwing, with the darts they have left, or null
   * when there is none or no visit is being thrown. Each aim point is where to aim now to hit the
   * bed, ahead of a turning board (`leadAim`).
   */
  readonly checkout: readonly { readonly label: string; readonly aim: Vec2 }[] | null;
  /** The conditions at the oche now. */
  readonly conditions: OcheConditions;
  /** How far the board has turned, clockwise, in degrees from 0 up to 360. */
  readonly spinDeg: number;
  /** How far the board has swung from where it hangs, in millimetres. */
  readonly boardShift: Vec2;
  /**
   * The leg's hazards, in the config's order, with the level each has built up to, as in force:
   * a level gained at the end of a visit shows once the darts are pulled out, and a finished leg
   * keeps its levels.
   */
  readonly hazards: readonly {
    readonly id: string;
    readonly name: string;
    readonly level: number;
    readonly cap: number;
  }[];
  /** The human's visit timer, while one of their visits is on show. Null on the AI's turn. */
  readonly timer: { readonly leftMs: number; readonly totalMs: number } | null;
  /** The player's gold, run score, crowd and hot streak, or null when no seat is human. */
  readonly economy: EconomySummary | null;
  /** How the leg went, once it is over. */
  readonly result: {
    readonly winner: number;
    readonly stats: readonly LegStats[];
  } | null;
  readonly aim: Vec2;
  readonly reticle: Vec2;
  readonly breath: { readonly steadiness: number; readonly leftMs: number };
  readonly darts: readonly {
    /** Where the dart landed, in front of the board (`ThrownDart.landing`). */
    readonly x: number;
    readonly y: number;
    /** How far the board had turned when it stuck (`ThrownDart.turnDeg`). */
    readonly turnDeg: number;
    /** How far the board had swung when it stuck (`ThrownDart.shift`), if it did. */
    readonly shift?: Vec2;
    readonly ring: Hit["ring"];
    readonly segment: number | null;
    /** What the match counted for the dart (`ThrownDart.points`), or the board's score in flight. */
    readonly score: number;
    readonly stuck: boolean;
    readonly outcome: ThrownDart["outcome"];
    readonly timedOut: boolean;
  }[];
}

/** `swayLeft` is the player's sway assist, the same as goes into `stepPlay` (`PlayInput.swayLeft`). */
export function summarizePlay(
  state: PlayState,
  config: PlayConfig,
  swayLeft?: number,
): PlaySummary {
  const { match, thrower } = state;
  const conditions = conditionsOf(state, config);
  const player = currentPlayer(match);
  const left = dartsLeft(match);
  const remaining = player === null ? undefined : currentLeg(match).scores[player];
  // Only while a visit is being thrown: during the pause after one, the match already shows the
  // next player's visit.
  const throwing = state.phase === "aiming" || state.phase === "flight";
  const route =
    player === null || remaining === undefined || left === 0 || !throwing
      ? null
      : checkoutRoute(state, config, player, remaining, left);
  const winner = match.winner;
  return {
    phase: state.phase,
    seats: config.seats.map((s) => ({
      kind: s.kind,
      ...(s.kind === "ai" && s.id !== undefined ? { id: s.id } : {}),
      name: s.name,
    })),
    scores: [...currentLeg(match).scores],
    player,
    turn: state.turn,
    board: state.boards.every((b) => b === state.boards[0])
      ? null
      : state.turn === ownerOf(config)
        ? "own"
        : "house",
    dartsLeft: left,
    visitTotal: visitTotal(match),
    legsWon: [...state.record],
    checkout:
      route === null
        ? null
        : route.darts.map((t) => ({ label: t.label, aim: { ...leadAim(state, config, t.aim) } })),
    conditions: { ...conditions },
    spinDeg: state.spinDeg,
    boardShift: { ...swellShift(conditions.swellMm, state.timeMs) },
    hazards: (config.hazards ?? []).map((h) => ({
      id: h.id,
      name: h.name,
      level: hazardLevel(state.inForce[h.id]),
      cap: h.cap,
    })),
    timer:
      seatOf(config, state.turn).kind === "human" && state.phase !== "leg-over"
        ? {
            leftMs: Math.max(0, conditions.visitTimeMs - state.visitClockMs),
            totalMs: conditions.visitTimeMs,
          }
        : null,
    economy: ownerOf(config) === null ? null : summarizeEconomy(economyOf(config), state.economy),
    result:
      state.phase === "leg-over" && winner !== null
        ? { winner, stats: legStats(match).map((s) => ({ ...s })) }
        : null,
    aim: { ...state.aim },
    reticle: reticleAt(thrower, steadied(throwParamsOf(state, config), swayLeft), state.aim),
    breath: { ...thrower.breath },
    darts: state.darts.map((d) => ({
      x: d.landing.x,
      y: d.landing.y,
      turnDeg: d.turnDeg,
      ...(d.shift === undefined ? {} : { shift: { ...d.shift } }),
      ring: d.hit.ring,
      segment: d.hit.segment,
      score: d.points ?? d.hit.score,
      stuck: d.stuck,
      outcome: d.outcome,
      timedOut: d.timedOut,
    })),
  };
}
