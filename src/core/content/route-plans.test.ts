import { describe, expect, it } from "vitest";
import {
  type CheckoutRoute,
  checkoutSolver,
  findCheckoutAcross,
  finishesFromOne,
  type ScoringPlan,
} from "../ai/checkout";
import type { Target } from "../ai/targets";
import { createBoardGeometry } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { type DartInfo, defineEffect, type Effect } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import { currentLeg, reduce, startMatch } from "../match/match";
import { routePlan } from "../play/play";
import { createRng } from "../rng";
import { GAME_CONTENT } from "./game";
import { PLACEHOLDER_LADDER } from "./ladder";
import { OLD_BUSINESS, quirkEffects, quirkNumbers } from "./old-business";
import { UPGRADE_CONTENT } from "./upgrades";

/**
 * The checkout hint plans a route dart by dart, each scored as the darts before it leave it
 * (`Effect.stateAfter`, `routePlan`, `findCheckoutAcross`). These hold the short cuts of that search
 * against one without any, and every piece of content to what the search asks of it.
 */

const BOARD = createBoardGeometry();
const BEDS = checkoutSolver(BOARD).targets;
const info = (remaining: number, index = 0): DartInfo => ({
  player: 0,
  own: true,
  leg: 0,
  index,
  dartsAllowed: 3,
  remaining,
});

/** Has every dart after one in the bull or the 25 count twice: the one kind that makes beds worth more. */
const opener = (): Effect =>
  defineEffect<boolean>({
    id: "opener",
    priority: 500,
    scope: "everyone",
    initialState: false,
    atBest: true,
    scoreHit: (s, { state }) => (state ? { ...s, hit: { ...s.hit, score: 2 * s.hit.score } } : s),
    stateAfter: ({ ring }, { state }) => state || ring === "bull" || ring === "outer-bull",
    onDartLanded: ({ hit: { ring } }, { state }) =>
      state || ring === "bull" || ring === "outer-bull",
    onVisitEnd: () => false,
  });

/** `states` after the player's darts in `labels`, as the game counts them. */
function thrown(pipeline: EffectPipeline, from: EffectStates, labels: readonly string[]) {
  let { state: match } = startMatch({ players: 2, startScore: 100_001 });
  let states = from;
  labels.forEach((label, index) => {
    const dart = info(100_001, index);
    const bed = BEDS.find((t) => t.label === label);
    if (bed === undefined) throw new Error(`no bed ${label}`);
    const { sources, ...scored } = pipeline.score(bed.hit, states, dart);
    const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
    states = pipeline.afterDart(
      step.events,
      states,
      dart,
      { rng: createRng("r"), owner: 0 },
      sources,
    );
    match = step.state;
  });
  return states;
}

