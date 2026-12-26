import { findCheckout } from "../../ai/checkout";
import type { OpponentProfile } from "../../ai/opponent";
import { type BoardModifiers, NO_MODIFIERS } from "../../board/geometry";
import type { Effect } from "../../effects/effect";
import { createPipeline, type EffectPipeline } from "../../effects/pipeline";
import { currentLeg, currentPlayer } from "../../match/match";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayEvent,
  type PlayInput,
  type PlayState,
  startPlay,
  stepPlay,
} from "../../play/play";
import type { Rng } from "../../rng";
import type { PlayedLeg } from "../player/form";
import { DIFFICULTY_TABLE, type Hand, handOf } from "../player/hand";
import type { MatchResult } from "../tour/types";
import { doubleInEffect, needsDouble } from "./double-in";
import { gatherEffect } from "./gather";
import {
  CALM_HEART,
  type Heart,
  heartBeat,
  heartRate,
  heartSway,
  type Moment,
  pressureOf,
  stepHeart,
} from "./pressure";
import {
  allLegsWon,
  isDecidingLeg,
  isDecidingSet,
  legStarter,
  legsWon,
  type MatchScore,
  OPPONENT,
  other,
  type Pair,
  PLAYER,
  playsForMatch,
  playsForSet,
  type Side,
  scoreOf,
  winLeg,
} from "./score";
import {
  assertSetup,
  type CareerOpponent,
  type MatchSetup,
  MOST_AVERAGE,
  startScoreOf,
} from "./setup";
import { type LegTally, type MatchStats, statsOf, tallyOf } from "./tally";

/**
 * A career match at the oche: plain 501 over legs or sets (`score.ts`), thrown with the hand the
 * player's attributes make (`player/hand.ts`), under the pressure of the moment (`pressure.ts`).
 *
 * Each leg is a leg of play as the game has it (`core/play`): `match.play` with `playConfig(match)` is
 * all the board, the checkout helper, the opponent and the test bots need. What a career adds is
 * around it:
 * - the score in legs and sets, and who starts each leg;
 * - the heart, which is stepped with play. The hand in `playConfig` is the hand of this very moment,
 *   with the heart's beat in its sway, so ask for the config anew at every step and every frame;
 * - the opening double, where the event asks for one, as an effect of the leg.
 *
 * A finished leg stays on show until the input says `next`. The league run's own things (gold, the
 * crowd meter, upgrades, hazards) mean nothing here.
 *
 * `CareerMatch` is plain data but for the leg's board. `save.ts` writes it and reads it back at any step.
 */
/** A finished leg. */
export interface LegRecord {
  /** The set it belongs to, from 0. Always 0 in a match without sets. */
  readonly set: number;
  readonly starter: Side;
  readonly winner: Side;
  /** The player's darts, then the opponent's. */
  readonly tallies: readonly [LegTally, LegTally];
  /** Whether the player threw all their own darts, or the leg was simulated. */
  readonly played: boolean;
  /** What the player had thrown themselves in a leg they left to be simulated to its end. */
  readonly thrown?: LegTally;
}

export interface CareerMatch {
  readonly setup: MatchSetup;
  readonly score: MatchScore;
  /** Every finished leg. The one that has just been won is in here from its last dart on. */
  readonly legs: readonly LegRecord[];
  /** The leg at the oche, or the last one while it is still on show. */
  readonly play: PlayState;
  readonly heart: Heart;
}

/**
 * - `leg`: a leg is being played.
 * - `leg-over`: it is won and on show. `CareerInput.next` starts the next one.
 * - `match-over`: so is the match.
 */
export type CareerPhase = "leg" | "leg-over" | "match-over";

/** What the player does in one step. */
export interface CareerInput extends Omit<PlayInput, "rematch"> {
  /** Starts the next leg. Only counts in the phase `leg-over`. */
  readonly next?: boolean;
}

