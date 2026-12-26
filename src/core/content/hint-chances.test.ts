import { describe, expect, it } from "vitest";
import { findCheckoutAcross, type ScoringPlan } from "../ai/checkout";
import { spreadOf } from "../ai/spreads";
import { boardTargets, type Target } from "../ai/targets";
import { createBoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { DartInfo } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import { routePlan } from "../play/play";
import { GAME_CONTENT } from "./game";

/**
 * Whether the checkout hint is good advice: how often a good hand makes the route it shows, against the best
 * route there is with as many darts. The hint goes by fixed preferences (`ai/checkout.ts`) that know the plain
 * board, so a leg that makes the beds worth something else can leave it with plainly poor ones.
 */

const BOARD = createBoardGeometry();
const BEDS = boardTargets(BOARD);
/** How far a good hand's darts scatter, in millimetres. */
const GOOD_HAND = 9;
/** No three darts finish more than this in any leg here. */
const HIGHEST = 340;

const info = (remaining: number, index = 0): DartInfo => ({
  player: 0,
  own: true,
  leg: 0,
  index,
  dartsAllowed: 3,
  remaining,
});

/** What a dart at a bed comes to: its score, whether it can finish, and how the darts after it score. */
interface Outcome {
  readonly score: number;
  readonly canFinish: boolean;
  readonly next: ScoringPlan;
  /** How often a good hand gets just that. */
  readonly chance: number;
}

/** The chances of every route under `plan`. */
function chancesUnder(plan: ScoringPlan) {
  const tables = new Map<ScoringPlan, Map<unknown, readonly Outcome[]>>();
  const outcomes = (now: ScoringPlan, left: number): readonly Outcome[] => {
    const steps = [...now.steps].sort((a, b) => a.upTo - b.upTo);
    const score = steps.find((s) => left <= s.upTo)?.scorer ?? now.scorer;
    const known = tables.get(now) ?? new Map<unknown, readonly Outcome[]>();
    tables.set(now, known);
    const table = known.get(score);
    if (table !== undefined) return table;
    const countedAs = (bed: Hit) => {
      const { hit, canFinish } = score(bed);
      return { score: hit.score, canFinish, next: now.after?.(hit) ?? now };
    };
    const made = BEDS.map((target) => {
      const own = countedAs(target.hit);
      const { hits, shares } = spreadOf(target, GOOD_HAND, BOARD);
      const chance = hits.reduce((sum, hit, i) => {
        const got = countedAs(hit);
        const same =
          got.score === own.score && got.canFinish === own.canFinish && got.next === own.next;
        return sum + (same ? (shares[i] ?? 0) : 0);
      }, 0);
      return { ...own, chance };
    });
    known.set(score, made);
    return made;
  };

  const answers = new Map<ScoringPlan, Map<string, number>>();
  /** The best chance of finishing `left` in exactly `count` darts. */
  const best = (now: ScoringPlan, left: number, count: number): number => {
    const known = answers.get(now) ?? new Map<string, number>();
    answers.set(now, known);
    const key = `${left}:${count}`;
    const answer = known.get(key);
    if (answer !== undefined) return answer;
    const chances = outcomes(now, left).map(({ score, canFinish, next, chance }) => {
      if (count === 1) return canFinish && score === left ? chance : 0;
      return score < left ? chance * best(next, left - score, count - 1) : 0;
    });
    const found = Math.max(...chances);
    known.set(key, found);
    return found;
  };
  const chanceOf = (darts: readonly Target[], from: number): number => {
    let [now, left, chance] = [plan, from, 1];
    for (const { index } of darts) {
      const outcome = outcomes(now, left)[index];
      if (outcome === undefined) throw new Error(`no bed ${index}`);
      chance *= outcome.chance;
      left -= outcome.score;
      now = outcome.next;
    }
    return chance;
  };
  return { chanceOf, best: (left: number, count: number) => best(plan, left, count) };
}

/** The hints for the first dart of a visit that a good hand makes less than half as often as the best route. */
function poorHints(pipeline: EffectPipeline, states: EffectStates) {
  const { chanceOf, best } = chancesUnder(routePlan(pipeline, states, info(501)));
  const poor: string[] = [];
  let shown = 0;
  for (let left = 2; left <= HIGHEST; left++) {
    const route = findCheckoutAcross(left, 3, BOARD, routePlan(pipeline, states, info(left)));
    if (route === null) continue;
    shown++;
    if (chanceOf(route.darts, left) < best(left, route.darts.length) / 2) {
      poor.push(`${left}: ${route.darts.map((d) => d.label).join(" ")}`);
    }
  }
  return { shown, poor };
}

/** A leg with one twist, or none, in the player's first visit or their second. */
const hintsIn = (twist: string | null, numbers = {}, visits = 0) => {
  const pipeline = createPipeline(
    twist === null ? [] : [GAME_CONTENT.createEffect(twist, twist, numbers)],
  );
  const states = pipeline.initialStates();
  const potato = { "hot-potato": { own: visits, rival: 0 } };
  return poorHints(pipeline, visits === 0 ? states : { ...states, ...potato });
};

describe("how many of the checkout hints a good hand makes less than half as often as the best route", () => {
  it("is one on the plain board", () => {
    // T17 S20 Bull is what a good hand should throw. The charts show this one.
    expect(hintsIn(null)).toEqual({ shown: 162, poor: ["121: T20 T15 D8"] });
  });

  /** The most there may be, where a twist leaves more than on the plain board. */
  const MOST: Readonly<Record<string, number>> = {
    // T20 T15 D8 and four like it. The best route makes them all about 7 times in 100.
    "dead-centre": 5,
    // S20 Bull D20 and the like, where two singles and the bull are better: only one dart at a small bed.
    "topsy-turvy": 8,
    "eye-opener": 2,
  };
  const twists = GAME_CONTENT.ofKind("twist").map((d) => d.id);
  it.each(twists.filter((id) => id !== "hot-potato"))("is small under %s", (twist) => {
    const { shown, poor } = hintsIn(twist);
    expect(shown).toBeGreaterThan(120);
    expect(poor.length, poor.join(", ")).toBeLessThanOrEqual(MOST[twist] ?? 1);
  });

  it.each([16, 17, 18, 19, 20])(
    "is small with a hot potato in the %i, and with a cold one",
    (n) => {
      for (const visits of [0, 1]) {
        const { shown, poor } = hintsIn("hot-potato", { segment: n }, visits);
        expect(shown).toBeGreaterThan(150);
        expect(poor.length, poor.join(", ")).toBeLessThanOrEqual(5);
      }
    },
  );
});

/** `plan` with every bed at its usual price, on all of its routes. */
function atUsualPrices({ dear: _, after, ...plan }: ScoringPlan): ScoringPlan {
  return { ...plan, ...(after && { after: (hit: Hit) => atUsualPrices(after(hit)) }) };
}

describe("where the small beds are dearer on the way to a finish", () => {
  const cases = [
    ...[16, 17, 18, 19, 20].flatMap((segment) =>
      [0, 1].map((own) => ({
        twist: "hot-potato",
        numbers: { segment },
        state: { own, rival: 0 },
        index: 0,
      })),
    ),
    { twist: "eye-opener", numbers: {}, state: { open: false }, index: 0 },
    { twist: "eye-opener", numbers: {}, state: { open: false }, index: 1 },
    { twist: "eye-opener", numbers: {}, state: { open: true }, index: 1 },
  ];

  it("many hints are better than at the usual prices, and none is much worse", () => {
    let better = 0;
    for (const { twist, numbers, state, index } of cases) {
      const pipeline = createPipeline([GAME_CONTENT.createEffect(twist, twist, numbers)]);
      const states = { ...pipeline.initialStates(), [twist]: state };
      const { chanceOf } = chancesUnder(routePlan(pipeline, states, info(501, index)));
      for (let left = 2; left <= HIGHEST; left++) {
        const plan = routePlan(pipeline, states, info(left, index));
        for (let darts = 2; darts <= 3 - index; darts++) {
          const route = findCheckoutAcross(left, darts, BOARD, plan);
          const usual = findCheckoutAcross(left, darts, BOARD, atUsualPrices(plan));
          if (route === null || usual === null) continue;
          if (route.darts.length !== usual.darts.length) continue;
          const [now, before] = [chanceOf(route.darts, left), chanceOf(usual.darts, left)];
          const labels = [route, usual].map((r) => r.darts.map((d) => d.label).join(" "));
          const what = `${twist} ${JSON.stringify({ ...numbers, ...state })}, ${left}: ${labels.join(", not ")}`;
          // The bull that opens an eye keeps its price, so a few of those hints go for it a little too soon.
          const opens = twist === "eye-opener" && index === 0;
          expect(now, what).toBeGreaterThan(before * (opens ? 0.6 : 0.85));
          if (now > before + 1e-9) better++;
        }
      }
    }
    expect(better).toBeGreaterThan(450);
  });
});
