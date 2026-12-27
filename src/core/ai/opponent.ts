import { createBoardCache } from "../board/board-cache";
import { type BoardGeometry, createBoardGeometry } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import { currentLeg, type MatchState } from "../match/match";
import { type DartOutcome, type HitScorer, scoreDart, scoredHit, staysOnOne } from "../match/rules";
import { BULL_AIM, NO_AIM } from "../play/conditions";
import { recent } from "../recent";
import type { Rng } from "../rng";
import type { Vec2 } from "../vec2";
import {
  type CheckoutRoute,
  type CheckoutSolver,
  checkoutSolver,
  MAX_CHECKOUT_DARTS,
} from "./checkout";
import { expectedOver, expectedScore, sampleLanding } from "./scatter";
import { averageOf, prepareSpreads, spreadOf } from "./spreads";
import type { Target } from "./targets";

/**
 * The opponent AI: where it aims each dart and where the dart lands.
 *
 * An opponent is two stats, a scoring average and a checkout rate. Each maps to a scatter σ in
 * millimetres, measured on the regulation board:
 * - **Scoring σ** is the σ at which aiming at the best scoring bed averages `average` points per
 *   visit of three darts (`scoringAverage`). It is used for every dart except the one that
 *   would check out.
 * - **Finishing σ** is the σ at which a dart aimed at the middle of D20 lands in D20 with
 *   probability `checkoutRate` (`doubleRate`). It is used for the dart that would check out.
 *
 * Both curves fall as σ grows, so each stat has one σ, found by bisection. Fitted values (the
 * σ that a 100 average needs also hits D20 about 37 % of the time, close to real professionals):
 *
 * | average | scoring σ |     | checkout rate | finishing σ |
 * | ------: | --------: | --- | ------------: | ----------: |
 * |      30 |   72.3 mm |     |          10 % |     23.2 mm |
 * |      45 |   27.0 mm |     |          20 % |     14.6 mm |
 * |      60 |   16.5 mm |     |          30 % |     10.3 mm |
 * |      80 |   11.5 mm |     |          40 % |      7.6 mm |
 * |     100 |    8.3 mm |     |          50 % |      5.9 mm |
 *
 * The AI always aims where the expected score is highest, so a weak average needs a wide σ: a
 * player who aims that well still scores 30 a visit with a σ of about 7 cm.
 *
 * The stats describe the player, so σ is always fitted on the regulation board. On a modified
 * board the same σ scores differently: a wider treble ring raises the average, as it should.
 *
 * Each dart is aimed in one of three modes. No mode aims at a bed that would bust, unless every
 * bed would.
 * - **checkout**: the remaining score has a route in the darts left (`findCheckout`), and the AI
 *   aims at its first dart.
 * - **setup**: the score is a finish of up to three darts, but not in the darts left (100 with
 *   one dart, say, or 45 when every visit is one dart). The AI aims at the bed that leaves the
 *   best finish of up to three darts: fewest darts, then the lowest setup penalty plus route
 *   penalty, then board order.
 * - **score**: otherwise, including bogey numbers and scores no route reaches on boards with
 *   fractional values. The AI aims at the treble with the highest expected score at its scoring
 *   σ (`bestScoringTarget`): T20 for a good player, T19 for a weaker one. It skips beds that
 *   would bust, and falls back to the other beds when every treble would. On the last dart of a
 *   visit, when the best bed would leave a bogey number (a score up to the board's highest finish
 *   that has no route, such as 159 or 162), it switches to the next best bed that leaves a
 *   finish, if that bed's expected score is within `BOGEY_SLACK` of the best. Otherwise it keeps
 *   the best bed, because a leave above the highest finish is no better than a bogey. So a weak
 *   player aiming at T19 with one dart left on 216 aims at T20 instead, leaving 156 rather than
 *   159. A strong player on T20 never has a nearly as good treble that leaves a finish, so it
 *   keeps T20 on 219 to 229.
 *
 * Fitting a profile takes up to a tenth of a second the first time, and is cached. Call
 * `prepareOpponent` when a match is set up, so the first dart doesn't stall a frame.
 *
 * Then the landing point is the aim point plus Gaussian scatter, two RNG draws per dart.
 *
 * With effects that change how its darts score, the AI takes the effect pipeline's `HitScorer`.
 * Routes, setups and the bust checks then use the scores and finishers the match will count (see
 * `checkout.ts`). The scoring beds are still ranked by their plain expected score, without those
 * that score nothing because an effect has shut them. Only where a rule makes some bed worth
 * something else, or no treble worth anything, does it weigh every bed up by what it is worth now
 * (`weighedRanking`). That takes some forty milliseconds the first time on a board, so call
 * `prepareWeighing` in the steps before its dart is due.
 */

