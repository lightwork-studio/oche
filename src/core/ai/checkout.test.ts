import { describe, expect, it } from "vitest";
import {
  type BoardGeometry,
  createBoardGeometry,
  NO_MODIFIERS,
  rotateBoard,
  STANDARD_ORDER,
  scaleRing,
  setSegmentOrder,
  setSegmentValue,
} from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import { trebleMultiplier, treblesFinish } from "../content/fixtures";
import type { EffectFactory } from "../content/schema";
import type { DartInfo, Effect } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import { reduce, replay, startMatch } from "../match/match";
import {
  type HitScorer,
  isFinishingRing,
  type ScoredHit,
  scoreDart,
  scoredHit,
} from "../match/rules";
import {
  CHECKOUT_BOARDS,
  type CheckoutRoute,
  checkoutSolver,
  doubleSplits,
  findCheckout,
  findCheckoutAcross,
  finishesFromOne,
  type ScoringPlan,
} from "./checkout";
import type { Target } from "./targets";

const REGULATION = createBoardGeometry();
const BOGEYS = [159, 162, 163, 165, 166, 168, 169];

/**
 * Every bed of a board as a hit, found by hitTest in the middle of the bed. Written out here, apart
 * from the solver's own target list, so the tests check the solver against the board itself.
 */
function bedHits(board: BoardGeometry): Hit[] {
  const { rings } = board;
  const mid = (b: { inner: number; outer: number }) => (b.inner + b.outer) / 2;
  const radii = [rings.treble, rings.innerSingle, rings.outerSingle, rings.double]
    .filter((b) => b.outer > b.inner)
    .map(mid);
  const hits: Hit[] = [];
  for (const s of board.segments) {
    const rad = (s.centreDeg * Math.PI) / 180;
    for (const r of radii)
      hits.push(hitTest({ x: r * Math.sin(rad), y: r * Math.cos(rad) }, board));
  }
  if (rings.outerBull.outer > rings.outerBull.inner) {
    hits.push(hitTest({ x: 0, y: mid(rings.outerBull) }, board));
  }
  if (rings.bull.outer > rings.bull.inner) hits.push(hitTest({ x: 0, y: 0 }, board));
  return hits;
}

/**
 * Whether some route of exactly `darts` darts checks out from `remaining` under the rules, by
 * brute force. With `doubleOnly`, the route must end on a double, not the bull.
 */
function finishesIn(
  remaining: number,
  darts: number,
  hits: readonly Hit[],
  doubleOnly = false,
): boolean {
  const memo = new Map<string, boolean>();
  const search = (left: number, n: number): boolean => {
    const key = `${left}:${n}`;
    let result = memo.get(key);
    if (result === undefined) {
      result = hits.some((hit) => {
        const outcome = scoreDart(left, hit);
        if (outcome.kind === "checkout") return n === 1 && !(doubleOnly && hit.ring === "bull");
        return outcome.kind === "scored" && n > 1 && search(outcome.remaining, n - 1);
      });
      memo.set(key, result);
    }
    return result;
  };
  return search(remaining, darts);
}

/** The fewest darts that check out from `remaining`, by brute force, or null. */
function fewestDarts(remaining: number, maxDarts: number, hits: readonly Hit[]): number | null {
  for (let n = 1; n <= maxDarts; n++) if (finishesIn(remaining, n, hits)) return n;
  return null;
}

/**
 * Checks the route's length against brute force: the fewest darts, or one more when the best
 * shortest route ends on the bull and a route of one more dart ends on a double.
 */
function expectRouteLength(
  score: number,
  darts: number,
  board: BoardGeometry,
  hits: readonly Hit[],
): void {
  const route = findCheckout(score, darts, board);
  const what = `${score} in ${darts}`;
  const fewest = fewestDarts(score, darts, hits);
  if (fewest === null) {
    expect(route, what).toBeNull();
    return;
  }
  expect(route, what).not.toBeNull();
  if (route === null) return;
  const shortest = findCheckout(score, fewest, board);
  const shortestOnBull = shortest?.darts.at(-1)?.bed === "bull";
  const longer = fewest < darts && finishesIn(score, fewest + 1, hits, true);
  if (shortestOnBull && longer) {
    expect(route.darts.length, what).toBe(fewest + 1);
    expect(route.darts.at(-1)?.hit.ring, what).toBe("double");
  } else {
    expect(route.darts.length, what).toBe(fewest);
  }
}

