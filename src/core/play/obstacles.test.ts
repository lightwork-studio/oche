import { describe, expect, it } from "vitest";
import { boardTargets } from "../ai/targets";
import { createBoardGeometry, NO_MODIFIERS } from "../board/geometry";
import { GAME_CONTENT } from "../content/game";
import type { Effect } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { blockerAt, boomMic, PUB_SIGN, pubSign } from "./obstacles";
import {
  conditionsOf,
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  dropped,
  HUMAN_SEAT,
  leadAim,
  type PlayConfig,
  type PlayState,
  startPlay,
  stepPlay,
  type ThrownDart,
  throwParamsOf,
} from "./play";
import { CUCKOO, cuckooDoor, cuckooOut, startledSway } from "./startle";
import { againstDrag, dragged, TIDE, waterLine } from "./tide";

const STEP = 1000 / 60;
const LONG = 4 * 60_000;
const BEDS = boardTargets(createBoardGeometry());
const T20 = BEDS.find((t) => t.label === "T20")?.aim ?? { x: 0, y: 0 };
const T3 = BEDS.find((t) => t.label === "T3")?.aim ?? { x: 0, y: 0 };
const IDLE = { aim: null, breathe: false, throw: false };

/** The longest a dart at `point` would meet something in one go, and whether it ever would. */
function longestHidden(point: Vec2, inTheWay: { sign: number; mic: number }): number {
  let [run, longest] = [0, 0];
  for (let t = 0; t < LONG; t += 20) {
    run = blockerAt(point, inTheWay, t) === null ? 0 : run + 20;
    longest = Math.max(longest, run);
  }
  return longest;
}

describe("what gets in the way", () => {
  it("is nowhere without its hazard", () => {
    expect(pubSign(0, 2100)).toBeNull();
    expect(boomMic(0, 5000)).toBeNull();
    expect(longestHidden(T20, { sign: 0, mic: 0 })).toBe(0);
  });

  it("the sign: swings across the board and off it on both sides, bigger as it builds up", () => {
    const xs = [0, 2100, 4200, 6300].map((t) => pubSign(1, t)?.centre.x ?? Number.NaN);
    expect(xs[0]).toBe(-PUB_SIGN.reachMm);
    expect(xs[1]).toBeCloseTo(0, 6);
    expect(xs[2]).toBeCloseTo(PUB_SIGN.reachMm, 6);
    expect(xs[3]).toBeCloseTo(0, 6);
    expect(pubSign(1, 0)?.half.x).toBeGreaterThan(pubSign(0.3, 0)?.half.x ?? 0);
    expect(longestHidden(T20, { sign: 1, mic: 0 })).toBeGreaterThan(0);
  });

  it("never keeps a bed for longer than somebody can wait, both at once at their worst", () => {
    for (const { aim, label } of BEDS) {
      expect(longestHidden(aim, { sign: 1, mic: 0 }), label).toBeLessThan(2500);
      expect(longestHidden(aim, { sign: 0, mic: 1 }), label).toBeLessThan(4000);
      expect(longestHidden(aim, { sign: 1, mic: 1 }), label).toBeLessThan(5000);
    }
  });

  it("the microphone: dips over the top of the board only, lower as it builds up", () => {
    const lowest = (mic: number): number => {
      const ends = Array.from({ length: 400 }, (_, i) => boomMic(mic, i * 20));
      return Math.min(...ends.map((m) => (m === null ? 0 : m.centre.y - m.half.y)));
    };
    expect(lowest(1)).toBeLessThan(lowest(0.25));
    expect(lowest(1)).toBeGreaterThan(0);
    expect(longestHidden(T3, { sign: 0, mic: 1 })).toBe(0);
    expect(longestHidden(T20, { sign: 0, mic: 1 })).toBeGreaterThan(0);
  });
});

describe("the high tide", () => {
  const HIGH = TIDE.roundMs / 2;

  it("comes in and goes out, and only drags what goes in under water", () => {
    expect(waterLine(1, 0)).toBe(TIDE.ebbMm);
    expect(waterLine(1, HIGH)).toBeCloseTo(TIDE.ebbMm + TIDE.riseMm, 9);
    expect(waterLine(0.5, HIGH)).toBeLessThan(waterLine(1, HIGH));
    expect(dragged(T20, 1, HIGH)).toEqual(T20);
    expect(dragged(T3, 1, HIGH).y).toBeLessThan(T3.y - 20);
    expect(dragged(T3, 1, 0)).toEqual(T3);
    expect(dragged(T3, 0, HIGH)).toBe(T3);
  });

  it("can be aimed against, at any height and any time", () => {
    for (let t = 0; t < TIDE.roundMs; t += 700) {
      for (let y = -170; y <= 170; y += 10) {
        const back = dragged(againstDrag({ x: 12, y }, 0.8, t), 0.8, t);
        expect(back.y, `${y} at ${t}`).toBeCloseTo(y, 4);
        expect(back.x).toBe(12);
      }
    }
  });
});

