import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import { createPipeline } from "../core/effects/pipeline";
import { onBoard } from "../core/play/board-motion";
import {
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  poseOf,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { createRng, createRngStream } from "../core/rng";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import { createThrowBot } from "./bot";
import { type SkillPolicy, skillPolicy } from "./policy";

const STEP = 1000 / 60;
const T20 = { x: 0, y: 103 };
const LEVEL = 4;

/** How far from the treble 20, on the board, the bot's darts stick on average, and the time-outs. */
function thrownUnder(hazard: string | null, policy: SkillPolicy, darts = 240) {
  const ids = hazard === null ? [] : [hazard];
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: createPipeline(ids.map((id) => GAME_CONTENT.createEffect(id, id, { cap: LEVEL }))),
    seats: [HUMAN_SEAT],
    match: { startScore: 10_000 },
    ...DEFAULT_PLAY_TIMING,
  };
  const rng = createRngStream("bot-hazards");
  const bot = createThrowBot(policy, createRng("bot-hazards/bot"));
  const built = Object.fromEntries(ids.map((id) => [id, { visits: LEVEL * 2, level: LEVEL }]));
  let state = startPlay(config, rng, [], built);
  const off: number[] = [];
  let timedOut = 0;
  while (off.length < darts) {
    const step = stepPlay(state, config, bot.input(state, config), STEP, rng);
    state = step.state;
    for (const event of step.events) {
      if (event.type === "timedOut") timedOut++;
      if (event.type !== "landed") continue;
      const on = onBoard(event.dart.landing, poseOf(event.dart));
      off.push(Math.hypot(on.x - T20.x, on.y - T20.y));
    }
  }
  return { miss: off.reduce((a, b) => a + b, 0) / off.length, timedOut };
}

describe("the bot among the venues' own hazards", { timeout: 120_000 }, () => {
  const calm = thrownUnder(null, skillPolicy(3));

  it("leads a swinging board: its darts go nearly as close to the bed as on a still one", () => {
    const { miss, timedOut } = thrownUnder("heavy-swell", skillPolicy(3));
    // The board swings by up to 32 mm. A bot that aimed where the bed hangs at rest would add most
    // of that to its misses.
    expect(miss).toBeLessThan(calm.miss + 4);
    expect(timedOut).toBe(0);
  });

  it("throws worse through the smoke and in the dark, and still throws", () => {
    for (const hazard of ["smoke-bank", "spotlight"]) {
      const { miss, timedOut } = thrownUnder(hazard, skillPolicy(3));
      expect(miss, hazard).toBeGreaterThan(calm.miss);
      expect(miss, hazard).toBeLessThan(calm.miss * 2);
      expect(timedOut, hazard).toBe(0);
    }
  });
});