/** Throws the route's aim points through hitTest and the rules, and checks that it checks out. */
function expectChecksOut(remaining: number, route: CheckoutRoute, board: BoardGeometry): void {
  let left = remaining;
  route.darts.forEach((target, i) => {
    const hit = hitTest(target.aim, board);
    expect(hit).toEqual(target.hit);
    const outcome = scoreDart(left, hit);
    if (i < route.darts.length - 1) {
      expect(outcome.kind, `dart ${i + 1} of ${remaining}`).toBe("scored");
      if (outcome.kind === "scored") left = outcome.remaining;
    } else {
      expect(isFinishingRing(hit.ring), `last dart of ${remaining}`).toBe(true);
      expect(outcome, `last dart of ${remaining}`).toEqual({ kind: "checkout" });
    }
  });
}

/** A dart in the usual notation (`T20`, `S5`, `D16`, `25`, `Bull`) on the regulation board. */
function dart(code: string): Hit {
  if (code === "Bull") return hitTest({ x: 0, y: 0 }, REGULATION);
  if (code === "25") return hitTest({ x: 0, y: 11 }, REGULATION);
  const radius = { S: 130, D: 166, T: 103 }[code[0] ?? ""];
  const index = STANDARD_ORDER.indexOf(Number(code.slice(1)));
  if (radius === undefined || index < 0) throw new Error(`bad dart ${code}`);
  const rad = (index * 18 * Math.PI) / 180;
  return hitTest({ x: radius * Math.sin(rad), y: radius * Math.cos(rad) }, REGULATION);
}

function routeHits(route: CheckoutRoute | null, board = REGULATION): Hit[] | null {
  return route === null ? null : route.darts.map((t) => hitTest(t.aim, board));
}