export interface OpponentProfile {
  /**
   * Points per visit of three darts when playing for score on the regulation board, above about
   * 0.6 (σ of a metre) and below 180.
   */
  readonly average: number;
  /** Share of darts at a finishing double that hit it, above 0 and below 1. */
  readonly checkoutRate: number;
}

export interface OpponentScatter {
  /** σ in millimetres for scoring and setup darts. */
  readonly scoring: number;
  /** σ in millimetres for a dart that would check out. */
  readonly finishing: number;
}

export type AimMode = "checkout" | "setup" | "score";

export interface OpponentAim {
  readonly mode: AimMode;
  readonly target: Target;
  /**
   * For "checkout", the route being thrown. For "setup", the route the target leaves for the next
   * visit. Null for "score".
   */
  readonly route: CheckoutRoute | null;
  /** The scatter this dart is thrown with. */
  readonly sigma: number;
}

export interface OpponentDart extends OpponentAim {
  /** Where the AI aims: the target's aim point. */
  readonly aim: Vec2;
  /** Where the dart lands. */
  readonly landing: Vec2;
  /** What the landing point scores, ready for the match's `throw` action. */
  readonly hit: Hit;
}

/** The narrowest and widest scatter the calibration considers, in millimetres. */
export const SIGMA_RANGE = Object.freeze({ min: 0.05, max: 1000 });

/**
 * How much expected score, as a share of the best bed's, the AI gives up on the last dart of a
 * visit to leave a finish instead of a bogey number. A tenth of one dart (about 3 points for a 90
 * average) is cheap next to a visit that can't finish.
 */
export const BOGEY_SLACK = 0.1;

const REGULATION_BOARD = createBoardGeometry();
const BISECTION_STEPS = 32;

/**
 * Fits the profile's scatter and ranks the scoring beds of `geometry` for it, so later throws
 * use cached results. The caches are kept per board (`boardGeometryKey`), so any geometry object
 * of the same board finds them. Call it when a match or leg is set up, and when the board changes:
 * the first fit takes up to a tenth of a second. Returns the scatter.
 */
export function prepareOpponent(
  profile: OpponentProfile,
  geometry: BoardGeometry,
): OpponentScatter {
  const scatter = opponentScatter(profile);
  checkoutSolver(geometry);
  scoringRanking(geometry, scatter.scoring);
  return scatter;
}

/** How many beds `prepareWeighing` works out at a time: a millisecond or two of work. */
export const WEIGHED_PER_STEP = 2;

/**
 * Works out a little of what the opponent needs to weigh up the beds of `geometry` by `scorer`
 * (`weighedRanking`), if its next dart may: `WEIGHED_PER_STEP` beds a call, so all of them within the half
 * second before a dart. It changes nothing but how long that dart takes to aim. Returns whether nothing is
 * left to do.
 */
export function prepareWeighing(
  profile: OpponentProfile,
  geometry: BoardGeometry,
  scorer: HitScorer,
): boolean {
  const scatter = opponentScatter(profile);
  const solver = checkoutSolver(geometry, scorer);
  const sigma = scoresDoublesOnly(solver) ? scatter.finishing : scatter.scoring;
  return prepareSpreads(solver.targets, sigma, geometry, WEIGHED_PER_STEP);
}

/**
 * How the player in turn aims their next dart, as `opponentThrow` throws it. Draws nothing. Throws when no
 * visit is in play.
 */
