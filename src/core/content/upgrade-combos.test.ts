import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { type BoardGeometry, createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { DartInfo, Effect, EffectState } from "../effects/effect";
import { createPipeline, type EffectPipeline, type EffectStates } from "../effects/pipeline";
import {
  currentLeg,
  type Dart,
  type MatchAction,
  matchActions,
  reduce,
  replay,
  startMatch,
} from "../match/match";
import { calmConditions, type OcheConditions } from "../play/conditions";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  startPlay,
  summarizePlay,
} from "../play/play";
import { createRng } from "../rng";
import type { Reward, RewardKind } from "../run/economy";
import { ownedEffects } from "../run/shop";
import { gearEffects } from "../run/style";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { ECONOMY } from "./economy";
import { GAME_CONTENT } from "./game";
import { maxLevel } from "./schema";
import { PLAIN_GEAR, STYLES } from "./styles";
import { UPGRADE_CONTENT } from "./upgrades";

/**
 * The upgrades together: what each pair and set of them makes of the board, the hand, the scores
 * and the gold, in what order, and that no set a case holds breaks a leg or the economy.
 */

type Levels = Readonly<Record<string, number>>;

/** Every effect of a run that owns `ids` at `levels`, set bonuses included. */
const effectsOf = (ids: readonly string[], levels: Levels = {}): Effect[] =>
  ownedEffects({ upgrades: ids, levels }, GAME_CONTENT);
const owning = (ids: readonly string[], levels: Levels = {}): EffectPipeline =>
  createPipeline(effectsOf(ids, levels));

/** Each of `ids` that has levels, at its top. */
const topLevels = (ids: readonly string[]): Levels =>
  Object.fromEntries(
    ids.map((id) => [id, maxLevel(GAME_CONTENT.get(id))] as const).filter(([, l]) => l > 1),
  );

const IDS = UPGRADE_CONTENT.map((d) => d.id);
const PAIRS = IDS.flatMap((a, i) => IDS.slice(i + 1).map((b) => [a, b] as const));

/** `count` sets of four upgrades, the most a case holds, drawn from a fixed seed. */
function randomSets(count: number, seed: string): string[][] {
  const rng = createRng(seed);
  return Array.from({ length: count }, () => {
    const pool = [...IDS];
    return Array.from({ length: PLAIN_GEAR.slots }, () => {
      const [id] = pool.splice(Math.floor(rng.next() * pool.length), 1);
      return id ?? "";
    });
  });
}

/** Every set of up to four of `ids`, the empty one included. */
function subsetsOf(ids: readonly string[]): string[][] {
  const sets: string[][] = [[]];
  for (const id of ids) {
    for (const set of sets.filter((s) => s.length < PLAIN_GEAR.slots)) sets.push([...set, id]);
  }
  return sets;
}

function own(remaining = 501, index = 0): DartInfo {
  return { player: 0, own: true, leg: 0, index, dartsAllowed: 3, remaining };
}

const boardOf = (pipeline: EffectPipeline): BoardGeometry =>
  createBoardGeometry(pipeline.board(NO_MODIFIERS, pipeline.initialStates()));
const hitsOf = (geometry: BoardGeometry): Hit[] =>
  checkoutSolver(geometry).targets.map((t) => t.hit);

const T20: Hit = { ring: "treble", segment: 20, score: 60 };
const S20: Hit = { ring: "single", segment: 20, score: 20 };
const D20: Hit = { ring: "double", segment: 20, score: 40 };
const BULL: Hit = { ring: "bull", segment: null, score: 50 };
const MISS: Hit = { ring: "miss", segment: null, score: 0 };
const OUTER_BULL: Hit = { ring: "outer-bull", segment: null, score: 25 };

const ROUGH: OcheConditions = { ...calmConditions(15_000), spinDegPerS: 14, aimLagMs: 200 };

/** What `base` pays under `pipeline` for `hit`, with the meters at `streak` and `crowd`. */
function rewardOf(
  pipeline: EffectPipeline,
  base: Reward,
  hit: Hit,
  { streak = 0, crowd = 30, gold = 200 } = {},
): Reward {
  const dart = { hit, outcome: "scored", scoreBefore: 501, scoreAfter: 441 } as unknown as Dart;
  return pipeline.reward(base, pipeline.initialStates(), {
    dart,
    visit: null,
    economy: { gold, score: 0, crowd, streak },
  });
}