describe("findCheckout on the regulation board", () => {
  // Standard professional routes, from published checkout charts.
  const STANDARD_ROUTES: readonly (readonly [number, string])[] = [
    [170, "T20 T20 Bull"],
    [167, "T20 T19 Bull"],
    [164, "T20 T18 Bull"],
    [161, "T20 T17 Bull"],
    [160, "T20 T20 D20"],
    [158, "T20 T20 D19"],
    [157, "T20 T19 D20"],
    [154, "T20 T18 D20"],
    [152, "T20 T20 D16"],
    [141, "T20 T19 D12"],
    [136, "T20 T20 D8"],
    // T20 then the 61 route. Charts also give T20 T11 D14 and T17 T10 D20.
    [121, "T20 T15 D8"],
    [120, "T20 S20 D20"],
    // With three darts, a double finish beats the bull (T20 Bull is the two-dart route).
    [110, "T20 S10 D20"],
    // Charts also give T17 S10 D20 and T20 S9 D16. T17 Bull is the two-dart route.
    [101, "T20 S1 D20"],
    [100, "T20 D20"],
    [98, "T20 D19"],
    [97, "T19 D20"],
    [92, "T20 D16"],
    [81, "T19 D12"],
    [70, "T18 D8"],
    [61, "T15 D8"],
    [60, "S20 D20"],
    [57, "S17 D20"],
    // Charts also give 18 D16. The bull is the one-dart route.
    [50, "S10 D20"],
    [40, "D20"],
    [32, "D16"],
    [16, "D8"],
    [3, "S1 D1"],
    [2, "D1"],
  ];

  it.each(STANDARD_ROUTES)("finishes %i with %s", (score, route) => {
    expect(routeHits(findCheckout(score, 3, REGULATION))).toEqual(route.split(" ").map(dart));
  });

  it("labels routes in the usual notation", () => {
    const labels = (score: number) => findCheckout(score, 3, REGULATION)?.darts.map((d) => d.label);
    expect(labels(170)).toEqual(["T20", "T20", "Bull"]);
    expect(labels(57)).toEqual(["S17", "D20"]);
  });

  it("finds a route for every finish from 2 to 170 except the bogey numbers", () => {
    for (let score = 2; score <= 170; score++) {
      const route = findCheckout(score, 3, REGULATION);
      if (BOGEYS.includes(score)) {
        expect(route, `${score}`).toBeNull();
        continue;
      }
      expect(route, `${score}`).not.toBeNull();
      if (route === null) continue;
      expect(route.darts.length).toBeLessThanOrEqual(3);
      expectChecksOut(score, route, REGULATION);
    }
  });

  it("has no route for 159, 162, 163, 165, 166, 168 and 169, nor above 170", () => {
    for (const score of [...BOGEYS, 171, 180, 501]) {
      expect(findCheckout(score, 3, REGULATION), `${score}`).toBeNull();
    }
  });

  it("wins the leg when the route is thrown in a real match", () => {
    for (let score = 2; score <= 170; score++) {
      const route = findCheckout(score, 3, REGULATION);
      if (route === null) continue;
      const hits = route.darts.map((t) => hitTest(t.aim, REGULATION));
      const { state, events } = replay({ startScore: score, players: 1 }, hits);
      expect(state.winner, `${score}`).toBe(0);
      const won = events.find((e) => e.type === "legWon");
      expect(won?.type === "legWon" && won.result.darts).toBe(route.darts.length);
    }
  });

  it("uses the fewest darts that can finish, or one more to avoid the bull, by brute force", () => {
    const hits = bedHits(REGULATION);
    for (let darts = 1; darts <= 3; darts++) {
      for (let score = 2; score <= 180; score++) expectRouteLength(score, darts, REGULATION, hits);
    }
  });

  it("finishes on the bull only when no double route fits the darts left", () => {
    expect(routeHits(findCheckout(50, 1, REGULATION))).toEqual([dart("Bull")]);
    expect(routeHits(findCheckout(50, 2, REGULATION))).toEqual(["S10", "D20"].map(dart));
    expect(routeHits(findCheckout(110, 2, REGULATION))).toEqual(["T20", "Bull"].map(dart));
    expect(routeHits(findCheckout(101, 2, REGULATION))).toEqual(["T17", "Bull"].map(dart));
    for (let score = 2; score <= 170; score++) {
      const route = findCheckout(score, 3, REGULATION);
      if (route?.darts.at(-1)?.bed === "bull") {
        expect([161, 164, 167, 170], `${score}`).toContain(score);
      }
    }
  });

  it("depends on the darts left in the visit", () => {
    expect(findCheckout(100, 1, REGULATION)).toBeNull();
    expect(routeHits(findCheckout(100, 2, REGULATION))).toEqual([dart("T20"), dart("D20")]);
    expect(findCheckout(120, 2, REGULATION)).toBeNull();
    expect(routeHits(findCheckout(120, 3, REGULATION))).toEqual(["T20", "S20", "D20"].map(dart));
    expect(findCheckout(170, 2, REGULATION)).toBeNull();
    expect(findCheckout(101, 1, REGULATION)).toBeNull();
    expect(routeHits(findCheckout(50, 1, REGULATION))).toEqual([dart("Bull")]);
    expect(findCheckout(40, 0, REGULATION)).toBeNull();
  });

  it("never uses more than 3 darts, even with more left", () => {
    expect(findCheckout(171, 4, REGULATION)).toBeNull();
    expect(routeHits(findCheckout(170, 5, REGULATION))).toEqual(["T20", "T20", "Bull"].map(dart));
  });

  it("has no route from 1, 0 or a negative score", () => {
    for (const score of [1, 0, -2]) expect(findCheckout(score, 3, REGULATION)).toBeNull();
  });

  it("rejects malformed input", () => {
    expect(() => findCheckout(Number.NaN, 3, REGULATION)).toThrow(RangeError);
    expect(() => findCheckout(40, 1.5, REGULATION)).toThrow(RangeError);
    expect(() => findCheckout(40, -1, REGULATION)).toThrow(RangeError);
  });
});