export function opponentAim(
  state: MatchState,
  geometry: BoardGeometry,
  profile: OpponentProfile,
  scorer: HitScorer = scoredHit,
  favour = NO_AIM,
): OpponentAim {
  const leg = currentLeg(state);
  const visit = leg.current;
  if (visit === null) throw new Error(`leg ${leg.index} has no visit in play`);
  const remaining = leg.scores[visit.player];
  if (remaining === undefined) throw new RangeError(`no player ${visit.player}`);
  const left = visit.dartsAllowed - visit.darts.length;
  return chooseAim(remaining, left, geometry, opponentScatter(profile), scorer, favour);
}

/**
 * Chooses the next dart for the player in turn and throws it: the aim point, the landing point
 * and what it scores. Pure apart from the two RNG draws for the scatter. Throws when no visit is
 * in play.
 *
 * `spread` makes this dart scatter that much wider than the profile does, for a rival whom the
 * leg's hazards trouble (`OcheConditions.rivalScatter`). They throw worse and don't know it: they
 * aim where they would without it, so the beds aren't ranked again for every spread. `favour` is the
 * number they throw at when they play for score (`OcheConditions.rivalAim`), and `favourSpread` widens
 * or narrows the darts that go there on top (`OcheConditions.rivalAimScatter`).
 */
export function opponentThrow(
  state: MatchState,
  geometry: BoardGeometry,
  profile: OpponentProfile,
  rng: Rng,
  scorer: HitScorer = scoredHit,
  spread = 1,
  favour = NO_AIM,
  favourSpread = 1,
): OpponentDart {
  const choice = opponentAim(state, geometry, profile, scorer, favour);
  const sigma = choice.sigma * spread * (goesAt(choice, favour) ? favourSpread : 1);
  const landing = sampleLanding(choice.target.aim, sigma, rng);
  return { ...choice, sigma, aim: choice.target.aim, landing, hit: hitTest(landing, geometry) };
}

/**
 * Where to aim with `remaining` to go and `dartsLeft` darts left in the visit, with the beds
 * scored by `scorer` (by default the plain rules). In the "score" mode, `favour` is thrown at instead
 * of the best bed, at its treble or the bull, unless that would bust or scores nothing.
 */
export function chooseAim(
  remaining: number,
  dartsLeft: number,
  geometry: BoardGeometry,
  scatter: OpponentScatter,
  scorer: HitScorer = scoredHit,
  favour = NO_AIM,
): OpponentAim {
  if (!Number.isInteger(dartsLeft) || dartsLeft < 1) {
    throw new RangeError(`darts left must be a whole number from 1: ${dartsLeft}`);
  }
  const solver = checkoutSolver(geometry, scorer);
  const outcomeOf = (target: Target) => {
    const { hit, canFinish } = solver.scored(target);
    const canLeaveOne = solver.finishesOne || staysOnOne(remaining, hit.score);
    return scoreDart(remaining, hit, canFinish, canLeaveOne);
  };

  const route = solver.find(remaining, dartsLeft);
  const first = route?.darts[0];
  if (route !== null && first !== undefined) {
    const sigma = route.darts.length === 1 ? scatter.finishing : scatter.scoring;
    return { mode: "checkout", target: first, route, sigma };
  }

  if (solver.find(remaining, MAX_CHECKOUT_DARTS) !== null) {
    let best: { target: Target; route: CheckoutRoute; darts: number; cost: number } | null = null;
    for (const target of solver.targets) {
      const outcome = outcomeOf(target);
      if (outcome.kind !== "scored") continue;
      const leave = solver.find(outcome.remaining, MAX_CHECKOUT_DARTS);
      if (leave === null) continue;
      const darts = leave.darts.length;
      const cost = solver.setupPenalty(target) + leave.penalty;
      if (best === null || darts < best.darts || (darts === best.darts && cost < best.cost)) {
        best = { target, route: leave, darts, cost };
      }
    }
    if (best !== null) {
      return { mode: "setup", target: best.target, route: best.route, sigma: scatter.scoring };
    }
  }

  const favoured = favouredTarget(favour, solver, outcomeOf);
  const { ranking, sigma } = rankingFor(solver, scorer, scatter);
  const target = favoured ?? scoringTarget(remaining, dartsLeft, solver, ranking, outcomeOf);
  return { mode: "score", target, route: null, sigma };
}

/**
 * Whether `chooseAim` throws at `favour`: whether the opponent plays for score now, and a dart in it
 * would score.
 */
