import { describe, expect, it } from "vitest";
import { checkoutSolver, findCheckout } from "../ai/checkout";
import { createBoardGeometry, NO_MODIFIERS, setSegmentValue } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import {
  deepBreath,
  forgiveBust,
  goldMultiplier,
  jitter,
  pullToCentre,
  segmentBounty,
  segmentValue,
  spareDart,
  steadyHand,
  tally,
  trebleMultiplier,
  trebleScore,
  treblesFinish,
  trebleWidth,
} from "../content/fixtures";
import type { EffectFactory } from "../content/schema";
import { type Dart, reduce, startMatch } from "../match/match";
import { calmConditions } from "../play/conditions";
import { createRng } from "../rng";
import type { Reward } from "../run/economy";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { type DartInfo, defineEffect, type Effect, PRIORITY } from "./effect";
import { compareEffects, createPipeline, type EventEnv, NO_EFFECTS, wholeScore } from "./pipeline";

/** Builds a fixture effect with its own ID, numbers and, optionally, priority. */
function make(
  factory: EffectFactory,
  id: string,
  numbers: Record<string, number> = {},
  priority = factory.priority,
): Effect {
  return factory.create({ id, priority, scope: factory.scope, numbers });
}

const treble = (n: number): Hit => ({ ring: "treble", segment: n, score: 3 * n });
const single = (n: number): Hit => ({ ring: "single", segment: n, score: n });

/** The player's first dart of a visit on 501. */
const OWN: DartInfo = { player: 0, own: true, leg: 0, index: 0, dartsAllowed: 3, remaining: 501 };
/** The opponent's first dart of a visit on 501. */
const THEIRS: DartInfo = { ...OWN, player: 1, own: false };
const BOARD = createBoardGeometry();
const ENV: EventEnv = { rng: createRng("effects"), owner: 0 };

/** Every order of a list. */
function orders<T>(list: readonly T[]): T[][] {
  if (list.length <= 1) return [[...list]];
  return list.flatMap((item, i) =>
    orders([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]),
  );
}

describe("effect order", () => {
  it("runs effects by ascending priority, then by ID, whatever order they come in", () => {
    const effects = [
      make(trebleScore, "b-set"),
      make(trebleMultiplier, "z-scale"),
      make(trebleMultiplier, "a-scale"),
      make(deepBreath, "add"),
      make(treblesFinish, "rules"),
    ];
    for (const order of orders(effects)) {
      expect(createPipeline(order).effects.map((e) => e.id)).toEqual([
        "add",
        "a-scale",
        "z-scale",
        "b-set",
        "rules",
      ]);
    }
  });

  it("compares IDs by code unit, not by locale", () => {
    const upper = make(tally, "Z");
    const lower = make(tally, "a");
    expect(compareEffects(upper, lower)).toBeLessThan(0);
    expect(createPipeline([lower, upper]).effects.map((e) => e.id)).toEqual(["Z", "a"]);
  });

  it("rejects effects it can't order or keep apart", () => {
    const one = make(tally, "one");
    expect(() => createPipeline([one, make(tally, "one")])).toThrow(
      /two effects have the ID "one"/,
    );
    expect(() => createPipeline([make(tally, "")])).toThrow(RangeError);
    expect(() => createPipeline([{ ...one, priority: Number.NaN }])).toThrow(/priority/);
    expect(() => createPipeline([{ ...one, priority: Number.POSITIVE_INFINITY }])).toThrow(
      /priority/,
    );
    expect(() => createPipeline([{ ...one, scope: "nobody" as unknown as "player" }])).toThrow(
      /scope/,
    );
    expect(() =>
      createPipeline([{ ...one, initialState: { at: new Date(0) } as unknown as null }]),
    ).toThrow(/plain data/);
  });
});

