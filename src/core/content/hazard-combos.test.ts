import { describe, expect, it } from "vitest";
import { boardTargets } from "../ai/targets";
import { NO_MODIFIERS } from "../board/geometry";
import { hitTest } from "../board/hit-test";
import type { EffectState } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import { inFront, onBoard } from "../play/board-motion";
import { leastVisitMs } from "../play/conditions";
import { blockerAt } from "../play/obstacles";
import {
  boardPose,
  conditionsOf,
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  dartPoint,
  HUMAN_SEAT,
  leadAim,
  type PlayConfig,
  type PlayState,
  poseAfter,
  poseOf,
  restorePlay,
  snapshotPlay,
  startPlay,
  stepPlay,
  summarizePlay,
  throwParamsOf,
} from "../play/play";
import { createRng } from "../rng";
import { ownedEffects } from "../run/shop";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { GAME_CONTENT } from "./game";
import { HAZARD_CONTENT, type HazardState } from "./hazards";
import { maxLevel } from "./schema";
import { UPGRADE_CONTENT } from "./upgrades";

/**
 * Every pair of hazards at the deepest any venue lets them build up, and every upgrade with every
 * hazard: a player with a still hand who aims where the game says to finishes the leg, and each
 * dart scores the bed it is drawn in, however the board turns, swings, shrinks and shuffles. While something
 * is in the way, that player waits.
 */

const STEP = 1000 / 60;
const CAP = 4;
const HAZARDS = HAZARD_CONTENT.map((d) => d.id);
const PAIRS = HAZARDS.flatMap((a, i) => HAZARDS.slice(i + 1).map((b) => [a, b] as const));

/** Hazard `id` built up to its cap by the player's own visits. */
function builtUp(id: string): EffectState {
  const effect = GAME_CONTENT.createEffect(id, id, { cap: CAP });
  const rng = createRng(`built:${id}`);
  let state = effect.initialState;
  for (let i = 0; i < CAP * 2; i++) {
    state =
      effect.onVisitEnd?.({ player: 0, darts: [] } as never, { state, rng, owner: 0 }) ?? state;
  }
  expect((state as HazardState).level).toBe(CAP);
  return state;
}
const BUILT = Object.fromEntries(HAZARDS.map((id) => [id, builtUp(id)]));

function configOf(
  hazards: readonly string[],
  upgrades: readonly string[] = [],
  change: Partial<PlayConfig> = {},
): PlayConfig {
  const levels = Object.fromEntries(
    upgrades.map((id) => [id, maxLevel(GAME_CONTENT.get(id))] as const).filter(([, l]) => l > 1),
  );
  return {
    board: NO_MODIFIERS,
    throw: {
      ...DEFAULT_THROW_PARAMS,
      sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
      scatterMm: 0,
    },
    effects: createPipeline([
      ...hazards.map((id) => GAME_CONTENT.createEffect(id, id, { cap: CAP })),
      ...ownedEffects({ upgrades, levels }, GAME_CONTENT),
    ]),
    hazards: hazards.map((id) => ({ id, name: GAME_CONTENT.get(id).name, cap: CAP })),
    seats: [HUMAN_SEAT],
    match: { startScore: 301 },
    ...DEFAULT_PLAY_TIMING,
    ...change,
  };
}

const startOf = (config: PlayConfig, hazards: readonly string[]): PlayState =>
  startPlay(
    config,
    createRng("combo"),
    [],
    Object.fromEntries(hazards.map((id) => [id, BUILT[id] ?? null])),
  );

/** Every dart in the board is drawn in the bed it scored, on the board as it hangs now. */
function expectDrawnAsScored(state: PlayState, config: PlayConfig, what: string): number {
  const pose = boardPose(state, config);
  let seen = 0;
  for (const dart of state.darts) {
    if (!dart.stuck || dart.timedOut) continue;
    const drawn = onBoard(dartPoint(state, config, dart), pose);
    expect(hitTest(drawn, state.geometry), what).toEqual(dart.hit);
    seen++;
  }
  return seen;
}

/** The mouse that brings a lagging aim to `want` in this step. */
function mouseFor(state: PlayState, config: PlayConfig, want: Vec2): Vec2 {
  const lag = conditionsOf(state, config).aimLagMs;
  if (lag === 0) return want;
  const share = 1 - Math.exp(-STEP / lag);
  const from = state.aim;
  return { x: from.x + (want.x - from.x) / share, y: from.y + (want.y - from.y) / share };
}

/**
 * Plays the leg out with a still hand at the game's own aim points: the checkout hint where there is
 * one, or else the highest bed. Returns the end of the leg and the number of darts it took.
 */
