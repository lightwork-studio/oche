import { beforeEach, describe, expect, it, vi } from "vitest";
import { WEIGHED_PER_STEP } from "../ai/opponent";
import { NO_MODIFIERS } from "../board/geometry";
import { GAME_CONTENT } from "../content/game";
import { createPipeline } from "../effects/pipeline";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayState,
  startPlay,
  stepPlay,
} from "./play";

/** The beds whose spreads were worked out since the last reset: what takes the time. */
const work = vi.hoisted(() => ({ beds: 0 }));
vi.mock("../ai/scatter", async (original) => {
  const scatter = await original<typeof import("../ai/scatter")>();
  return {
    ...scatter,
    expectedOver: (...args: Parameters<typeof scatter.expectedOver>) => {
      work.beds++;
      return scatter.expectedOver(...args);
    },
  };
});

const STEP = 1000 / 60;
const IDLE = { aim: null, breathe: false, throw: false };

/** A leg an AI starts, under `ids`. Every average is new to the caches, or an earlier test did the work. */
function legUnder(ids: readonly string[], average: number) {
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: createPipeline(
      ids.map((id) => GAME_CONTENT.createEffect(id, id, id === "shrinking-bull" ? { cap: 3 } : {})),
    ),
    seats: [
      HUMAN_SEAT,
      { kind: "ai", name: "Rival", profile: { average, checkoutRate: average / 200 } },
    ],
    match: { firstStarter: 1 },
    ...DEFAULT_PLAY_TIMING,
    visitTimeMs: 2000,
  };
  return { config, state: startPlay(config, createRng("prep")) };
}

describe("an opponent who weighs up every bed", () => {
  beforeEach(() => {
    work.beds = 0;
  });

  it.each([
    ["topsy-turvy", 51],
    ["knock-first", 52],
    ["eye-opener", 53],
    ["hot-potato", 54],
  ] as const)("has it all worked out before the dart is due under %s", (id, average) => {
    const { config, state: from } = legUnder([id], average);
    const rng = createRng("darts");
    let state: PlayState = from;
    work.beds = 0;
    let total = 0;
    for (let thrown = 0; thrown < 9; ) {
      const before = work.beds;
      const step = stepPlay(state, config, IDLE, STEP, rng);
      const done = work.beds - before;
      total += done;
      expect(done).toBeLessThanOrEqual(WEIGHED_PER_STEP);
      if (step.events.some((e) => e.type === "released" && e.player === 1)) {
        thrown++;
        expect(done, `dart ${thrown}`).toBe(0);
      }
      state = step.state;
    }
    expect(total).toBeGreaterThan(0);
  });

  it("does it again a little at a time on every new board", () => {
    const { config, state: from } = legUnder(["topsy-turvy", "shrinking-bull"], 55);
    const rng = createRng("darts");
    let state: PlayState = from;
    const boards = new Set<unknown>();
    for (let i = 0; i < 6000 && state.phase !== "leg-over" && boards.size < 4; i++) {
      const before = work.beds;
      const step = stepPlay(state, config, IDLE, STEP, rng);
      const done = work.beds - before;
      expect(done).toBeLessThanOrEqual(WEIGHED_PER_STEP);
      if (step.events.some((e) => e.type === "released")) expect(done).toBe(0);
      if (state.turn === 1) boards.add(state.geometry);
      state = step.state;
    }
    expect(boards.size).toBeGreaterThan(2);
  });

  it("throws the darts it would without the time to prepare", () => {
    const darts = (stepMs: number, average: number) => {
      const { config, state: from } = legUnder(["topsy-turvy"], average);
      const rng = createRng("darts");
      let state: PlayState = from;
      const aims: unknown[] = [];
      while (aims.length < 6) {
        const step = stepPlay(state, config, { ...IDLE, aim: { x: 400, y: 0 } }, stepMs, rng);
        for (const e of step.events)
          if (e.type === "released" && e.player === 1) aims.push(e.dart.reticle);
        state = step.state;
      }
      return aims;
    };
    // In one long step it does all the work at once.
    expect(darts(700, 56)).toEqual(darts(STEP, 56));
  });

  it("does nothing under plain rules", () => {
    const { config, state: from } = legUnder([], 57);
    let state: PlayState = from;
    const rng = createRng("darts");
    work.beds = 0;
    for (let i = 0; i < 100; i++) state = stepPlay(state, config, IDLE, STEP, rng).state;
    expect(work.beds).toBe(0);
  });
});