/** Every route there is, and the one of them that is preferred, by the rules in `checkout.ts`. */
function fullSearch(plan: ScoringPlan): (left: number, darts: number) => string | null {
  interface Beds {
    readonly beds: readonly {
      readonly target: Target;
      readonly score: number;
      readonly setup: number;
      readonly rest: () => Plan;
    }[];
    readonly finishes: ReadonlyMap<number, readonly { target: Target; penalty: number }[]>;
  }
  type Plan = (left: number) => Beds;
  const plans = new Map<ScoringPlan, Plan>();
  const planOf = (now: ScoringPlan): Plan => {
    const known = plans.get(now);
    if (known !== undefined) return known;
    const byScorer = new Map<unknown, Beds>();
    const steps = [...now.steps].sort((a, b) => a.upTo - b.upTo);
    const made: Plan = (left) => {
      const scorer = steps.find((s) => left <= s.upTo)?.scorer ?? now.scorer;
      let beds = byScorer.get(scorer);
      if (beds === undefined) {
        const solver = checkoutSolver(BOARD, scorer, false, now.dear);
        const finishes = new Map<number, { target: Target; penalty: number }[]>();
        for (const target of BEDS) {
          const { hit, canFinish } = solver.scored(target);
          const penalty = solver.finishPenalty(target);
          if (canFinish)
            finishes.set(hit.score, [...(finishes.get(hit.score) ?? []), { target, penalty }]);
        }
        beds = {
          finishes,
          beds: BEDS.map((target) => {
            const { hit } = solver.scored(target);
            const rest = () => (now.after === undefined ? made : planOf(now.after(hit)));
            return { target, score: hit.score, setup: solver.setupPenalty(target), rest };
          }),
        };
        byScorer.set(scorer, beds);
      }
      return beds;
    };
    plans.set(now, made);
    return made;
  };

  interface Found {
    readonly darts: readonly Target[];
    readonly penalties: readonly number[];
  }
  const total = ({ penalties }: Found) => penalties.reduce((a, b) => a + b, 0);
  const order = (f: Found) => [total(f), ...f.penalties, ...f.darts.map((t) => t.index)];
  const before = (a: Found, b: Found): boolean => {
    const [x, y] = [order(a), order(b)];
    const at = x.findIndex((v, i) => v !== y[i]);
    return at >= 0 && (x[at] ?? 0) < (y[at] ?? 0);
  };
  const answers = new Map<Plan, Map<string, Found | null>>();
  const best = (now: Plan, left: number, count: number, noBull: boolean): Found | null => {
    const known = answers.get(now) ?? new Map<string, Found | null>();
    answers.set(now, known);
    const key = `${left}:${count}:${noBull}`;
    const answer = known.get(key);
    if (answer !== undefined) return answer;
    const found = search(now, left, count, noBull);
    known.set(key, found);
    return found;
  };
  const search = (now: Plan, left: number, count: number, noBull: boolean): Found | null => {
    const { beds, finishes } = now(left);
    let found: Found | null = null;
    const take = (next: Found) => {
      if (found === null || before(next, found)) found = next;
    };
    if (count === 1) {
      for (const { target, penalty } of finishes.get(left) ?? []) {
        if (!(noBull && target.bed === "bull")) take({ darts: [target], penalties: [penalty] });
      }
      return found;
    }
    const canLeaveOne = now(1).finishes.has(1);
    for (const { target, score, setup, rest } of beds) {
      const after = left - score;
      if (after <= 0 || (after === 1 && !canLeaveOne)) continue;
      const then = best(rest(), after, count - 1, noBull);
      if (then === null) continue;
      take({ darts: [target, ...then.darts], penalties: [setup, ...then.penalties] });
    }
    return found;
  };
  const first = planOf(plan);
  return (left, darts) => {
    for (let count = 1; count <= darts; count++) {
      const route = best(first, left, count, false);
      if (route === null) continue;
      const bull = route.darts.at(-1)?.bed === "bull" && count < darts;
      return labels((bull ? best(first, left, count + 1, true) : null) ?? route);
    }
    return null;
  };
}

const labels = ({ darts }: Pick<CheckoutRoute, "darts">) => darts.map((t) => t.label).join(" ");

const RULES = GAME_CONTENT.ofKind("rule").map((d) => d.id);
const LOADOUTS: readonly (readonly string[])[] = [
  [],
  ["top-shelf-only", "house-rules"],
  ["needle-point", "day-shift", "wild-double"],
  UPGRADE_CONTENT.map((d) => d.id),
];
/** What the player has thrown in the visits before, or in this one, for a rule that goes by it. */
const BEFORE: Readonly<Record<string, readonly (readonly string[])[]>> = {
  "snowed-under": [
    [],
    ["S20", "T20", "S19", "D19", "S16"],
    ["S20", "S20", "S20", "S1", "S5", "S19", "S19", "S16", "S16"],
  ],
  seconded: [[], ["S20"]],
};

/**
 * The states after `darts` in the player's visits before. Snow lies over any number of visits, so its darts go
 * in one by one, as firsts of a visit. A Shanghai has to begin again in each.
 */
