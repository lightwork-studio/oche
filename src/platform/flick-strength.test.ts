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
import { flickResult } from "./flick";

/**
 * The two ways to throw in the same hands: a player who aims at the treble 20, waits for the reticle to
 * drift over it and lets go around the moment they meant to. How well they time it is the same for both.
 * Flick adds what a hand does to a push: it leans, and it is never quite as fast as the time before.
 */
interface Hands {
  /** How far off the moment they let go, in milliseconds (one standard deviation). */
  readonly timing: number;
  /** How a push leans, in degrees, and how long it takes, in milliseconds. */
  readonly lean: readonly [mean: number, spread: number];
  readonly took: readonly [mean: number, spread: number];
}

const STEP = 1000 / 60;
const TARGET: Vec2 = { x: 0, y: 103 };
const DARTS = 1500;

function play(hands: Hands, flick: boolean): number {
  const geometry = createBoardGeometry();
  const rng = createRng("same-hands");
  // Its own numbers, so both ways meet the same sway and the same scatter.
  const hand = createRng("push");
  let points = 0;
  for (let i = 0; i < DARTS; i++) {
    const { state, at } = letGo(rng, hands.timing);
    const lean = hand.gaussian(...hands.lean);
    const took = Math.max(1, hand.gaussian(...hands.took));
    const { push } = flickResult({ leanDeg: lean, tookMs: took });
    const aim = flick ? { x: at.x + push.x, y: at.y + push.y } : at;
    const { landing } = releaseDart(state, DEFAULT_THROW_PARAMS, aim, rng, geometry);
    points += hitTest(landing, geometry).score;
  }
  return points / DARTS;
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
  const usual: Hands = { timing: 45, lean: [3, 5], took: [80, 20] };

  it("score as much, for a player who pushes as hands do", () => {
    const click = play(usual, false);
    const flick = play(usual, true);
    expect(click).toBeGreaterThan(25);
    expect(flick / click).toBeGreaterThan(0.97);
    expect(flick / click).toBeLessThan(1.03);
  });

  it("score as much for a beginner with slower and less steady hands", () => {
    const beginner: Hands = { timing: 110, lean: [4, 6], took: [105, 25] };
    const share = play(beginner, true) / play(beginner, false);
    expect(share).toBeGreaterThan(0.95);
    expect(share).toBeLessThan(1.05);
  });

  it("reward a clean push: a wild one costs a good part of the points", () => {
    const wild: Hands = { ...usual, lean: [10, 16], took: [190, 90] };
    expect(play(wild, true) / play(wild, false)).toBeLessThan(0.85);
  });
});