export function followsFavour(
  remaining: number,
  dartsLeft: number,
  geometry: BoardGeometry,
  scatter: OpponentScatter,
  scorer: HitScorer,
  favour: number,
): boolean {
  if (favour === NO_AIM) return false;
  return goesAt(chooseAim(remaining, dartsLeft, geometry, scatter, scorer, favour), favour);
}

/** Whether `aim` is at the number `favour` and for score. */
function goesAt({ mode, target }: OpponentAim, favour: number): boolean {
  return favour !== NO_AIM && mode === "score" && target.label === favourLabel(favour);
}

function favourLabel(favour: number): string {
  return favour === BULL_AIM ? "Bull" : `T${favour}`;
}

/** The treble of the number `favour`, or the bull, if a dart in it would score. Null otherwise. */
function favouredTarget(
  favour: number,
  solver: CheckoutSolver,
  outcomeOf: (target: Target) => DartOutcome,
): Target | null {
  if (favour === NO_AIM) return null;
  const label = favourLabel(favour);
  const target = solver.targets.find((t) => t.label === label);
  if (target === undefined || solver.scored(target).hit.score <= 0) return null;
  return outcomeOf(target).kind === "scored" ? target : null;
}

/** The bed to play for score with, as described for the "score" mode above. */
function scoringTarget(
  remaining: number,
  dartsLeft: number,
  solver: CheckoutSolver,
  ranking: ScoringRanking,
  outcomeOf: (target: Target) => DartOutcome,
): Target {
  const safe = (r: RankedTarget) => outcomeOf(r.target).kind === "scored";
  const pays = (r: RankedTarget) => safe(r) && solver.scored(r.target).hit.score > 0;
  let pool = ranking.primary.filter(pays);
  if (pool.length === 0) pool = ranking.others(solver.geometry).filter(pays);
  // Nothing open is safe, so a shut bed, which can't bust, is the best that is left.
  if (pool.length === 0)
    pool = [...ranking.primary, ...ranking.others(solver.geometry)].filter(safe);
  const first = pool[0];
  // Every bed would bust: nothing beats the best scoring bed.
  if (first === undefined) return best(ranking);
  if (dartsLeft !== 1) return first.target;

  const scoreOf = (r: RankedTarget) => solver.scored(r.target).hit.score;
  const leavesFinish = (r: RankedTarget) =>
    solver.find(remaining - scoreOf(r), MAX_CHECKOUT_DARTS) !== null;
  const left = remaining - scoreOf(first);
  if (left > highestFinish(solver) || leavesFinish(first)) return first.target;
  // The best bed leaves a bogey. Switch only to a nearly as good bed that leaves a finish: a
  // leave above the highest finish can't be finished next visit either, so it gains nothing.
  const floor = first.expected - BOGEY_SLACK * Math.abs(first.expected);
  return pool.find((r) => r.expected >= floor && leavesFinish(r))?.target ?? first.target;
}

const scatterCache = new Map<string, OpponentScatter>();

/** The scatter for a profile, fitted on the regulation board. Results are cached per profile. */
export function opponentScatter(profile: OpponentProfile): OpponentScatter {
  const key = `${profile.average}|${profile.checkoutRate}`;
  let scatter = scatterCache.get(key);
  if (scatter === undefined) {
    scatter = Object.freeze({
      scoring: fitSigma(scoringAverage, profile.average, "average", averagesMoreThan()),
      finishing: fitSigma(doubleRate, profile.checkoutRate, "checkout rate"),
    });
    scatterCache.set(key, scatter);
  }
  return scatter;
}

/** Points per visit of three darts, all aimed at the best scoring bed of the regulation board. */
export function scoringAverage(sigma: number): number {
  const target = bestScoringTarget(REGULATION_BOARD, sigma);
  return 3 * expectedScore(target.aim, sigma, REGULATION_BOARD);
}

/**
 * Whether `scoringAverage(sigma)` is more than `average`, found with less work: one treble that
 * scores that much settles it, and the one that did last time is mostly the one that does again. It
 * leaves the ranking cache alone, which would otherwise keep every σ a fit tried for good.
 */
