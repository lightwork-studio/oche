import { setFlagsFromString } from "node:v8";
import { runInNewContext } from "node:vm";
import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS, scaleRing, setSegmentValue } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import { trebleMultiplier, treblesFinish } from "../content/fixtures";
import type { EffectFactory } from "../content/schema";
import { createPipeline } from "../effects/pipeline";
import { currentLeg, type MatchState, reduce, startMatch } from "../match/match";
import { scoreDart, scoredHit } from "../match/rules";
import { BULL_AIM, NO_AIM } from "../play/conditions";
import { createRng, type Rng } from "../rng";
import { CHECKOUT_BOARDS, findCheckout } from "./checkout";
import {
  bestScoringTarget,
  chooseAim,
  doubleRate,
  type OpponentProfile,
  opponentScatter,
  opponentThrow,
  prepareOpponent,
  scoringAverage,
} from "./opponent";
import { expectedScore, sampleLanding } from "./scatter";

const board = createBoardGeometry();

const WEAK: OpponentProfile = { average: 45, checkoutRate: 0.15 };
const MEDIUM: OpponentProfile = { average: 65, checkoutRate: 0.25 };
const STRONG: OpponentProfile = { average: 90, checkoutRate: 0.38 };

/** A one-player leg from `score`, with `thrown` darts of the first visit already gone as misses. */
function legAt(score: number, thrown = 0): MatchState {
  let { state } = startMatch({ startScore: score, players: 1 });
  for (let i = 0; i < thrown; i++) {
    state = reduce(state, { type: "throw", hit: { ring: "miss", segment: null, score: 0 } }).state;
  }
  return state;
}

/** What hitting the aimed bed of a checkout dart does: a checkout, or a score for a setup dart. */
function aimedOutcome(aim: { route: { darts: readonly unknown[] } | null }) {
  return aim.route?.darts.length === 1 ? "checkout" : "scored";
}

function meanAndStandardError(values: readonly number[]) {
  const mean = values.reduce((a, b) => a + b, 0) / values.length;
  const variance = values.reduce((a, v) => a + (v - mean) ** 2, 0) / (values.length - 1);
  return { mean, se: Math.sqrt(variance / values.length) };
}

/** The points of `count` opening visits from 501, each thrown by the AI through the match. */
function openingVisits(profile: OpponentProfile, count: number, rng: Rng): number[] {
  const totals: number[] = [];
  for (let v = 0; v < count; v++) {
    let state = legAt(501);
    for (let d = 0; d < 3; d++) {
      state = reduce(state, {
        type: "throw",
        hit: opponentThrow(state, board, profile, rng).hit,
      }).state;
    }
    totals.push(501 - (currentLeg(state).scores[0] ?? 501));
  }
  return totals;
}

/** Darts the AI needs to win a one-player leg of 501. */
function dartsToWin(profile: OpponentProfile, rng: Rng): number {
  let state = legAt(501);
  for (let darts = 1; darts <= 1000; darts++) {
    const dart = opponentThrow(state, board, profile, rng);
    state = reduce(state, { type: "throw", hit: dart.hit }).state;
    if (state.winner !== null) return darts;
  }
  throw new Error("the leg did not finish in 1000 darts");
}