describe("board effects", () => {
  it("stack: two ring scalers multiply, in either order", () => {
    for (const order of orders([
      make(trebleWidth, "wide", { factor: 1.5 }),
      make(trebleWidth, "wider", { factor: 2 }),
    ])) {
      const m = createPipeline(order).board(NO_MODIFIERS, {});
      expect(m.ringScale.treble).toBe(3);
    }
  });

  it("conflict: of two that set the same segment, the higher priority wins", () => {
    const five = make(segmentValue, "five", { segment: 20, value: 5 }, PRIORITY.set);
    const seven = make(segmentValue, "seven", { segment: 20, value: 7 }, PRIORITY.set + 1);
    expect(createPipeline([seven, five]).board(NO_MODIFIERS, {}).segmentValues[20]).toBe(7);
    const fiveLast = { ...five, priority: PRIORITY.set + 2 };
    expect(createPipeline([seven, fiveLast]).board(NO_MODIFIERS, {}).segmentValues[20]).toBe(5);
  });

  it("conflict: at the same priority, the later ID wins", () => {
    const a = make(segmentValue, "a", { segment: 20, value: 5 });
    const b = make(segmentValue, "b", { segment: 20, value: 7 });
    for (const order of orders([a, b])) {
      expect(createPipeline(order).board(NO_MODIFIERS, {}).segmentValues[20]).toBe(7);
    }
  });

  it("change the player's board, and everyone else's only when they apply to everyone", () => {
    const mine: Effect = { ...make(trebleWidth, "mine", { factor: 1.5 }), scope: "player" };
    const all: Effect = { ...make(trebleWidth, "all", { factor: 2 }), scope: "everyone" };
    const pipeline = createPipeline([mine, all]);
    expect(pipeline.board(NO_MODIFIERS, {}).ringScale.treble).toBe(3);
    expect(pipeline.board(NO_MODIFIERS, {}, true).ringScale.treble).toBe(3);
    expect(pipeline.board(NO_MODIFIERS, {}, false).ringScale.treble).toBe(2);
  });

  it("turn a point the regulation board scores as a single into a treble", () => {
    const point = { x: 0, y: 108 };
    expect(hitTest(point, createBoardGeometry()).ring).toBe("single");
    const m = createPipeline([make(trebleWidth, "wide", { factor: 1.5 })]).board(NO_MODIFIERS, {});
    expect(hitTest(point, createBoardGeometry(m))).toEqual(treble(20));
  });

  it("name the effect that returns a board that can't be built", () => {
    const broken: Effect = {
      id: "broken",
      priority: 0,
      initialState: null,
      modifyBoard: (m) => ({ ...m, rotationDeg: Number.NaN }),
    };
    expect(() => createPipeline([broken]).board(NO_MODIFIERS, {})).toThrow(
      /effect "broken" \(modifyBoard\)/,
    );
  });
});

describe("sway effects", () => {
  it("change the amplitude and the breath budget, adds before scales", () => {
    const p = createPipeline([
      make(steadyHand, "steady", { sway: 0.5 }),
      make(deepBreath, "breath", { ms: 600 }),
    ]).throwParams(DEFAULT_THROW_PARAMS, {}, OWN);
    expect(p.sway.amplitudeMm).toBe(DEFAULT_THROW_PARAMS.sway.amplitudeMm * 0.5);
    expect(p.breathe.budgetMs).toBe(DEFAULT_THROW_PARAMS.breathe.budgetMs + 600);
    expect(p.scatterMm).toBe(DEFAULT_THROW_PARAMS.scatterMm);
    // The input is left as it was.
    expect(DEFAULT_THROW_PARAMS.sway.amplitudeMm).toBe(36);
  });

  it("name the effect that returns parameters the throw can't use", () => {
    const shaky: Effect = {
      id: "shaky",
      priority: 0,
      initialState: null,
      modifySway: (p) => ({ ...p, scatterMm: -1 }),
    };
    expect(() => createPipeline([shaky]).throwParams(DEFAULT_THROW_PARAMS, {}, OWN)).toThrow(
      /effect "shaky" \(modifySway\): release scatter/,
    );
  });
});

describe("condition effects", () => {
  const BASE = calmConditions(15_000);
  const turn = (id: string, degPerS: number, priority: number = PRIORITY.add): Effect => ({
    id,
    priority,
    initialState: null,
    modifyConditions: (c) => ({ ...c, spinDegPerS: c.spinDegPerS + degPerS }),
  });
  const halveTime: Effect = {
    id: "halve",
    priority: PRIORITY.scale,
    initialState: null,
    modifyConditions: (c) => ({ ...c, visitTimeMs: c.visitTimeMs / 2 }),
  };

  it("stack in priority order, each taking what the one before returned", () => {
    const pipeline = createPipeline([halveTime, turn("b", 5), turn("a", 7)]);
    expect(pipeline.conditions(BASE, {})).toEqual({ ...BASE, visitTimeMs: 7500, spinDegPerS: 12 });
    expect(NO_EFFECTS.conditions(BASE, {})).toBe(BASE);
  });

  it("read their own state slot", () => {
    const lag = defineEffect<{ ms: number }>({
      id: "lag",
      priority: 0,
      initialState: { ms: 10 },
      modifyConditions: (c, { state }) => ({ ...c, aimLagMs: c.aimLagMs + state.ms }),
    });
    const pipeline = createPipeline([lag]);
    expect(pipeline.conditions(BASE, {}).aimLagMs).toBe(10);
    expect(pipeline.conditions(BASE, { lag: { ms: 80 } }).aimLagMs).toBe(80);
  });

  it("name the effect that returns conditions play can't use", () => {
    const bad = (id: string, change: Partial<typeof BASE>): Effect => ({
      id,
      priority: 0,
      initialState: null,
      modifyConditions: (c) => ({ ...c, ...change }),
    });
    for (const [id, change, message] of [
      ["no-time", { visitTimeMs: 0 }, /visit time/],
      ["wild-spin", { spinDegPerS: Number.POSITIVE_INFINITY }, /spin/],
      ["negative-lag", { aimLagMs: -1 }, /aim lag/],
      ["too-dark", { flicker: 1.5 }, /flicker/],
    ] as const) {
      expect(() => createPipeline([bad(id, change)]).conditions(BASE, {})).toThrow(
        new RegExp(`effect "${id}" \\(modifyConditions\\).*${message.source}`),
      );
    }
  });
});

