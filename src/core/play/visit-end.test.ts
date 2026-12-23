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

/**
 * The end of a visit as the player sees it: the match has counted the last dart and moved on, but
 * the darts are still in the board and the reticle still sways over it. Nothing may jump.
 */

const STEP = 1000 / 60;
/** The treble 20: the darts score, so the crowd moves too, as in a leg. */
const AIM = { x: 0, y: 103 };

const configOf = (id: string): PlayConfig => {
  const hazard = GAME_CONTENT.get(id).kind === "hazard";
  // A level a visit, so every visit's end changes the hazard.
  const numbers = hazard ? { cap: 6, visitsPerLevel: 1 } : {};
  return {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: createPipeline([GAME_CONTENT.createEffect(id, id, numbers)]),
    ...(hazard ? { hazards: [{ id, name: id, cap: 6 }] } : {}),
    seats: [HUMAN_SEAT, DEFAULT_OPPONENT],
    match: {},
    ...DEFAULT_PLAY_TIMING,
  };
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