describe("checkoutSolver's cache", () => {
  it("shares a board's solver between geometry objects of the same board", () => {
    const shrunk = scaleRing(NO_MODIFIERS, "bull", 0.7);
    const a = createBoardGeometry(shrunk);
    const b = createBoardGeometry(shrunk);
    expect(a).not.toBe(b);
    expect(checkoutSolver(b)).toBe(checkoutSolver(a));
    expect(checkoutSolver(createBoardGeometry())).not.toBe(checkoutSolver(a));
  });

  it("keeps the boards asked about last, and works an older one out anew to the same answers", () => {
    const board = (i: number) =>
      createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", 0.5 + i / 100));
    const first = checkoutSolver(board(0));
    const routes = [170, 121, 40].map((score) => first.find(score, 3));
    for (let i = 1; i < CHECKOUT_BOARDS; i++) checkoutSolver(board(i));
    expect(checkoutSolver(board(0))).toBe(first);
    for (let i = 1; i <= CHECKOUT_BOARDS; i++) checkoutSolver(board(i));
    const again = checkoutSolver(board(0));
    expect(again).not.toBe(first);
    expect([170, 121, 40].map((score) => again.find(score, 3))).toEqual(routes);
  });
});

describe("doubleSplits", () => {
  it("counts the doubles left after missing into the single", () => {
    expect([40, 32, 16, 24, 36, 30, 2, 4, 3.5].map(doubleSplits)).toEqual([
      2, 4, 3, 2, 1, 0, 0, 1, 0,
    ]);
  });
});

describe("findCheckout on modified boards", () => {
  const checkAll = (board: BoardGeometry, scores: readonly number[]) => {
    const hits = bedHits(board);
    for (const score of scores) {
      for (let darts = 1; darts <= 3; darts++) {
        expectRouteLength(score, darts, board, hits);
        const route = findCheckout(score, darts, board);
        if (route !== null) expectChecksOut(score, route, board);
      }
    }
  };
  const wholeScores = Array.from({ length: 199 }, (_, i) => i + 2);

  it("uses modified segment values", () => {
    const board = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 7));
    expect(routeHits(findCheckout(14, 1, board), board)).toEqual([
      { ring: "double", segment: 20, score: 14 },
    ]);
    // 40 is no longer D20, and 170 is out of reach without T20 worth 60.
    expect(routeHits(findCheckout(40, 3, board), board)?.at(-1)).not.toEqual({
      ring: "double",
      segment: 20,
      score: 40,
    });
    expect(findCheckout(170, 3, board)).toBeNull();
    checkAll(board, wholeScores);
  });

  it("finds the segments where a shuffled, rotated board puts them", () => {
    const order = [...STANDARD_ORDER].reverse();
    const board = createBoardGeometry(rotateBoard(setSegmentOrder(NO_MODIFIERS, order), 33));
    const route = findCheckout(100, 2, board);
    expect(route?.darts.map((d) => d.label)).toEqual(["T20", "D20"]);
    checkAll(board, wholeScores);
  });

  it("does without a removed ring", () => {
    const board = createBoardGeometry(scaleRing(NO_MODIFIERS, "treble", 0));
    expect(findCheckout(170, 3, board)).toBeNull();
    const route = findCheckout(100, 3, board);
    expect(route?.darts.some((d) => d.bed === "treble")).toBe(false);
    checkAll(board, wholeScores);

    const noBull = createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", 0));
    expect(findCheckout(50, 1, noBull)).toBeNull();
    expect(findCheckout(170, 3, noBull)).toBeNull();
  });

  it("finishes fractional scores the board can reach, and answers null for the rest", () => {
    // 20 is worth 1.5: S20 1.5, D20 3, T20 4.5.
    const board = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 1.5));
    expect(routeHits(findCheckout(4.5, 3, board), board)).toEqual([
      { ring: "single", segment: 20, score: 1.5 },
      { ring: "double", segment: 20, score: 3 },
    ]);
    expect(findCheckout(0.5, 3, board)).toBeNull();
    expect(findCheckout(2.25, 3, board)).toBeNull();
    const halves = Array.from({ length: 120 }, (_, i) => (i + 1) / 2);
    checkAll(board, halves);
    // 1 worth 0.25 as well, so scores come in quarters.
    const quarters = createBoardGeometry(
      setSegmentValue(setSegmentValue(NO_MODIFIERS, 20, 1.5), 1, 0.25),
    );
    checkAll(
      quarters,
      Array.from({ length: 40 }, (_, i) => (i + 1) / 4),
    );
  });
});