describe("match rule effects", () => {
  const RULES = { startScore: 501, dartsPerVisit: 3 };
  const setStart = (id: string, startScore: number, priority: number = PRIORITY.set): Effect => ({
    id,
    priority,
    initialState: null,
    modifyMatch: (r) => ({ ...r, startScore }),
  });
  const addDart: Effect = {
    id: "add-dart",
    priority: PRIORITY.add,
    initialState: null,
    modifyMatch: (r) => ({ ...r, dartsPerVisit: r.dartsPerVisit + 1 }),
  };

  it("set the leg's rules in priority order, the highest priority having the last word", () => {
    expect(NO_EFFECTS.match(RULES, {})).toEqual(RULES);
    const pipeline = createPipeline([setStart("long", 701), addDart, setStart("short", 301, 0)]);
    expect(pipeline.match(RULES, {})).toEqual({ startScore: 701, dartsPerVisit: 4 });
    // Of two at the same priority, the later ID wins.
    expect(createPipeline([setStart("b", 301), setStart("a", 701)]).match(RULES, {})).toEqual({
      startScore: 301,
      dartsPerVisit: 3,
    });
  });

  it("read their own state slot, and can't change the rules they were handed", () => {
    const stated = defineEffect<{ start: number }>({
      id: "stated",
      priority: 0,
      initialState: { start: 401 },
      modifyMatch: (r, { state }) => ({ ...r, startScore: state.start }),
    });
    expect(createPipeline([stated]).match(RULES, {}).startScore).toBe(401);
    expect(createPipeline([stated]).match(RULES, { stated: { start: 901 } }).startScore).toBe(901);
    const meddler: Effect = {
      id: "meddler",
      priority: 0,
      initialState: null,
      modifyMatch: (r) => {
        (r as { startScore: number }).startScore = 2;
        return r;
      },
    };
    expect(() => createPipeline([meddler]).match(RULES, {})).toThrow(/meddler/);
  });

  it("name the effect that returns rules a leg can't be played or saved with", () => {
    for (const [id, rules, message] of [
      ["one", { startScore: 1, dartsPerVisit: 3 }, /start score/],
      ["part", { startScore: 300.5, dartsPerVisit: 3 }, /start score/],
      ["huge", { startScore: 10_001, dartsPerVisit: 3 }, /at most 10000/],
      ["none", { startScore: 501, dartsPerVisit: 0 }, /darts per visit/],
      ["many", { startScore: 501, dartsPerVisit: 10 }, /at most 9/],
      ["nan", { startScore: Number.NaN, dartsPerVisit: 3 }, /start score/],
    ] as const) {
      const bad: Effect = { id, priority: 0, initialState: null, modifyMatch: () => rules };
      expect(() => createPipeline([bad]).match(RULES, {})).toThrow(
        new RegExp(`effect "${id}" \\(modifyMatch\\).*${message.source}`),
      );
    }
  });
});

describe("landing effects", () => {
  it("move the player's dart, but not the opponent's unless they apply to everyone", () => {
    const pipeline = createPipeline([make(pullToCentre, "pull", { share: 0.5 })]);
    const rng = createRng("landing");
    expect(pipeline.landing({ x: 0, y: 206 }, {}, OWN, rng, BOARD)).toEqual({ x: 0, y: 103 });
    expect(pipeline.landing({ x: 0, y: 206 }, {}, THEIRS, rng, BOARD)).toEqual({ x: 0, y: 206 });
    const everyone = createPipeline([
      { ...make(pullToCentre, "pull", { share: 0.5 }), scope: "everyone" },
    ]);
    expect(everyone.landing({ x: 0, y: 206 }, {}, THEIRS, rng, BOARD)).toEqual({ x: 0, y: 103 });
  });

  it("draw randomness only from the rng they are given, so a seed replays them", () => {
    const pipeline = createPipeline([make(jitter, "fog", { mm: 4 })]);
    const land = (seed: string) =>
      pipeline.landing({ x: 0, y: 103 }, {}, OWN, createRng(seed), BOARD);
    expect(land("a")).toEqual(land("a"));
    expect(land("a")).not.toEqual(land("b"));
    const moved = land("a");
    expect(Math.abs(moved.x)).toBeLessThanOrEqual(4);
    expect(Math.abs(moved.y - 103)).toBeLessThanOrEqual(4);
  });
});