describe("the cuckoo", () => {
  it("calls once a round, after its door opens, longer as it builds up", () => {
    const { roundMs } = CUCKOO;
    const out = (level: number): number =>
      Array.from({ length: 700 }, (_, i) => cuckooOut(level, i * 10)).filter((x) => x > 0.5).length;
    expect(out(0)).toBe(0);
    expect(out(1)).toBeGreaterThan(out(0.25));
    // Most of a round is calm.
    expect(out(1) * 10).toBeLessThan(roundMs / 2);
    for (let t = 0; t < roundMs; t += 25) {
      expect(cuckooDoor(1, t)).toBeGreaterThanOrEqual(cuckooOut(1, t));
      expect(startledSway(0, t)).toBe(1);
      expect(startledSway(0.5, t)).toBeCloseTo(startledSway(0.5, t + 3 * roundMs), 9);
    }
    expect(startledSway(1, 0)).toBe(1);
    expect(startledSway(1, roundMs - 1000)).toBeGreaterThan(2);
  });
});

const CAP = 4;
/** A leg against the AI with hazard `id` at its worst, the player starting or not. */
function legWith(id: string, firstStarter = 0) {
  const hazard = GAME_CONTENT.createEffect(id, id, { cap: CAP });
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: {
      ...DEFAULT_THROW_PARAMS,
      sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
      scatterMm: 0,
    },
    effects: createPipeline([hazard]),
    hazards: [{ id, name: id, cap: CAP }],
    seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
    match: { firstStarter },
    ...DEFAULT_PLAY_TIMING,
  };
  const state = startPlay(config, createRng("way"), [], { [id]: { visits: 20, level: CAP } });
  return { config, state };
}

/** Plays until `dart` darts have landed, with the player throwing at `aim` whenever `when` says so. */
function landed(
  { config, state: from }: ReturnType<typeof legWith>,
  count: number,
  aim: ((state: PlayState) => Vec2) | null = null,
  when: (state: PlayState) => boolean = () => true,
) {
  const rng = createRng("throws");
  let state = from;
  const darts: { dart: ThrownDart; state: PlayState }[] = [];
  for (let i = 0; i < 20_000 && darts.length < count; i++) {
    const input = aim === null ? IDLE : { aim: aim(state), breathe: false, throw: when(state) };
    const step = stepPlay(state, config, input, STEP, rng);
    state = step.state;
    for (const e of step.events) if (e.type === "landed") darts.push({ dart: e.dart, state });
  }
  expect(darts).toHaveLength(count);
  return darts;
}