/**
 * What an upgrade that goes by the darts and visits before remembers when it is about to act. Every
 * other one is ready from its first state on.
 */
const ARMED: Readonly<Record<string, EffectState>> = {
  "two-of-a-kind": 20,
  "down-the-stairs": 25,
  "through-the-middle": 25,
  "same-as-before": 90,
  "answer-back": true,
  "due-one": 3,
  "follow-your-nose": true,
  "go-on-then": true,
  shanghai: ["S20", "D20"],
};

/** The states of `pipeline` with all of its upgrades about to act. */
const armedStates = (pipeline: EffectPipeline): EffectStates => {
  const states = pipeline.initialStates();
  return Object.fromEntries(Object.entries(states).map(([id, s]) => [id, ARMED[id] ?? s]));
};

/**
 * Everything `pipeline` makes of a fixed set of inputs, rounded past floating-point noise. `named` are
 * its effects' IDs by the ones their content has.
 */
function outcomes(pipeline: EffectPipeline, named: (id: string) => string = (id) => id): string {
  const states = Object.fromEntries(
    Object.entries(pipeline.initialStates()).map(([id, s]) => [id, ARMED[named(id)] ?? s]),
  );
  const board = pipeline.board(NO_MODIFIERS, states);
  const hits = [T20, S20, D20, BULL, OUTER_BULL];
  const kinds: RewardKind[] = ["dart", "maximum", "checkout"];
  const all = {
    board,
    hands: [own(501), own(100, 1), own(40, 2)].map((d) =>
      pipeline.throwParams(DEFAULT_THROW_PARAMS, states, d),
    ),
    conditions: pipeline.conditions(ROUGH, states),
    landings: [7, 20, 98, 108, 161, 171].map((y) =>
      pipeline.landing(
        { x: 0, y },
        states,
        own(),
        createRng("landing"),
        createBoardGeometry(board),
      ),
    ),
    scores: [501, 250, 175, 60].flatMap((left) =>
      hits.map((hit) => {
        const { sources: _, ...scored } = pipeline.score(hit, states, own(left, 2));
        return scored;
      }),
    ),
    gold: kinds.flatMap((kind) =>
      hits.map((hit) =>
        rewardOf(pipeline, { kind, gold: 7.5, score: 60 }, hit, { streak: 2, crowd: 80 }),
      ),
    ),
  };
  return JSON.stringify(all, (_, v) => (typeof v === "number" ? Number(v.toFixed(6)) : v));
}

describe("the order the upgrades run in", () => {
  it("is fixed by priority alone: for every pair, swapping their IDs' order changes nothing", () => {
    for (const pair of PAIRS) {
      const effects = effectsOf(pair, topLevels(pair));
      // The same effects under IDs that sort the other way round.
      const flipped = [...effects].sort((a, b) => (a.id < b.id ? 1 : -1));
      const renamed = flipped.map((e, i) => ({
        ...e,
        id: `${String(i).padStart(2, "0")}-${e.id}`,
      }));
      expect(
        outcomes(createPipeline(renamed), (id) => id.slice(3)),
        pair.join(" + "),
      ).toBe(outcomes(createPipeline(effects)));
    }
  });

  it("is the same for sets of four with their set bonuses", () => {
    for (const set of randomSets(200, "order")) {
      const effects = effectsOf(set, topLevels(set));
      const flipped = [...effects].sort((a, b) => (a.id < b.id ? 1 : -1));
      const renamed = flipped.map((e, i) => ({
        ...e,
        id: `${String(i).padStart(2, "0")}-${e.id}`,
      }));
      expect(
        outcomes(createPipeline(renamed), (id) => id.slice(3)),
        set.join(" + "),
      ).toBe(outcomes(createPipeline(effects)));
    }
  });
});