describe("scoring effects", () => {
  it("stack: two multipliers multiply, and the score is rounded once, at the end", () => {
    for (const order of orders([
      make(trebleMultiplier, "first", { factor: 1.5 }),
      make(trebleMultiplier, "second", { factor: 1.5 }),
    ])) {
      // T7 is 21: 21 × 1.5 × 1.5 = 47.25 → 47. Rounding after each would give 32 → 48.
      expect(createPipeline(order).score(treble(7), {}, OWN).hit.score).toBe(47);
    }
  });

  it("conflict: a set at a higher priority beats a scale, and the other way round", () => {
    const scale = make(trebleMultiplier, "scale", { factor: 2 });
    const set = make(trebleScore, "set", { score: 30 });
    expect(createPipeline([set, scale]).score(treble(20), {}, OWN).hit.score).toBe(30);
    const early = { ...set, priority: PRIORITY.add };
    expect(createPipeline([early, scale]).score(treble(20), {}, OWN).hit.score).toBe(60);
  });

  it("round every score to a whole number, halves up", () => {
    const half = createPipeline([make(trebleMultiplier, "half", { factor: 1.5 })]);
    expect(half.score(treble(7), {}, OWN).hit).toEqual({ ring: "treble", segment: 7, score: 32 });
    expect(half.score(treble(20), {}, OWN).hit.score).toBe(90);
    expect(half.score(single(7), {}, OWN).hit.score).toBe(7);
    // Without effects too: a fractional board's 4.5 counts as 5.
    const board = createBoardGeometry(setSegmentValue(NO_MODIFIERS, 20, 1.5));
    expect(NO_EFFECTS.score(hitTest({ x: 0, y: 103 }, board), {}, OWN).hit.score).toBe(5);
    expect(wholeScore(-2.5)).toBe(-2);
    // Halves on paper, and just below in floating point. What is really below stays below.
    expect(57 * 1.2 * 1.25).toBeLessThan(85.5);
    expect(wholeScore(57 * 1.2 * 1.25)).toBe(86);
    expect([wholeScore(85.4999), wholeScore(85.49999)]).toEqual([85, 85]);
    expect(Object.is(wholeScore(-0.4), 0)).toBe(true);
  });

  it("apply to the player's darts, and to the opponent's only when they apply to everyone", () => {
    const own = createPipeline([make(trebleMultiplier, "x2", { factor: 2 })]);
    expect(own.score(treble(20), {}, OWN).hit.score).toBe(120);
    expect(own.score(treble(20), {}, THEIRS).hit.score).toBe(60);
    const all = createPipeline([
      { ...make(trebleMultiplier, "x2", { factor: 2 }), scope: "everyone" },
    ]);
    expect(all.score(treble(20), {}, THEIRS).hit.score).toBe(120);
  });

  it("bend the rules of a dart: who may finish, forgiving a bust, darts to add", () => {
    const pipeline = createPipeline([
      make(treblesFinish, "trebles"),
      make(forgiveBust, "forgive", { perLeg: 1 }),
    ]);
    const states = pipeline.initialStates();
    expect(pipeline.score(treble(20), states, OWN)).toEqual({
      hit: treble(20),
      canFinish: true,
      forgiveBust: true,
      extraDarts: 0,
      canLeaveOne: false,
      sources: { forgiveBust: "forgive", extraDarts: [] },
    });
    // Whether 1 may be left comes with the dart, and no effect changes it.
    const leaving = { ...OWN, canLeaveOne: true };
    expect(pipeline.score(single(20), states, leaving).canLeaveOne).toBe(true);
    expect(pipeline.scorer(states, OWN)(single(20)).canLeaveOne).toBe(false);
    expect(pipeline.scorer(states, leaving)(single(20)).canLeaveOne).toBe(true);
    expect(pipeline.score(single(20), states, OWN).canFinish).toBe(false);
    // With its charge spent, the bust is no longer forgiven.
    expect(pipeline.score(single(20), { ...states, forgive: { left: 0 } }, OWN).forgiveBust).toBe(
      false,
    );
  });

  it("name the effect that scores a dart with something that isn't a number", () => {
    const broken: Effect = {
      id: "broken",
      priority: 0,
      initialState: null,
      scoreHit: (s) => ({ ...s, hit: { ...s.hit, score: Number.NaN } }),
    };
    expect(() => createPipeline([broken]).score(treble(20), {}, OWN)).toThrow(
      /effect "broken" \(scoreHit\)/,
    );
    const tooMany: Effect = {
      id: "too-many",
      priority: 0,
      initialState: null,
      scoreHit: (s) => ({ ...s, extraDarts: 0.5 }),
    };
    expect(() => createPipeline([tooMany]).score(treble(20), {}, OWN)).toThrow(/extra darts/);
  });

  it("give the solver a scorer that scores as the pipeline does", () => {
    const pipeline = createPipeline([make(trebleMultiplier, "half", { factor: 1.5 })]);
    const scorer = pipeline.scorer({}, OWN);
    expect(scorer(treble(7))).toEqual(pipeline.score(treble(7), {}, OWN));
  });
});