function playOut(config: PlayConfig, hazards: readonly string[], what: string) {
  const rng = createRng(`play:${what}`);
  let state = startOf(config, hazards);
  let [darts, drawn, slowest] = [0, 0, 0];
  let wanted: { aim: Vec2; hit: unknown } | null = null;
  for (let i = 0; i < 30_000 && state.phase !== "leg-over"; i++) {
    const { checkout, timer } = summarizePlay(state, config);
    if (timer !== null) expect(timer.totalMs, what).toBeGreaterThanOrEqual(leastVisitMs(3));
    let aim: Vec2 | null = null;
    let release = false;
    if (state.phase === "aiming") {
      const targets = boardTargets(state.geometry);
      const label = checkout?.[0]?.label;
      const target =
        label === undefined
          ? targets.reduce((a, b) => (b.hit.score > a.hit.score ? b : a))
          : targets.find((t) => t.label === label);
      if (target === undefined) throw new Error(`no ${label}`);
      const want = leadAim(state, config, target.aim, STEP);
      // The hint on show is that bed, where it will be when a dart thrown now sticks.
      if (checkout?.[0] !== undefined) {
        const now = leadAim(state, config, target.aim);
        expect(checkout[0].aim, what).toEqual(now);
      }
      aim = mouseFor(state, config, want);
      const near = Math.hypot(state.aim.x - want.x, state.aim.y - want.y) < 2;
      // Nobody throws at a bed that is behind something.
      const conditions = conditionsOf(state, config);
      const inMs = STEP + config.flightMs;
      const bed = inFront(target.aim, poseAfter(state, conditions, inMs));
      const hidden = blockerAt(bed, conditions, state.timeMs + inMs) !== null;
      release = near && !hidden && state.phaseMs > 100;
      if (release) {
        wanted = target;
        slowest = Math.max(slowest, state.phaseMs);
      }
    }
    const step = stepPlay(state, config, { aim, breathe: false, throw: release }, STEP, rng);
    state = step.state;
    for (const event of step.events) {
      expect(event.type, what).not.toBe("timedOut");
      if (event.type !== "landed") continue;
      darts++;
      expect({ what, hit: event.dart.hit }).toEqual({ what, hit: wanted?.hit });
    }
    if (i % 7 === 0) drawn += expectDrawnAsScored(state, config, what);
  }
  expect(state.phase, what).toBe("leg-over");
  expect(state.match.winner, what).toBe(0);
  expect(drawn, what).toBeGreaterThan(20);
  return { state, darts, slowest };
}

describe("every pair of hazards at its deepest", { timeout: 120_000 }, () => {
  it("covers all of them", () => {
    expect(HAZARDS).toHaveLength(17);
    expect(PAIRS).toHaveLength(136);
  });

  it.each(HAZARDS.slice(0, -1))(
    "%s: the leg is finished in par with each of the others",
    (first) => {
      for (const [a, b] of PAIRS.filter(([a]) => a === first)) {
        const what = `${a} + ${b}`;
        const { darts, slowest } = playOut(configOf([a, b]), [a, b], what);
        // 301: treble 20 twice or so and out, whatever the numbers' places.
        expect(darts, what).toBeLessThanOrEqual(8);
        expect(slowest, what).toBeLessThan(2000);
      }
    },
  );

  it("works the same whichever of the two comes first", () => {
    for (const [a, b] of PAIRS) {
      const outcome = (ids: string[]) => {
        const config = configOf(ids);
        const state = startOf(config, ids);
        const { board } = state;
        return { c: conditionsOf(state, config), board, hand: throwParamsOf(state, config) };
      };
      expect(outcome([a, b]), `${a} + ${b}`).toEqual(outcome([b, a]));
    }
  });
});

describe("the hazards that move and change the board, all at once", { timeout: 120_000 }, () => {
  const ALL = [
    "spinning-board",
    "heavy-swell",
    "shrinking-bull",
    "iced-rings",
    "shuffled-numbers",
    "sticky-floor",
    "last-call",
  ];

  it("still score each dart where it is drawn, with the player's own wide rings too", () => {
    for (const upgrades of [[], ["wide-lane", "fat-wire", "bullseye-lens", "dinner-plate"]]) {
      const what = `all, ${upgrades.join(" + ")}`;
      const { state } = playOut(configOf(ALL, upgrades), ALL, what);
      expect(state.spinDeg).toBeGreaterThan(0);
      expect(state.darts.some((d) => d.shift !== undefined && d.shift.x !== 0)).toBe(true);
    }
  });

  it.each(UPGRADE_CONTENT.map((d) => d.id))("play out with %s at its top level", (upgrade) => {
    // An upgrade may pull a dart into another bed or change what a bed scores, so here only the
    // drawing is checked, dart by dart, wherever they land.
    const config = configOf(ALL, [upgrade], { match: { startScore: 501 } });
    const rng = createRng(upgrade);
    let state = startOf(config, ALL);
    let drawn = 0;
    const aims = boardTargets(state.geometry).filter((_, i) => i % 9 === 0);
    for (let i = 0; i < 900; i++) {
      const target = aims[Math.floor(i / 45) % aims.length]?.aim ?? { x: 0, y: 0 };
      const aim = mouseFor(state, config, leadAim(state, config, target, STEP));
      const release = state.phase === "aiming" && state.phaseMs > 250;
      state = stepPlay(state, config, { aim, breathe: false, throw: release }, STEP, rng).state;
      drawn += expectDrawnAsScored(state, config, upgrade);
    }
    expect(drawn).toBeGreaterThan(300);
  });
});