function thrownBefore(pipeline: EffectPipeline, darts: readonly string[]): EffectStates {
  const start = pipeline.initialStates();
  const states = darts.reduce((now, label) => thrown(pipeline, now, [label]), start);
  return "shanghai" in start ? { ...states, shanghai: start.shanghai ?? null } : states;
}

describe("the search for a route", () => {
  const cases = [...RULES, "opener"].flatMap((rule) =>
    // Without a state that darts change, more upgrades only make for more of the same.
    LOADOUTS.slice(0, rule in BEFORE || rule === "opener" ? undefined : 2).flatMap((loadout) =>
      (BEFORE[rule] ?? [[]]).map((darts) => ({ rule, loadout, darts })),
    ),
  );
  const setUp = ({ rule, loadout, darts }: (typeof cases)[number], count = (): void => {}) => {
    const own = rule === "opener" ? opener() : GAME_CONTENT.createEffect(rule);
    const { scoreHit = (s) => s } = own;
    const counted: Effect = {
      ...own,
      scoreHit: (s, ctx) => {
        count();
        return scoreHit(s, ctx);
      },
    };
    const pipeline = createPipeline([
      ...loadout.map((id) => GAME_CONTENT.createEffect(id)),
      counted,
    ]);
    return { pipeline, states: thrownBefore(pipeline, darts) };
  };

  it("shows exactly the route that a search of all of them prefers, whatever the leg does", () => {
    let shown = 0;
    for (const at of cases) {
      const { pipeline, states } = setUp(at);
      const full = fullSearch(routePlan(pipeline, states, info(501)));
      for (let left = 2; left <= 180; left++) {
        const plan = routePlan(pipeline, states, info(left));
        for (const darts of [1, 2, 3]) {
          const route = findCheckoutAcross(left, darts, BOARD, plan);
          const what = `${at.rule}, ${at.loadout.length} upgrades, ${at.darts.join(" ")}: ${left}`;
          expect(route === null ? null : labels(route), what).toBe(full(left, darts));
          if (route !== null) shown++;
        }
      }
    }
    expect(shown).toBeGreaterThan(cases.length * 200);
  }, 120_000);

  it("goes on from a score that only the last dart can finish, worth more by its place", () => {
    const last = defineEffect({
      id: "last-dart-double",
      priority: 400,
      scope: "player",
      initialState: null,
      scoresByDart: true,
      scoreHit: (s, { dart: { index, dartsAllowed } }) =>
        index === dartsAllowed - 1 ? { ...s, hit: { ...s.hit, score: 2 * s.hit.score } } : s,
    });
    const pipeline = createPipeline([last, opener()]);
    const states = pipeline.initialStates();
    const full = fullSearch(routePlan(pipeline, states, info(501)));
    const routes = Array.from({ length: 379 }, (_, n) => n + 2).map((left) => {
      const route = findCheckoutAcross(left, 3, BOARD, routePlan(pipeline, states, info(left)));
      const found = route === null ? null : labels(route);
      expect(found, `${left}`).toBe(full(left, 3));
      return found;
    });
    // The bull, then a treble 20 that counts twice, then a double 20 that counts four times.
    expect(routes[50 + 120 + 160 - 2]).not.toBeNull();
  });

  it("scores few enough beds for it to do between two frames, and none far from a finish", () => {
    let scored = 0;
    for (const at of cases) {
      const { pipeline, states } = setUp(at, () => scored++);
      let most = 0;
      for (let left = 2; left <= 501; left += left < 180 ? 1 : 40) {
        scored = 0;
        findCheckoutAcross(left, 3, BOARD, routePlan(pipeline, states, info(left)));
        most = Math.max(most, scored);
        // Out of reach it scores the beds as they are and at their best, and looks no further.
        if (left > 180 && at.loadout.length === 0 && at.rule !== "opener") {
          expect(scored, `${at.rule}: ${left}`).toBeLessThanOrEqual(2 * BEDS.length);
        }
      }
      expect(most, `${at.rule}, ${at.loadout.length} upgrades`).toBeLessThan(8000);
    }
  }, 120_000);
});