describe("effect state and events", () => {
  /** The events of one dart, and the dart as it was before. */
  function throwOne(hit: Hit, startScore = 501) {
    const start = startMatch({ startScore }).state;
    return reduce(start, { type: "throw", hit }).events;
  }

  it("starts every effect from its initial state, or from a saved slot", () => {
    const pipeline = createPipeline([
      make(tally, "tally"),
      make(forgiveBust, "forgive", { perLeg: 2 }),
    ]);
    expect(pipeline.initialStates()).toEqual({
      tally: { darts: 0, ownDarts: 0, visits: 0, legs: 0, runs: 0, ended: false },
      forgive: { left: 2 },
    });
    const restored = pipeline.initialStates({ forgive: { left: 1 }, sold: { left: 9 } });
    expect(restored.forgive).toEqual({ left: 1 });
    expect(restored.tally).toEqual(pipeline.initialStates().tally);
    expect(Object.hasOwn(restored, "sold")).toBe(false);
    expect(() => pipeline.initialStates({ forgive: Number.NaN })).toThrow(/finite/);
  });

  it("gives a slotless effect no slot, and refuses one that would need it", () => {
    const wide = { ...make(trebleWidth, "wide", { factor: 1.5 }), slotless: true };
    const pipeline = createPipeline([wide, make(forgiveBust, "forgive", { perLeg: 2 })]);
    // It works, sees no state, and no save has to name it, or can.
    expect(pipeline.initialStates()).toEqual({ forgive: { left: 2 } });
    expect(pipeline.initialStates({ wide: 7 })).toEqual({ forgive: { left: 2 } });
    expect(pipeline.board(NO_MODIFIERS, pipeline.initialStates()).ringScale.treble).toBe(1.5);
    const landed = pipeline.afterDart(
      throwOne(treble(20)),
      pipeline.initialStates(),
      OWN,
      ENV,
      pipeline.score(treble(20), pipeline.initialStates(), OWN).sources,
    );
    expect(Object.keys(landed)).toEqual(["forgive"]);
    for (const needy of [
      { ...wide, initialState: 1 },
      { ...wide, onLegEnd: () => null },
    ]) {
      expect(() => createPipeline([needy])).toThrow(/"wide": a slotless effect keeps no state/);
    }
  });

  it("runs the dart, visit and leg events in order and keeps what they return", () => {
    const pipeline = createPipeline([make(tally, "tally")]);
    let states = pipeline.initialStates();
    let match = startMatch({ startScore: 40, players: 2 }).state;
    for (const [hit, player] of [
      [single(20), 0],
      [single(1), 0],
      [single(1), 0],
      [single(5), 1],
      [single(5), 1],
      [single(5), 1],
      [{ ring: "double", segment: 9, score: 18 } as Hit, 0],
    ] as const) {
      const leg = match.legs[match.legs.length - 1];
      const info: DartInfo = {
        player,
        own: player === 0,
        leg: 0,
        index: leg?.current?.darts.length ?? 0,
        dartsAllowed: 3,
        remaining: leg?.scores[player] ?? 0,
      };
      const step = reduce(match, { type: "throw", hit });
      match = step.state;
      states = pipeline.afterDart(step.events, states, info, ENV);
    }
    expect(match.winner).toBe(0);
    expect(states.tally).toEqual({
      darts: 7,
      ownDarts: 4,
      visits: 3,
      legs: 1,
      runs: 0,
      ended: false,
    });
    states = pipeline.runEnded(pipeline.runStarted(states, ENV), ENV);
    expect(states.tally).toMatchObject({ runs: 1, ended: true });
  });

  it("spends a once-per-leg charge only when the match forgave a bust, and refills it", () => {
    const pipeline = createPipeline([make(forgiveBust, "forgive", { perLeg: 1 })]);
    const states = pipeline.initialStates();
    const plain = pipeline.afterDart(throwOne(single(20)), states, OWN, ENV);
    expect(plain.forgive).toEqual({ left: 1 });

    const scored = pipeline.score(treble(20), states, OWN);
    const start = startMatch({ startScore: 40 }).state;
    const step = reduce(start, {
      type: "throw",
      hit: scored.hit,
      rules: { forgiveBust: scored.forgiveBust },
    });
    const info = { ...OWN, remaining: 40 };
    const spent = pipeline.afterDart(step.events, states, info, ENV, scored.sources);
    expect(spent.forgive).toEqual({ left: 0 });
    // A bust forgiven on another effect's offer (here, none) doesn't spend its charge.
    expect(pipeline.afterDart(step.events, states, info, ENV).forgive).toEqual({ left: 1 });

    const won = reduce(startMatch({ startScore: 40 }).state, {
      type: "throw",
      hit: { ring: "double", segment: 20, score: 40 },
    });
    expect(pipeline.afterDart(won.events, spent, OWN, ENV).forgive).toEqual({ left: 1 });
  });

  it("freezes each state, so a hook that changes the state it was given throws", () => {
    const mutating = defineEffect<{ n: number }>({
      id: "mutating",
      priority: 0,
      initialState: { n: 0 },
      onDartLanded: (_d, { state }) => {
        (state as { n: number }).n++;
        return state;
      },
    });
    const pipeline = createPipeline([mutating]);
    const states = pipeline.initialStates();
    expect(Object.isFrozen(states.mutating)).toBe(true);
    expect(() => pipeline.afterDart(throwOne(single(1)), states, OWN, ENV)).toThrow(
      /effect "mutating" \(onDartLanded\)/,
    );
    expect(states.mutating).toEqual({ n: 0 });
  });

  it("rejects a state that isn't plain JSON-safe data", () => {
    for (const bad of [Number.NaN, undefined, new Map(), { when: new Date(0) }, [() => 1]]) {
      const effect: Effect = {
        id: "bad",
        priority: 0,
        initialState: null,
        onVisitEnd: () => bad as unknown as null,
      };
      const events = reduce(
        reduce(reduce(startMatch().state, { type: "throw", hit: single(1) }).state, {
          type: "throw",
          hit: single(1),
        }).state,
        { type: "throw", hit: single(1) },
      ).events;
      expect(() => createPipeline([effect]).afterDart(events, {}, OWN, ENV)).toThrow(
        /effect "bad" \(onVisitEnd\)/,
      );
    }
  });

  it("keeps the states as they are when no effect has the event", () => {
    const pipeline = createPipeline([make(trebleWidth, "wide", { factor: 2 })]);
    const states = pipeline.initialStates();
    expect(pipeline.afterDart(throwOne(single(1)), states, OWN, ENV)).toBe(states);
    expect(pipeline.runStarted(states, ENV)).toBe(states);
  });

  it("survives a JSON round trip, so a run can save it", () => {
    const pipeline = createPipeline([
      make(tally, "tally"),
      make(forgiveBust, "forgive", { perLeg: 3 }),
    ]);
    const states = pipeline.afterDart(throwOne(single(1)), pipeline.initialStates(), OWN, ENV);
    const copy = JSON.parse(JSON.stringify(states));
    expect(pipeline.initialStates(copy)).toEqual(states);
  });
});