describe("a board that turns and swings", () => {
  const BOTH = ["spinning-board", "heavy-swell"];

  it("is led by the AI, whose darts go where it aims on the board", () => {
    const config = configOf(BOTH, [], {
      seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
      match: { firstStarter: 1 },
    });
    const rng = createRng("led");
    let state = startOf(config, BOTH);
    const seen: number[] = [];
    for (let i = 0; i < 2000 && seen.length < 3; i++) {
      const step = stepPlay(state, config, { aim: null, breathe: false, throw: false }, STEP, rng);
      state = step.state;
      for (const event of step.events) {
        if (event.type !== "landed") continue;
        const { dart } = event;
        const aimed = onBoard(dart.reticle, poseOf(dart));
        const beds = boardTargets(state.geometry).map((t) => t.aim);
        seen.push(Math.min(...beds.map((b) => Math.hypot(b.x - aimed.x, b.y - aimed.y))));
        expect(dart.hit).toEqual(hitTest(onBoard(dart.landing, poseOf(dart)), state.geometry));
      }
    }
    expect(seen).toHaveLength(3);
    // To within what the board moves in one step.
    for (const off of seen) expect(off).toBeLessThan(2);
  });

  it("scores a dart where the board hangs when it sticks, not where it was thrown at", () => {
    const config = configOf(BOTH);
    const rng = createRng("late");
    let state = startOf(config, BOTH);
    const idle = { aim: null, breathe: false, throw: false };
    // Into the swing, where the board is moving.
    for (let i = 0; i < 20; i++) state = stepPlay(state, config, idle, STEP, rng).state;
    const at = inFront({ x: 0, y: 103 }, boardPose(state, config));
    state = stepPlay(state, config, { ...idle, aim: at, throw: true }, STEP, rng).state;
    const thrownAt = boardPose(state, config);
    // It sticks when its flight is over, which is within a step and not at the end of one.
    const pose = poseAfter(state, conditionsOf(state, config), config.flightMs);
    while (state.darts[0]?.stuck !== true) state = stepPlay(state, config, idle, STEP, rng).state;
    const dart = state.darts[0];
    expect(poseOf(dart)).toEqual(pose);
    expect(poseOf(dart)).not.toEqual(thrownAt);
    expect(dart.shift?.x).not.toBe(0);
    const on = onBoard(dart.landing, pose);
    expect(dart.hit).toEqual(hitTest(on, state.geometry));
    expect(Math.hypot(on.x, on.y - 103)).toBeGreaterThan(5);
  });

  it("saves and picks up mid-visit where it was, darts and swing included", () => {
    const config = configOf(BOTH);
    const rng = createRng("saved");
    let state = startOf(config, BOTH);
    const input = { aim: { x: 0, y: 103 }, breathe: false };
    for (let i = 0; i < 90; i++) {
      state = stepPlay(state, config, { ...input, throw: i === 30 }, STEP, rng).state;
    }
    expect(state.darts[0]?.shift).toBeDefined();
    const restored = restorePlay(config, JSON.parse(JSON.stringify(snapshotPlay(state))));
    expect(restored).toEqual(state);
    expect(boardPose(restored, config)).toEqual(boardPose(state, config));
  });
});

describe("a rival the hazards trouble", () => {
  it("scatters wider by what the hazards add, and aims at the same beds", () => {
    const landings = (hazards: string[]) => {
      const config = configOf(hazards, [], {
        seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
        match: { firstStarter: 1, startScore: 501 },
      });
      const rng = createRng("rival");
      let state = startOf(config, hazards);
      const darts: { reticle: Vec2; landing: Vec2 }[] = [];
      for (let i = 0; i < 400 && darts.length < 1; i++) {
        const step = stepPlay(
          state,
          config,
          { aim: null, breathe: false, throw: false },
          STEP,
          rng,
        );
        state = step.state;
        for (const e of step.events) if (e.type === "landed") darts.push(e.dart);
      }
      const dart = darts[0];
      if (dart === undefined) throw new Error("the rival never threw");
      const { reticle, landing } = dart;
      return { reticle, x: landing.x - reticle.x, y: landing.y - reticle.y };
    };
    const calm = landings([]);
    for (const [ids, wider] of [
      [["smoke-bank"], 1.2],
      [["jukebox"], 1.04],
      [["thin-air", "spotlight"], 1.26],
    ] as const) {
      const troubled = landings([...ids]);
      expect(troubled.reticle).toEqual(calm.reticle);
      expect(troubled.x).toBeCloseTo(calm.x * wider, 9);
      expect(troubled.y).toBeCloseTo(calm.y * wider, 9);
    }
  });
});
