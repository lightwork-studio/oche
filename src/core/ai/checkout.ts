import { createBoardCache } from "../board/board-cache";
import type { BoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { type HitScorer, type ScoredHit, scoreDart, scoredHit } from "../match/rules";
import { boardTargets, type Target } from "./targets";

/**
 * The checkout solver: the preferred way to finish a remaining score with the darts left in a
 * visit.
 *
 * It searches every route of up to `MAX_CHECKOUT_DARTS` darts over the beds of the board it is
 * given (`boardTargets`), so it follows that board's segment values and order, and rings removed
 * by a modifier are never part of a route. Each dart of a route is checked with the real rules
 * (`scoreDart`): every dart but the last must score without busting, and the last must check out,
 * which means reaching exactly 0 on a double or the bull. A setup dart may leave 1 only where a bed
 * finishes from it (`finishesFromOne`), as the rules have it.
 *
 * Preference, in this order:
 * 1. **Fewest darts**, with one exception: when the best of the shortest routes ends on the bull
 *    and the darts left allow one more dart, the best route one dart longer that ends on a
 *    double wins, if there is one. A double is a far easier finish than the bull (for the
 *    opponent AI about twice as likely at the same σ), so with darts to spare professionals
 *    avoid the bull. So 50 is S10 D20 with two or three darts and the bull with one, 110 is
 *    T20 S10 D20 with three darts and T20 Bull with two, and 170, 167, 164 and 161 still end on
 *    the bull because no route of three darts avoids it.
 * 2. **Lowest penalty**, the sum of each dart's penalty below. It encodes the professional
 *    habits: set up with a high treble or an easy single, and finish on a double that keeps
 *    splitting after a miss.
 * 3. **The easier first dart**, then the easier second dart (lower penalty first). So 167 is
 *    T20 T19 Bull, not T19 T20 Bull.
 * 4. Board order of the targets (`Target.index`), so every answer is deterministic.
 *
 * Penalties for a setup dart (any dart but the last):
 * - treble: `TREBLE_RANK_PENALTY` × its rank among the board's treble scores, highest first
 *   (so T20 0, T19 0.5, …, T1 9.5 on a regulation board), but `DOUBLE_SETUP_PENALTY` where it scores no
 *   more than the single of its number, which is a far bigger bed. A leg can make the small beds dearer
 *   (`DearBeds`), the trebles, the doubles and the bull, when what its beds are worth lets big ones do what usually takes
 *   one of those,
 * - single: `SINGLE_SETUP_PENALTY` (a big bed),
 * - outer bull, double, bull: the constants below (small beds, rarely worth it).
 *
 * Penalties for the finishing dart:
 * - a double leaving 40, 32 or 16 (D20, D16, D8 on a regulation board): 0, 1 and 2, the
 *   favourite finishes,
 * - any other double: `4 + 2 × (4 − splits)`, where splits counts how often a miss into the
 *   double's own single leaves another even number to finish on (D12 = 24 → 12 → 6 has 2),
 * - the outer bull, where the leg lets one finish: `OUTER_BULL_FINISH_PENALTY`. It is about as easy as a
 *   double, and no miss of it leaves another,
 * - the bull: `BULL_PENALTY`, the hardest finish, used when nothing else fits,
 * - a single, where the leg lets one finish: `SINGLE_FINISH_PENALTY`, as good as the best double,
 *   because its bed is the biggest on the board. So 20 is S20 there, not D10.
 *
 * Scores need not be whole numbers. A board with fractional values (a segment worth 1.5, say)
 * can leave a remaining score that no combination of beds reaches exactly. The solver works on
 * the scores the board can actually produce, compared exactly as the rules compare them, so for
 * such a score it answers null ("no route"), which is a valid answer: the leg goes on, and the
 * opponent AI then plays for score instead.
 *
 * **Effects.** A solver can take a `HitScorer`, which turns each bed's hit into the dart the
 * rules count: its score after scoring effects, and whether it may finish (`canFinish`). The
 * solver then plans with those scores and finishers, so its routes match what the match will
 * count. In play the scorer is the effect pipeline's, which rounds every score to a whole number,
 * so with effects every remaining score stays whole and the routes are the usual whole-number
 * ones. The scorer is asked once per bed with the dart in hand, and every dart of a route is
 * assumed to score the same way. A route never plans on a forgiven bust or on added darts. A bed
 * that may finish but isn't a double, a single or the bull (a treble, say) gets the double's
 * finishing penalty for its score.
 *
 * **Scoring that changes on the way down.** Some effects score by what is left (trebles score more
 * above 300), so a route can start under one scoring and end under another. `findCheckoutAcross`
 * plans those, dart by dart, with the same preferences.
 */

export const MAX_CHECKOUT_DARTS = 3;

export const TREBLE_RANK_PENALTY = 0.5;
export const SINGLE_SETUP_PENALTY = 1;
export const OUTER_BULL_SETUP_PENALTY = 4;
export const DOUBLE_SETUP_PENALTY = 14;
export const BULL_PENALTY = 14;
export const SINGLE_FINISH_PENALTY = 0;
export const OUTER_BULL_FINISH_PENALTY = 4;

const SETUP_PENALTY = {
  single: SINGLE_SETUP_PENALTY,
  "outer-bull": OUTER_BULL_SETUP_PENALTY,
  double: DOUBLE_SETUP_PENALTY,
  bull: BULL_PENALTY,
} as const;

/** Finishing scores the professionals aim to leave, best first. */
export const FAVOURITE_FINISHES: readonly number[] = Object.freeze([40, 32, 16]);

export interface CheckoutRoute {
  /** The darts to throw in order. The last one checks out. */
  readonly darts: readonly Target[];
  /** Sum of the darts' penalties: lower is preferred among routes with as many darts. */
  readonly penalty: number;
}

export interface CheckoutSolver {
  readonly geometry: BoardGeometry;
  /** How the beds score and what they cost: solvers of one board with the same give the same answers. */
  readonly scoring: string;
  /** Every bed of the board, as `boardTargets` lists them, with their plain hits. */
  readonly targets: readonly Target[];
  /**
   * Whether a bed takes exactly 1 to 0 and may finish, so a dart may leave 1. Never under the plain
   * rules.
   */
  readonly finishesOne: boolean;
  /** What the rules count for a dart in `target`'s bed, under this solver's scorer. */
  scored(target: Target): ScoredHit;
  /** The preferred route for `remaining` in at most `dartsLeft` darts (capped at 3), or null. */
  find(remaining: number, dartsLeft: number): CheckoutRoute | null;
  /** `targets`, the easiest to set a finish up with first (`setupPenalty`), then in board order. */
  readonly setups: readonly Target[];
  /** Penalty of throwing `target` as a setup dart (not the last dart of a route). */
  setupPenalty(target: Target): number;
  /** Penalty of finishing on `target`, or Infinity when it can't finish a leg. */
  finishPenalty(target: Target): number;
}

/**
 * How many boards' routes are kept. A leg goes through eight at most, and the routes are most of what
 * the game keeps of a board, so this is less than other work per board gets.
 */
export const CHECKOUT_BOARDS = 12;

/**
 * How many ways of scoring are kept per board, the ones asked for last. Every run's upgrades, twists and
 * rivals bring new ones, and nobody asks for them again. A leg hardly ever comes back to one after as many
 * others: one of 900 legs with everything in play did, at the last boss, who brings back two bosses' rules. To
 * work one out again takes a fraction of a millisecond, and a route as long as for a new way of scoring.
 */
export const CHECKOUT_SCORINGS = 16;

interface KnownSolver {
  readonly solver: CheckoutSolver;
  /** When it was asked for last, counted in questions. */
  used: number;
}
let questions = 0;

/** Per board, by what it is: its beds, and its solvers by how they score the beds. */
const boards = createBoardCache<{
  readonly targets: readonly Target[];
  /** By `CheckoutSolver.scoring`, `CHECKOUT_SCORINGS` at most. */
  readonly byScoring: Map<string, KnownSolver>;
}>(CHECKOUT_BOARDS);
/** A fast path for a geometry object, scorer and prices asked before, as play asks every frame. */
const solversByScorer = new WeakMap<BoardGeometry, WeakMap<HitScorer, Map<string, KnownSolver>>>();

/**
 * The solver for a board, with every bed scored by `scorer` (by default the plain rules).
 * Solvers are cached per board and per scoring: two geometry objects of the same board
 * (`boardGeometryKey`) share their solvers, and two scorers that score every bed the same share a
 * solver and its answers. A geometry object and scorer seen before find their solver at once,
 * without scoring the beds again. A board that only turns is one board, so it never makes a new
 * solver: play turns points, not the board (see `turnPoint`).
 *
 * With `keep` false a new solver goes as soon as its scorer does, for a scoring that only comes up on the
 * way along a route: a visit can lead to hundreds of them. `dear` is what the small beds
 * cost on top (`DearBeds`).
 */
export function checkoutSolver(
  geometry: BoardGeometry,
  scorer: HitScorer = scoredHit,
  keep = true,
  dear: DearBeds = NOT_DEAR,
): CheckoutSolver {
  let byScorer = solversByScorer.get(geometry);
  if (byScorer === undefined) {
    byScorer = new WeakMap();
    solversByScorer.set(geometry, byScorer);
  }
  let byPrice = byScorer.get(scorer);
  if (byPrice === undefined) {
    byPrice = new Map();
    byScorer.set(scorer, byPrice);
  }
  const prices = `${dear.ring}/${dear.bull}`;
  const known = byPrice.get(prices);
  if (known !== undefined) {
    known.used = ++questions;
    return known.solver;
  }

  const board = boards.get(geometry, () => ({
    targets: boardTargets(geometry),
    byScoring: new Map(),
  }));
  const { targets } = board;
  const scored = targets.map((t) => scorer(t.hit));
  const beds = scored.map(
    (s) => `${s.hit.ring}/${s.hit.segment}/${s.hit.score}/${s.canFinish ? 1 : 0}`,
  );
  const scoring = [prices, ...beds].join(",");
  let found = board.byScoring.get(scoring);
  if (found === undefined) {
    found = { solver: createSolver(geometry, targets, scored, dear, scoring), used: 0 };
    if (keep) {
      if (board.byScoring.size >= CHECKOUT_SCORINGS) letOneGo(board.byScoring);
      board.byScoring.set(scoring, found);
    }
  }
  found.used = ++questions;
  byPrice.set(prices, found);
  return found.solver;
}

/** Drops the solver that wasn't asked for the longest. Whoever still scores by it finds it all the same. */
function letOneGo(solvers: Map<string, KnownSolver>): void {
  const [oldest] = [...solvers].sort(([, a], [, b]) => a.used - b.used);
  if (oldest !== undefined) solvers.delete(oldest[0]);
}

/**
 * The preferred route for `remaining` in at most `dartsLeft` darts (capped at 3), or null, with
 * the beds scored by `scorer` (by default the plain rules) and its small beds as `dear` as that.
 */
export function findCheckout(
  remaining: number,
  dartsLeft: number,
  geometry: BoardGeometry,
  scorer: HitScorer = scoredHit,
  dear: DearBeds = NOT_DEAR,
): CheckoutRoute | null {
  return checkoutSolver(geometry, scorer, true, dear).find(remaining, dartsLeft);
}

/**
 * Whether 1 can be finished on this board, with the beds scored by `scorer`: whether some bed scores
 * exactly 1 and may finish. Then, and only then, a dart may leave 1 (`DartRules.canLeaveOne`).
 */
export function finishesFromOne(geometry: BoardGeometry, scorer: HitScorer): boolean {
  return checkoutSolver(geometry, scorer).finishesOne;
}

/** How the next dart scores, at which scores further down that changes, and what a dart changes about it. */
export interface ScoringPlan {
  readonly scorer: HitScorer;
  readonly steps: readonly ScoringStep[];
  /**
   * How the dart scores with exactly `left`, for a scoring that holds back what would leave nothing to
   * finish. It is asked where a dart seems to leave 1 or nothing. Left out when `steps` say it all.
   */
  readonly at?: (left: number) => HitScorer;
  /**
   * How the darts after this one score once it is counted as `hit`. Left out when no dart changes that.
   * The same plan again for darts that leave the same, so that it is worked out only once.
   */
  readonly after?: (hit: Hit) => ScoringPlan;
  /**
   * How the beds score when each scores the most that any darts could make it, and may finish if any darts
   * could let it. Left out when unknown. `at` says it for one score left: a bed may score less further down
   * between two steps, where an effect holds back what would leave nothing to finish, but never more.
   */
  readonly most?: Pick<ScoringPlan, "scorer" | "steps"> & {
    readonly at?: (left: number) => HitScorer;
  };
  /**
   * What the small beds cost this dart on top of the usual, if it isn't the last. Nothing when left out.
   */
  readonly dear?: DearBeds;
  /** Darts that this one adds to the visit whatever it hits, for the first dart of a route. 0 when left out. */
  readonly more?: number;
}

/**
 * What a setup dart in a treble, a double or the bull costs on top of the usual. The usual costs know the plain board,
 * where most scores need a small bed on the way. In a leg whose beds are worth something else a single often
 * does it, and is hit three times as often.
 */
export interface DearBeds {
  /** On a treble or a double. */
  readonly ring: number;
  readonly bull: number;
}

const NOT_DEAR: DearBeds = Object.freeze({ ring: 0, bull: 0 });

/** How darts score from `upTo` left down to the next step. */
export interface ScoringStep {
  readonly upTo: number;
  readonly scorer: HitScorer;
}

/**
 * The preferred route for `remaining` in at most `dartsLeft` darts and `plan.more` on top (3 in all), or
 * null, when the scoring changes on the way down: `plan.scorer` scores the beds down to the first of
 * `plan.steps`, and each step's own scorer from there. Without a step that changes anything it is
 * `findCheckout`'s answer.
 *
 * `plan.after` is for scoring that goes by the darts of the visit (`ScoringPlan.after`): a visit opened on the
 * bull whose other darts count double, or a number that is shut once a dart is in it. Every dart of the
 * route is then scored as the darts before it leave it.
 *
 * It scores each bed once per step of each plan it gets to. Then it tries the beds for the first dart, the
 * easiest first, until a bed alone is harder than the best route so far, and at each score that leaves the
 * same for the second, and looks the last one up. So its work is bounded by the square of the number of
 * beds. With `plan.most` it goes on from no score that the darts left can't finish even then, and scores
 * only the beds that could end the leg for the last dart: a visit can lead to hundreds of plans, and most
 * are only ever asked about their last dart. It keeps no answers: ask once per dart.
 */
export function findCheckoutAcross(
  remaining: number,
  dartsLeft: number,
  geometry: BoardGeometry,
  plan: ScoringPlan,
): CheckoutRoute | null {
  const planner = plannersOn(geometry, limitsOf(geometry, plan.most, remaining))(plan);
  const left = dartsLeft + (plan.more ?? 0);
  if (plan.after === undefined && !planner.changes()) {
    return findCheckout(remaining, left, geometry, plan.scorer, plan.dear);
  }

  const cap = Math.min(left, MAX_CHECKOUT_DARTS);
  for (let count = 1; count <= cap; count++) {
    const route = planner.best(remaining, count, false);
    if (route === null) continue;
    const bull = route.darts.at(-1)?.bed === "bull";
    const longer = bull && count < cap ? planner.best(remaining, count + 1, true) : null;
    const chosen = longer ?? route;
    return { darts: chosen.darts, penalty: chosen.penalty };
  }
  return null;
}

/** What the darts of a route can do at the most (`ScoringPlan.most`). */
interface Limits {
  /** The highest score that so many darts can finish. */
  readonly reach: (darts: number) => number;
  /** The beds that can finish a leg, each with the highest score it can finish. Null when unknown. */
  readonly finishers: readonly { readonly target: Target; readonly upTo: number }[] | null;
}

/**
 * The limits for routes from `remaining`, by `most`. Each stretch between two of its steps has its own: a dart
 * thrown in it scores no more than a bed's best there, and one that finishes has to score all of what is left.
 */
function limitsOf(geometry: BoardGeometry, most: ScoringPlan["most"], remaining: number): Limits {
  if (most === undefined) return { reach: () => Number.POSITIVE_INFINITY, finishers: null };
  const { targets } = checkoutSolver(geometry);
  const below = [...most.steps].filter((s) => s.upTo < remaining).sort((x, y) => y.upTo - x.upTo);
  const stretches = [{ upTo: remaining, scorer: most.scorer }, ...below].map((stretch, i) => {
    const solver = checkoutSolver(geometry, stretch.scorer);
    const any = Math.max(0, ...targets.map((t) => solver.scored(t).hit.score));
    return { ...stretch, solver, any, above: below[i]?.upTo ?? 0 };
  });
  /** The highest score that `target` can finish in a stretch, or 0. */
  const finishIn = (
    target: Target,
    { upTo, solver, above }: (typeof stretches)[number],
  ): number => {
    let { hit, canFinish } = solver.scored(target);
    let left = upTo;
    // It scores no more further down the stretch, so what it finishes is no more than what it scores here.
    while (canFinish && hit.score < left) {
      left = hit.score;
      if (left <= above) return 0;
      if (most.at === undefined || above === 0) break;
      ({ hit, canFinish } = most.at(left)(target.hit));
    }
    return canFinish ? left : 0;
  };
  const finishers = targets
    .map((target) => ({ target, upTo: Math.max(...stretches.map((s) => finishIn(target, s))) }))
    .filter((f) => f.upTo > 0);
  const reaches = [0, Math.max(0, ...finishers.map((f) => f.upTo))];
  for (let darts = 2; darts <= MAX_CHECKOUT_DARTS; darts++) {
    const rest = reaches[darts - 1] ?? 0;
    const from = stretches.map((s) => ({ left: Math.min(s.upTo, rest + s.any), above: s.above }));
    reaches.push(Math.max(0, ...from.map((f) => (f.left > f.above ? f.left : 0))));
  }
  return { reach: (darts) => reaches[darts] ?? 0, finishers };
}

/** Finds routes under one `ScoringPlan`. */
interface Planner {
  /** Whether any of its steps changes how a bed scores. */
  changes(): boolean;
  /**
   * The preferred route of exactly `count` darts from `left`. With `noBull`, none ends on the bull. It is
   * only looked for among those with a first dart easier than `under`: another may come out where the
   * preferred one isn't, or none.
   */
  best(left: number, count: number, noBull: boolean, under?: number): Route | null;
}

/** Gives the planner of each plan on `geometry`, the same one for the same plan. */
function plannersOn(geometry: BoardGeometry, limits: Limits): (plan: ScoringPlan) => Planner {
  const planners = new Map<ScoringPlan, Planner>();
  const plannerOf = (plan: ScoringPlan): Planner => {
    let planner = planners.get(plan);
    if (planner === undefined) {
      // The first plan is the dart in hand's, whose scoring comes up again and again.
      const keep = planners.size === 0;
      const solverFor = (scorer: HitScorer) => checkoutSolver(geometry, scorer, keep, plan.dear);
      planner = createPlanner(plan, limits, plannerOf, solverFor);
      planners.set(plan, planner);
    }
    return planner;
  };
  return plannerOf;
}

function createPlanner(
  { scorer, steps, at, after }: ScoringPlan,
  { reach, finishers }: Limits,
  plannerOf: (plan: ScoringPlan) => Planner,
  solverFor: (scorer: HitScorer) => CheckoutSolver,
): Planner {
  const below = [...steps].sort((a, b) => a.upTo - b.upTo);
  // Scores the beds when it is first asked: most plans are only ever asked about a few scores.
  const scorerAt = (left: number): HitScorer => below.find((b) => left <= b.upTo)?.scorer ?? scorer;
  const solverAt = (left: number): CheckoutSolver => solverFor(scorerAt(left));
  /** Whether a dart in `target` takes off `points` also with exactly `left`. */
  const does = (target: Target, points: number, left: number): boolean =>
    at === undefined || at(left)(target.hit).hit.score === points;

  const known = new Map<string, { readonly route: Route | null; readonly under: number }>();
  const then = new Map<Hit, Planner>();
  const planner: Planner = {
    changes: () => {
      const top = solverFor(scorer);
      return below.map((b) => solverFor(b.scorer)).some(({ scoring }) => scoring !== top.scoring);
    },
    best: (left, count, noBull, under = Number.POSITIVE_INFINITY) => {
      if (left > reach(count)) return null;
      const key = `${count}:${noBull}:${left}`;
      const found = known.get(key);
      // Among more routes the preferred one is as good an answer.
      if (found !== undefined && found.under >= under) return found.route;
      const route = count === 1 ? lastDart(left, noBull) : longer(left, count, noBull, under);
      known.set(key, { route, under: count === 1 ? Number.POSITIVE_INFINITY : under });
      return route;
    },
  };
  /** The planner of the darts after one that is counted as `hit`. */
  const next = (hit: Hit): Planner => {
    if (after === undefined) return planner;
    let rest = then.get(hit);
    if (rest === undefined) {
      rest = plannerOf(after(hit));
      then.set(hit, rest);
    }
    return rest;
  };

  const lastDart = (left: number, noBull: boolean): Route | null => {
    if (finishers !== null) {
      const score = scorerAt(left);
      let route: Route | null = null;
      for (const { target, upTo } of finishers) {
        if (left > upTo || (noBull && target.bed === "bull")) continue;
        const scored = score(target.hit);
        if (!scored.canFinish || scored.hit.score !== left || !does(target, left, left)) continue;
        const penalty = finishPenaltyOf(target, scored);
        if (route === null || penalty < route.penalty) {
          route = { darts: [target], penalties: [penalty], penalty };
        }
      }
      return route;
    }
    // The bull is the last choice of a finish, so when it is the best there is no other.
    const last = solverAt(left).find(left, 1);
    if (last === null || (noBull && last.darts[0]?.bed === "bull")) return null;
    return { darts: last.darts, penalties: [last.penalty], penalty: last.penalty };
  };

  const longer = (left: number, count: number, noBull: boolean, under: number): Route | null => {
    const solver = solverAt(left);
    const canLeaveOne = solverAt(1).finishesOne;
    let route: Route | null = null;
    for (const first of solver.setups) {
      const own = solver.setupPenalty(first);
      // The easiest come first, in board order. So a later one is only preferred with a route that is
      // easier in all, and that leaves so much less for its other darts.
      const spare = route === null ? Number.POSITIVE_INFINITY : route.penalty - own;
      if (own >= under || spare <= 0) break;
      const { hit, canFinish } = solver.scored(first);
      const outcome = scoreDart(left, hit, canFinish, canLeaveOne);
      if (outcome.kind !== "scored" || outcome.remaining > reach(count - 1)) continue;
      if (outcome.remaining < 2 && !does(first, hit.score, left)) continue;
      const rest = next(hit).best(outcome.remaining, count - 1, noBull, spare);
      if (rest === null) continue;
      const found: Route = {
        darts: [first, ...rest.darts],
        penalties: [own, ...rest.penalties],
        penalty: own + rest.penalty,
      };
      if (route === null || better(found.darts, found.penalties, found.penalty, route)) {
        route = found;
      }
    }
    return route;
  };
  return planner;
}

/** A route with each dart's penalty. */
interface Route extends CheckoutRoute {
  readonly penalties: readonly number[];
}

/** How often a miss into the double's single leaves another even score of at least 2. */
export function doubleSplits(score: number): number {
  let splits = 0;
  let left = score / 2;
  while (Number.isInteger(left) && left >= 2 && left % 2 === 0) {
    splits++;
    left /= 2;
  }
  return splits;
}

function finishPenaltyOf(target: Target, { hit, canFinish }: ScoredHit): number {
  if (!canFinish) return Number.POSITIVE_INFINITY;
  if (target.bed === "bull") return BULL_PENALTY;
  if (target.bed === "single") return SINGLE_FINISH_PENALTY;
  if (target.bed === "outer-bull") return OUTER_BULL_FINISH_PENALTY;
  const favourite = FAVOURITE_FINISHES.indexOf(hit.score);
  if (favourite >= 0) return favourite;
  return 4 + 2 * (4 - Math.min(doubleSplits(hit.score), 4));
}

function createSolver(
  geometry: BoardGeometry,
  targets: readonly Target[],
  scoredHits: readonly ScoredHit[],
  dear: DearBeds,
  scoring: string,
): CheckoutSolver {
  const scored = (t: Target): ScoredHit => {
    const s = scoredHits[t.index];
    if (s === undefined) throw new RangeError(`no bed ${t.label} on this board`);
    return s;
  };

  const trebleScores = [
    ...new Set(targets.filter((t) => t.bed === "treble").map((t) => scored(t).hit.score)),
  ].sort((a, b) => b - a);
  const singles = new Map(
    targets.filter((t) => t.bed === "single").map((t) => [t.segment, scored(t).hit.score]),
  );
  const setup = targets.map((t) => {
    if (t.bed === "bull") return dear.bull + SETUP_PENALTY.bull;
    if (t.bed === "double") return dear.ring + SETUP_PENALTY.double;
    if (t.bed !== "treble") return SETUP_PENALTY[t.bed];
    const { score } = scored(t).hit;
    if (score <= (singles.get(t.segment) ?? 0)) return dear.ring + DOUBLE_SETUP_PENALTY;
    return dear.ring + TREBLE_RANK_PENALTY * trebleScores.indexOf(score);
  });
  const finish = targets.map((t) => finishPenaltyOf(t, scored(t)));

  const finishersByScore = new Map<number, Target[]>();
  for (const t of targets) {
    const { hit, canFinish } = scored(t);
    if (!canFinish) continue;
    const list = finishersByScore.get(hit.score);
    if (list === undefined) finishersByScore.set(hit.score, [t]);
    else list.push(t);
  }
  const finishesOne = finishersByScore.has(1);
  const outcomeOf = (remaining: number, t: Target) => {
    const { hit, canFinish } = scored(t);
    return scoreDart(remaining, hit, canFinish, finishesOne);
  };

  const penaltyOf = (darts: readonly Target[]): number[] =>
    darts.map((t, i) => (i === darts.length - 1 ? finish : setup)[t.index] ?? 0);

  /** Every route of exactly `count` darts, as target lists. */
  const routesOf = (remaining: number, count: number): Target[][] => {
    if (count === 1) {
      return (finishersByScore.get(remaining) ?? [])
        .filter((t) => outcomeOf(remaining, t).kind === "checkout")
        .map((t) => [t]);
    }
    const routes: Target[][] = [];
    for (const first of targets) {
      const outcome = outcomeOf(remaining, first);
      if (outcome.kind !== "scored") continue;
      for (const rest of routesOf(outcome.remaining, count - 1)) routes.push([first, ...rest]);
    }
    return routes;
  };

  /**
   * The preferred route with the fewest darts from `from` to `to`, or null. With `noBull`, routes
   * that end on the bull don't count.
   */
  const bestOf = (remaining: number, from: number, to: number, noBull: boolean) => {
    let best: Route | null = null;
    for (let count = from; count <= to && best === null; count++) {
      for (const darts of routesOf(remaining, count)) {
        if (noBull && darts[darts.length - 1]?.bed === "bull") continue;
        const penalties = penaltyOf(darts);
        const penalty = penalties.reduce((a, b) => a + b, 0);
        if (best === null || better(darts, penalties, penalty, best)) {
          best = { darts, penalties, penalty };
        }
      }
    }
    return best;
  };

  const cache = new Map<string, CheckoutRoute | null>();

  const find = (remaining: number, dartsLeft: number): CheckoutRoute | null => {
    if (!Number.isFinite(remaining)) throw new RangeError(`remaining must be finite: ${remaining}`);
    if (!Number.isInteger(dartsLeft) || dartsLeft < 0) {
      throw new RangeError(`darts left must be a whole number from 0: ${dartsLeft}`);
    }
    const cap = Math.min(dartsLeft, MAX_CHECKOUT_DARTS);
    const key = `${cap}:${remaining}`;
    const cached = cache.get(key);
    if (cached !== undefined) return cached;

    let best = bestOf(remaining, 1, cap, false);
    const last = best?.darts[best.darts.length - 1];
    if (best !== null && last?.bed === "bull" && best.darts.length < cap) {
      best = bestOf(remaining, best.darts.length + 1, best.darts.length + 1, true) ?? best;
    }
    const route = best === null ? null : { darts: best.darts, penalty: best.penalty };
    cache.set(key, route);
    return route;
  };

  return {
    geometry,
    scoring,
    targets,
    finishesOne,
    scored,
    find,
    setups: [...targets].sort((a, b) => (setup[a.index] ?? 0) - (setup[b.index] ?? 0)),
    setupPenalty: (t) => setup[t.index] ?? Number.POSITIVE_INFINITY,
    finishPenalty: (t) => finish[t.index] ?? Number.POSITIVE_INFINITY,
  };
}

function better(
  darts: readonly Target[],
  penalties: readonly number[],
  penalty: number,
  best: Route,
): boolean {
  if (penalty !== best.penalty) return penalty < best.penalty;
  for (let i = 0; i < penalties.length; i++) {
    const a = penalties[i] ?? 0;
    const b = best.penalties[i] ?? 0;
    if (a !== b) return a < b;
  }
  for (let i = 0; i < darts.length; i++) {
    const a = darts[i]?.index ?? 0;
    const b = best.darts[i]?.index ?? 0;
    if (a !== b) return a < b;
  }
  return false;
}