describe("a leg with something in the way", () => {
  it("drops a dart that meets the sign, and counts one that is thrown past it", () => {
    const leg = legWith("pub-sign");
    const { config } = leg;
    const at = { x: 0, y: 60 };
    const lands = (s: PlayState) => s.timeMs + STEP + config.flightMs;
    const sign = (s: PlayState) => blockerAt(at, conditionsOf(s, config), lands(s));
    const [into] = landed(
      leg,
      1,
      () => at,
      (s) => sign(s) !== null,
    );
    expect(into?.dart.hit).toMatchObject({ ring: "miss", score: 0 });
    expect(into && dropped(into.dart, into.state.geometry)).toBe(true);
    const [past] = landed(
      leg,
      1,
      () => at,
      (s) => sign(s) === null,
    );
    expect(past?.dart.hit).toMatchObject({ ring: "single", segment: 20 });
    expect(past && dropped(past.dart, past.state.geometry)).toBe(false);
    // A dart that misses the board by itself is no dropped one.
    const [wide] = landed(
      leg,
      1,
      () => ({ x: -260, y: -260 }),
      () => true,
    );
    expect(wide?.dart.hit.ring).toBe("miss");
    expect(wide && dropped(wide.dart, wide.state.geometry)).toBe(false);
  });

  it.each([
    ["pub-sign", { x: 0, y: 60 }],
    ["boom-mic", { x: 0, y: 150 }],
  ] as const)("%s: a dart does what it was seen flying to, however long a step is", (id, at) => {
    const { config, state: from } = legWith(id);
    // One dart every three milliseconds of a stretch in which the way shuts and opens again.
    const drops = new Set<boolean>();
    for (let timeMs = 0; timeMs < 12_000; timeMs += 3) {
      const rng = createRng("seen");
      let state: PlayState = { ...from, timeMs };
      const input = { aim: at, breathe: false, throw: true };
      state = stepPlay(state, config, input, STEP, rng).state;
      const seen = state.darts[0];
      expect(state.phase).toBe("flight");
      while (state.phase === "flight") state = stepPlay(state, config, IDLE, STEP, rng).state;
      const [stuck] = state.darts;
      expect(stuck?.hit, `${timeMs}`).toEqual(seen?.hit);
      drops.add(stuck !== undefined && dropped(stuck, state.geometry));
    }
    expect(drops).toEqual(new Set([false, true]));
  });

  it.each(["pub-sign", "boom-mic"])("%s: the rival waits for its bed to come clear", (id) => {
    // Its aim is always clear when the dart arrives. Only its scatter may still take one into the way.
    const leg = legWith(id, 1);
    const { config } = leg;
    const rng = createRng(`waits-${id}`);
    let { state } = leg;
    let [thrown, waited] = [0, 0];
    for (let i = 0; i < 30_000 && thrown < 40 && state.phase !== "leg-over"; i++) {
      const input = { aim: { x: -260, y: -260 }, breathe: false, throw: true };
      const step = stepPlay(state, config, input, STEP, rng);
      if (state.turn === 1 && state.phase === "aiming" && state.phaseMs > config.opponentBeatMs) {
        waited++;
      }
      for (const e of step.events) {
        if (e.type !== "landed" || step.state.turn !== 1) continue;
        thrown++;
        const { sign, mic } = conditionsOf(state, config);
        const stuckAt = step.state.timeMs - (state.phaseMs + STEP - config.flightMs);
        expect(blockerAt(e.dart.reticle, { sign, mic }, stuckAt)).toBeNull();
      }
      state = step.state;
    }
    expect(thrown).toBeGreaterThan(15);
    expect(waited).toBeGreaterThan(10);
  });
});

describe("a leg in high water", () => {
  it("drags the player's dart down, and the hint for a bed allows for it", () => {
    const leg = legWith("high-tide");
    const high = (s: PlayState) => {
      const { tide } = conditionsOf(s, leg.config);
      return waterLine(tide, s.timeMs + STEP + leg.config.flightMs) > 0;
    };
    const [straight] = landed(leg, 1, () => T3, high);
    expect(straight?.dart.hit).not.toMatchObject({ ring: "treble" });
    expect(straight?.dart.landing.y).toBeLessThan(T3.y - 15);
    const [led] = landed(leg, 1, (s) => leadAim(s, leg.config, T3, STEP), high);
    expect(led?.dart.hit).toMatchObject({ ring: "treble", segment: 3 });
  });

  it("doesn't fool the rival: its darts go in round the bed it means", () => {
    // It goes for the treble 3, at the foot of the board, with as little scatter as there is.
    const low: Effect = {
      id: "low",
      priority: 0,
      scope: "everyone",
      initialState: null,
      assertState: () => {},
      modifyConditions: (c) => ({ ...c, rivalAim: 3, rivalScatter: 0.2 }),
    };
    const wet = legWith("high-tide", 1);
    const effects = createPipeline([...(wet.config.effects?.effects ?? []), low]);
    const leg = {
      config: { ...wet.config, effects },
      state: { ...wet.state, effects: { ...wet.state.effects, low: null } },
    };
    const high = { ...leg.state, timeMs: TIDE.roundMs / 2 - 1500 };
    const darts = landed({ ...leg, state: { ...high, inForce: high.effects } }, 2);
    for (const { dart } of darts) {
      // The reticle is above the bed, and the dart goes in at it.
      expect(dart.reticle.y).toBeGreaterThan(T3.y + 10);
      expect(Math.abs(dart.landing.y - T3.y)).toBeLessThan(18);
    }
  });
});

describe("a leg with the cuckoo clock", () => {
  it("startles the player's hand while the bird is out, and not between its calls", () => {
    const { state, config } = legWith("cuckoo-clock");
    const swayAt = (timeMs: number) => throwParamsOf({ ...state, timeMs }, config).sway.amplitudeMm;
    // The hand of these legs is still, so give it a sway to widen.
    const live = { ...config, throw: DEFAULT_THROW_PARAMS };
    const liveAt = (timeMs: number) => throwParamsOf({ ...state, timeMs }, live).sway.amplitudeMm;
    expect(swayAt(0)).toBe(0);
    expect(liveAt(0)).toBeCloseTo(DEFAULT_THROW_PARAMS.sway.amplitudeMm, 9);
    expect(liveAt(CUCKOO.roundMs - 1000)).toBeGreaterThan(2 * liveAt(0));
  });
});