describe("the search in the last leg, with either boss of it", () => {
  const ways = PLACEHOLDER_LADDER.legs
    .flatMap(({ waiting }) => (waiting === undefined ? [] : [waiting]))
    .slice(0, -1)
    .reduce<readonly string[][]>(
      (all, waiting) => all.flatMap((met) => waiting.map((id) => [...met, id])),
      [[]],
    );
  /** The last boss with the three rules she brings back, and Enid, whose Seconded is the only one. */
  const legs = [
    ...ways.map((met) => ({ quirk: OLD_BUSINESS, met })),
    { quirk: "seconded", met: [] },
  ];
  const loadouts = [
    UPGRADE_CONTENT.map((d) => d.id),
    // The ones that go by the dart before and by the last dart, whose every state is a plan of its own.
    ["last-gasp", "two-of-a-kind", "down-the-stairs", "through-the-middle", "day-shift"],
  ];

  it("has eight ways to the last boss", () => {
    expect(ways).toHaveLength(8);
  });

  it.each(legs.map((leg) => [[leg.quirk, ...leg.met].join(", "), leg] as const))(
    "finds the route that a search of all of them prefers, and scores few enough beds for it: %s",
    (_, { quirk, met }) => {
      const numbers = quirkNumbers(quirk, met, GAME_CONTENT);
      let scored = 0;
      const counter = defineEffect({
        id: "counter",
        priority: 0,
        scope: "player",
        initialState: null,
        scoreHit: (s) => {
          scored++;
          return s;
        },
      });
      // All from the first round, so that the rival needs no visits here.
      const rules = quirkEffects(quirk, met).map((id) => {
        const from = "from" in (numbers[id] ?? {}) ? { from: 1 } : {};
        return GAME_CONTENT.createEffect(id, id, { ...numbers[id], ...from });
      });
      for (const loadout of loadouts) {
        const upgrades = loadout.map((id) => GAME_CONTENT.createEffect(id));
        const pipeline = createPipeline([...upgrades, ...rules, counter]);
        for (const darts of BEFORE["snowed-under"]?.slice(1) ?? []) {
          const before = thrownBefore(pipeline, darts);
          // After the longer of the two, with a dart owed to the visit.
          const owed = "go-on-then" in before && darts.length > 5;
          const states = owed ? { ...before, "go-on-then": true } : before;
          const full = fullSearch(routePlan(pipeline, states, info(501)));
          const what = `${loadout.length} upgrades, ${darts.length} darts before`;
          for (let left = 2; left <= 501; left += left < 180 ? 7 : 27) {
            scored = 0;
            const route = findCheckoutAcross(
              left,
              3,
              BOARD,
              routePlan(pipeline, states, info(left)),
            );
            expect(scored, `${what}: ${left}`).toBeLessThan(8000);
            if (left <= 180) {
              expect(route === null ? null : labels(route), `${what}: ${left}`).toBe(full(left, 3));
            }
          }
        }
      }
    },
    120_000,
  );
});