function averagesMoreThan(): (sigma: number, average: number) => boolean {
  let trebles = checkoutSolver(REGULATION_BOARD).targets.filter((t) => t.bed === "treble");
  return (sigma, average) => {
    const enough = trebles.find((t) => 3 * expectedScore(t.aim, sigma, REGULATION_BOARD) > average);
    if (enough === undefined) return false;
    trebles = [enough, ...trebles.filter((t) => t !== enough)];
    return true;
  };
}

/** Chance that a dart aimed at the middle of D20 on the regulation board lands in D20. */
export function doubleRate(sigma: number): number {
  const d20 = checkoutSolver(REGULATION_BOARD).targets.find((t) => t.label === "D20");
  if (d20 === undefined) throw new Error("the regulation board has no D20");
  return expectedOver(d20.aim, sigma, REGULATION_BOARD, (hit) =>
    hit.ring === "double" && hit.segment === 20 ? 1 : 0,
  );
}

interface RankedTarget {
  readonly target: Target;
  /** Expected score of one dart aimed at it. */
  readonly expected: number;
}

interface ScoringRanking {
  /**
   * The trebles (the singles on a board without a treble ring), highest expected score first,
   * board order breaking ties.
   */
  readonly primary: readonly RankedTarget[];
  /**
   * Every other bed in the same order, worked out the first time it is needed. It takes the board it is
   * for, since a ranking that held it would keep the board's checkout routes when their cache lets them go.
   */
  others(geometry: BoardGeometry): readonly RankedTarget[];
}

/**
 * How many scatters' rankings are kept per board and way of scoring, the ones asked for last. A leg needs its
 * opponent's, and every opponent brings their own.
 */
export const RANKING_SIGMAS = 4;

/** Per board, by what it is (`boardGeometryKey`), then by σ. */
const rankingCache = createBoardCache<Map<number, ScoringRanking>>();

function rank(targets: readonly Target[], sigma: number, geometry: BoardGeometry) {
  return targets
    .map((target) => ({ target, expected: expectedScore(target.aim, sigma, geometry) }))
    .sort((a, b) => b.expected - a.expected || a.target.index - b.target.index);
}

/** Scoring beds ranked by expected score at scatter σ. Cached per board and σ. */
function scoringRanking(geometry: BoardGeometry, sigma: number): ScoringRanking {
  const bySigma = rankingCache.get(geometry, () => new Map());
  return recent(bySigma, sigma, RANKING_SIGMAS, () => rankedBeds(geometry, sigma));
}

function rankedBeds(geometry: BoardGeometry, sigma: number): ScoringRanking {
  const { targets } = checkoutSolver(geometry);
  const bed = targets.some((t) => t.bed === "treble") ? "treble" : "single";
  const primary = rank(
    targets.filter((t) => t.bed === bed),
    sigma,
    geometry,
  );
  let others: readonly RankedTarget[] | null = null;
  return {
    primary,
    others: (board) => {
      others ??= rank(
        checkoutSolver(board).targets.filter((t) => t.bed !== bed),
        sigma,
        board,
      );
      return others;
    },
  };
}

/**
 * The bed with the highest expected score at scatter σ. Candidates are the trebles, as a darts
 * player aims (the singles on a board without a treble ring). The earliest in board order wins a
 * tie. On the regulation board that is T20 up to about 17 mm, then T19, then from about 30.5 mm
 * T7, which sits between 19 and 16. Above about 50 mm several beds on the lower left (T7, T16,
 * T8, T11) are within a fraction of a point of each other, and the best one changes with small
 * changes of σ. Cached per board and σ.
 */
export function bestScoringTarget(geometry: BoardGeometry, sigma: number): Target {
  return best(scoringRanking(geometry, sigma));
}

function best({ primary: [first] }: ScoringRanking): Target {
  if (first === undefined) throw new Error("the board has nothing to aim at");
  return first.target;
}

interface AimedRanking {
  readonly ranking: ScoringRanking;
  /** The scatter the dart is thrown with. */
  readonly sigma: number;
}

/** By the solver, which two scorers that score every bed the same share, then by scatter. */
const weighedCache = new WeakMap<CheckoutSolver, Map<string, AimedRanking>>();