export type CareerEvent =
  | PlayEvent
  | { readonly type: "legWon"; readonly record: LegRecord; readonly score: MatchScore }
  | { readonly type: "setWon"; readonly set: number; readonly winner: Side }
  | { readonly type: "matchWon"; readonly winner: Side; readonly score: MatchScore }
  | { readonly type: "legStarted"; readonly starter: Side };

export interface CareerStep {
  readonly match: CareerMatch;
  readonly events: readonly CareerEvent[];
}

const BOARD: BoardModifiers = NO_MODIFIERS;

/**
 * Starts a match. `legs` are legs that are over already, for a player who joins a simulated match
 * (`simulate.ts`): it goes on after them. Throws if they have won it.
 */
export function startCareerMatch(
  setup: MatchSetup,
  rng: Rng,
  legs: readonly LegRecord[] = [],
): CareerMatch {
  assertSetup(setup);
  const score = scoreAfter(setup, legs);
  if (score.winner !== null) throw new RangeError("the match is over before it starts");
  return openLeg({ setup, score, legs, heart: CALM_HEART }, rng);
}

/** Moves the match on by one step of `dtMs`. */
export function stepCareerMatch(
  match: CareerMatch,
  input: CareerInput,
  dtMs: number,
  rng: Rng,
): CareerStep {
  const { next, ...hands } = input;
  if (next === true && phaseOf(match) === "leg-over") {
    const opened = openLeg(match, rng);
    return {
      match: opened,
      events: [{ type: "legStarted", starter: starterOf(match.setup, match.score) }],
    };
  }
  const step = stepPlay(match.play, playConfig(match), hands, dtMs, rng);
  const { steadiness } = step.state.thrower.breath;
  const heart = stepHeart(
    match.heart,
    pressureNow(match) * handFor(match.setup).feels,
    dartInHand(match) === PLAYER && canWinLeg(match),
    steadiness,
    dtMs,
  );
  const moved: CareerMatch = { ...match, play: step.state, heart };
  const winner = step.state.match.winner;
  if (winner === null || match.play.match.winner !== null) {
    return { match: moved, events: step.events };
  }
  return legIsWon(moved, winner as Side, step.events);
}

export function phaseOf({ play, score }: CareerMatch): CareerPhase {
  if (play.phase !== "leg-over") return "leg";
  return score.winner === null ? "leg-over" : "match-over";
}

/**
 * The config of the leg in play at this moment, for `summarizePlay`, `throwParamsOf` and everything
 * else that reads play. Its `throw` changes with every beat of the heart.
 */
export function playConfig(match: CareerMatch): PlayConfig {
  return { ...legConfig(match), throw: throwNow(match) };
}

/** Whose dart is next, or null once the leg is won. */
export function dartInHand({ play }: CareerMatch): Side | null {
  return currentPlayer(play.match) as Side | null;
}

/** Whether the player to throw still has to hit a double to get started. */
export function waitsForDouble({ setup, play }: CareerMatch): boolean {
  const player = currentPlayer(play.match);
  if (setup.length.doubleIn !== true || player === null) return false;
  return needsDouble(currentLeg(play.match).scores[player] ?? 0, startScoreOf(setup));
}

/** Whether the next dart can win the leg. */
export function canWinLeg({ play }: CareerMatch): boolean {
  const player = currentPlayer(play.match);
  if (player === null) return false;
  const remaining = currentLeg(play.match).scores[player] ?? 0;
  return findCheckout(remaining, 1, play.geometry) !== null;
}

/** The moment of the match, for whoever throws next. */
export function momentOf(match: CareerMatch): Moment {
  return momentIn(match.setup, match.score, dartInHand(match) ?? PLAYER, canWinLeg(match));
}