describe("a route with the upgrades that count for more far up", () => {
  const CHAIN = ["two-of-a-kind", "down-the-stairs", "through-the-middle"];
  const own = [
    ["house-rules", "top-shelf-only", "brass-barrels", "last-gasp", "due-one", ...CHAIN],
    UPGRADE_CONTENT.map((d) => d.id),
  ];

  /** Whether `route` wins the leg from `left` as it is thrown. */
  const wins = (pipeline: EffectPipeline, left: number, route: CheckoutRoute): boolean => {
    let { state: match } = startMatch({ players: 2, startScore: left });
    let states = pipeline.initialStates();
    for (const [index, { hit }] of route.darts.entries()) {
      const remaining = currentLeg(match).scores[0] ?? 0;
      if (match.winner !== null) return false;
      const canLeaveOne = finishesFromOne(BOARD, pipeline.scorer(states, info(1, index)));
      const dart = { ...info(remaining, index), canLeaveOne };
      const { sources, ...scored } = pipeline.score(hit, states, dart);
      const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
      const env = { rng: createRng("r"), owner: 0 };
      states = pipeline.afterDart(step.events, states, dart, env, sources);
      match = step.state;
    }
    return match.winner === 0;
  };

  // A bonus is held back where it would leave nothing to finish. No route may count on it there.
  it.each([null, "seconded", "snowed-under", "eye-opener", "dead-centre", "hot-potato"])(
    "wins the leg as it is thrown, from any score: %s",
    (rule) => {
      for (const ids of own) {
        const from = rule === "seconded" ? { from: 1 } : {};
        const pipeline = createPipeline([
          ...ids.map((id) => GAME_CONTENT.createEffect(id)),
          ...(rule === null ? [] : [GAME_CONTENT.createEffect(rule, rule, from)]),
        ]);
        let shown = 0;
        for (let left = 2; left <= 400; left += 3) {
          const plan = routePlan(pipeline, pipeline.initialStates(), info(left));
          const route = findCheckoutAcross(left, 3, BOARD, plan);
          if (route === null) continue;
          shown++;
          expect(
            wins(pipeline, left, route),
            `${ids.length} upgrades, ${left}: ${labels(route)}`,
          ).toBe(true);
        }
        expect(shown).toBeGreaterThan(15);
      }
    },
    120_000,
  );
});

describe("every effect of the game", () => {
  const scorers = GAME_CONTENT.all
    .map((d) => d.id)
    .filter((id) => {
      const effect = GAME_CONTENT.createEffect(id);
      return effect.scoreHit !== undefined || effect.scoresAs !== undefined;
    });
  const board = ({ effects, score }: EffectPipeline, states: EffectStates) =>
    BEDS.map(({ hit }: { hit: Hit }) => {
      const scored = score(hit, states, info(effects.length === 0 ? 0 : 400));
      return { score: scored.hit.score, canFinish: scored.canFinish };
    });

  it("says beforehand how a dart changes what the next ones of the visit score", () => {
    const rng = createRng("ahead");
    const label = () => BEDS[rng.int(0, 5)]?.label ?? "";
    for (const id of scorers) {
      const pipeline = createPipeline([GAME_CONTENT.createEffect(id)]);
      for (let i = 0; i < 60; i++) {
        let states = pipeline.initialStates();
        for (let n = rng.int(0, 6); n > 0; n--) states = thrown(pipeline, states, [label()]);
        const darts = [label(), label()];
        let ahead = states;
        for (const [index, name] of darts.entries()) {
          const dart = info(400, index);
          const { hit } = pipeline.score(
            BEDS.find((t) => t.label === name)?.hit as Hit,
            ahead,
            dart,
          );
          ahead = pipeline.statesAfter(ahead, hit, dart);
          const then = thrown(pipeline, states, darts.slice(0, index + 1));
          expect(board(pipeline, ahead), `${id} after ${darts}`).toEqual(board(pipeline, then));
        }
      }
    }
  });

  it("scores no bed more than at its best", () => {
    const rng = createRng("best");
    const planned = scorers.filter((id) => GAME_CONTENT.createEffect(id).stateAfter !== undefined);
    expect(planned).toEqual(expect.arrayContaining(["snowed-under", "seconded", "eye-opener"]));
    for (const id of planned) {
      const pipeline = createPipeline([GAME_CONTENT.createEffect(id)]);
      let states = pipeline.initialStates();
      const best = board(pipeline, pipeline.statesAtBest(states) ?? {});
      for (let i = 0; i < 100; i++) {
        board(pipeline, states).forEach(({ score, canFinish }, bed) => {
          expect(score, id).toBeLessThanOrEqual(best[bed]?.score ?? 0);
          if (canFinish) expect(best[bed]?.canFinish, id).toBe(true);
        });
        states = thrown(pipeline, states, [BEDS[rng.int(0, BEDS.length - 1)]?.label ?? ""]);
      }
    }
  });
});