/**
 * The beds as they rank for a dart played for score, scored by `scorer`: by their plain expected score,
 * unless a rule makes a bed worth something else or no treble worth anything. Then every bed is weighed
 * up by what a dart aimed at it scores on average under `scorer`. When only doubles and the bull score,
 * as before a player is in, the dart is thrown with the finishing scatter: it is the same throw.
 */
function rankingFor(
  solver: CheckoutSolver,
  scorer: HitScorer,
  scatter: OpponentScatter,
): AimedRanking {
  const { geometry, targets } = solver;
  let known = weighedCache.get(solver);
  if (known === undefined) {
    known = new Map();
    weighedCache.set(solver, known);
  }
  const key = `${scatter.scoring}|${scatter.finishing}`;
  return recent(known, key, RANKING_SIGMAS, () => {
    const worth = (t: Target): number => solver.scored(t).hit.score;
    const doublesOnly = scoresDoublesOnly(solver);
    const bent = targets.some((t) => worth(t) > 0 && worth(t) !== t.hit.score);
    const sigma = doublesOnly ? scatter.finishing : scatter.scoring;
    return {
      ranking:
        doublesOnly || bent
          ? weighedRanking(targets, sigma, geometry, scorer)
          : scoringRanking(geometry, sigma),
      sigma,
    };
  });
}

/** Whether only doubles and the bull score, as before a player is in. */
function scoresDoublesOnly({ targets, scored }: CheckoutSolver): boolean {
  const small = targets.filter((t) => t.bed !== "double" && t.bed !== "bull");
  return small.length > 0 && small.every((t) => scored(t).hit.score === 0);
}

function weighedRanking(
  targets: readonly Target[],
  sigma: number,
  geometry: BoardGeometry,
  scorer: HitScorer,
): ScoringRanking {
  // The spreads of a board share their hits, so each is scored once.
  const scores = new Map<Hit, number>();
  const worth = (hit: Hit): number => {
    const score = scores.get(hit) ?? scorer(hit).hit.score;
    scores.set(hit, score);
    return score;
  };
  const primary = targets
    .map((target) => ({
      target,
      expected: averageOf(spreadOf(target, sigma, geometry), worth),
    }))
    .sort((a, b) => b.expected - a.expected || a.target.index - b.target.index);
  return { primary, others: () => [] };
}

const highestFinishCache = new WeakMap<CheckoutSolver, number>();

/**
 * An upper bound on the scores the solver's board can finish in three darts: two of its highest
 * scoring beds and its highest finishing bed. 170 on a regulation board.
 */
function highestFinish(solver: CheckoutSolver): number {
  let highest = highestFinishCache.get(solver);
  if (highest === undefined) {
    const score = (t: Target) => solver.scored(t).hit.score;
    const top = Math.max(0, ...solver.targets.map(score));
    const finishes = solver.targets.filter((t) => Number.isFinite(solver.finishPenalty(t)));
    highest = 2 * top + Math.max(0, ...finishes.map(score));
    highestFinishCache.set(solver, highest);
  }
  return highest;
}

/**
 * The σ at which a falling curve takes the value `wanted`, by bisection on log σ over
 * `SIGMA_RANGE`. Throws when the value is out of the curve's reach. `isAbove` answers whether the
 * curve is above a value at a σ, for a curve that can say so faster than it can be worked out.
 */
function fitSigma(
  curve: (sigma: number) => number,
  wanted: number,
  what: string,
  isAbove = (sigma: number, value: number): boolean => curve(sigma) > value,
): number {
  let lo = Math.log(SIGMA_RANGE.min);
  let hi = Math.log(SIGMA_RANGE.max);
  const top = curve(SIGMA_RANGE.min);
  const bottom = curve(SIGMA_RANGE.max);
  if (!Number.isFinite(wanted) || !(wanted < top && wanted > bottom)) {
    throw new RangeError(`${what} must be between ${bottom} and ${top}: ${wanted}`);
  }
  for (let i = 0; i < BISECTION_STEPS; i++) {
    const mid = (lo + hi) / 2;
    if (isAbove(Math.exp(mid), wanted)) lo = mid;
    else hi = mid;
  }
  return Math.exp((lo + hi) / 2);
}