describe("bends offered by more than one effect", () => {
  /** A pipeline and its states, playing one player's darts through the match. */
  function table(effects: readonly Effect[], startScore = 501) {
    const pipeline = createPipeline(effects);
    let states = pipeline.initialStates();
    let match = startMatch({ startScore, players: 1 }).state;
    return {
      get states() {
        return states;
      },
      get match() {
        return match;
      },
      /** Scores `hit`, counts it, runs the events, and returns the counted dart. */
      throw(hit: Hit) {
        const leg = match.legs[match.legs.length - 1];
        const visit = leg?.current;
        if (leg === undefined || visit == null) throw new Error("no visit");
        const info: DartInfo = {
          ...OWN,
          index: visit.darts.length,
          dartsAllowed: visit.dartsAllowed,
          remaining: leg.scores[0] ?? 0,
        };
        const scored = pipeline.score(hit, states, info);
        const step = reduce(match, {
          type: "throw",
          hit: scored.hit,
          rules: {
            canFinish: scored.canFinish,
            forgiveBust: scored.forgiveBust,
            extraDarts: scored.extraDarts,
          },
        });
        match = step.state;
        states = pipeline.afterDart(step.events, states, info, ENV, scored.sources);
        return scored;
      },
    };
  }

  it("spends one forgiving charge per forgiven bust, not one of each copy", () => {
    const t = table(
      [make(forgiveBust, "b", { perLeg: 1 }), make(forgiveBust, "a", { perLeg: 1 })],
      40,
    );
    // Same priority, so "a" runs first and its offer is the one used.
    expect(t.throw(treble(20)).sources.forgiveBust).toBe("a");
    expect([t.states.a, t.states.b]).toEqual([{ left: 0 }, { left: 1 }]);
    expect(t.throw(treble(20)).sources.forgiveBust).toBe("b");
    expect([t.states.a, t.states.b]).toEqual([{ left: 0 }, { left: 0 }]);
    // Both spent: the next bust counts.
    expect(t.throw(treble(20)).forgiveBust).toBe(false);
    expect(t.match.legs[0]?.visits[0]?.bust).toBe("below-zero");
  });

  it("spends nothing for an offer on a dart that didn't bust", () => {
    const t = table([make(forgiveBust, "a", { perLeg: 1 })]);
    expect(t.throw(treble(20)).sources.forgiveBust).toBe("a");
    expect(t.states.a).toEqual({ left: 1 });
  });

  it("adds the darts of two spare-dart copies together, and spends each one's charge", () => {
    const t = table([make(spareDart, "a", { perLeg: 1 }), make(spareDart, "b", { perLeg: 1 })]);
    t.throw(single(1));
    t.throw(single(1));
    const third = t.throw(single(1));
    expect(third.extraDarts).toBe(2);
    expect(third.sources.extraDarts).toEqual([
      ["a", 1],
      ["b", 1],
    ]);
    expect([t.states.a, t.states.b]).toEqual([{ left: 0 }, { left: 0 }]);
    t.throw(single(1));
    t.throw(single(1));
    expect(t.match.legs[0]?.visits[0]?.darts).toHaveLength(5);
  });

  it("takes a bend back from the latest offers first", () => {
    const capOne: Effect = {
      id: "cap",
      priority: PRIORITY.rules + 1,
      initialState: null,
      scoreHit: (s) => ({ ...s, extraDarts: Math.min(1, s.extraDarts), forgiveBust: false }),
    };
    const t = table([
      make(spareDart, "a", { perLeg: 1 }),
      make(spareDart, "b", { perLeg: 1 }),
      make(forgiveBust, "f", { perLeg: 1 }),
      capOne,
    ]);
    t.throw(single(1));
    t.throw(single(1));
    const third = t.throw(single(1));
    expect(third.sources).toEqual({ forgiveBust: null, extraDarts: [["a", 1]] });
    expect([t.states.a, t.states.b]).toEqual([{ left: 0 }, { left: 1 }]);
  });
});

