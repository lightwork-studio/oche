import { findCheckout } from "../../ai/checkout";
import { type OpponentProfile, opponentScatter, opponentThrow } from "../../ai/opponent";
import { type BoardGeometry, createBoardGeometry } from "../../board/geometry";
import { NO_EFFECTS } from "../../effects/pipeline";
import { currentLeg, type MatchState, reduce, startMatch } from "../../match/match";
import { scoredHit } from "../../match/rules";
import type { Rng } from "../../rng";
import type { Vec2 } from "../../vec2";
import { spreadOf } from "../player/form";
import {
  type CareerMatch,
  configFor,
  type LegRecord,
  momentIn,
  scoreAfter,
  spreadUnder,
  stepCareerMatch,
  talliesOf,
} from "./match";
import { pressureOf } from "./pressure";
import { legStarter, type MatchScore, OPPONENT, PLAYER, playsForMatch, type Side } from "./score";
import { type MatchSetup, startScoreOf } from "./setup";
import { NO_TALLY, tallyOf } from "./tally";

/**
 * Legs of a career match that nobody plays: both sides are thrown for by the opponent AI, dart by dart
 * and by the match's own rules.
 *
 * `profile` is how the player throws fresh, in no special form and without pressure: what `strengthOf`
 * gives for the difficulty of the match (`setup.shape.difficulty`), turned into the opponent AI's
 * numbers by `opponentProfile`. The strength itself is an average over whole matches, which the AI's
 * average isn't.
 * What the setup's shape and the pressure of the moment do to them is added here, as they would feel it
 * themselves (`spreadOf`), and the opponent's nerve counts as in a played leg. So leaving a match when
 * tired or nervous gains nothing.
 */

const BOARD: BoardGeometry = createBoardGeometry();
/** More darts than any leg takes. Two hopeless players still finish long before. */
const MOST_DARTS = 5000;

/**
 * Simulates the legs after `legs` until `until` says stop or the match is won, and gives them all. Stop
 * at the leg the player wants to throw themselves, and start the match with the legs
 * (`startCareerMatch`).
 */
export function simulateLegs(
  setup: MatchSetup,
  profile: OpponentProfile,
  rng: Rng,
  legs: readonly LegRecord[] = [],
  until: (score: MatchScore, legs: readonly LegRecord[]) => boolean = () => false,
): readonly LegRecord[] {
  const all = [...legs];
  let score = scoreAfter(setup, all);
  while (score.winner === null && !until(score, all)) {
    all.push(simulateLeg(setup, score, profile, rng));
    score = scoreAfter(setup, all);
  }
  return all;
}

/**
 * Where a player who only wants the end of a match comes in: at the first leg that can win it, for either
 * of the two. Every match gets to one before it is over.
 */
export function fromTheMatchLeg(setup: MatchSetup): (score: MatchScore) => boolean {
  return (score) =>
    playsForMatch(setup.length, score, PLAYER) || playsForMatch(setup.length, score, OPPONENT);
}

/**
 * Simulates the rest of a match in play, from the leg at the oche as it stands. All its legs. A dart in
 * the air counts before anything is simulated, and what the player has thrown of the leg stays on record
 * (`LegRecord.thrown`).
 */
export function simulateRest(
  match: CareerMatch,
  profile: OpponentProfile,
  rng: Rng,
): readonly LegRecord[] {
  const { setup, legs, play, score } = landed(match, rng);
  if (play.match.winner !== null) return simulateLegs(setup, profile, rng, legs);
  const leg = simulateLeg(setup, score, profile, rng, play.match);
  return simulateLegs(setup, profile, rng, [...legs, leg]);
}

/**
 * The legs of a match the player gives up: the one at the oche, as far as it was thrown, and every other
 * that is still needed go to the opponent. A dart in the air counts first, so it can still win the match.
 */
export function concede(match: CareerMatch, rng: Rng): readonly LegRecord[] {
  const { setup, play, ...now } = landed(match, rng);
  const legs = [...now.legs];
  let { score } = now;
  let tallies: LegRecord["tallies"] =
    play.match.winner === null ? talliesOf({ setup, play }) : [NO_TALLY, NO_TALLY];
  while (score.winner === null) {
    const [thrown] = tallies;
    legs.push({
      set: score.sets.length - 1,
      starter: legStarter(score),
      winner: OPPONENT,
      tallies,
      played: false,
      ...(thrown.darts === 0 ? {} : { thrown }),
    });
    tallies = [NO_TALLY, NO_TALLY];
    score = scoreAfter(setup, legs);
  }
  return legs;
}