/** The moment for `side` at this score, with a dart in hand that can win the leg or not. */
export function momentIn(
  setup: MatchSetup,
  score: MatchScore,
  side: Side,
  legDart: boolean,
): Moment {
  // A player alone at the board plays against nobody, so no leg decides a match.
  const against = setup.opponent !== null;
  return {
    stage: setup.stage,
    decidingLeg: against && isDecidingLeg(setup.length, score),
    decidingSet: against && setup.length.sets !== undefined && isDecidingSet(setup.length, score),
    legDart,
    matchDart: against && legDart && playsForMatch(setup.length, score, side),
    mustHold: against && playsForMatch(setup.length, score, other(side)),
  };
}

/** The pressure on whoever throws next, from 0 to 1, before their nerve. */
export function pressureNow(match: CareerMatch): number {
  return match.play.match.winner === null ? pressureOf(momentOf(match)) : 0;
}

/** What the screen shows and sounds of the pressure. */
export interface PressureView {
  /** The pressure of the moment, from 0 to 1, whoever has to throw. */
  readonly pressure: number;
  /** How hard the player's heart goes, from 0 to 1, after their nerve and their breath. */
  readonly level: number;
  /** Beats a minute. */
  readonly bpm: number;
  /** Where the heart is in its beat, from 0 up to 1. A beat sounds when this starts again at 0. */
  readonly phase: number;
  /** The beat to draw, from 0 to 1. */
  readonly beat: number;
  readonly moment: Moment;
}

export function pressureView(match: CareerMatch): PressureView {
  const { heart } = match;
  return {
    pressure: pressureNow(match),
    level: heart.level,
    bpm: heartRate(heart),
    phase: heart.phase,
    beat: heartBeat(heart.phase),
    moment: momentOf(match),
  };
}

/** What the scoreboard shows of the match beyond the leg in play. */
export interface MatchView {
  readonly phase: CareerPhase;
  /** The legs won in the set in play, or in the match without sets. */
  readonly legs: Pair;
  /** The sets won, or null in a match without sets. */
  readonly sets: Pair | null;
  readonly starter: Side;
  readonly winner: Side | null;
  readonly decidingLeg: boolean;
  /** Who wins a set, or the match, by winning this leg. */
  readonly setLegFor: readonly Side[];
  readonly matchLegFor: readonly Side[];
  readonly waitsForDouble: boolean;
  /** The player's numbers over the match so far, then the opponent's. */
  readonly stats: readonly [MatchStats, MatchStats];
}

export function viewOf(match: CareerMatch): MatchView {
  const { setup, score, play } = match;
  const { length } = setup;
  const inSets = length.sets !== undefined;
  const sides = setup.opponent === null ? [PLAYER] : [PLAYER, OPPONENT];
  // A leg that has just been won stays on show with the score it was won to.
  const wonNow = play.match.winner !== null;
  const shown = wonNow && score.winner === null && inSets && legsWon(score).join() === "0,0";
  return {
    phase: phaseOf(match),
    legs: (shown ? score.sets.at(-2) : undefined) ?? legsWon(score),
    sets: inSets ? score.setsWon : null,
    starter: currentLeg(play.match).starter as Side,
    winner: score.winner,
    decidingLeg: setup.opponent !== null && isDecidingLeg(length, score),
    setLegFor: sides.filter((s) => playsForSet(length, score, s)),
    matchLegFor: sides.filter((s) => playsForMatch(length, score, s)),
    waitsForDouble: waitsForDouble(match),
    stats: matchStats(match),
  };
}

/** Both players' numbers over the match so far, the leg in play included. */
export function matchStats(match: CareerMatch): readonly [MatchStats, MatchStats] {
  const { legs, play } = match;
  const open = play.match.winner === null ? talliesOf(match) : null;
  const of = (side: Side): MatchStats =>
    statsOf([...legs.map((l) => l.tallies[side]), ...(open === null ? [] : [open[side]])]);
  return [of(PLAYER), of(OPPONENT)];
}

/** The result as the tour takes it, the player's numbers first. Throws before the match is won. */
export function resultOf({
  setup,
  legs,
  score,
}: Pick<CareerMatch, "setup" | "legs" | "score">): MatchResult {
  if (score.winner === null) throw new Error("the match isn't over");
  const all = allLegsWon(score);
  const average = (side: Side): number => statsOf(legs.map((l) => l.tallies[side])).average;
  return {
    score: setup.length.sets === undefined ? all : score.setsWon,
    legs: all,
    averages: [average(PLAYER), average(OPPONENT)],
  };
}