describe("frozen inputs", () => {
  it("hands hooks frozen hits, so a hook can't corrupt the solver's targets or a caller's hit", () => {
    const vandal: Effect = {
      id: "vandal",
      priority: 0,
      initialState: null,
      scoreHit: (s) => {
        (s.hit as { score: number }).score = 999;
        return s;
      },
    };
    const board = createBoardGeometry();
    const solver = checkoutSolver(board);
    const t20 = solver.targets.find((t) => t.label === "T20");
    if (t20 === undefined) throw new Error("no T20");
    expect(Object.isFrozen(t20.hit)).toBe(true);
    expect(() => createPipeline([vandal]).score(t20.hit, {}, OWN)).toThrow(
      /effect "vandal" \(scoreHit\)/,
    );
    expect(t20.hit.score).toBe(60);
    expect(solver.scored(t20).hit.score).toBe(60);
    expect(findCheckout(100, 2, board)?.darts.map((d) => d.label)).toEqual(["T20", "D20"]);
    // A fresh hit from hitTest is copied and frozen before a hook sees it.
    const fresh = hitTest({ x: 0, y: 103 }, board);
    expect(() => createPipeline([vandal]).score(fresh, {}, OWN)).toThrow(/vandal/);
    expect(fresh.score).toBe(60);
  });

  it("falls back to a frozen copy of the initial state when the states have no slot", () => {
    const seen: boolean[] = [];
    const watcher = defineEffect<{ n: number }>({
      id: "watcher",
      priority: 0,
      initialState: { n: 0 },
      scoreHit: (s, { state }) => {
        seen.push(Object.isFrozen(state));
        return s;
      },
    });
    createPipeline([watcher]).score(treble(20), {}, OWN);
    expect(seen).toEqual([true]);
  });
});