describe("findCheckout with scoring effects", () => {
  const make = (factory: EffectFactory, numbers: Record<string, number> = {}) =>
    factory.create({ id: factory.type, priority: factory.priority, scope: "player", numbers });
  const OWN: DartInfo = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: 0 };
  const scorerOf = (...effects: Effect[]): HitScorer => createPipeline(effects).scorer({}, OWN);

  /** Every bed of the board as the scorer counts it. */
  const scoredBeds = (board: BoardGeometry, scorer: HitScorer) =>
    bedHits(board).map((hit) => scorer(hit));

  /** Whether some route of up to `darts` darts checks out under `scorer`, by brute force. */
  function reachable(remaining: number, darts: number, beds: readonly ScoredHit[]): boolean {
    if (darts === 0) return false;
    return beds.some((s) => {
      const outcome = scoreDart(remaining, s.hit, s.canFinish);
      if (outcome.kind === "checkout") return true;
      return outcome.kind === "scored" && reachable(outcome.remaining, darts - 1, beds);
    });
  }

  /** Throws the route through the scorer and the match, and checks that it wins the leg. */
  function expectWins(
    remaining: number,
    route: CheckoutRoute,
    board: BoardGeometry,
    scorer: HitScorer,
  ) {
    let state = startMatch({ startScore: remaining, players: 1 }).state;
    for (const target of route.darts) {
      const s = scorer(hitTest(target.aim, board));
      state = reduce(state, {
        type: "throw",
        hit: s.hit,
        rules: { canFinish: s.canFinish },
      }).state;
    }
    expect(state.winner, `route for ${remaining}`).toBe(0);
  }

  it("finishes on a treble when the rules let trebles finish", () => {
    expect(findCheckout(60, 1, REGULATION)).toBeNull();
    const scorer = scorerOf(make(treblesFinish));
    expect(findCheckout(60, 1, REGULATION, scorer)?.darts.map((d) => d.label)).toEqual(["T20"]);
    // A treble finish is also open to set up: 57 is T19 with one dart.
    expect(findCheckout(57, 1, REGULATION, scorer)?.darts.map((d) => d.label)).toEqual(["T19"]);
  });

  it("finishes on a single when the rules let any bed finish, the biggest bed there is", () => {
    const anyBed = (hit: Hit): ScoredHit => ({ ...scoredHit(hit), canFinish: hit.score > 0 });
    const labels = (left: number, darts: number) =>
      findCheckout(left, darts, REGULATION, anyBed)?.darts.map((d) => d.label);
    // One dart: the single, before a double or treble of the same score.
    expect(labels(18, 3)).toEqual(["S18"]);
    expect(labels(12, 3)).toEqual(["S12"]);
    expect(labels(2, 3)).toEqual(["S2"]);
    // Past 20 there is no single, so the double, then the treble.
    expect(labels(26, 1)).toEqual(["D13"]);
    expect(labels(57, 1)).toEqual(["T19"]);
    // Two darts end on a single too, where they can.
    expect(labels(77, 2)).toEqual(["T20", "S17"]);
    // The usual rules have no use for it: 18 is a double 9 there.
    expect(findCheckout(18, 3, REGULATION)?.darts.map((d) => d.label)).toEqual(["D9"]);
  });

  it("sets up with the single where the treble of its number scores no more", () => {
    // Topsy-turvy: singles count double and trebles once.
    const upside = (hit: Hit): ScoredHit =>
      scoredHit({
        ...hit,
        score: hit.score * (hit.ring === "single" ? 2 : hit.ring === "treble" ? 1 / 3 : 1),
      });
    const labels = (left: number) =>
      findCheckout(left, 3, REGULATION, upside)?.darts.map((d) => d.label);
    // T20 would leave the same 40, and be hit a third as often.
    expect(labels(60)).toEqual(["S10", "D20"]);
    expect(labels(56)).toEqual(["S8", "D20"]);
    // Where they score the same, the bigger bed.
    const level = (hit: Hit): ScoredHit =>
      scoredHit(hit.ring === "treble" ? { ...hit, score: hit.score / 3 } : hit);
    expect(findCheckout(60, 3, REGULATION, level)?.darts.map((d) => d.label)).toEqual([
      "S20",
      "D20",
    ]);
  });

  it("goes for the 25 before a treble and a double, where the 25 ends the leg", () => {
    const middle = (hit: Hit): ScoredHit => ({
      ...scoredHit(hit),
      canFinish: hit.ring === "outer-bull" || (hit.ring === "double" && hit.segment === 8),
    });
    const labels = (left: number) =>
      findCheckout(left, 3, REGULATION, middle)?.darts.map((d) => d.label);
    expect(labels(25)).toEqual(["25"]);
    // The double 8 is a favourite, but it takes a treble 8.
    expect(labels(40)).toEqual(["S15", "25"]);
  });

  it("goes round the trebles where they are dear, and only there", () => {
    const labels = (left: number, ring: number, bull = ring) =>
      findCheckout(left, 3, REGULATION, scoredHit, { ring, bull })?.darts.map((d) => d.label);
    expect(labels(61, 0)).toEqual(["T15", "D8"]);
    expect(labels(61, 12)).toEqual(["25", "D18"]);
    expect(labels(61, 0)).toEqual(["T15", "D8"]);
    // The bull is a small bed too, and has a price of its own.
    expect(labels(90, 12, 0)).toEqual(["Bull", "D20"]);
    expect(labels(90, 12)).toEqual(["T18", "D18"]);
    // Nothing else gets there.
    expect(labels(160, 12)).toEqual(["T20", "T20", "D20"]);
    const dear = { ring: 12, bull: 12 };
    // The same along a route that is planned dart by dart.
    const plan = { scorer: scoredHit, steps: [], after: () => plan, dear };
    const route = findCheckoutAcross(61, 3, REGULATION, plan);
    expect(route?.darts.map((d) => d.label)).toEqual(["25", "D18"]);
  });

  it("may leave 1 where a bed scores 1 and may finish, and nowhere else", () => {
    const anyBed = (hit: Hit): ScoredHit => ({ ...scoredHit(hit), canFinish: hit.score > 0 });
    const worth = (factor: number) => (hit: Hit) =>
      anyBed(hit.ring === "single" ? { ...hit, score: hit.score * factor } : hit);
    expect(finishesFromOne(REGULATION, scoredHit)).toBe(false);
    expect(finishesFromOne(REGULATION, anyBed)).toBe(true);
    // A single 1 that scores nothing, or 2, doesn't finish 1. On a board whose 1 counts for 5,
    // nothing does.
    expect(finishesFromOne(REGULATION, worth(0))).toBe(false);
    expect(finishesFromOne(REGULATION, worth(2))).toBe(false);
    const noOne = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 1, 5));
    expect(finishesFromOne(noOne, anyBed)).toBe(false);

    expect(findCheckout(1, 3, REGULATION, anyBed)?.darts.map((d) => d.label)).toEqual(["S1"]);
    expect(findCheckout(1, 3, REGULATION, worth(2))).toBeNull();
    expect(findCheckout(1, 3, REGULATION)).toBeNull();
  });

  it("plans with the scores the match counts, rounded, and every route wins the leg", () => {
    // Trebles × 1.5: T20 90, T7 31.5 → 32. The doubles stay as they are.
    const scorer = scorerOf(make(trebleMultiplier, { factor: 1.5 }));
    expect(findCheckout(130, 2, REGULATION, scorer)?.darts.map((d) => d.label)).toEqual([
      "T20",
      "D20",
    ]);
    expect(findCheckout(130, 2, REGULATION)).toBeNull();
    const beds = scoredBeds(REGULATION, scorer);
    expect(beds.every((s) => Number.isInteger(s.hit.score))).toBe(true);
    for (let remaining = 2; remaining <= 230; remaining++) {
      const route = findCheckout(remaining, 3, REGULATION, scorer);
      expect(route !== null, `${remaining}`).toBe(reachable(remaining, 3, beds));
      if (route !== null) expectWins(remaining, route, REGULATION, scorer);
    }
  });

  it("finishes every whole score a fractional board reaches once the pipeline has rounded it", () => {
    // 20 is worth 1.5: S20 1.5 → 2, D20 3, T20 4.5 → 5.
    const board = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 1.5));
    const scorer = scorerOf();
    const beds = scoredBeds(board, scorer);
    expect(beds.every((s) => Number.isInteger(s.hit.score))).toBe(true);
    expect(scorer(hitTest({ x: 0, y: 103 }, board)).hit.score).toBe(5);
    expect(findCheckout(3, 1, board, scorer)?.darts.map((d) => d.label)).toEqual(["D20"]);
    for (let remaining = 2; remaining <= 120; remaining++) {
      const route = findCheckout(remaining, 3, board, scorer);
      expect(route !== null, `${remaining}`).toBe(reachable(remaining, 3, beds));
      if (route !== null) expectWins(remaining, route, board, scorer);
    }
  });

  it("plans across a change of scoring with the preferences it has without one", () => {
    const plain = scorerOf();
    const trebles = scorerOf(make(treblesFinish));
    for (const scorer of [plain, trebles]) {
      const other = scorer === plain ? trebles : plain;
      // A step no route comes down to changes nothing, though the beds score differently there.
      const steps = [{ upTo: 1, scorer: other }];
      for (let remaining = 2; remaining <= 185; remaining++) {
        for (const darts of [0, 1, 2, 3]) {
          expect(
            findCheckoutAcross(remaining, darts, REGULATION, { scorer, steps }),
            `${remaining} in ${darts}`,
          ).toEqual(findCheckout(remaining, darts, REGULATION, scorer));
        }
      }
    }
  });

  it("plans the same score apart by which dart of the visit it is for", () => {
    // The second dart finishes nothing, so 61 takes three though its lefts were tried with two.
    const plain = scorerOf();
    const never: HitScorer = (hit) => ({ ...plain(hit), canFinish: false });
    const third: ScoringPlan = { scorer: plain, steps: [] };
    const second: ScoringPlan = { scorer: never, steps: [], after: () => third };
    const plan: ScoringPlan = { scorer: never, steps: [], after: () => second };
    const route = findCheckoutAcross(61, 3, REGULATION, plan);
    // The best of them all, as if no route of two darts had been looked for.
    const darts = checkoutSolver(REGULATION).targets;
    const best = darts
      .flatMap((a) => darts.map((b) => [a, b] as const))
      .flatMap(([a, b]) => {
        const last = 61 - a.hit.score - b.hit.score;
        return last < 2
          ? []
          : (findCheckout(last, 1, REGULATION)?.darts ?? []).map((c) => [a, b, c]);
      })
      .map((all) => {
        const solver = checkoutSolver(REGULATION);
        const [a, b, c] = all as [Target, Target, Target];
        return solver.setupPenalty(a) + solver.setupPenalty(b) + solver.finishPenalty(c);
      });
    expect(route?.darts).toHaveLength(3);
    expect(route?.penalty).toBe(Math.min(...best));
  });

  it("scores each bed once per step, and works a route out from those scores", () => {
    let asked = 0;
    const counting = (times: number): HitScorer => {
      const scorer = scorerOf();
      return (hit) => {
        asked++;
        const scored = scorer(hit);
        return { ...scored, hit: { ...scored.hit, score: scored.hit.score * times } };
      };
    };
    const beds = checkoutSolver(REGULATION).targets.length;
    // No three darts take 700, so it tries everything it ever tries.
    const steps = [300, 200].map((upTo, i) => ({ upTo, scorer: counting(i + 2) }));
    expect(findCheckoutAcross(1700, 3, REGULATION, { scorer: counting(4), steps })).toBeNull();
    expect(asked).toBe(3 * beds);
  });

  it("keeps no solver for a scoring that only comes up along a route", () => {
    const board = createBoardGeometry(NO_MODIFIERS);
    const times =
      (factor: number): HitScorer =>
      (hit) => {
        const scored = scorerOf()(hit);
        return { ...scored, hit: { ...scored.hit, score: scored.hit.score * factor } };
      };
    const [inHand, then] = [times(1), times(7)];
    const after = () => ({ scorer: then, steps: [] });
    expect(
      findCheckoutAcross(20 + 7 * 40, 2, board, { scorer: inHand, steps: [], after }),
    ).not.toBeNull();
    expect(checkoutSolver(board, inHand)).toBe(checkoutSolver(board, times(1)));
    expect(checkoutSolver(board, then)).not.toBe(checkoutSolver(board, times(7)));
  });

  it("shares one solver between scorers that score every bed the same", () => {
    const a = checkoutSolver(REGULATION, scorerOf());
    const b = checkoutSolver(REGULATION, (hit) => createPipeline([]).score(hit, {}, OWN));
    expect(a).toBe(b);
    expect(checkoutSolver(REGULATION, scorerOf(make(treblesFinish)))).not.toBe(a);
  });
});