describe("upgrades that touch the same number", () => {
  const width = (ids: string[], ring: "treble" | "double" | "bull" | "outerBull", levels = {}) =>
    owning(ids, levels).board(NO_MODIFIERS, {}).ringScale[ring];

  it("multiply a ring's width, the set bonus included", () => {
    // Two of the Treble Club: ×1.1.
    expect(width(["fat-wire", "old-faithful"], "treble")).toBeCloseTo(1.2 * 1.12 * 1.1, 9);
    expect(width(["fat-wire", "needle-point"], "treble")).toBeCloseTo(1.2 * 0.75 * 1.1, 9);
    expect(width(["old-faithful", "needle-point"], "treble")).toBeCloseTo(1.12 * 0.75 * 1.1, 9);
    expect(width(["wide-lane", "old-faithful"], "double", { "wide-lane": 3 })).toBeCloseTo(
      1.7 * 1.12 * 1.2,
      9,
    );
    expect(width(["bullseye-lens", "old-faithful"], "bull")).toBeCloseTo(1.5 * 1.12, 9);
    expect(width(["dinner-plate", "bullseye-lens"], "outerBull")).toBeCloseTo(1.7 * 1.2 * 1.2, 9);
    expect(width(["dinner-plate", "old-faithful"], "outerBull")).toBeCloseTo(1.7 * 1.12, 9);
  });

  it("multiply a treble's score, rounded once at the end", () => {
    const t20 = (ids: string[], left = 501) => owning(ids).score(T20, {}, own(left)).hit.score;
    expect(t20(["brass-barrels", "top-shelf-only"])).toBe(101);
    expect(t20(["brass-barrels", "needle-point"])).toBe(108);
    expect(t20(["brass-barrels", "fast-start"])).toBe(90);
    expect(t20(["brass-barrels", "fast-start"], 300)).toBe(72);
    expect(t20(["needle-point", "fast-start"])).toBe(113);
    expect(t20(["needle-point", "top-shelf-only"])).toBe(126);
    expect(t20(["top-shelf-only", "fast-start"])).toBe(105);
    // The full Treble Club adds 15%: 217.35.
    expect(t20(["brass-barrels", "needle-point", "top-shelf-only", "fast-start"])).toBe(217);
  });

  it("round a half up, wherever floating point puts the product", () => {
    const worth = (segment: number, ids: string[], levels: Record<string, number> = {}) => {
      const t: Hit = { ring: "treble", segment, score: 3 * segment };
      return owning(ids, levels).score(t, {}, own()).hit.score;
    };
    expect(worth(19, ["brass-barrels", "fast-start"])).toBe(86); // 57 × 1.2 × 1.25 = 85.5
    const barrels = { "brass-barrels": 2 };
    expect(worth(6, ["brass-barrels", "top-shelf-only"], barrels)).toBe(32); // 18 × 1.25 × 1.4 = 31.5
    expect(worth(5, ["needle-point", "top-shelf-only"])).toBe(32); // 15 × 1.5 × 1.4 = 31.5
    // Needle Point with three of its trait that don't touch the score: 60 × 1.5 × 1.15 = 103.5.
    const club = ["needle-point", "fat-wire", "lodestone-tips", "hot-hand"];
    expect(worth(20, club)).toBe(104);
  });

  it("score a treble 5 from the 12 the Friendly Neighbour makes it worth, then multiply", () => {
    const pipeline = owning(["friendly-neighbour", "brass-barrels"]);
    const t5 = hitsOf(boardOf(pipeline)).find((h) => h.ring === "treble" && h.segment === 5);
    expect(t5?.score).toBe(36);
    expect(pipeline.score(t5 as Hit, {}, own()).hit.score).toBe(43);
  });

  it("multiply a single by Top Shelf Only's 40% less and Day Shift's 25% more", () => {
    expect(owning(["top-shelf-only", "day-shift"]).score(S20, {}, own()).hit.score).toBe(15);
  });

  it("score the bulls with Cannonballs and the full Bull Pen together", () => {
    const pen = owning(["cannonballs", "dinner-plate", "bullseye-lens", "house-rules"]);
    expect(pen.score(OUTER_BULL, {}, own()).hit.score).toBe(49);
    expect(pen.score(BULL, {}, own()).hit.score).toBe(65);
    expect(pen.score(OUTER_BULL, {}, own(49)).canFinish).toBe(true);
  });

  it("pull a dart to one ring only: their reaches don't meet", () => {
    const reachOf = (id: string) => GAME_CONTENT.get(id).effect.numbers.reachMm ?? 0;
    // On the widest rings a case can make too, with every style.
    for (const { id: style, gear } of STYLES) {
      for (const set of subsetsOf(["fat-wire", "wide-lane", "dinner-plate", "bullseye-lens"])) {
        for (const ids of [set, [...set.slice(0, 3), "old-faithful"]]) {
          const pipeline = createPipeline([
            ...gearEffects(gear),
            ...effectsOf(ids, topLevels(ids)),
          ]);
          const { outerBull, treble, double } = boardOf(pipeline).rings;
          const what = `${style}: ${ids.join(" + ")}`;
          const fromBull = outerBull.outer + reachOf("plumb-bob");
          expect(fromBull, what).toBeLessThan(treble.inner - reachOf("lodestone-tips"));
          const fromTreble = treble.outer + reachOf("lodestone-tips");
          expect(fromTreble, what).toBeLessThan(double.inner - reachOf("chalk-line"));
        }
      }
    }
  });

  it("multiply the sway down, but never to nothing", () => {
    const hand = (ids: string[], dart: DartInfo, levels = topLevels(ids)) =>
      owning(ids, levels).throwParams(DEFAULT_THROW_PARAMS, {}, dart).sway;
    const base = DEFAULT_THROW_PARAMS.sway;
    // Three of Cool Heads: 15% less on top.
    expect(
      hand(["chalked-fingers", "first-of-the-night", "closing-in"], own(100), {}).amplitudeMm,
    ).toBeCloseTo(base.amplitudeMm * 0.8 * 0.65 * 0.7 * 0.85, 9);
    // A slow pulse and the full Cool Heads both slow the drift.
    const calm = ["slow-pulse", "firm-grip", "deep-lungs", "chalked-fingers"];
    expect(hand(calm, own(), {}).frequencyHz).toBeCloseTo(base.frequencyHz * 0.7 * 0.65, 9);
    for (const set of randomSets(300, "sway")) {
      const { amplitudeMm, frequencyHz } = hand(set, own(40));
      expect(amplitudeMm, set.join(" + ")).toBeGreaterThan(1);
      expect(frequencyHz, set.join(" + ")).toBeGreaterThan(0.1);
    }
  });

  it("add their gold first, and only then double it", () => {
    const dart: Reward = { kind: "dart", gold: 4, score: 60 };
    const gold = (ids: string[], hit = T20, meters = {}) =>
      rewardOf(owning(ids), dart, hit, meters).gold;
    // Two of The Kitty: 1 more a dart. All of it is doubled.
    expect(gold(["silver-service", "golden-arrows"])).toBe((4 + 2 + 1) * 2);
    expect(gold(["tab-runner", "golden-arrows"], T20, { streak: 4 })).toBe((4 + 4 + 1) * 2);
    expect(gold(["crowd-pleaser", "golden-arrows"], T20, { crowd: 80 })).toBe((4 + 2 + 1) * 2);
    // Without the doubling everything adds up.
    expect(gold(["silver-service", "crowd-pleaser"], T20, { crowd: 80 })).toBe(4 + 2 + 2 + 1);
    expect(gold(["pint-money", "bull-market"], BULL)).toBe(4 + 3 + 4 + 1);
    // The full set's 50% comes after what the others add to a checkout.
    const kitty = ["prize-cheque", "tip-jar", "gold-watch", "pint-money"];
    const checkout: Reward = { kind: "checkout", gold: 20, score: 40 };
    expect(rewardOf(owning(kitty), checkout, D20).gold).toBe(98);
    // Golden Arrows leaves the bonuses alone.
    expect(rewardOf(owning(["golden-arrows"]), checkout, D20).gold).toBe(20);
  });

  it("let every bed finish with Wild Double from 10 down, and all but the singles with House Rules", () => {
    const finishes = (left: number, ...ids: string[]) =>
      [T20, D20, BULL, OUTER_BULL, S20].map((h) => owning(ids).score(h, {}, own(left)).canFinish);
    expect(finishes(10, "house-rules")).toEqual([true, true, true, true, false]);
    expect(finishes(10, "wild-double")).toEqual([true, true, true, true, true]);
    expect(finishes(11, "wild-double")).toEqual([false, true, true, false, false]);
    expect(finishes(11, "house-rules", "wild-double")).toEqual([true, true, true, true, false]);
    expect(finishes(10, "house-rules", "wild-double")).toEqual([true, true, true, true, true]);
  });
});

