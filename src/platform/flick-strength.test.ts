import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../core/board/geometry";
import { hitTest } from "../core/board/hit-test";
import { createRng, type Rng } from "../core/rng";
import {
  DEFAULT_THROW_PARAMS,
  releaseDart,
  reticleAt,
  startThrower,
  stepThrower,
} from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import { type FakeScreen, fakeMouse, pushPath } from "../testing/fake-mouse";

/**
 * The two ways to throw in the same hands: a player who aims at the treble 20, waits for the reticle to
 * drift over it and lets go around the moment they meant to. How well they time it is the same for both.
 * Flick adds what a hand does to a push: it leans, and it is never quite as fast as the time before. The push
 * goes the whole way through the mouse, the screen and its edges, and the game's own reading of it.
 */
interface Hands {
  /** How far off the moment they let go, in milliseconds (one standard deviation). */
  readonly timing: number;
  /** How a push leans, in degrees, and how long the whole of it takes, in milliseconds. */
  readonly lean: readonly [mean: number, spread: number];
  readonly took: readonly [mean: number, spread: number];
}

const STEP = 1000 / 60;
const TARGET: Vec2 = { x: 0, y: 103 };
const DARTS = 1500;
/** How far a hand pushes, in centimetres. */
const PUSH_CM: readonly [mean: number, spread: number] = [3.5, 0.8];

interface Setup extends FakeScreen {
  readonly dpi: number;
  /** How often the mouse reports, in milliseconds. */
  readonly everyMs: number;
}
const USUAL: Setup = { width: 1920, height: 1080, lockAfterMs: 15, dpi: 1200, everyMs: 1 };

/** The points a dart brings, thrown with a click or, on `setup`, with a flick. */
function play(hands: Hands, setup: Setup | null, darts = DARTS): number {
  const geometry = createBoardGeometry();
  const rng = createRng("same-hands");
  // Its own numbers, so both ways meet the same sway and the same scatter.
  const hand = createRng("push");
  let points = 0;
  for (let i = 0; i < darts; i++) {
    const { state, at } = letGo(rng, hands.timing);
    const leanDeg = hand.gaussian(...hands.lean);
    const ms = Math.max(20, hand.gaussian(...hands.took));
    const cm = Math.max(1.5, hand.gaussian(...PUSH_CM));
    let aim = at;
    if (setup !== null) {
      const mouse = fakeMouse(setup, "flick");
      mouse.pointer.point(at.x, at.y);
      mouse.step();
      mouse.pointer.push(pushPath({ ms, leanDeg, cm }, setup.dpi, setup.everyMs));
      const { push } = mouse.step();
      aim = { x: at.x + push.x, y: at.y + push.y };
    }
    const { landing } = releaseDart(state, DEFAULT_THROW_PARAMS, aim, rng, geometry);
    points += hitTest(landing, geometry).score;
  }
  return points / darts;
}

/** The hand as the player lets go: near the moment within a second and a half the reticle is closest. */
function letGo(rng: Rng, timing: number) {
  const states = [startThrower(DEFAULT_THROW_PARAMS, rng)];
  for (let i = 0; i < 90; i++) {
    const last = states[i];
    if (last !== undefined) states.push(stepThrower(last, DEFAULT_THROW_PARAMS, true, STEP));
  }
  const off = states.map((s) => {
    const { x, y } = reticleAt(s, DEFAULT_THROW_PARAMS, TARGET);
    return Math.hypot(x - TARGET.x, y - TARGET.y);
  });
  const best = off.indexOf(Math.min(...off.slice(15)));
  const late = Math.round(rng.gaussian(0, timing) / STEP);
  const state = states[Math.min(states.length - 1, Math.max(0, best + late))];
  if (state === undefined) throw new Error("no hand");
  return { state, at: TARGET };
}

describe("the Flick controls in the same hands as a click", { timeout: 60_000 }, () => {
  const usual: Hands = { timing: 45, lean: [3, 5], took: [130, 35] };

  it("score as much, for a player who pushes as hands do", () => {
    const click = play(usual, null);
    const flick = play(usual, USUAL);
    expect(click).toBeGreaterThan(25);
    expect(flick / click).toBeGreaterThan(0.97);
    expect(flick / click).toBeLessThan(1.03);
  });

  it("score as much for a beginner with slower and less steady hands", () => {
    const beginner: Hands = { timing: 110, lean: [4, 6], took: [170, 45] };
    const share = play(beginner, USUAL) / play(beginner, null);
    expect(share).toBeGreaterThan(0.95);
    expect(share).toBeLessThan(1.05);
  });

  it("reward a clean push: a wild one costs a good part of the points", () => {
    const wild: Hands = { ...usual, lean: [10, 16], took: [310, 150] };
    expect(play(wild, USUAL) / play(wild, null)).toBeLessThan(0.85);
  });

  it("score as much with every mouse in every window, and where the browser won't hold the pointer", () => {
    const darts = 250;
    const click = play(usual, null, darts);
    for (const [width, height] of [
      [800, 600],
      [1280, 720],
      [1920, 1080],
      [3840, 2160],
    ] as const) {
      for (const dpi of [800, 1600, 3200, 6400]) {
        for (const [lockAfterMs, everyMs] of [
          [15, 8],
          [40, 1],
          [null, 1],
          [null, 8],
        ] as const) {
          const share = play(usual, { width, height, dpi, lockAfterMs, everyMs }, darts) / click;
          const what = `${width} × ${height}, ${dpi} DPI, held after ${lockAfterMs}, every ${everyMs}`;
          expect(share, what).toBeGreaterThan(0.95);
          expect(share, what).toBeLessThan(1.05);
        }
      }
    }
  });
});
