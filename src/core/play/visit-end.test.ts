import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../board/geometry";
import { GAME_CONTENT } from "../content/game";
import { HAZARD_CONTENT } from "../content/hazards";
import { TWIST_CONTENT } from "../content/twists";
import { createPipeline } from "../effects/pipeline";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS, reticleAt, stepThrower } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import {
  DEFAULT_OPPONENT,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayState,
  startPlay,
  stepPlay,
  throwParamsOf,
} from "./play";
import { RETICLE_FADE_MS, reticleShown } from "./reticle-shown";

/**
 * The end of a visit as the player sees it: the match has counted the last dart and moved on, but
 * the darts are still in the board and the reticle still sways over it. Nothing may jump.
 */

const STEP = 1000 / 60;
/** The treble 20: the darts score, so the crowd moves too, as in a leg. */
const AIM = { x: 0, y: 103 };

const configOf = (id: string, seats: PlayConfig["seats"] = [HUMAN_SEAT, DEFAULT_OPPONENT]) => {
  const hazard = GAME_CONTENT.get(id).kind === "hazard";
  // A level a visit, so every visit's end changes the hazard.
  const numbers = hazard ? { cap: 6, visitsPerLevel: 1 } : {};
  const config: PlayConfig = {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: createPipeline([GAME_CONTENT.createEffect(id, id, numbers)]),
    ...(hazard ? { hazards: [{ id, name: id, cap: 6 }] } : {}),
    seats,
    // Long enough for seven visits, whatever a twist makes of the singles.
    match: { startScore: 1001 },
    ...DEFAULT_PLAY_TIMING,
  };
  return config;
};

const reticle = (state: PlayState, config: PlayConfig): Vec2 =>
  reticleAt(state.thrower, throwParamsOf(state, config), state.aim);

const apart = (a: Vec2, b: Vec2): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The furthest the sway takes the reticle in one step, with the hand as it is in `state`. */
function normalStep(state: PlayState, config: PlayConfig): number {
  const params = throwParamsOf(state, config);
  let { thrower } = state;
  let furthest = 0;
  for (let i = 0; i < 5000; i++) {
    const next = stepThrower(thrower, params, false, STEP);
    const [from, to] = [reticleAt(thrower, params, AIM), reticleAt(next, params, AIM)];
    furthest = Math.max(furthest, apart(from, to));
    thrower = next;
  }
  return furthest;
}

describe("the end of a visit", { timeout: 30_000 }, () => {
  it.each([...HAZARD_CONTENT, ...TWIST_CONTENT].map((d) => d.id))(
    "%s: the reticle sways on without a jump until the darts are pulled out",
    (id) => {
      const config = configOf(id);
      const rng = createRng(`visit-end:${id}`);
      let state = startPlay(config, rng);
      let ends = 0;
      for (let i = 0; i < 20_000 && ends < 7; i++) {
        const mine = state.turn === 0;
        const aiming = state.phase === "aiming" && mine;
        const release = aiming && state.phaseMs > 300;
        const { state: next } = stepPlay(
          state,
          config,
          { aim: AIM, breathe: false, throw: release },
          STEP,
          rng,
        );
        if (mine && state.phase === "flight" && next.phase === "visit-over") {
          ends++;
          const jump = apart(reticle(state, config), reticle(next, config));
          expect(jump, `visit ${ends}`).toBeLessThanOrEqual(normalStep(state, config) * 1.01);
        }
        state = next;
      }
      expect(ends).toBe(7);
    },
  );
});

describe("the start of a visit", { timeout: 30_000 }, () => {
  /** How much of the reticle the player sees: none on the rival's visit. */
  const shown = (state: PlayState, config: PlayConfig): number =>
    state.turn === 0 && state.phase !== "leg-over" ? reticleShown(state, config) : 0;

  /**
   * Plays until the darts came out `count` times for another visit of the player's, who throws once
   * they have aimed for more than `aimMs`.
   */
  function pullOuts(config: PlayConfig, seed: string, count: number, aimMs = 300) {
    const rng = createRng(seed);
    let state = startPlay(config, rng);
    const seen: { jump: number; shown: number }[] = [];
    for (let i = 0; i < 40_000 && seen.length < count; i++) {
      const release = state.phase === "aiming" && state.turn === 0 && state.phaseMs > aimMs;
      const input = { aim: AIM, breathe: false, throw: release };
      const { state: next } = stepPlay(state, config, input, STEP, rng);
      if (state.turn === 0 && next.turn === 0) {
        const [from, to] = [shown(state, config), shown(next, config)];
        // It never pops in or out while the player throws on.
        expect(Math.abs(to - from)).toBeLessThanOrEqual(STEP / RETICLE_FADE_MS + 1e-9);
        if (state.phase === "visit-over" && next.phase === "aiming") {
          const jump = apart(reticle(state, config), reticle(next, config));
          if (jump > normalStep(state, config)) expect(Math.min(from, to)).toBe(0);
          seen.push({ jump, shown: Math.min(from, to) });
        }
      }
      state = next;
    }
    return seen;
  }

  // Without a rival every visit is followed by another of the player's.
  it.each([...HAZARD_CONTENT, ...TWIST_CONTENT].map((d) => d.id))(
    "%s: the reticle is out of sight when the next visit's sway takes over",
    (id) => {
      const seen = pullOuts(configOf(id, [HUMAN_SEAT]), `visit-start:${id}`, 5);
      expect(seen).toHaveLength(5);
      // It does jump, so on show it would be seen to.
      expect(Math.max(...seen.map((s) => s.jump))).toBeGreaterThan(10);
    },
  );

  it.each([0, 20, 60, 120])(
    "it fades in all the same when the player throws after %i ms, with the dart in the air",
    (aimMs) => {
      const config = configOf("happy-hour", [HUMAN_SEAT]);
      // The visits' first darts leave before the reticle is back.
      expect(aimMs + 2 * STEP).toBeLessThan(RETICLE_FADE_MS);
      expect(pullOuts(config, "visit-start:quick", 5, aimMs)).toHaveLength(5);
    },
  );

  it("hides it under Winner Stays On when the player throws again, and not when the turn passes", () => {
    const config: PlayConfig = {
      ...configOf("stay-on"),
      // The twist sets this rule before the leg, at 100 (`legConfig`). Lower, and over a long leg, it comes
      // up more often.
      match: { stayFrom: 60, startScore: 1001 },
    };
    expect(pullOuts(config, "visit-start:stays", 3)).toHaveLength(3);
    const plain = configOf("happy-hour");
    const rng = createRng("visit-start:passes");
    let state = startPlay(plain, rng);
    for (let i = 0; i < 3000; i++) {
      const input = { aim: AIM, breathe: false, throw: state.phaseMs > 300 };
      state = stepPlay(state, plain, input, STEP, rng).state;
      expect(reticleShown(state, plain)).toBe(1);
    }
  });
});