/**
 * The scores up to 701 that `pipeline` can't finish from, however many darts it takes: no bed
 * takes the player to a checkout, or on to a score that can be finished.
 */
function deadEnds(pipeline: EffectPipeline): number[] {
  const states = pipeline.initialStates();
  const hits = hitsOf(boardOf(pipeline));
  // No upgrade scores a dart by what is left but for the limits of Wild Double, Last Gasp, Top Shelf
  // Only, the bonuses of a visit, Day Shift and Fast Start, so each side of them is scored once.
  const limits = [10, 40, 170, 200, 300, 701];
  const scoredAt = limits.map((left) => hits.map((hit) => pipeline.score(hit, states, own(left))));
  const open = new Set<number>();
  const dead: number[] = [];
  for (let left = 2; left <= 701; left++) {
    const scored = scoredAt[limits.findIndex((limit) => left <= limit)] ?? [];
    const ok = scored.some(({ hit, canFinish }) => {
      const after = left - hit.score;
      return hit.score > 0 && (after === 0 ? canFinish : open.has(after));
    });
    if (ok) open.add(left);
    else dead.push(left);
  }
  return dead;
}

describe("Spare Flight with Lucky Bounce", () => {
  /** Throws `hits` for a player alone, from `startScore`, as play counts them. */
  const thrown = (ids: string[], startScore: number, hits: readonly Hit[]) => {
    const pipeline = owning(ids);
    let states = pipeline.initialStates();
    let { state: match } = startMatch({ players: 1, startScore });
    for (const hit of hits) {
      const { current, scores } = currentLeg(match);
      if (current === null) throw new Error("no visit");
      const dart: DartInfo = {
        ...own(scores[0], current.darts.length),
        dartsAllowed: current.dartsAllowed,
      };
      const { sources, ...scored } = pipeline.score(hit, states, dart);
      const step = reduce(match, { type: "throw", hit: scored.hit, rules: scored });
      states = pipeline.afterDart(
        step.events,
        states,
        dart,
        { rng: createRng("pair"), owner: 0 },
        sources,
      );
      match = step.state;
    }
    return { match, states, visits: currentLeg(match).visits };
  };
  const S1: Hit = { ring: "single", segment: 1, score: 1 };
  const D10: Hit = { ring: "double", segment: 10, score: 20 };

  it("gives no dart for a forgiven bust, which scores nothing, and keeps the charge", () => {
    const pair = ["spare-flight", "lucky-bounce"];
    // On 20 with one dart left, a treble 20 busts below 0, a single 20 without a double, and a single
    // 19 leaves 1. Lucky Bounce forgives each, and the visit ends there with nothing added.
    for (const last of [T20, S20, { ring: "single", segment: 19, score: 19 } as const]) {
      const { visits, states } = thrown(pair, 60, [S20, S20, last]);
      expect(visits).toHaveLength(1);
      expect(visits[0]).toMatchObject({ dartsAllowed: 3, scored: 40, bust: null });
      expect(visits[0]?.darts[2]).toMatchObject({ addedDarts: 0, scoreAfter: 20 });
      expect(visits[0]?.darts[2]?.forgiven).not.toBeNull();
      expect(states).toEqual({ "spare-flight": 0, "lucky-bounce": 1 });
    }
    // A last dart that scores still gets the dart, down to 2 left, after a bust forgiven or not.
    const scored = thrown(pair, 60, [S20, S20, S1]);
    expect(currentLeg(scored.match).current).toMatchObject({ dartsAllowed: 4 });
    expect(scored.states).toEqual({ "spare-flight": 1, "lucky-bounce": 0 });
    const both = thrown(pair, 41, [S20, T20, S1, D10]);
    expect(both.match.winner).toBe(0);
    expect(both.visits[0]).toMatchObject({ dartsAllowed: 4, checkout: true });
  });

  it("gives no dart for one that wins on a treble, with House Rules after it in the order", () => {
    const won = thrown(["spare-flight", "house-rules"], 100, [S20, S20, T20]);
    expect(won.match.winner).toBe(0);
    expect(won.visits[0]?.darts[2]?.addedDarts).toBe(0);
  });

  it("replays a leg recorded when a forgiven bust did give a dart as it was", () => {
    const actions: MatchAction[] = [
      { type: "throw", hit: S20 },
      { type: "throw", hit: S20 },
      { type: "throw", hit: T20, rules: { forgiveBust: true, extraDarts: 1 } },
      { type: "throw", hit: D10 },
    ];
    const { state } = replay({ players: 1, startScore: 60 }, actions);
    expect(currentLeg(state).visits[0]).toMatchObject({ dartsAllowed: 4, checkout: true });
    expect(replay({ players: 1, startScore: 60 }, matchActions(state)).state).toEqual(state);
  });
});

