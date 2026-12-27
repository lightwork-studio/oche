import { describe, expect, it } from "vitest";
import { checkoutSolver, findCheckout } from "../ai/checkout";
import { type OpponentProfile, opponentThrow } from "../ai/opponent";
import { createBoardGeometry, NO_MODIFIERS, scaleRing } from "../board/geometry";
import { type Hit, hitTest } from "../board/hit-test";
import {
  deepBreath,
  FIXTURE_CONTENT,
  FIXTURE_FACTORIES,
  forgiveBust,
  goldMultiplier,
  pullToCentre,
  spareDart,
  steadyHand,
  tally,
  treblesFinish,
} from "../content/fixtures";
import { loadContent } from "../content/registry";
import type { EffectFactory } from "../content/schema";
import { defineEffect, type Effect } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import { currentLeg, type MatchAction } from "../match/match";
import { scoredHit } from "../match/rules";
import { createRng, type Rng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import {
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayEvent,
  type PlayInput,
  type PlayState,
  PUSH_LIMIT_MM,
  restorePlay,
  type Seat,
  snapshotPlay,
  startPlay,
  stepPlay,
  summarizePlay,
  throwParamsOf,
} from "./play";

const STEP = 1000 / 60;
const GEOMETRY = createBoardGeometry();

/** The player on their own, for the throwing itself. */
function config(overrides: Partial<PlayConfig> = {}): PlayConfig {
  return {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    seats: [HUMAN_SEAT],
    match: {},
    ...DEFAULT_PLAY_TIMING,
    ...overrides,
  };
}

/** The player against the AI, the player starting. */
function versus(overrides: Partial<PlayConfig> = {}): PlayConfig {
  return config({ seats: [HUMAN_SEAT, DEFAULT_OPPONENT], ...overrides });
}

/** A leg driven step by step, recording every event with the time it happened. */
function harness(
  c: PlayConfig = config(),
  seed = "play",
  history: readonly Hit[] = [],
  wallet?: { gold: number; score: number },
) {
  const rng: Rng = createRng(seed);
  let state: PlayState = startPlay(c, rng, history, undefined, wallet);
  const events: PlayEvent[] = [];
  const times: number[] = [];
  const step = (input: Partial<PlayInput> = {}): void => {
    const next = stepPlay(
      state,
      c,
      { aim: null, breathe: false, throw: false, ...input },
      STEP,
      rng,
    );
    state = next.state;
    for (const e of next.events) {
      events.push(e);
      times.push(state.timeMs);
    }
  };
  return {
    get state() {
      return state;
    },
    get summary() {
      return summarizePlay(state, c);
    },
    events,
    /** When each event happened, in milliseconds since the start. */
    times,
    step,
    /** Steps for `ms` with the same input on every step. */
    wait(ms: number, input: Partial<PlayInput> = {}): void {
      for (let t = 0; t < ms - 1e-9; t += STEP) step(input);
    },
    /** Aims at `aim`, throws, and waits until the dart has stuck. */
    throwAt(aim: Vec2): void {
      step({ aim, throw: true });
      this.wait(c.flightMs + STEP);
    },
    /** Steps until `done` holds, failing after `ms`. */
    until(done: () => boolean, ms: number, input: Partial<PlayInput> = {}): void {
      for (let t = 0; t < ms; t += STEP) {
        if (done()) return;
        step(input);
      }
      throw new Error(`still waiting after ${ms} ms`);
    },
  };
}

/** The hit of a bed in the usual notation (`T20`, `S20`, `D16`, `Bull`), at its middle. */
function bed(label: string): { aim: Vec2; hit: Hit } {
  const target = checkoutSolver(GEOMETRY).targets.find((t) => t.label === label);
  if (target === undefined) throw new Error(`no bed ${label}`);
  return { aim: target.aim, hit: target.hit };
}

const hits = (...labels: string[]): Hit[] => labels.map((l) => bed(l).hit);

function profileOf(seat: Seat): OpponentProfile {
  if (seat.kind !== "ai") throw new Error(`${seat.name} isn't the AI`);
  return seat.profile;
}

/** Six visits in: the player to throw on 40, the AI on 321. */
const PLAYER_ON_40 = hits(
  ...["T20", "T20", "T20"],
  ...["S20", "S20", "S20"],
  ...["T20", "T20", "T20"],
  ...["S20", "S20", "S20"],
  ...["T20", "T7", "S20"],
  ...["S20", "S20", "S20"],
);

const T20: Vec2 = { x: 0, y: 103 };
/** A hand without sway or scatter, so a dart lands exactly where it is aimed. */
const STILL = {
  ...DEFAULT_THROW_PARAMS,
  sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
  scatterMm: 0,
};

describe("a leg at the oche", () => {
  it("starts aiming at the centre, on 501, with no darts in the board", () => {
    const h = harness();
    expect(summarizePlay(h.state, config())).toMatchObject({
      phase: "aiming",
      scores: [501],
      player: 0,
      dartsLeft: 3,
      aim: { x: 0, y: 0 },
      darts: [],
    });
  });

  it("follows the aim and keeps it near the board", () => {
    const h = harness();
    h.step({ aim: { x: 12, y: -40 } });
    expect(h.state.aim).toEqual({ x: 12, y: -40 });
    h.step({ aim: null });
    expect(h.state.aim).toEqual({ x: 12, y: -40 });
    h.step({ aim: { x: 0, y: -1000 } });
    expect(h.state.aim.x).toBeCloseTo(0, 9);
    expect(h.state.aim.y).toBeCloseTo(-DEFAULT_PLAY_TIMING.aimLimitMm, 9);
  });

  it("releases a dart at the reticle, flies it, and only scores it when it sticks", () => {
    const h = harness();
    h.wait(500, { aim: T20 });
    const reticle = summarizePlay(h.state, config()).reticle;
    h.step({ aim: T20, throw: true });
    expect(h.state.phase).toBe("flight");
    const [flying] = h.state.darts;
    expect(flying?.stuck).toBe(false);
    expect(h.events).toEqual([{ type: "released", player: 0, dart: flying }]);
    // The reticle moves on in the release step, so the dart leaves from where it is then.
    expect(
      Math.hypot((flying?.reticle.x ?? 0) - reticle.x, (flying?.reticle.y ?? 0) - reticle.y),
    ).toBeLessThan(3);
    expect(flying?.hit).toEqual(hitTest(flying?.landing ?? { x: 0, y: 0 }, GEOMETRY));
    expect(summarizePlay(h.state, config()).scores).toEqual([501]);

    h.wait(DEFAULT_PLAY_TIMING.flightMs - 2 * STEP);
    expect(h.state.phase).toBe("flight");
    expect(summarizePlay(h.state, config()).scores).toEqual([501]);
    h.wait(2 * STEP);
    expect(h.state.phase).toBe("aiming");
    const [stuck] = h.state.darts;
    expect(stuck).toMatchObject({ stuck: true, outcome: "scored", landing: flying?.landing });
    expect(summarizePlay(h.state, config()).scores).toEqual([501 - (flying?.hit.score ?? 0)]);
    expect(h.events.map((e) => e.type)).toEqual(["released", "landed"]);
  });

  it("pushes a dart off the reticle by the throw's own error, and leaves the aim alone", () => {
    const still = config({ throw: STILL });
    const h = harness(still);
    h.wait(300, { aim: T20 });
    h.step({ aim: T20, throw: true, push: { x: 6, y: -20 } });
    const [dart] = h.state.darts;
    expect(dart?.landing.x).toBeCloseTo(T20.x + 6, 6);
    expect(dart?.landing.y).toBeCloseTo(T20.y - 20, 6);
    expect(h.state.aim).toEqual(T20);
  });

  it("throws the same dart with no push as before there was one", () => {
    const [plain, unpushed] = [undefined, { x: 0, y: 0 }].map((push) => {
      const h = harness();
      h.wait(300, { aim: T20 });
      h.step({ aim: T20, throw: true, ...(push && { push }) });
      return h.state.darts;
    });
    expect(unpushed).toEqual(plain);
  });

  it("keeps a push within reach, and refuses one that isn't a number", () => {
    const landing = (push: Vec2): Vec2 | undefined => {
      const h = harness(config({ throw: STILL }));
      h.step({ aim: { x: 0, y: 0 }, throw: true, push });
      return h.state.darts[0]?.landing;
    };
    const far = landing({ x: 0, y: -9000 });
    expect(Math.hypot(far?.x ?? 0, far?.y ?? 0)).toBeCloseTo(PUSH_LIMIT_MM, 6);
    for (const push of [
      { x: Number.NaN, y: 0 },
      { x: 0, y: Number.POSITIVE_INFINITY },
    ])
      expect(() => landing(push)).toThrow(RangeError);
  });

  it("ignores a click while a dart is in the air", () => {
    const h = harness();
    h.step({ aim: T20, throw: true });
    h.step({ aim: T20, throw: true });
    h.wait(DEFAULT_PLAY_TIMING.flightMs - 3 * STEP, { throw: true });
    expect(h.state.phase).toBe("flight");
    expect(h.state.darts).toHaveLength(1);
  });

  it("scores a visit of three darts, holds them in the board, then pulls them out", () => {
    const h = harness();
    for (let i = 0; i < 3; i++) {
      h.wait(300, { aim: T20 });
      h.throwAt(T20);
      expect(h.state.darts).toHaveLength(i + 1);
    }
    const thrown = h.state.darts.reduce((sum, d) => sum + d.hit.score, 0);
    expect(thrown).toBeGreaterThan(0);
    expect(h.state.phase).toBe("visit-over");
    expect(summarizePlay(h.state, config()).scores).toEqual([501 - thrown]);

    // A click during the pause throws nothing.
    h.step({ throw: true });
    h.wait(DEFAULT_PLAY_TIMING.visitPauseMs - 4 * STEP);
    expect(h.state.darts).toHaveLength(3);
    h.wait(4 * STEP);
    expect(h.state.phase).toBe("aiming");
    expect(h.state.darts).toEqual([]);
    expect(h.events.filter((e) => e.type === "cleared")).toHaveLength(1);
    expect(summarizePlay(h.state, config())).toMatchObject({
      scores: [501 - thrown],
      dartsLeft: 3,
    });
  });

  it("gives every visit a new sway and a full breath", () => {
    const h = harness();
    h.wait(300, { breathe: true });
    const firstPattern = h.state.thrower.pattern;
    for (let i = 0; i < 3; i++) h.throwAt(T20);
    h.wait(DEFAULT_PLAY_TIMING.visitPauseMs + STEP);
    expect(h.state.thrower.pattern).not.toEqual(firstPattern);
    expect(h.state.thrower.breath.leftMs).toBe(DEFAULT_THROW_PARAMS.breathe.budgetMs);
  });

  it("damps the reticle while the breathe key is held", () => {
    const still = harness(config(), "breath");
    const held = harness(config(), "breath");
    let freeTravel = 0;
    let heldTravel = 0;
    let lastFree = summarizePlay(still.state, config()).reticle;
    let lastHeld = lastFree;
    for (let i = 0; i < 90; i++) {
      still.step({ aim: T20 });
      held.step({ aim: T20, breathe: true });
      const f = summarizePlay(still.state, config()).reticle;
      const b = summarizePlay(held.state, config()).reticle;
      if (i >= 30) {
        freeTravel += Math.hypot(f.x - lastFree.x, f.y - lastFree.y);
        heldTravel += Math.hypot(b.x - lastHeld.x, b.y - lastHeld.y);
      }
      lastFree = f;
      lastHeld = b;
    }
    expect(held.state.thrower.breath.steadiness).toBe(1);
    expect(heldTravel).toBeLessThan(freeTravel * 0.5);
  });

  it("ends a visit early on a bust and puts the score back", () => {
    const h = harness(config({ throw: STILL, match: { startScore: 41 } }));
    h.throwAt({ x: 0, y: 75 });
    expect(h.state.darts[0]).toMatchObject({ hit: { score: 20 }, outcome: "scored" });
    h.throwAt(T20);
    expect(h.state.darts[1]).toMatchObject({ hit: { ring: "treble", score: 60 }, outcome: "bust" });
    expect(h.state.phase).toBe("visit-over");
    expect(summarizePlay(h.state, config()).scores).toEqual([41]);
  });

  it("ends the leg after a checkout and holds the result until a rematch", () => {
    // From 2, the double 1 checks out.
    const c = config({ throw: STILL, match: { startScore: 2 } });
    const h = harness(c);
    const double1 = {
      x: 166 * Math.sin((18 * Math.PI) / 180),
      y: 166 * Math.cos((18 * Math.PI) / 180),
    };
    h.throwAt(double1);
    expect(h.state.darts[0]).toMatchObject({
      hit: { ring: "double", segment: 1 },
      outcome: "checkout",
    });
    expect(h.state.phase).toBe("visit-over");
    expect(h.state.match.winner).toBe(0);
    const landed = h.events.find((e) => e.type === "landed");
    expect(landed?.type === "landed" && landed.match.map((e) => e.type)).toContain("legWon");

    // Clicking after the checkout throws nothing, however long the result stands.
    h.step({ throw: true });
    expect(h.state.darts).toHaveLength(1);
    h.wait(c.visitPauseMs + STEP);
    expect(h.state.phase).toBe("leg-over");
    h.wait(5000, { throw: true });
    expect(h.state.phase).toBe("leg-over");
    expect(h.state.darts).toHaveLength(1);
    expect(h.state.match.winner).toBe(0);
    h.step({ rematch: true });
    expect(h.summary).toMatchObject({ scores: [2], darts: [], phase: "aiming", legsWon: [1] });

    // The second click of a double click on the rematch button throws nothing, and neither does
    // any click for the guard's time. After that a click throws again.
    h.wait(c.rematchGuardMs - 2 * STEP, { throw: true });
    expect(h.state.darts).toEqual([]);
    h.wait(2 * STEP);
    h.step({ aim: double1, throw: true });
    expect(h.state.phase).toBe("flight");
  });

  it("guards a rematch for as long as a slow double click on Windows takes", () => {
    // Windows' default double-click time is 500 ms.
    expect(DEFAULT_PLAY_TIMING.rematchGuardMs).toBe(500);
    const c = config({ throw: STILL, match: { startScore: 2 } });
    const h = harness(c);
    const double1 = {
      x: 166 * Math.sin((18 * Math.PI) / 180),
      y: 166 * Math.cos((18 * Math.PI) / 180),
    };
    h.throwAt(double1);
    h.wait(c.visitPauseMs + STEP);
    h.step({ rematch: true });
    // A second click 470 ms after the first throws nothing, and one after 500 ms does.
    h.wait(450);
    h.step({ aim: double1, throw: true });
    expect(h.state).toMatchObject({ phase: "aiming", darts: [] });
    h.wait(50);
    h.step({ aim: double1, throw: true });
    expect(h.state.phase).toBe("flight");
  });

  it("replays exactly from the seed and the inputs", () => {
    const play = (seed: string) => {
      const h = harness(config(), seed);
      h.wait(400, { aim: T20 });
      h.throwAt({ x: -20, y: 98 });
      h.wait(250, { aim: T20, breathe: true });
      h.throwAt(T20);
      return summarizePlay(h.state, config());
    };
    expect(play("same")).toEqual(play("same"));
    expect(play("same")).not.toEqual(play("different"));
  });

  it("rejects configs it can't use", () => {
    const start =
      (c: PlayConfig, history: Hit[] = []) =>
      () =>
        startPlay(c, createRng("1"), history);
    expect(start(config({ flightMs: -1 }))).toThrow(RangeError);
    expect(start(config({ aimLimitMm: Number.NaN }))).toThrow(RangeError);
    expect(start(config({ opponentBeatMs: -1 }))).toThrow(/opponent beat/);
    expect(start(config({ rematchGuardMs: Number.NaN }))).toThrow(/rematch guard/);
    expect(start(config({ visitTimeMs: 0 }))).toThrow(/visit time/);
    expect(start(config({ visitTimeMs: Number.POSITIVE_INFINITY }))).toThrow(/visit time/);
    expect(start(config({ seats: [] }))).toThrow(/seat/);
    // A history that stops partway through a visit would leave darts nobody sees in the board.
    expect(start(versus(), hits("T20"))).toThrow(/finished visit/);
    const h = harness();
    expect(() => h.step({ aim: { x: Number.POSITIVE_INFINITY, y: 0 } })).toThrow(RangeError);
  });
});

describe("the sway assist", () => {
  const offsets = (swayLeft?: number) => {
    const c = config({ throw: { ...DEFAULT_THROW_PARAMS, scatterMm: 0 } });
    const h = harness(c, "sway");
    const seen: number[] = [];
    for (let i = 0; i < 240; i++) {
      h.step({ aim: { x: 0, y: 0 }, ...(swayLeft === undefined ? {} : { swayLeft }) });
      const { reticle } = summarizePlay(h.state, c, swayLeft);
      seen.push(Math.hypot(reticle.x, reticle.y));
    }
    h.step({ aim: { x: 0, y: 0 }, throw: true, ...(swayLeft === undefined ? {} : { swayLeft }) });
    return { seen, state: h.state };
  };

  it("leaves a share of the sway, where the reticle shows and where the dart lands", () => {
    const plain = offsets();
    const steady = offsets(0.25);
    expect(Math.max(...plain.seen)).toBeGreaterThan(20);
    steady.seen.forEach((away, i) => {
      expect(away).toBeCloseTo((plain.seen[i] ?? 0) * 0.25, 9);
    });
    const [far] = plain.state.darts;
    const [near] = steady.state.darts;
    expect(near?.landing.x).toBeCloseTo((far?.landing.x ?? 0) * 0.25, 9);
    expect(near?.landing.y).toBeCloseTo((far?.landing.y ?? 0) * 0.25, 9);
  });

  it("is no part of the leg: nothing in its state or its save tells of it", () => {
    const plain = offsets(1);
    const steady = offsets(0.25);
    expect(offsets().state).toEqual(plain.state);
    const { darts: _, ...rest } = snapshotPlay(steady.state);
    const { darts: __, ...before } = snapshotPlay(plain.state);
    expect(rest).toEqual(before);
  });
});

describe("a leg against the AI", () => {
  it("alternates visits: the AI's darts fly and stick like the player's, then it's the player's turn", () => {
    const c = versus();
    const h = harness(c, "versus");
    expect(h.summary).toMatchObject({
      seats: [
        { kind: "human", name: "You" },
        { kind: "ai", name: DEFAULT_OPPONENT.name },
      ],
      scores: [501, 501],
      player: 0,
      turn: 0,
    });
    for (let i = 0; i < 3; i++) h.throwAt(T20);
    const mine = h.state.darts.reduce((n, d) => n + d.hit.score, 0);
    expect(h.state.phase).toBe("visit-over");
    // The player's darts stay on show until they are pulled out, and then it is the AI's visit.
    expect(h.summary).toMatchObject({ turn: 0, player: 1 });
    h.wait(c.visitPauseMs + STEP);
    expect(h.summary).toMatchObject({ phase: "aiming", turn: 1, player: 1, darts: [] });

    // The AI's visit: the player's clicks change nothing.
    const before = h.events.length;
    h.until(() => h.state.phase === "visit-over", 10_000, { aim: T20, throw: true });
    const theirs = h.events.slice(before);
    expect(theirs.map((e) => e.type)).toEqual([
      "released",
      "landed",
      "released",
      "landed",
      "released",
      "landed",
    ]);
    for (const e of theirs) if (e.type === "released") expect(e.player).toBe(1);
    expect(h.state.darts).toHaveLength(3);
    expect(h.state.darts.every((d) => d.stuck && !d.timedOut)).toBe(true);
    const scored = h.state.darts.reduce((n, d) => n + d.hit.score, 0);
    expect(h.summary.scores).toEqual([501 - mine, 501 - scored]);

    h.wait(c.visitPauseMs + STEP);
    expect(h.summary).toMatchObject({ phase: "aiming", turn: 0, player: 0, darts: [] });
    expect(h.state.thrower.breath.leftMs).toBe(c.throw.breathe.budgetMs);
  });

  it("throws the AI's darts where opponentThrow puts them, from the same seed", () => {
    const c = versus();
    // The player's visit is in the history, so the AI throws first.
    const h = harness(c, "aim", hits("S1", "S1", "S1"));
    const rng = createRng("aim");
    // startPlay draws the player's first sway pattern first.
    startPlay(c, rng, hits("S1", "S1", "S1"));
    const expected = opponentThrow(h.state.match, GEOMETRY, profileOf(DEFAULT_OPPONENT), rng);
    h.until(() => h.state.phase === "flight", 2000);
    const [dart] = h.state.darts;
    expect(dart?.landing).toEqual(expected.landing);
    expect(dart?.reticle).toEqual(expected.aim);
    expect(dart?.hit).toEqual(hitTest(expected.landing, GEOMETRY));
  });

  it("paces the AI: a beat before each dart, then the flight", () => {
    const c = versus({ opponentBeatMs: 500 });
    const h = harness(c, "pace", hits("S1", "S1", "S1"));
    h.until(() => h.state.phase === "visit-over", 10_000);
    const released = h.times.filter((_, i) => h.events[i]?.type === "released");
    const landed = h.times.filter((_, i) => h.events[i]?.type === "landed");
    expect(released).toHaveLength(3);
    // Each dart waits out the beat from the moment the AI is ready to throw.
    expect(released[0]).toBeCloseTo(500, -2);
    for (let i = 0; i < 3; i++) {
      expect((landed[i] ?? 0) - (released[i] ?? 0)).toBeCloseTo(c.flightMs, -2);
      if (i > 0) expect((released[i] ?? 0) - (landed[i - 1] ?? 0)).toBeCloseTo(500, -2);
    }
  });

  it("plays a leg to a win for the AI when the player never throws", () => {
    const c = versus({ visitTimeMs: 500 });
    const h = harness(c, "idle");
    h.until(() => h.state.phase === "leg-over", 600_000);
    expect(h.state.match.winner).toBe(1);
    expect(h.events.filter((e) => e.type === "legOver")).toEqual([{ type: "legOver", winner: 1 }]);
    const { result, scores, legsWon } = h.summary;
    expect(scores[0]).toBe(501);
    expect(scores[1]).toBe(0);
    expect(legsWon).toEqual([0, 1]);
    expect(result?.winner).toBe(1);
    // Every visit of the player's timed out: three misses each.
    const timedOut = h.events.filter((e) => e.type === "timedOut");
    expect(timedOut.length).toBeGreaterThan(5);
    expect(result?.stats[0]).toEqual({
      darts: timedOut.length * 3,
      scored: 0,
      average: 0,
      checkout: null,
    });
    const ai = result?.stats[1];
    expect(ai?.scored).toBe(501);
    expect(ai?.average).toBeCloseTo((501 / (ai?.darts ?? 1)) * 3, 9);
    expect(ai?.checkout).toBeGreaterThan(1);
  });

  it("ends the leg when the player checks out, and the rematch has the AI starting", () => {
    const c = versus({ throw: STILL });
    const h = harness(c, "checkout", PLAYER_ON_40);
    expect(h.summary).toMatchObject({ scores: [40, 321], turn: 0, phase: "aiming" });
    expect(h.summary.checkout?.map((d) => d.label)).toEqual(["D20"]);

    h.throwAt(bed("D20").aim);
    expect(h.state.darts[0]?.outcome).toBe("checkout");
    expect(h.summary).toMatchObject({ phase: "visit-over", scores: [0, 321], result: null });
    h.wait(c.visitPauseMs + STEP);
    expect(h.summary).toMatchObject({
      phase: "leg-over",
      legsWon: [1, 0],
      timer: null,
      checkout: null,
      result: {
        winner: 0,
        stats: [
          { darts: 10, scored: 501, average: (501 / 10) * 3, checkout: 40 },
          { darts: 9, scored: 180, average: 60, checkout: null },
        ],
      },
    });
    // The darts stay in the board behind the result.
    expect(h.state.darts).toHaveLength(1);

    h.step({ rematch: true });
    expect(h.events.slice(-2)).toEqual([{ type: "cleared" }, { type: "rematch", starter: 1 }]);
    expect(h.summary).toMatchObject({
      phase: "aiming",
      scores: [501, 501],
      player: 1,
      turn: 1,
      darts: [],
      result: null,
      legsWon: [1, 0],
    });
    expect(currentLeg(h.state.match).starter).toBe(1);
    h.until(() => h.state.phase === "flight", 2000);
    expect(h.events.at(-1)).toMatchObject({ type: "released", player: 1 });
  });

  it("starts in the result when the history already won the leg", () => {
    const h = harness(versus(), "won", [...PLAYER_ON_40, bed("D20").hit]);
    expect(h.summary).toMatchObject({ phase: "leg-over", result: { winner: 0 }, legsWon: [1, 0] });
  });

  it("shows the checkout route for the player throwing, with the darts they have left", () => {
    const c = versus({ throw: STILL });
    const labels = (route: { darts: readonly { label: string }[] } | null) =>
      route?.darts.map((d) => d.label) ?? null;
    // Two visits of 180 leave 141, with three darts: T20 T19 D12.
    const h = harness(
      c,
      "route",
      hits(
        ...Array(3).fill("T20"),
        ...Array(3).fill("S1"),
        ...Array(3).fill("T20"),
        ...Array(3).fill("S1"),
      ),
    );
    expect(h.summary.scores).toEqual([141, 495]);
    expect(h.summary.checkout?.map((d) => d.label)).toEqual(["T20", "T19", "D12"]);
    expect(h.summary.checkout?.map((d) => d.aim)).toEqual(
      ["T20", "T19", "D12"].map((l) => bed(l).aim),
    );
    // A dart in the air hasn't counted yet, so the route stands until it sticks.
    h.step({ aim: bed("T20").aim, throw: true });
    expect(h.summary.checkout?.map((d) => d.label)).toEqual(["T20", "T19", "D12"]);
    h.wait(c.flightMs + STEP);
    // 81 with two darts left.
    expect(h.summary.scores[0]).toBe(81);
    expect(h.summary.checkout?.map((d) => d.label)).toEqual(labels(findCheckout(81, 2, GEOMETRY)));
    expect(h.summary.checkout).not.toBeNull();
    // On 501 there is no route.
    expect(harness(c, "open").summary.checkout).toBeNull();
  });
});

describe("the visit timer", () => {
  const timed = (visitTimeMs: number, seats: readonly Seat[] = [HUMAN_SEAT, DEFAULT_OPPONENT]) =>
    config({ seats, visitTimeMs });

  it("runs while the player aims, not while a dart is in the air", () => {
    const c = timed(10_000);
    const h = harness(c, "timer");
    expect(h.summary.timer).toEqual({ leftMs: 10_000, totalMs: 10_000 });
    h.wait(1000, { aim: T20 });
    expect(h.summary.timer?.leftMs).toBeCloseTo(9000, -1);
    h.step({ aim: T20, throw: true });
    const atRelease = h.summary.timer?.leftMs ?? 0;
    h.wait(c.flightMs - STEP);
    expect(h.state.phase).toBe("flight");
    expect(h.summary.timer?.leftMs).toBe(atRelease);
  });

  it("counts the darts left as misses when it runs out, then it is the AI's visit", () => {
    const c = timed(4000);
    const h = harness(c, "timeout");
    h.wait(500, { aim: T20 });
    h.throwAt(T20);
    const first = h.state.darts[0]?.hit.score ?? 0;
    h.until(() => h.state.phase === "visit-over", 4000, { aim: T20 });
    // Aiming time only: about 4 s of aiming, plus the dart's flight.
    expect(h.state.timeMs).toBeCloseTo(4000 + c.flightMs + STEP, -2);
    const timedOut = h.events.find((e) => e.type === "timedOut");
    expect(timedOut).toMatchObject({ type: "timedOut", player: 0, misses: 2 });
    expect(h.state.darts.map((d) => [d.timedOut, d.hit.ring])).toEqual([
      [false, h.state.darts[0]?.hit.ring],
      [true, "miss"],
      [true, "miss"],
    ]);
    expect(h.summary).toMatchObject({ scores: [501 - first, 501], player: 1, turn: 0 });
    expect(h.summary.timer?.leftMs).toBe(0);
    // A click now throws nothing.
    h.step({ aim: T20, throw: true });
    expect(h.state.darts).toHaveLength(3);
    h.wait(c.visitPauseMs + STEP);
    // The AI has no timer.
    expect(h.summary).toMatchObject({ turn: 1, timer: null });
  });

  it("is data: a shorter visit time runs out sooner", () => {
    for (const ms of [2000, 6000]) {
      const h = harness(timed(ms), "short");
      h.until(() => h.state.phase === "visit-over", ms + 1000);
      expect(h.state.timeMs).toBeCloseTo(ms, -2);
    }
  });

  it("never runs for the AI, however long it lines up", () => {
    const c = versus({ visitTimeMs: 1000, opponentBeatMs: 3000 });
    const h = harness(c, "slow", hits("S1", "S1", "S1"));
    h.until(() => h.state.phase === "visit-over", 20_000);
    expect(h.events.some((e) => e.type === "timedOut")).toBe(false);
    expect(h.state.darts.every((d) => !d.timedOut)).toBe(true);
  });

  it("takes a shorter visit time at once, partway through a visit (the last call hazard)", () => {
    const long = timed(15_000);
    const rng = createRng("last-call");
    let state = startPlay(long, rng);
    const idle: PlayInput = { aim: null, breathe: false, throw: false };
    for (let t = 0; t < 5000 - 1e-9; t += STEP)
      state = stepPlay(state, long, idle, STEP, rng).state;
    expect(summarizePlay(state, long).timer?.leftMs).toBeCloseTo(10_000, -1);
    // The same state under a 3 s limit: the 5 s already used are over it.
    const short = timed(3000);
    expect(summarizePlay(state, short).timer?.leftMs).toBe(0);
    const step = stepPlay(state, short, idle, STEP, rng);
    expect(step.events).toEqual([expect.objectContaining({ type: "timedOut", misses: 3 })]);
    expect(step.state.phase).toBe("visit-over");
  });

  it("starts full for each of the player's visits", () => {
    const c = timed(3000);
    const h = harness(c, "refill");
    h.until(() => h.state.phase === "visit-over", 4000);
    h.until(() => h.summary.turn === 0 && h.state.phase === "aiming", 20_000);
    expect(h.summary.timer).toEqual({ leftMs: 3000, totalMs: 3000 });
  });
});

describe("replays", () => {
  it("replay exactly from the seed and the inputs, the AI's darts included", () => {
    const play = (seed: string) => {
      const h = harness(versus({ visitTimeMs: 2000 }), seed);
      h.wait(400, { aim: T20 });
      h.throwAt(T20);
      // The rest of the visit times out, and the AI throws its visit.
      h.wait(12_000);
      expect(h.events.some((e) => e.type === "timedOut")).toBe(true);
      expect(h.events.filter((e) => e.type === "released").length).toBeGreaterThan(1);
      return h.summary;
    };
    expect(play("same")).toEqual(play("same"));
    expect(play("same")).not.toEqual(play("different"));
  });
});

describe("effects in a leg", () => {
  const CONTENT = loadContent(FIXTURE_CONTENT, FIXTURE_FACTORIES);
  const make = (
    factory: EffectFactory,
    numbers: Record<string, number> = {},
    id = factory.type,
  ): Effect => factory.create({ id, priority: factory.priority, scope: factory.scope, numbers });
  /** The player on their own with a still hand, under `effects`. */
  const still = (effects: readonly Effect[], overrides: Partial<PlayConfig> = {}) =>
    config({ throw: STILL, effects: createPipeline(effects), ...overrides });
  /** Just outside the regulation treble ring, in the single 20. */
  const OUTSIDE_T20: Vec2 = { x: 0, y: 108 };

  it("plays on the board its effects make: a 1.5× treble ring turns a single into a treble", () => {
    const plain = harness(config({ throw: STILL }));
    plain.throwAt(OUTSIDE_T20);
    expect(plain.state.darts[0]?.hit).toEqual({ ring: "single", segment: 20, score: 20 });
    expect(plain.summary.scores).toEqual([481]);

    const wide = harness(still([CONTENT.createEffect("test-wide-treble")]));
    expect(wide.state.board.ringScale.treble).toBe(1.5);
    wide.throwAt(OUTSIDE_T20);
    expect(wide.state.darts[0]?.hit).toEqual({ ring: "treble", segment: 20, score: 60 });
    expect(wide.summary.scores).toEqual([441]);
  });

  it("throws with the hand its sway effects make", () => {
    const c = config({
      effects: createPipeline([make(steadyHand, { sway: 0 }), make(deepBreath, { ms: 600 })]),
    });
    const h = harness(c);
    expect(h.state.thrower.breath.leftMs).toBe(DEFAULT_THROW_PARAMS.breathe.budgetMs + 600);
    expect(throwParamsOf(h.state, c).sway.amplitudeMm).toBe(0);
    h.wait(1000, { aim: T20 });
    expect(h.summary.reticle).toEqual(T20);
    const plain = harness(config());
    plain.wait(1000, { aim: T20 });
    expect(plain.summary.reticle).not.toEqual(T20);
  });

  it("lands the dart where its landing effects put it, and scores it there", () => {
    const h = harness(still([make(pullToCentre, { share: 0.5 })]));
    h.throwAt({ x: 0, y: 206 });
    expect(h.state.darts[0]).toMatchObject({
      reticle: { x: 0, y: 206 },
      landing: { x: 0, y: 103 },
      hit: { ring: "treble", segment: 20, score: 60 },
    });
    expect(h.summary.scores).toEqual([441]);
  });

  it("tells its landing effects where the reticle was, beside where the dart is headed", () => {
    const seen: { reticle: Vec2 | undefined; point: Vec2 }[] = [];
    const watch: Effect = {
      id: "watch",
      priority: 0,
      initialState: null,
      modifyLanding: (point, { reticle }) => {
        seen.push({ reticle, point });
        return point;
      },
    };
    const calm = still([watch]);
    const h = harness({ ...calm, throw: { ...calm.throw, scatterMm: 6 } });
    h.throwAt({ x: 3, y: 103 });
    const [dart] = h.state.darts;
    expect(dart?.reticle).toEqual({ x: 3, y: 103 });
    expect(seen).toEqual([{ reticle: dart?.reticle, point: dart?.landing }]);
    expect(dart?.landing).not.toEqual(dart?.reticle);
  });

  it("counts the score its scoring effects give, rounded to a whole number", () => {
    const h = harness(still([CONTENT.createEffect("test-treble-bonus")]));
    h.throwAt(bed("T7").aim);
    // T7 is 21, and 21 × 1.5 = 31.5 counts as 32.
    expect(h.state.darts[0]).toMatchObject({ hit: bed("T7").hit, points: 32, outcome: "scored" });
    expect(h.summary).toMatchObject({ scores: [469], visitTotal: 32 });
    expect(h.summary.darts[0]?.score).toBe(32);
  });

  it("applies the player's scoring effects to the opponent's darts only when they apply to everyone", () => {
    const ones = (scope: "player" | "everyone"): Effect => ({
      id: "ones",
      priority: 0,
      scope,
      initialState: null,
      scoreHit: (s) => ({ ...s, hit: { ...s.hit, score: Math.min(1, s.hit.score) } }),
    });
    const aiVisit = (scope: "player" | "everyone") => {
      const h = harness(
        versus({ effects: createPipeline([ones(scope)]) }),
        "scope",
        hits("S1", "S1", "S1"),
      );
      h.until(() => h.state.phase === "visit-over", 10_000);
      return h.state.darts;
    };
    const theirs = aiVisit("player");
    expect(theirs.map((d) => d.points)).toEqual(theirs.map((d) => d.hit.score));
    expect(theirs.some((d) => d.hit.score > 1)).toBe(true);
    expect(aiVisit("everyone").map((d) => d.points)).toEqual(
      theirs.map((d) => Math.min(1, d.hit.score)),
    );
  });

  it("lets a treble finish, and the checkout hint knows it", () => {
    const c = still([make(treblesFinish)], { match: { startScore: 60 } });
    const h = harness(c);
    expect(h.summary.checkout?.map((d) => d.label)).toEqual(["T20"]);
    expect(
      harness(config({ match: { startScore: 60 } })).summary.checkout?.map((d) => d.label),
    ).toEqual(["S20", "D20"]);
    h.throwAt(T20);
    expect(h.state.darts[0]?.outcome).toBe("checkout");
    expect(h.state.match.winner).toBe(0);
  });

  it("forgives one bust per leg: the dart scores nothing and the visit goes on", () => {
    const h = harness(
      still([CONTENT.createEffect("test-second-chance")], { match: { startScore: 40 } }),
    );
    h.throwAt(T20);
    expect(h.state.darts[0]).toMatchObject({ outcome: "scored", points: 0 });
    expect(h.state.phase).toBe("aiming");
    expect(h.summary).toMatchObject({ scores: [40], dartsLeft: 2, visitTotal: 0 });
    expect(h.state.effects["test-second-chance"]).toEqual({ left: 0 });
    const landed = h.events.find((e) => e.type === "landed");
    expect(landed?.type === "landed" && landed.match.map((e) => e.type)).toContain("bustForgiven");

    // The charge is spent, so the next bust counts.
    h.throwAt(T20);
    expect(h.state.darts[1]?.outcome).toBe("bust");
    expect(h.state.phase).toBe("visit-over");
  });

  it("gives a fourth dart once per leg, at the end of a visit", () => {
    const c = still([make(spareDart, { perLeg: 1 })]);
    const h = harness(c);
    const s1 = bed("S1").aim;
    for (let i = 0; i < 3; i++) h.throwAt(s1);
    expect(h.state.phase).toBe("aiming");
    expect(h.summary.dartsLeft).toBe(1);
    h.throwAt(s1);
    expect(h.state.phase).toBe("visit-over");
    expect(h.state.darts).toHaveLength(4);
    expect(h.state.effects["spare-dart"]).toEqual({ left: 0 });
    // The next visit has three darts again.
    h.wait(c.visitPauseMs + STEP);
    for (let i = 0; i < 3; i++) h.throwAt(s1);
    expect(h.state.phase).toBe("visit-over");
    expect(h.summary.scores).toEqual([494]);
  });

  it("adds no darts to a visit the timer ended, and stops counting misses once one busts", () => {
    const spare = harness(still([make(spareDart, { perLeg: 1 })], { visitTimeMs: 1000 }));
    spare.until(() => spare.state.phase === "visit-over", 2000);
    expect(spare.events.find((e) => e.type === "timedOut")).toMatchObject({ misses: 3 });
    expect(spare.state.effects["spare-dart"]).toEqual({ left: 1 });

    // A miss worth 50 busts from 41 at once, and ends the visit after one miss.
    const costly: Effect = {
      id: "costly-miss",
      priority: 0,
      initialState: null,
      scoreHit: (s) => (s.hit.ring === "miss" ? { ...s, hit: { ...s.hit, score: 50 } } : s),
    };
    const h = harness(still([costly], { visitTimeMs: 1000, match: { startScore: 41 } }));
    h.until(() => h.state.phase === "visit-over", 2000);
    expect(h.events.find((e) => e.type === "timedOut")).toMatchObject({ misses: 1 });
    expect(h.state.darts.map((d) => d.outcome)).toEqual(["bust"]);
    expect(h.summary.scores).toEqual([41]);
  });

  it("tells the effects about every dart, visit and leg", () => {
    const h = harness(still([make(tally)], { match: { startScore: 40 } }));
    h.throwAt(bed("S20").aim);
    h.throwAt(bed("S10").aim);
    h.throwAt(bed("D5").aim);
    expect(h.state.match.winner).toBe(0);
    expect(h.state.effects.tally).toEqual({
      darts: 3,
      ownDarts: 3,
      visits: 1,
      legs: 1,
      runs: 0,
      ended: false,
    });
  });

  it("spends one charge of two forgiving copies per forgiven bust", () => {
    const c = still(
      [
        make(forgiveBust, { perLeg: 1 }, "forgive-a"),
        make(forgiveBust, { perLeg: 1 }, "forgive-b"),
      ],
      {
        match: { startScore: 40 },
      },
    );
    const h = harness(c);
    h.throwAt(T20);
    expect(h.state.effects).toMatchObject({ "forgive-a": { left: 0 }, "forgive-b": { left: 1 } });
    h.throwAt(T20);
    expect(h.state.effects).toMatchObject({ "forgive-a": { left: 0 }, "forgive-b": { left: 0 } });
    expect(h.state.phase).toBe("aiming");
    h.throwAt(T20);
    expect(h.state.darts.map((d) => d.outcome)).toEqual(["scored", "scored", "bust"]);
  });

  it("steadies the hand on a finish when a sway effect reads the dart", () => {
    const ice: Effect = {
      id: "ice",
      priority: 0,
      initialState: null,
      modifySway: (p, { dart }) =>
        dart !== null && dart.remaining <= 40 && dart.remaining % 2 === 0
          ? { ...p, sway: { ...p.sway, amplitudeMm: 0 } }
          : p,
    };
    const on = (startScore: number) => {
      const h = harness(config({ effects: createPipeline([ice]), match: { startScore } }));
      h.wait(1000, { aim: T20 });
      return h.summary.reticle;
    };
    expect(on(40)).toEqual(T20);
    expect(on(41)).not.toEqual(T20);
  });

  it("follows the board its effects make as their states change, once the darts are pulled out", () => {
    const growing = defineEffect<{ darts: number }>({
      id: "growing",
      priority: 0,
      initialState: { darts: 0 },
      modifyBoard: (m, { state }) => scaleRing(m, "treble", 1 + state.darts),
      onDartLanded: (_d, { state }) => ({ darts: state.darts + 1 }),
    });
    const h = harness(still([growing]));
    expect(h.state.board.ringScale.treble).toBe(1);
    // S20 just inside the regulation treble's inner wire: a single now, a treble once it grows.
    const justInside = { x: 0, y: 97 };
    h.throwAt(justInside);
    expect(h.state.darts[0]?.hit).toMatchObject({ ring: "single", segment: 20 });
    expect(h.state.effects.growing).toEqual({ darts: 1 });
    // The board doesn't change under the darts on show: it grows when they are pulled out.
    expect(h.state.board.ringScale.treble).toBe(1);
    h.throwAt(justInside);
    h.throwAt(justInside);
    expect(h.state.darts.map((d) => d.hit.ring)).toEqual(["single", "single", "single"]);
    expect(h.state.phase).toBe("visit-over");
    expect(h.state.board.ringScale.treble).toBe(1);
    h.until(() => h.state.phase === "aiming", 2000);
    expect(h.state.board.ringScale.treble).toBe(4);
    expect(h.state.geometry.rings.treble.inner).toBeLessThan(97);
    h.throwAt(justInside);
    expect(h.state.darts[0]?.hit).toMatchObject({ ring: "treble", segment: 20 });
    // A new leg starts from the states it is given.
    const next = startPlay(still([growing]), createRng("next"), [], { growing: { darts: 1 } });
    expect(next.board.ringScale.treble).toBe(2);
  });

  it("keeps the board and its geometry object while the effects' states leave the board as it is", () => {
    const counting = defineEffect<{ darts: number }>({
      id: "counting",
      priority: 0,
      initialState: { darts: 0 },
      modifyBoard: (m, { state }) => (state.darts >= 10 ? scaleRing(m, "bull", 2) : m),
      onDartLanded: (_d, { state }) => ({ darts: state.darts + 1 }),
    });
    const h = harness(still([counting]));
    const { board, geometry } = h.state;
    h.throwAt(T20);
    h.throwAt(T20);
    expect(h.state.effects.counting).toEqual({ darts: 2 });
    expect(h.state.board).toBe(board);
    expect(h.state.geometry).toBe(geometry);
  });

  /** A 1.5× treble ring for the player only, as an upgrade makes it. */
  const OWN_WIDE_TREBLE: Effect = {
    ...CONTENT.createEffect("test-wide-treble"),
    scope: "player",
  };

  it("gives the player and the opponent a board each, and shows the thrower's", () => {
    const c = versus({
      throw: STILL,
      effects: createPipeline([OWN_WIDE_TREBLE]),
    });
    const h = harness(c);
    const [mine, theirs] = h.state.boards;
    expect(mine?.board.ringScale.treble).toBe(1.5);
    expect(theirs?.board).toEqual(NO_MODIFIERS);
    expect(h.state.board).toBe(mine?.board);
    expect(h.state.geometry).toBe(mine?.geometry);
    expect(h.summary.board).toBe("own");
    for (let i = 0; i < 3; i++) h.throwAt(OUTSIDE_T20);
    expect(h.state.darts.map((d) => d.hit.ring)).toEqual(["treble", "treble", "treble"]);
    // The player's board stays while their darts are in it, and changes with the turn.
    expect(h.state.phase).toBe("visit-over");
    expect(h.state.geometry).toBe(mine?.geometry);
    h.until(() => h.state.turn === 1, 3000);
    expect(h.state.geometry).toBe(theirs?.geometry);
    expect(h.state.darts).toEqual([]);
    expect(h.summary.board).toBe("house");
    h.until(() => h.state.phase === "visit-over", 20_000);
    // The opponent's darts score by the rings of its own board.
    for (const dart of h.state.darts) {
      expect(dart.hit).toEqual(hitTest(dart.landing, createBoardGeometry()));
    }
    h.until(() => h.state.turn === 0, 3000);
    expect(h.state.geometry).toBe(mine?.geometry);
  });

  it("aims the opponent on its own board: the player's rings change none of its darts", () => {
    /** The opponent's first visits, with the player throwing nothing. */
    const theirs = (effects: readonly Effect[]): unknown[] => {
      const h = harness(versus({ effects: createPipeline(effects), visitTimeMs: 1000 }));
      h.until(() => currentLeg(h.state.match).visits.length >= 6, 90_000);
      return h.events.flatMap((e) =>
        e.type === "landed" && e.match[0]?.type === "dartThrown" && e.match[0].player === 1
          ? [[e.dart.landing, e.dart.hit]]
          : [],
      );
    };
    const plain = theirs([]);
    expect(plain).toHaveLength(9);
    expect(theirs([OWN_WIDE_TREBLE])).toEqual(plain);
    // A board effect for everyone does reach it.
    expect(theirs([{ ...OWN_WIDE_TREBLE, scope: "everyone" }])).not.toEqual(plain);
  });

  it("keeps one board for both when no effect tells them apart", () => {
    const everyone: Effect = { ...OWN_WIDE_TREBLE, scope: "everyone" };
    for (const effects of [[], [everyone]]) {
      const { state, summary } = harness(versus({ effects: createPipeline(effects) }));
      expect(state.boards).toHaveLength(2);
      expect(state.boards[1]).toBe(state.boards[0]);
      expect(summary.board).toBeNull();
    }
  });

  it("restores both boards, with the one on show, in the player's visit and the opponent's", () => {
    const c = versus({
      throw: STILL,
      effects: createPipeline([OWN_WIDE_TREBLE]),
    });
    const h = harness(c);
    for (const turn of [0, 1]) {
      h.until(() => h.state.turn === turn && h.state.phase === "aiming", 30_000);
      const restored = restorePlay(c, JSON.parse(JSON.stringify(snapshotPlay(h.state))));
      expect(restored.boards).toEqual(h.state.boards);
      expect(restored.board.ringScale.treble).toBe(turn === 0 ? 1.5 : 1);
      if (turn === 0) for (let i = 0; i < 3; i++) h.throwAt(OUTSIDE_T20);
    }
  });

  it("only hints at a route that checks out when thrown, with scores that depend on what is left", () => {
    // Trebles score half again above 100 left. From 130 the solver, which scores every dart as
    // the first, would take T20 (90) and leave 40, which is right. From 180 it would throw the
    // second treble at 90 left for 90, but that dart is worth 60, so the route goes on from there.
    const early: Effect = {
      id: "early",
      priority: 200,
      initialState: null,
      scoreSteps: [100],
      scoreHit: (s, { dart }) =>
        s.hit.ring === "treble" && dart.remaining > 100
          ? { ...s, hit: { ...s.hit, score: s.hit.score * 1.5 }, canFinish: true }
          : { ...s, canFinish: s.canFinish },
    };
    const at = (startScore: number) => harness(still([early], { match: { startScore } })).summary;
    expect(at(130).checkout?.map((d) => d.label)).toEqual(["T20", "D20"]);
    const solved = findCheckout(180, 3, createBoardGeometry(), (hit) => ({
      ...scoredHit(hit),
      hit: hit.ring === "treble" ? { ...hit, score: hit.score * 1.5 } : hit,
      canFinish: hit.ring === "treble" || hit.ring === "double" || hit.ring === "bull",
    }));
    expect(solved?.darts.map((d) => d.label)).toEqual(["T20", "T20"]);
    expect(at(180).checkout?.map((d) => d.label)).toEqual(["T19", "T18", "D20"]);
  });

  it("replays a history of actions with their bends", () => {
    const c = config({ match: { startScore: 60 } });
    const history: MatchAction[] = [
      { type: "throw", hit: bed("T20").hit, rules: { canFinish: true } },
    ];
    expect(startPlay(c, createRng("h"), history).phase).toBe("leg-over");
    // As a plain hit, the same dart busts.
    const plain = startPlay(c, createRng("h"), [bed("T20").hit]);
    expect(plain.phase).toBe("aiming");
    expect(currentLeg(plain.match).visits[0]?.bust).toBe("no-double");
  });

  it("carries effect states into a new leg", () => {
    const c = still([CONTENT.createEffect("test-second-chance")], { match: { startScore: 40 } });
    const state = startPlay(c, createRng("carry"), [], { "test-second-chance": { left: 0 } });
    expect(state.effects["test-second-chance"]).toEqual({ left: 0 });
    const h = harness(c);
    expect(h.state.effects["test-second-chance"]).toEqual({ left: 1 });
  });

  it("replays exactly from the seed with effects that draw from the rng", () => {
    const run = (seed: string) => {
      const h = harness(
        versus({ effects: createPipeline([CONTENT.createEffect("test-fog")]), visitTimeMs: 2000 }),
        seed,
      );
      h.wait(400, { aim: T20 });
      h.throwAt(T20);
      h.wait(12_000);
      return h.state;
    };
    const a = run("fog");
    expect(run("fog")).toEqual(a);
    expect(run("other")).not.toEqual(a);
    const first = a.darts[0];
    expect(first?.landing).not.toEqual(first?.reticle);
  });
});

describe("the economy in a leg", () => {
  const rewardsOf = (events: readonly PlayEvent[]) =>
    events.flatMap((e) => (e.type === "landed" || e.type === "timedOut" ? e.rewards : []));

  it("pays the player's darts as they stick, and says what each paid", () => {
    const h = harness(config({ throw: STILL }));
    expect(h.summary.economy).toEqual({
      gold: 0,
      score: 0,
      crowd: { level: 30, max: 100, multiplier: 1.3 },
      streak: { level: 0, cap: 4, multiplier: 1 },
    });
    h.step({ aim: T20, throw: true });
    h.wait(DEFAULT_PLAY_TIMING.flightMs - 2 * STEP);
    // In the air, the dart has paid nothing.
    expect(h.state.economy.gold).toBe(0);
    h.wait(2 * STEP);
    const landed = h.events.find((e) => e.type === "landed");
    expect(landed).toMatchObject({ rewards: [{ kind: "dart", gold: 4, score: 78 }] });
    expect(h.state.economy).toEqual({ gold: 4, score: 78, crowd: 36, streak: 0 });
    // Two more trebles: a 180, its bonus with the dart that made it.
    h.throwAt(T20);
    h.throwAt(T20);
    expect(h.events.filter((e) => e.type === "landed").at(-1)).toMatchObject({
      rewards: [
        { kind: "dart", gold: 4 },
        { kind: "maximum", gold: 30 },
      ],
    });
    h.wait(DEFAULT_PLAY_TIMING.visitPauseMs + STEP);
    expect(h.summary.economy).toMatchObject({
      gold: 4 + 4 + 4 + 30,
      crowd: { level: 78 },
      streak: { level: 1, multiplier: 1.25 },
    });
  });

  it("pays nothing for the opponent's darts, and counts the player's timed-out darts as misses", () => {
    const h = harness(versus({ visitTimeMs: 1000 }), "economy-ai");
    h.until(() => h.state.phase === "visit-over", 2000);
    const timedOut = h.events.find((e) => e.type === "timedOut");
    expect(timedOut).toMatchObject({ misses: 3, rewards: [] });
    // Three misses: the crowd falls by 10 for each.
    expect(h.state.economy).toEqual({ gold: 0, score: 0, crowd: 0, streak: 0 });
    h.until(() => h.summary.turn === 1 && h.state.phase === "visit-over", 10_000);
    expect(h.state.darts.filter((d) => d.stuck)).toHaveLength(3);
    expect(h.state.economy).toEqual({ gold: 0, score: 0, crowd: 0, streak: 0 });
    expect(rewardsOf(h.events)).toEqual([]);
  });

  it("lets an effect change what the player's darts pay", () => {
    const doubled = harness(
      config({
        throw: STILL,
        effects: createPipeline([
          goldMultiplier.create({
            id: "happy",
            priority: goldMultiplier.priority,
            scope: goldMultiplier.scope,
            numbers: { factor: 2 },
          }),
        ]),
      }),
    );
    doubled.throwAt(T20);
    expect(rewardsOf(doubled.events)).toEqual([{ kind: "dart", gold: 8, score: 78 }]);
    expect(doubled.state.economy.gold).toBe(8);
  });

  it("starts from the wallet it is given, and starts the meters again for a rematch", () => {
    const c = versus({ throw: STILL });
    const h = harness(c, "wallet", PLAYER_ON_40, { gold: 120, score: 4000 });
    expect(h.state.economy).toEqual({ gold: 120, score: 4000, crowd: 30, streak: 0 });
    h.throwAt(bed("D20").aim);
    // D20 pays 3; checking out 40 pays (10 + 8) × 1.35 = 24.3.
    expect(h.state.economy).toMatchObject({ gold: 120 + 3 + 24, crowd: 35 });
    h.wait(c.visitPauseMs + STEP);
    h.step({ rematch: true });
    expect(h.state.economy).toEqual({
      gold: 147,
      score: h.state.economy.score,
      crowd: 30,
      streak: 0,
    });
    expect(h.state.economy.score).toBeGreaterThan(4000);
  });

  it("is saved with the leg and picked up again, and refuses meters past the table's tops", () => {
    const c = config({ throw: STILL });
    const h = harness(c, "snap");
    h.throwAt(T20);
    h.throwAt(T20);
    const snapshot = snapshotPlay(h.state);
    expect(snapshot.economy).toEqual({ gold: 8, score: 160, crowd: 42, streak: 0 });
    expect(restorePlay(c, snapshot).economy).toEqual(h.state.economy);
    const crowded = { ...snapshot, economy: { ...snapshot.economy, crowd: 101 } };
    expect(() => restorePlay(c, crowded)).toThrow(/crowd is past its top of 100/);
    const hot = { ...snapshot, economy: { ...snapshot.economy, streak: 5 } };
    expect(() => restorePlay(c, hot)).toThrow(/hot streak is past its cap of 4/);
    // The base pay goes with it, with meters of its own.
    expect(snapshot.basePay).toEqual({ gold: 8, crowd: 42, streak: 0 });
    expect(restorePlay(c, snapshot).basePay).toEqual(h.state.basePay);
    const loud = { ...snapshot, basePay: { ...snapshot.basePay, crowd: 101 } };
    expect(() => restorePlay(c, loud)).toThrow(/crowd is past its top of 100/);
    const long = { ...snapshot, basePay: { ...snapshot.basePay, streak: 5 } };
    expect(() => restorePlay(c, long)).toThrow(/hot streak is past its cap of 4/);
  });

  it("pays the base pay for every dart the player's own visit has, the fourth of four too", () => {
    const h = harness(config({ throw: STILL, match: { visitDarts: [4] } }), "four");
    let paid = 0;
    for (let dart = 1; dart <= 4; dart++) {
      h.throwAt(T20);
      expect(h.state.basePay.gold, `dart ${dart}`).toBeGreaterThan(paid);
      // Without upgrades it is exactly what the leg paid.
      const { gold, crowd, streak } = h.state.economy;
      expect(h.state.basePay, `dart ${dart}`).toEqual({ gold, crowd, streak });
      paid = gold;
    }
    expect(h.state.darts).toHaveLength(4);
  });

  it("has no economy to show when nobody at the oche is the player", () => {
    const h = harness(config({ seats: [DEFAULT_OPPONENT] }));
    expect(h.summary.economy).toBeNull();
  });
});