describe("opponent calibration", () => {
  const VISITS = 3000;
  const visits = new Map<OpponentProfile, ReturnType<typeof meanAndStandardError>>();
  /** Mean and standard error of the profile's opening visits, simulated once. */
  const result = (p: OpponentProfile) => {
    let r = visits.get(p);
    if (r === undefined) {
      r = meanAndStandardError(openingVisits(p, VISITS, createRng(`visits-${p.average}`)));
      visits.set(p, r);
    }
    return r;
  };

  it("gives a stronger opponent a higher average per visit", () => {
    const [weak, medium, strong] = [WEAK, MEDIUM, STRONG].map(result);
    if (weak === undefined || medium === undefined || strong === undefined) throw new Error();
    // Each gap is more than four standard errors of the difference, so it is not sampling noise.
    expect(medium.mean - weak.mean).toBeGreaterThan(4 * Math.hypot(weak.se, medium.se));
    expect(strong.mean - medium.mean).toBeGreaterThan(4 * Math.hypot(medium.se, strong.se));
  });

  it("averages what the profile states, within sampling error", () => {
    // The tolerance is four standard errors of the simulated mean (2.4 points at most here, with
    // 3000 visits), which a correct mapping exceeds less than once in 10,000 seeds, plus 0.5
    // points for the quadrature that fits σ: against 600,000 sampled darts per profile, the
    // fitted σ gives averages within 0.25 points of the stated ones.
    for (const profile of [WEAK, MEDIUM, STRONG]) {
      const { mean, se } = result(profile);
      expect(Math.abs(mean - profile.average), `average ${profile.average}`).toBeLessThan(
        4 * se + 0.5,
      );
    }
  });

  it("hits the finishing double at the profile's checkout rate", () => {
    const DARTS = 4000;
    for (const profile of [WEAK, MEDIUM, STRONG]) {
      const rng = createRng(`doubles-${profile.checkoutRate}`);
      let hits = 0;
      for (let i = 0; i < DARTS; i++) {
        const dart = opponentThrow(legAt(40), board, profile, rng);
        expect(dart.target.label).toBe("D20");
        expect(dart.sigma).toBe(opponentScatter(profile).finishing);
        if (dart.hit.ring === "double" && dart.hit.segment === 20) hits++;
      }
      const p = profile.checkoutRate;
      // Four standard errors of a binomial share, plus 0.01 for the quadrature.
      const tolerance = 4 * Math.sqrt((p * (1 - p)) / DARTS) + 0.01;
      expect(Math.abs(hits / DARTS - p), `rate ${p}`).toBeLessThan(tolerance);
    }
  });

  it("wins whole legs in fewer darts when stronger", () => {
    const LEGS = 150;
    const darts = [WEAK, STRONG].map((p) => {
      const rng = createRng(`legs-${p.average}`);
      return meanAndStandardError(Array.from({ length: LEGS }, () => dartsToWin(p, rng)));
    });
    const [weak, strong] = darts;
    if (weak === undefined || strong === undefined) throw new Error();
    expect(weak.mean - strong.mean).toBeGreaterThan(4 * Math.hypot(weak.se, strong.se));
  });

  it("fits a narrower σ for better stats", () => {
    const [weak, medium, strong] = [WEAK, MEDIUM, STRONG].map(opponentScatter);
    expect(weak?.scoring).toBeGreaterThan(medium?.scoring ?? 0);
    expect(medium?.scoring).toBeGreaterThan(strong?.scoring ?? 0);
    expect(weak?.finishing).toBeGreaterThan(medium?.finishing ?? 0);
    expect(medium?.finishing).toBeGreaterThan(strong?.finishing ?? 0);
    // The fitted curves step a little with σ, because the quadrature is a fixed point set.
    for (const p of [WEAK, MEDIUM, STRONG]) {
      const s = opponentScatter(p);
      expect(scoringAverage(s.scoring)).toBeCloseTo(p.average, 1);
      expect(doubleRate(s.finishing)).toBeCloseTo(p.checkoutRate, 2);
    }
  });

  it("keeps every fitted σ to the last digit, so saved runs and the balance stay as they are", () => {
    // Some of the ladder's strengths, as bisecting the whole curves fits them.
    expect(opponentScatter({ average: 40, checkoutRate: 0.15 })).toEqual({
      scoring: 39.96198916541288,
      finishing: 18.03531336080159,
    });
    expect(opponentScatter({ average: 54, checkoutRate: 0.23 })).toEqual({
      scoring: 19.247068309937575,
      finishing: 13.043034088687145,
    });
    expect(opponentScatter({ average: 88, checkoutRate: 0.42 })).toEqual({
      scoring: 10.114502877159484,
      finishing: 7.242862925257728,
    });
  });

  it("rejects stats out of reach", () => {
    for (const bad of [
      { average: 180, checkoutRate: 0.3 },
      { average: 0, checkoutRate: 0.3 },
      { average: Number.NaN, checkoutRate: 0.3 },
      { average: 60, checkoutRate: 1 },
      { average: 60, checkoutRate: 0 },
    ]) {
      expect(() => opponentScatter(bad), JSON.stringify(bad)).toThrow(RangeError);
    }
  });
});