describe("the checkout hint with any upgrades", () => {
  it.each(GAME_CONTENT.all.map((def) => def.id))(
    "knows every score where the scoring changes, and between them it never does: %s",
    (id) => {
      const pipeline = createPipeline([GAME_CONTENT.createEffect(id)]);
      const states = id === "shanghai" ? pipeline.initialStates() : armedStates(pipeline);
      const hits = hitsOf(createBoardGeometry());
      const at = (left: number): string =>
        JSON.stringify(
          // Somebody's habit changes what their own darts finish on, not the player's. Some upgrades
          // act on the last dart of a visit only.
          [own(left), own(left, 2), { ...own(left), player: 1, own: false }].flatMap((dart) =>
            hits.map((hit) => {
              const scored = pipeline.score(hit, states, dart);
              return [scored.hit.score, scored.canFinish];
            }),
          ),
        );
      const changes: number[] = [];
      let below = at(1);
      for (let left = 2; left <= 1001; left++) {
        const here = at(left);
        if (here !== below) changes.push(left - 1);
        below = here;
      }
      expect(changes.reverse()).toEqual(pipeline.scoreSteps);
    },
  );

  // With every treble bonus there is, three darts reach from far above the scores where Fast Start
  // and the full Treble Club change what a treble is worth.
  it.each([
    [["needle-point", "brass-barrels", "fast-start", "first-of-the-night"]],
    [["needle-point", "brass-barrels", "fast-start", "top-shelf-only"]],
    [["fast-start", "day-shift", "top-shelf-only", "brass-barrels"]],
    [["fast-start", "day-shift", "wild-double", "needle-point"]],
  ])("is there for every score three darts can finish, and wins when thrown: %s", (ids) => {
    const pipeline = owning(ids);
    const states = pipeline.initialStates();
    const board = boardOf(pipeline);
    const hits = hitsOf(board);
    const scoredAt = (left: number, hit: Hit) => pipeline.score(hit, states, own(left));
    const TOP = 701;
    /** The scores each number of darts can finish from, by trying every bed at every score. */
    const reach: Set<number>[] = [new Set()];
    // Where the single 1 finishes, 1 is a score like any other.
    const least = pipeline.score({ ring: "single", segment: 1, score: 1 }, states, own(1)).canFinish
      ? 1
      : 2;
    for (let darts = 1; darts <= 3; darts++) {
      const before = reach[darts - 1] ?? new Set();
      const now = new Set(before);
      for (let left = least; left <= TOP; left++) {
        const wins = hits.some((h) => {
          const { hit, canFinish } = scoredAt(left, h);
          const after = left - hit.score;
          return after === 0 ? canFinish : before.has(after);
        });
        if (wins) now.add(left);
      }
      reach.push(now);
    }
    const hinted = new Set<number>();
    for (let startScore = 2; startScore <= TOP; startScore++) {
      const config: PlayConfig = {
        board: NO_MODIFIERS,
        throw: DEFAULT_THROW_PARAMS,
        effects: pipeline,
        seats: [HUMAN_SEAT],
        match: { startScore },
        ...DEFAULT_PLAY_TIMING,
      };
      const { checkout } = summarizePlay(startPlay(config, createRng("hint")), config);
      if (checkout === null) continue;
      hinted.add(startScore);
      let left = startScore;
      for (const [i, { label }] of checkout.entries()) {
        const target = checkoutSolver(board).targets.find((t) => t.label === label);
        if (target === undefined) throw new Error(`no bed ${label}`);
        const { hit, canFinish } = scoredAt(left, target.hit);
        left -= hit.score;
        if (i < checkout.length - 1)
          expect(left, `${startScore}: ${label}`).toBeGreaterThanOrEqual(least);
        else expect([left, canFinish], `${startScore}: ${label}`).toEqual([0, true]);
      }
    }
    const wanted = [...(reach[3] ?? [])].filter((left) => left > 1);
    expect([...hinted]).toEqual(wanted.sort((a, b) => a - b));
    // Some of them start above a score where the scoring changes and end below it.
    expect(Math.max(...hinted)).toBeGreaterThan(Math.min(...pipeline.scoreSteps));
  });
});