/**
 * The legs of a match the player threw in themselves, for `strengthOf`: the played ones, and what they
 * threw of those they left. The career adds them to its list and trims that (`trimPlayedLegs`).
 */
export function playedLegsOf({
  setup,
  legs,
}: Pick<CareerMatch, "setup" | "legs">): readonly PlayedLeg[] {
  const { attributes, shape } = setup;
  return legs.flatMap((leg, i): PlayedLeg[] => {
    const tally = leg.played ? leg.tallies[PLAYER] : leg.thrown;
    if (tally === undefined || tally.darts === 0) return [];
    const score = scoreAfter(setup, legs.slice(0, i));
    const at = (legDart: boolean) => pressureOf(momentIn(setup, score, PLAYER, legDart));
    const pressure = { scoring: at(false), finishing: at(true) };
    const leftAt = leg.played ? null : startScoreOf(setup) - tally.points;
    return [{ tally, leftAt, attributes, shape, pressure }];
  });
}

/** The score after `legs`. Throws a `RangeError` for legs that go on after the match is won. */
export function scoreAfter(
  { length, firstStarter }: Pick<MatchSetup, "length" | "firstStarter">,
  legs: readonly LegRecord[],
): MatchScore {
  return scoreOf(
    length,
    firstStarter,
    legs.map((l) => l.winner),
  );
}

/** Who starts the next leg: the two in turn, or always the player when they are alone. */
export function starterOf({ opponent }: MatchSetup, score: MatchScore): Side {
  return opponent === null ? PLAYER : legStarter(score);
}

function legIsWon(match: CareerMatch, winner: Side, before: readonly PlayEvent[]): CareerStep {
  const { setup, score } = match;
  const record: LegRecord = {
    set: score.sets.length - 1,
    starter: currentLeg(match.play.match).starter as Side,
    winner,
    tallies: talliesOf(match),
    played: true,
  };
  const next = winLeg(setup.length, score, winner);
  const events: CareerEvent[] = [...before, { type: "legWon", record, score: next }];
  if (next.setsWon[winner] > score.setsWon[winner] && setup.length.sets !== undefined) {
    events.push({ type: "setWon", set: record.set, winner });
  }
  if (next.winner !== null) events.push({ type: "matchWon", winner: next.winner, score: next });
  return { match: { ...match, score: next, legs: [...match.legs, record] }, events };
}

/** Both players' darts in the leg at the oche. */
export function talliesOf({
  setup,
  play,
}: Pick<CareerMatch, "setup" | "play">): readonly [LegTally, LegTally] {
  const rules = { startScore: startScoreOf(setup), doubleIn: setup.length.doubleIn === true };
  const leg = currentLeg(play.match);
  return [tallyOf(leg, PLAYER, rules), tallyOf(leg, OPPONENT, rules)];
}

function openLeg(match: Omit<CareerMatch, "play">, rng: Rng): CareerMatch {
  const { setup, score, legs, heart } = match;
  const config: PlayConfig = {
    ...configFor(setup, starterOf(setup, score), 1),
    throw: handFor(setup).throw,
  };
  return { setup, score, legs, heart, play: startPlay(config, rng) };
}

/** The leg's config but for the hand of the moment. */
function legConfig(match: CareerMatch): Omit<PlayConfig, "throw"> {
  const { setup, play } = match;
  return configFor(setup, currentLeg(play.match).starter as Side, rivalSpread(match));
}

/** How much a nerve far from 50 changes an opponent's scatter under the most pressure there is. */
const RIVAL_NERVES = 0.22;