/** The match once the dart in the air has counted. */
function landed(match: CareerMatch, rng: Rng): CareerMatch {
  const { phase, phaseMs } = match.play;
  if (phase !== "flight") return match;
  const { flightMs } = configFor(match.setup, PLAYER, 1);
  const hands = { aim: null, breathe: false, throw: false };
  return stepCareerMatch(match, hands, Math.max(0, flightMs - phaseMs) + 1e-6, rng).match;
}

function simulateLeg(
  setup: MatchSetup,
  score: MatchScore,
  profile: OpponentProfile,
  rng: Rng,
  from?: MatchState,
): LegRecord {
  if (setup.opponent === null) throw new RangeError("a match against nobody can't be simulated");
  const starter = legStarter(score);
  const config = configFor(setup, starter, 1);
  const pipeline = config.effects ?? NO_EFFECTS;
  const rival = config.seats[1];
  if (rival?.kind !== "ai") throw new RangeError("the match has no opponent");
  const { attributes, shape, opponent } = setup;
  const rules = { startScore: startScoreOf(setup), doubleIn: setup.length.doubleIn === true };
  const thrown = from === undefined ? null : tallyOf(currentLeg(from), PLAYER, rules);
  let state = from ?? startMatch({ ...config.match, players: 2 }).state;
  for (let darts = 0; state.winner === null; darts++) {
    if (darts > MOST_DARTS) throw new Error("the leg never ends");
    const leg = currentLeg(state);
    const visit = leg.current;
    if (visit === null) throw new Error("the leg has no visit in play");
    const { player, dartsAllowed } = visit;
    const remaining = leg.scores[player] ?? 0;
    // Nothing of the player's own applies to a dart they don't throw: `own` is false for both.
    const info = { player, own: false, leg: 0, index: visit.darts.length, dartsAllowed, remaining };
    const canWin = findCheckout(remaining, 1, BOARD) !== null;
    const pressure = pressureOf(momentIn(setup, score, player as Side, canWin));
    const [throws, spread] =
      player === PLAYER
        ? [profile, spreadOf(attributes, shape, pressure)]
        : [rival.profile, spreadUnder(pressure, opponent.nerve)];
    const dart = opponentThrow(state, BOARD, throws, rng, pipeline.scorer({}, info), spread);
    const { hit, canFinish } = pipeline.score(dart.hit, {}, info);
    state = reduce(state, { type: "throw", hit, rules: { ...scoredHit(hit), canFinish } }).state;
  }
  const leg = currentLeg(state);
  return {
    set: score.sets.length - 1,
    starter: leg.starter as Side,
    winner: state.winner as Side,
    tallies: [tallyOf(leg, 0, rules), tallyOf(leg, 1, rules)],
    played: false,
    ...(thrown === null || thrown.darts === 0 ? {} : { thrown }),
  };
}

/** Who throws first when lots are drawn. */
export function drawLots(rng: Rng): Side {
  return rng.next() < 0.5 ? 0 : 1;
}

/** An opponent's dart at the bull, for the throw that decides who starts. */
export function throwForBull(profile: OpponentProfile, rng: Rng): Vec2 {
  const sigma = opponentScatter(profile).scoring;
  return { x: rng.gaussian(0, sigma), y: rng.gaussian(0, sigma) };
}

/**
 * Who starts after both threw at the bull: the nearer dart, in millimetres from the middle. Null when
 * both are in the bull, or both in the outer bull, or equally far: then both throw again.
 */
export function nearerTheBull(player: Vec2, opponent: Vec2): Side | null {
  const { bull, outerBull } = BOARD.rings;
  const place = ({ x, y }: Vec2): number => {
    const r = Math.hypot(x, y);
    return r <= bull.outer ? 0 : r <= outerBull.outer ? 1 : r;
  };
  const [a, b] = [place(player), place(opponent)];
  return a === b ? null : a < b ? 0 : 1;
}