describe("a leg with any upgrades", () => {
  /** Every set of up to four upgrades that change what a dart scores or finishes. */
  const scoring = UPGRADE_CONTENT.filter((d) =>
    [
      "segment-value",
      "treble-trade",
      "ring-score",
      "early-score",
      "ring-finish",
      "low-finish",
      "bull-bet",
      "last-dart-finish",
      "one-more-dart",
    ].includes(d.effect.type),
  ).map((d) => d.id);
  const subsets = subsetsOf(scoring);

  it("can always be finished", () => {
    expect(subsets.length).toBeGreaterThan(200);
    for (const set of [...subsets, ...randomSets(300, "finish")]) {
      expect(deadEnds(owning(set, topLevels(set))), set.join(" + ")).toEqual([]);
    }
  });

  it("is played on a board whose rings all have room, even with every ring upgrade at its top", () => {
    const wide = ["fat-wire", "wide-lane", "old-faithful", "bullseye-lens"];
    for (const set of [wide, ...randomSets(300, "board")]) {
      const { rings, radius } = boardOf(owning(set, topLevels(set)));
      for (const [name, ring] of Object.entries(rings)) {
        expect(ring.outer - ring.inner, `${set.join(" + ")}: ${name}`).toBeGreaterThan(4);
      }
      // The board stays inside its number ring.
      expect(radius).toBeLessThan(180);
    }
  });

  it("never has a visit without end: eight darts are the most, with all that add any at their top", () => {
    const longest = (ids: string[]): number => {
      const pipeline = owning(ids, topLevels(ids));
      let states = pipeline.initialStates();
      const { ownDarts, dartsPerVisit } = pipeline.match(
        { startScore: 10_000, dartsPerVisit: 3 },
        states,
      );
      const visitDarts = [ownDarts ?? dartsPerVisit];
      let match = startMatch({ players: 1, startScore: 10_000, visitDarts }).state;
      const env = { rng: createRng("visit"), owner: 0 };
      // Every other visit misses, which spends no charge and is owed a dart, and in the next every dart
      // scores, which is when an extra dart is offered.
      for (let i = 0; i < 80; i++) {
        const leg = currentLeg(match);
        const visit = leg.current;
        if (visit === null) throw new Error("no visit");
        const dart: DartInfo = {
          player: 0,
          own: true,
          leg: 0,
          index: visit.darts.length,
          dartsAllowed: visit.dartsAllowed,
          remaining: leg.scores[0] ?? 0,
        };
        const bed = leg.visits.length % 2 === 0 ? MISS : D20;
        const scored = pipeline.score(bed, states, dart);
        const { hit, canFinish, forgiveBust, extraDarts } = scored;
        const rules = { canFinish, forgiveBust, extraDarts };
        const step = reduce(match, { type: "throw", hit, rules });
        states = pipeline.afterDart(step.events, states, dart, env, scored.sources);
        match = step.state;
      }
      return Math.max(...currentLeg(match).visits.map((v) => v.darts.length));
    };
    expect(longest(["fat-wire"])).toBe(3);
    expect(longest(["spare-flight"])).toBe(6);
    expect(longest(["go-on-then"])).toBe(4);
    expect(longest(["one-for-the-road"])).toBe(4);
    const all = ["spare-flight", "go-on-then", "one-for-the-road"];
    expect(longest(all)).toBe(8);
    for (const set of randomSets(40, "visit")) {
      const others = set.filter((id) => !all.includes(id)).slice(0, 1);
      expect(longest([...all, ...others]), others.join()).toBe(8);
    }
  });

  it("pays no dart more than a few times what it pays without, whatever the set", () => {
    // The best a dart does on its own: a bull at the top of the hot streak.
    const best = ECONOMY.hit.gold.bull * (1 + ECONOMY.streak.step * ECONOMY.streak.cap);
    const base: Reward = { kind: "dart", gold: best, score: 50 };
    const meters = { streak: ECONOMY.streak.cap, crowd: 100, gold: 1_000_000 };
    const economy = IDS.filter((id) => GAME_CONTENT.get(id).tags.includes("economy"));
    const sets = subsetsOf(economy).filter((s) => s.length === PLAIN_GEAR.slots);
    let most = 0;
    for (const set of sets) {
      const pipeline = owning(set, topLevels(set));
      for (const hit of [BULL, D20, T20])
        most = Math.max(most, rewardOf(pipeline, base, hit, meters).gold);
      const checkout: Reward = { kind: "checkout", gold: 88, score: 170 };
      expect(rewardOf(pipeline, checkout, D20, meters).gold, set.join(" + ")).toBeLessThan(250);
    }
    expect(most).toBeGreaterThan(best);
    expect(most).toBeLessThanOrEqual(best * 5);
  });
});