describe("opponent aim", () => {
  it("plays for score with T20, or T19 when its scatter makes that score more", () => {
    expect(opponentThrow(legAt(501), board, STRONG, createRng("a")).target.label).toBe("T20");
    const weak = opponentThrow(legAt(501), board, WEAK, createRng("b"));
    expect(weak.mode).toBe("score");
    expect(weak.target.label).toBe("T19");

    // Sampling confirms that T19 is worth more than T20 at the weak profile's σ.
    const sigma = opponentScatter(WEAK).scoring;
    const rng = createRng("t19");
    const sampled = (aim: { x: number; y: number }) =>
      meanAndStandardError(
        Array.from({ length: 40000 }, () => hitTest(sampleLanding(aim, sigma, rng), board).score),
      );
    const t19 = sampled(weak.aim);
    const t20 = sampled({ x: 0, y: 103 });
    expect(t19.mean - t20.mean).toBeGreaterThan(4 * Math.hypot(t19.se, t20.se));
  });

  it("throws at a number it is given instead of its best bed, when it plays for score", () => {
    const scatter = opponentScatter(STRONG);
    const aim = (left: number, favour: number, darts = 3) =>
      chooseAim(left, darts, board, scatter, undefined, favour);
    expect(aim(501, NO_AIM).target.label).toBe("T20");
    for (let n = 1; n <= 20; n++) expect(aim(501, n).target.label).toBe(`T${n}`);
    expect(aim(501, BULL_AIM).target.label).toBe("Bull");
    // Not when it would bust, and not in place of a finish.
    expect(aim(15, 19, 1).target.label).not.toBe("T19");
    expect(aim(40, 5)).toMatchObject({ mode: "checkout", target: { label: "D20" } });
  });

  it("plays for score on what is open, when some numbers score nothing", () => {
    const shut = [20, 19];
    const scorer = (hit: Hit) => {
      const scored = scoredHit(hit);
      return hit.segment !== null && shut.includes(hit.segment)
        ? { ...scored, hit: { ring: "miss" as const, segment: null, score: 0 }, canFinish: false }
        : scored;
    };
    const aim = chooseAim(501, 3, board, opponentScatter(STRONG), scorer);
    expect(aim.mode).toBe("score");
    expect(shut).not.toContain(aim.target.hit.segment);
    expect(aim.target.hit.score).toBeGreaterThan(40);
    // A number it is given that is shut is no use either.
    const given = chooseAim(501, 3, board, opponentScatter(STRONG), scorer, 20);
    expect(given.target.label).toBe(aim.target.label);
  });

  it("aims at the first dart of the solver's route when on a finish", () => {
    for (const [score, thrown] of [
      [170, 0],
      [100, 1],
      [61, 1],
      [32, 2],
    ] as const) {
      const dart = opponentThrow(legAt(score, thrown), board, MEDIUM, createRng(`f${score}`));
      const route = findCheckout(score, 3 - thrown, board);
      expect(dart.mode).toBe("checkout");
      expect(dart.route).toEqual(route);
      expect(dart.target).toEqual(route?.darts[0]);
      expect(dart.aim).toEqual(route?.darts[0]?.aim);
    }
  });

  it("throws setup darts with the scoring σ and the checkout dart with the finishing σ", () => {
    const scatter = opponentScatter(MEDIUM);
    expect(opponentThrow(legAt(100), board, MEDIUM, createRng("s")).sigma).toBe(scatter.scoring);
    expect(opponentThrow(legAt(40), board, MEDIUM, createRng("s")).sigma).toBe(scatter.finishing);
    expect(opponentThrow(legAt(501), board, MEDIUM, createRng("s")).sigma).toBe(scatter.scoring);
  });

  it("sets up a finish for the next visit when the darts left can't finish", () => {
    const scatter = opponentScatter(STRONG);
    for (const score of [100, 101, 120, 61, 3, 170]) {
      const aim = chooseAim(score, 1, board, scatter);
      expect(aim.mode, `${score}`).toBe("setup");
      const left = score - aim.target.hit.score;
      expect(left, `${score}`).toBeGreaterThan(1);
      expect(findCheckout(left, 3, board), `${score}`).toEqual(aim.route);
      expect(aim.route).not.toBeNull();
    }
    // 61 with one dart: T15 leaves 16 for D8.
    expect(chooseAim(61, 1, board, scatter).target.label).toBe("T15");
    // 3 with one dart: S1 leaves 2 for D1.
    expect(chooseAim(3, 1, board, scatter).target.label).toBe("S1");
  });

  it("plays for score on a bogey number", () => {
    const aim = chooseAim(159, 3, board, opponentScatter(STRONG));
    expect(aim.mode).toBe("score");
    expect(aim.target.label).toBe("T20");
  });

  it("never aims at a bed that busts, with 1, 2 or 3 darts left", () => {
    for (const profile of [WEAK, STRONG]) {
      const scatter = opponentScatter(profile);
      for (let dartsLeft = 1; dartsLeft <= 3; dartsLeft++) {
        for (let score = 2; score <= 250; score++) {
          const aim = chooseAim(score, dartsLeft, board, scatter);
          const outcome = scoreDart(score, aim.target.hit).kind;
          const what = `${score} with ${dartsLeft} (${aim.mode} ${aim.target.label})`;
          expect(outcome, what).toBe(aim.mode === "checkout" ? aimedOutcome(aim) : "scored");
        }
      }
    }
    // One dart a visit: 45 can't finish in one, so it sets up 40 instead of busting on T20.
    const aim = chooseAim(45, 1, board, opponentScatter(STRONG));
    expect(aim.mode).toBe("setup");
    expect(aim.target.label).toBe("S5");
  });

  it("rarely busts in legs of one, two or three darts a visit", () => {
    for (const dartsPerVisit of [1, 2, 3]) {
      const rng = createRng(`busts-${dartsPerVisit}`);
      let busts = 0;
      for (let leg = 0; leg < 100; leg++) {
        let { state } = startMatch({ players: 1, dartsPerVisit });
        while (state.winner === null) {
          const remaining = currentLeg(state).scores[0] ?? 0;
          const dart = opponentThrow(state, board, STRONG, rng);
          expect(scoreDart(remaining, dart.target.hit).kind).not.toBe("bust");
          const step = reduce(state, { type: "throw", hit: dart.hit });
          busts += step.events.filter((e) => e.type === "bust").length;
          state = step.state;
        }
      }
      // Only scatter can bust now, a few times per 100 legs. When score mode could aim at a bed
      // that busts, one dart a visit gave over 1,300.
      expect(busts, `${dartsPerVisit} darts a visit`).toBeLessThan(20);
    }
  });

  it("leaves a finish instead of a bogey with the last dart when a nearly as good bed does", () => {
    // The weak player's best bed is T19. From 216 it would leave 159, and T20, nearly as good at
    // that σ, leaves 156 (T20 T20 D18).
    const weak = opponentScatter(WEAK);
    expect(chooseAim(216, 2, board, weak).target.label).toBe("T19");
    expect(chooseAim(216, 1, board, weak).target.label).toBe("T20");
    // A strong player on T20 has no nearly as good treble that leaves a finish from 219 to 229
    // (T19, T18 and T17 leave a bogey or more than 170), so it keeps T20.
    const strong = opponentScatter(STRONG);
    for (const score of [219, 222, 223, 225, 226, 228, 229]) {
      expect(chooseAim(score, 1, board, strong).target.label, `${score}`).toBe("T20");
    }
  });

  it("switches beds only to leave a finish, and only for a small cost", () => {
    let switches = 0;
    for (const profile of [WEAK, MEDIUM, STRONG]) {
      const scatter = opponentScatter(profile);
      const best = bestScoringTarget(board, scatter.scoring);
      for (let score = 62; score <= 400; score++) {
        const aim = chooseAim(score, 1, board, scatter);
        if (aim.mode !== "score" || aim.target === best) continue;
        switches++;
        const what = `${score} at average ${profile.average}`;
        // The best bed would have left a bogey, and the chosen one leaves a finish.
        const bestLeave = score - best.hit.score;
        expect(bestLeave, what).toBeLessThanOrEqual(170);
        expect(findCheckout(bestLeave, 3, board), what).toBeNull();
        expect(findCheckout(score - aim.target.hit.score, 3, board), what).not.toBeNull();
        const cost =
          1 -
          expectedScore(aim.target.aim, aim.sigma, board) /
            expectedScore(best.aim, aim.sigma, board);
        expect(cost, what).toBeLessThanOrEqual(0.1);
      }
    }
    expect(switches).toBeGreaterThan(0);
  });

  it("prepares a profile up front and returns its scatter", () => {
    const profile = { average: 72.5, checkoutRate: 0.31 };
    expect(prepareOpponent(profile, board)).toEqual(opponentScatter(profile));
    expect(() => prepareOpponent({ average: 200, checkoutRate: 0.3 }, board)).toThrow(RangeError);
  });

  it("follows the values of a modified board", () => {
    // T20 worth nothing: the strong player scores elsewhere, and 14 is D20 when 20 is worth 7.
    const zero = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 0));
    const scatter = opponentScatter(STRONG);
    expect(bestScoringTarget(zero, scatter.scoring).segment).not.toBe(20);
    const seven = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 7));
    expect(chooseAim(14, 3, seven, scatter).target.label).toBe("D20");
    expect(chooseAim(14, 3, seven, scatter).target.hit.score).toBe(14);
  });

  it("plays for score when a fractional board leaves no route", () => {
    const board15 = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 1.5));
    const aim = chooseAim(0.5, 3, board15, opponentScatter(STRONG));
    expect(aim.mode).toBe("score");
    expect(aim.route).toBeNull();
  });

  it("plans with the scoring it is given: a treble that may finish, a treble that would bust", () => {
    const OWN = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: 0 };
    const make = (factory: EffectFactory, numbers: Record<string, number> = {}) =>
      factory.create({ id: factory.type, priority: factory.priority, scope: "player", numbers });
    const scatter = opponentScatter(STRONG);

    const finishing = createPipeline([make(treblesFinish)]).scorer({}, OWN);
    expect(chooseAim(60, 1, board, scatter).mode).not.toBe("checkout");
    const out = chooseAim(60, 1, board, scatter, finishing);
    expect([out.mode, out.target.label]).toEqual(["checkout", "T20"]);

    // Trebles × 2: T20 would take 120 off 100, so it plays a bed that doesn't bust.
    const doubled = createPipeline([make(trebleMultiplier, { factor: 2 })]).scorer({}, OWN);
    expect(chooseAim(100, 3, board, scatter).target.label).toBe("T20");
    const aim = chooseAim(100, 3, board, scatter, doubled);
    expect(aim.target.label).not.toBe("T20");
    const counted = doubled(aim.target.hit);
    expect(scoreDart(100, counted.hit, counted.canFinish).kind).not.toBe("bust");
  });

  it("replays exactly from the seed, with the landing point hit-tested", () => {
    const throwAll = (seed: string) => {
      const rng = createRng(seed);
      let state = legAt(501);
      const darts = [];
      while (state.winner === null) {
        const dart = opponentThrow(state, board, MEDIUM, rng);
        expect(dart.hit).toEqual(hitTest(dart.landing, board));
        darts.push(dart);
        state = reduce(state, { type: "throw", hit: dart.hit }).state;
      }
      return darts;
    };
    expect(throwAll("replay")).toEqual(throwAll("replay"));
    expect(throwAll("replay")).not.toEqual(throwAll("other"));
  });

  it("draws the landing point from the RNG around the aim", () => {
    const dart = opponentThrow(legAt(501), board, STRONG, createRng("draw"));
    const expected = sampleLanding(dart.aim, dart.sigma, createRng("draw"));
    expect(dart.landing).toEqual(expected);
  });

  it("refuses to throw when no visit is in play", () => {
    let state = legAt(40);
    state = reduce(state, { type: "throw", hit: hitTest({ x: 0, y: 166 }, board) }).state;
    expect(state.winner).toBe(0);
    expect(() => opponentThrow(state, board, STRONG, createRng("x"))).toThrow();
  });
});

describe("the ranking of the beds", () => {
  it("doesn't hold on to a board whose routes have made room for others", async () => {
    setFlagsFromString("--expose-gc");
    const collect = runInNewContext("gc") as () => void;
    const prepare = (bull: number): WeakRef<object> => {
      const geometry = createBoardGeometry(scaleRing(NO_MODIFIERS, "bull", bull));
      prepareOpponent(MEDIUM, geometry);
      return new WeakRef(geometry);
    };
    const boards = Array.from({ length: CHECKOUT_BOARDS + 2 }, (_, i) => prepare(0.6 + i / 100));
    // A WeakRef made in this turn holds what it refers to until the turn is over.
    await new Promise((done) => setTimeout(done));
    collect();
    expect(boards[0]?.deref()).toBeUndefined();
    expect(boards.at(-1)?.deref()).toBeDefined();
  });
});
