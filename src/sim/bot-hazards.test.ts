import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import { createPipeline } from "../core/effects/pipeline";
import { onBoard } from "../core/play/board-motion";
import {
  DEFAULT_PLAY_TIMING,
  dropped,
  HUMAN_SEAT,
  type PlayConfig,
  poseOf,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { createRng, createRngStream } from "../core/rng";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import type { ThrowBot } from "./bot";
import { BOT_KINDS, createBot } from "./bots";
import { createHumanBot, type HumanThrow, humanThrow } from "./human";
import { skillPolicy } from "./policy";

const STEP = 1000 / 60;
const T20 = { x: 0, y: 103 };
const LEVEL = 4;

/**
 * How far from the treble 20, on the board, the bot's darts stick on average, the share of them in it
 * and the time-outs.
 */
function thrownUnder(hazard: string | null, bot: ThrowBot, darts = 240) {
  const ids = hazard === null ? [] : [hazard];
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: createPipeline(ids.map((id) => GAME_CONTENT.createEffect(id, id, { cap: LEVEL }))),
    seats: [HUMAN_SEAT],
    // More than the darts of any test here can score, so the leg goes on.
    match: { startScore: 100_000 },
    ...DEFAULT_PLAY_TIMING,
  };
  const rng = createRngStream("bot-hazards");
  const built = Object.fromEntries(ids.map((id) => [id, { visits: LEVEL * 2, level: LEVEL }]));
  let state = startPlay(config, rng, [], built);
  const off: number[] = [];
  let timedOut = 0;
  let trebles = 0;
  let fell = 0;
  let aimed = 0;
  while (off.length < darts) {
    const input = bot.input(state, config);
    // Nothing but a timer runs outside the aiming, so that goes by in bigger steps.
    const dtMs = state.phase === "aiming" ? (input.forMs ?? STEP) : 100;
    if (state.phase === "aiming") aimed += dtMs;
    const step = stepPlay(state, config, input, dtMs, rng);
    state = step.state;
    for (const event of step.events) {
      if (event.type === "timedOut") timedOut++;
      if (event.type !== "landed") continue;
      const on = onBoard(event.dart.landing, poseOf(event.dart));
      off.push(Math.hypot(on.x - T20.x, on.y - T20.y));
      if (dropped(event.dart, state.geometry)) fell++;
      if (event.dart.hit.ring === "treble" && event.dart.hit.segment === 20) trebles++;
    }
  }
  return {
    miss: off.reduce((a, b) => a + b, 0) / off.length,
    trebles: trebles / off.length,
    dropped: fell / off.length,
    aimingMs: aimed / off.length,
    timedOut,
  };
}

describe.each(BOT_KINDS)(
  "the %s bot among the venues' own hazards",
  { timeout: 120_000 },
  (kind) => {
    const under = (hazard: string | null, darts?: number) =>
      thrownUnder(hazard, createBot(kind, 3, createRng("bot-hazards/bot")), darts);
    const calm = under(null, 800);

    it("leads a swinging board: its darts go nearly as close to the bed as on a still one", () => {
      const { miss, timedOut } = under("heavy-swell", 800);
      // The board swings by up to 32 mm. A bot that aimed where the bed hangs at rest would add most
      // of that to its misses.
      expect(miss).toBeLessThan(calm.miss + 4);
      expect(timedOut).toBe(0);
    });

    it("throws worse through the smoke and in the dark, and still throws", () => {
      for (const hazard of ["smoke-bank", "spotlight"]) {
        const { miss, timedOut } = under(hazard, 800);
        expect(miss, hazard).toBeGreaterThan(calm.miss * 1.05);
        expect(miss, hazard).toBeLessThan(calm.miss * 2);
        expect(timedOut, hazard).toBe(0);
      }
    });

    it("waits for the sign, the microphone and the cuckoo to be out of the way, and runs out of no clock", () => {
      for (const hazard of ["pub-sign", "boom-mic", "cuckoo-clock"]) {
        const { aimingMs, dropped, timedOut } = under(hazard, 800);
        expect(aimingMs, hazard).toBeGreaterThan(calm.aimingMs);
        // One that threw regardless would lose a dart in six or more. The microphone still gets one in
        // twenty: those that went wide of the bed, or were let go as it came back.
        expect(dropped, hazard).toBeLessThan(0.08);
        expect(timedOut, hazard).toBe(0);
      }
    });

    it("hits fewer trebles once ice has narrowed them", () => {
      expect(under("iced-rings", 800).trebles).toBeLessThan(0.9 * calm.trebles);
    });
  },
);

describe("the human bot among the venues' own hazards", { timeout: 120_000 }, () => {
  const DARTS = 2500;
  const under = (hazard: string | null, change: Partial<HumanThrow> = {}) => {
    const human = { ...humanThrow(3), ...change };
    const bot = createHumanBot(human, skillPolicy(3), createRng("bot-hazards/human"));
    return thrownUnder(hazard, bot, DARTS);
  };
  const calm = under(null);

  it("follows a swinging board by eye, and closer the more it leads it", () => {
    const usual = under("heavy-swell").miss;
    expect(usual).toBeGreaterThan(calm.miss);
    expect(under("heavy-swell", { lead: 0 }).miss).toBeGreaterThan(usual);
  });

  it("feels the jukebox in its hand and the thin air in its breath", () => {
    expect(under("jukebox").miss).toBeGreaterThan(calm.miss * 1.01);
    expect(under("thin-air").miss).toBeGreaterThan(calm.miss * 1.01);
  });

  it("holds its dart while smoke hides the bed, but not in the dark, which hides none", () => {
    expect(under("smoke-bank").aimingMs).toBeGreaterThan(calm.aimingMs + 50);
    expect(Math.abs(under("spotlight").aimingMs - calm.aimingMs)).toBeLessThan(50);
  });
});