describe("scorers and the sway context", () => {
  it("gives the same scorer for the same states and dart, and one scorer without scoring hooks", () => {
    const pipeline = createPipeline([make(trebleMultiplier, "x", { factor: 2 })]);
    const states = pipeline.initialStates();
    expect(pipeline.scorer(states, OWN)).toBe(pipeline.scorer(states, { ...OWN }));
    expect(pipeline.scorer(states, OWN)).not.toBe(pipeline.scorer(states, THEIRS));
    const plain = createPipeline([make(tally, "t")]);
    expect(plain.scorer(plain.initialStates(), OWN)).toBe(plain.scorer({}, THEIRS));
  });

  it("asks whether the next dart can win only for the hooks that want to know", () => {
    const ice: Effect = {
      id: "ice",
      priority: 0,
      initialState: null,
      modifySway: (p, { canWin }) => (canWin() ? { ...p, sway: { ...p.sway, amplitudeMm: 0 } } : p),
    };
    const amplitude = (effects: Effect[], canWin?: () => boolean) =>
      createPipeline(effects).throwParams(DEFAULT_THROW_PARAMS, {}, OWN, canWin).sway.amplitudeMm;
    expect(amplitude([ice], () => true)).toBe(0);
    expect(amplitude([ice], () => false)).toBe(36);
    // Nobody said, so it can't.
    expect(amplitude([ice])).toBe(36);
    const never = (): boolean => {
      throw new Error("asked for nothing");
    };
    expect(amplitude([make(tally, "t")], never)).toBe(36);
  });

  it("lists every score where the scoring changes once, highest first", () => {
    const at = (id: string, ...scoreSteps: number[]): Effect => ({
      id,
      priority: 0,
      initialState: null,
      scoreSteps,
    });
    expect(createPipeline([]).scoreSteps).toEqual([]);
    expect(createPipeline([at("a", 100, 300), at("b", 300, 200)]).scoreSteps).toEqual([
      300, 200, 100,
    ]);
    expect(() => createPipeline([at("a", Number.NaN)])).toThrow(/"a".*score step must be finite/);
  });

  it("tells the sway hooks about the player's next dart", () => {
    // No sway on a dart that could finish on a double.
    const iceInTheVeins: Effect = {
      id: "ice",
      priority: 0,
      initialState: null,
      modifySway: (p, { dart }) =>
        dart !== null && dart.remaining <= 40 && dart.remaining % 2 === 0
          ? { ...p, sway: { ...p.sway, amplitudeMm: 0 } }
          : p,
    };
    const pipeline = createPipeline([iceInTheVeins]);
    const amplitude = (dart: DartInfo | null) =>
      pipeline.throwParams(DEFAULT_THROW_PARAMS, {}, dart).sway.amplitudeMm;
    expect(amplitude({ ...OWN, remaining: 32 })).toBe(0);
    expect(amplitude({ ...OWN, remaining: 33 })).toBe(36);
    expect(amplitude(null)).toBe(36);
  });
});

describe("reward hooks", () => {
  const dartIn = (hit: Hit): Dart => ({
    hit,
    scoreBefore: 501,
    scoreAfter: 501 - hit.score,
    outcome: "scored",
    forgiven: null,
    addedDarts: 0,
  });
  const ctx = (hit: Hit) => ({
    dart: dartIn(hit),
    visit: null,
    economy: { gold: 0, score: 0, crowd: 30, streak: 0 },
  });
  const base: Reward = { kind: "dart", gold: 4, score: 78 };

  it("runs every reward hook in priority order, and rounds the result once to whole numbers", () => {
    const pipeline = createPipeline([
      make(goldMultiplier, "double", { factor: 2 }),
      make(segmentBounty, "bounty", { segment: 20, gold: 0.25 }),
    ]);
    // The bounty adds first, the multiplier then doubles: (4 + 0.25) × 2 = 8.5, rounded to 9.
    expect(pipeline.reward(base, {}, ctx(treble(20)))).toEqual({
      kind: "dart",
      gold: 9,
      score: 78,
    });
    expect(pipeline.reward(base, {}, ctx(treble(19)))).toEqual({
      kind: "dart",
      gold: 8,
      score: 78,
    });
    // Without hooks, a reward is only rounded, and never pays less than nothing.
    expect(
      NO_EFFECTS.reward({ kind: "maximum", gold: 29.6, score: 266.4 }, {}, ctx(treble(20))),
    ).toEqual({ kind: "maximum", gold: 30, score: 266 });
    const fine: Effect = {
      id: "fine",
      priority: 0,
      initialState: null,
      modifyReward: (r) => ({ ...r, gold: r.gold - 100 }),
    };
    expect(createPipeline([fine]).reward(base, {}, ctx(treble(20))).gold).toBe(0);
  });

  it("gives each hook its own state, the dart and the meters", () => {
    const seen: unknown[] = [];
    const spy = defineEffect<{ readonly n: number }>({
      id: "spy",
      priority: 0,
      initialState: { n: 1 },
      modifyReward: (r, c) => {
        seen.push({ state: c.state, ring: c.dart.hit.ring, crowd: c.economy.crowd });
        return r;
      },
    });
    createPipeline([spy]).reward(base, { spy: { n: 7 } }, ctx(treble(20)));
    expect(seen).toEqual([{ state: { n: 7 }, ring: "treble", crowd: 30 }]);
  });

  it("names the effect whose hook breaks a reward, changes its kind or changes its input", () => {
    const broken = (id: string, hook: NonNullable<Effect["modifyReward"]>): Effect => ({
      id,
      priority: 0,
      initialState: null,
      modifyReward: hook,
    });
    const run = (effect: Effect) => () =>
      createPipeline([effect]).reward(base, {}, ctx(treble(20)));
    expect(run(broken("nan", (r) => ({ ...r, gold: Number.NaN })))).toThrow(
      /effect "nan" \(modifyReward\): a reward must be finite/,
    );
    expect(run(broken("kind", (r) => ({ ...r, kind: "checkout" })))).toThrow(
      /effect "kind" \(modifyReward\): a reward hook can't change the kind/,
    );
    expect(
      run(
        broken("mutate", (r) => {
          (r as { gold: number }).gold = 99;
          return r;
        }),
      ),
    ).toThrow(/effect "mutate"/);
  });
});
