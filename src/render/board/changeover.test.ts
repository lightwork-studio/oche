import { describe, expect, it } from "vitest";
import { createBoardGeometry, NO_MODIFIERS, scaleRing } from "../../core/board/geometry";
import { GAME_CONTENT } from "../../core/content/game";
import { createPipeline } from "../../core/effects/pipeline";
import { DEFAULT_MATCH_CONFIG } from "../../core/match/match";
import {
  boardPose,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayState,
  startPlay,
  stepPlay,
} from "../../core/play/play";
import { createRng } from "../../core/rng";
import { DEFAULT_THROW_PARAMS } from "../../core/throw/thrower";
import { boardOnShow, CHANGEOVER_MS, poseOnShow, widestRadius } from "./changeover";

const STEP = 1000 / 60;
const NOBODY = { aim: null, breathe: false, throw: false };

/** A leg against the AI with the Wide Lane, on whose board the double ring is 30% wider. */
function config(upgrades: readonly string[] = ["wide-lane"]): PlayConfig {
  return {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    seats: [HUMAN_SEAT, { kind: "ai", name: "Walt", profile: { average: 40, checkoutRate: 0.15 } }],
    match: DEFAULT_MATCH_CONFIG,
    ...DEFAULT_PLAY_TIMING,
    visitTimeMs: 1000,
    effects: createPipeline(upgrades.map((id) => GAME_CONTENT.createEffect(id))),
  };
}

/** Every state of the first `ms` of a leg in which the player lets the timer throw. */
function states(c: PlayConfig, ms: number): PlayState[] {
  const rng = createRng("changeover");
  const all = [startPlay(c, rng)];
  for (let t = 0; t < ms; t += STEP) {
    all.push(stepPlay(all[all.length - 1] as PlayState, c, NOBODY, STEP, rng).state);
  }
  return all;
}

describe("the board as the turn changes", () => {
  const house = createBoardGeometry();
  const mine = createBoardGeometry(scaleRing(NO_MODIFIERS, "double", 1.3));

  it("slides from the last thrower's rings to the next one's, both ways, and is there in time", () => {
    const all = states(config(), 20_000);
    for (const [turn, from, to] of [
      [1, mine, house],
      [0, house, mine],
    ] as const) {
      const start = all.findIndex(
        (s, i) => s.turn === turn && all[i - 1] !== undefined && all[i - 1]?.turn !== turn,
      );
      expect(start).toBeGreaterThan(0);
      // Before the darts are pulled out, the last thrower's board is still up.
      expect(boardOnShow(all[start - 1] as PlayState, false)).toMatchObject({ share: 1 });
      expect(boardOnShow(all[start - 1] as PlayState, false).to.rings).toEqual(from.rings);
      const steps = Math.ceil(CHANGEOVER_MS / STEP) + 1;
      const seen = all.slice(start, start + steps).map((s) => boardOnShow(s, false));
      expect(seen[0]?.from.rings).toEqual(from.rings);
      expect(seen[0]?.to.rings).toEqual(to.rings);
      expect(seen[0]?.fromPlayer).toBe(1 - turn);
      expect(seen[0]?.share).toBeLessThan(0.05);
      // It only moves on, a little at a time, and ends on the next thrower's board.
      for (const [i, s] of seen.entries()) {
        const step = s.share - (seen[i - 1]?.share ?? 0);
        expect(step).toBeGreaterThanOrEqual(0);
        expect(step).toBeLessThan(0.1);
      }
      expect(seen[seen.length - 1]).toMatchObject({ share: 1 });
      expect(seen[seen.length - 1]?.from).toBe(seen[seen.length - 1]?.to);
      // No dart of theirs is in the air before it is done.
      expect(all.slice(start, start + steps).every((s) => s.phase === "aiming")).toBe(true);
    }
  });

  it("is on the next thrower's board at once with reduced motion", () => {
    for (const s of states(config(), 20_000)) {
      expect(boardOnShow(s, true)).toEqual({
        from: s.geometry,
        to: s.geometry,
        fromPlayer: s.turn,
        share: 1,
      });
    }
  });

  it("never moves while both throw at the same board, and opens the leg on the thrower's", () => {
    for (const s of states(config([]), 8000)) expect(boardOnShow(s, false).share).toBe(1);
    const [first] = states(config(), 0);
    expect(boardOnShow(first as PlayState, false)).toMatchObject({ share: 1 });
    expect(first?.geometry.rings).toEqual(mine.rings);
  });

  it("gives the wider of the two boards' sizes whoever throws", () => {
    for (const s of states(config(), 8000)) expect(widestRadius(s)).toBeCloseTo(171.2, 9);
  });
});

describe("a board that slips on its nail", () => {
  const c: PlayConfig = {
    ...config([]),
    effects: createPipeline([GAME_CONTENT.createEffect("one-nail", "one-nail", { cap: 3 })]),
  };
  const all = states(c, 60_000);
  const turns = (pose: (s: PlayState) => { readonly turnDeg: number }): number[] =>
    all.slice(1).map((s, i) => {
      const way = Math.abs(pose(s).turnDeg - pose(all[i] as PlayState).turnDeg);
      return Math.min(way, 360 - way);
    });

  it("turns to its new angle a little at a time", () => {
    // Play's own angle jumps as the darts are pulled out.
    expect(Math.max(...turns((s) => boardPose(s, c)))).toBeGreaterThan(3);
    expect(Math.max(...turns((s) => poseOnShow(s, c, false)))).toBeLessThan(0.8);
  });

  it("hangs just as play scores it whenever somebody aims or a dart is in the air", () => {
    const live = all.filter((s) => s.phase === "aiming" || s.phase === "flight");
    expect(live.some((s) => boardPose(s, c).turnDeg !== 0)).toBe(true);
    for (const s of live) expect(poseOnShow(s, c, false)).toEqual(boardPose(s, c));
  });

  it("is there at once with reduced motion", () => {
    for (const s of all) expect(poseOnShow(s, c, true)).toEqual(boardPose(s, c));
  });
});