/** How wide the opponent scatters now, against their usual: 1 without pressure or with a nerve of 50. */
export function rivalSpread(match: CareerMatch): number {
  const { opponent } = match.setup;
  if (opponent === null || dartInHand(match) !== OPPONENT) return 1;
  return spreadUnder(pressureNow(match), opponent.nerve);
}

export function spreadUnder(pressure: number, nerve: number): number {
  return 1 + (RIVAL_NERVES * pressure * (50 - nerve)) / 50;
}

const configs = new WeakMap<MatchSetup, Map<string, Omit<PlayConfig, "throw">>>();

/** A leg's config, the same object for the same leg, so the caches that hang on it hold. */
export function configFor(
  setup: MatchSetup,
  starter: Side,
  spread: number,
): Omit<PlayConfig, "throw"> {
  let known = configs.get(setup);
  if (known === undefined) {
    known = new Map();
    configs.set(setup, known);
  }
  const key = `${starter}:${spread}`;
  let config = known.get(key);
  if (config === undefined) {
    const { opponent } = setup;
    config = {
      board: BOARD,
      effects: legEffects(setup, spread),
      seats: [
        HUMAN_SEAT,
        ...(opponent === null
          ? []
          : [{ kind: "ai", name: opponent.name, profile: profileOn(setup, opponent) } as const]),
      ],
      match: {
        startScore: startScoreOf(setup),
        format: { kind: "firstTo", legs: 1 },
        firstStarter: starter,
      },
      ...DEFAULT_PLAY_TIMING,
    };
    known.set(key, config);
  }
  return config;
}

/** An opponent's throw on the match's difficulty. */
function profileOn({ shape }: MatchSetup, { profile }: CareerOpponent): OpponentProfile {
  const factor = DIFFICULTY_TABLE[shape.difficulty].opponents;
  return {
    average: Math.min(MOST_AVERAGE, profile.average * factor),
    checkoutRate: Math.min(0.95, profile.checkoutRate * factor),
  };
}

function legEffects(setup: MatchSetup, spread: number): EffectPipeline {
  const effects: Effect[] = [
    gatherEffect(handFor(setup).gather, startScoreOf(setup), setup.length.doubleIn === true),
  ];
  if (setup.length.doubleIn === true) effects.push(doubleInEffect(startScoreOf(setup)));
  if (spread !== 1) effects.push(rivalNerves(spread));
  return createPipeline(effects);
}

function rivalNerves(spread: number): Effect {
  return {
    id: "career-rival-nerves",
    priority: 0,
    scope: "everyone",
    initialState: null,
    slotless: true,
    modifyConditions: (c) => ({ ...c, rivalScatter: c.rivalScatter * spread }),
  };
}

const hands = new WeakMap<MatchSetup, Hand>();

/** The player's hand in this match, before the leg does anything to it. */
export function handFor(setup: MatchSetup): Hand {
  let hand = hands.get(setup);
  if (hand === undefined) {
    hand = handOf(setup.attributes, setup.shape);
    hands.set(setup, hand);
  }
  return hand;
}

/** The hand at this moment: wider with a dart to win the leg, and with every beat of the heart. */
function throwNow({ setup, heart }: CareerMatch): PlayConfig["throw"] {
  const { throw: calm, closing } = handFor(setup);
  const { amplitudeMm } = calm.sway;
  const wider = (1 + closing * heart.closing) * heartSway(heart);
  const room = Math.max(LEAST_ROOM_MM, WIDEST_MM - amplitudeMm);
  const more = room * (1 - Math.exp((-amplitudeMm * (wider - 1)) / room));
  return { ...calm, sway: { ...calm.sway, amplitudeMm: amplitudeMm + more } };
}

/**
 * The finish and the heart widen the sway up to `WIDEST_MM` on either axis and no further. A hand that is
 * about as wide by itself still feels them, but by no more than `LEAST_ROOM_MM`. That keeps the reticle of
 * a shaky hand near its bed, not always on the board: from the treble 20 it takes less than this to
 * leave it.
 */
const WIDEST_MM = 110;
const LEAST_ROOM_MM = 15;
