import { GAME_CONTENT } from "../core/content/game";
import type { HazardState, ShuffleState } from "../core/content/hazards";
import { createPipeline, type EffectStates } from "../core/effects/pipeline";
import type { HazardInfo } from "../core/play/play";
import { DEFAULT_THROW_PARAMS, type ThrowParams } from "../core/throw/thrower";
import { createThrowScene } from "../render/throw-scene";
import type { SceneFactory } from "../render/view";
import { scripted } from "./scripted-input";

/** A hand without sway or scatter, so a scripted dart lands where it is aimed. */
const STEADY: ThrowParams = {
  ...DEFAULT_THROW_PARAMS,
  sway: { ...DEFAULT_THROW_PARAMS.sway, amplitudeMm: 0 },
  scatterMm: 0,
};

/** The hazards `ids` from the game's content, capped at `cap`, as play and the HUD take them. */
function hazards(ids: readonly string[], cap: number) {
  const effects = ids.map((id) => GAME_CONTENT.createEffect(id, id, { cap }));
  const info: HazardInfo[] = ids.map((id) => ({ id, name: GAME_CONTENT.get(id).name, cap }));
  return { effects: createPipeline(effects), hazards: info };
}

/** A hazard built up to `level` over the leg's visits so far. */
function built(level: number): HazardState {
  return { visits: level * 2, level };
}

/** The board's places with these pairs swapped. */
function places(swaps: readonly (readonly [number, number])[]): number[] {
  const order = Array.from({ length: 20 }, (_, i) => i);
  for (const [a, b] of swaps) {
    const kept = order[a] ?? a;
    order[a] = order[b] ?? b;
    order[b] = kept;
  }
  return order;
}

/**
 * Late in a leg with the board hazards built up: the board turning at full speed, six pairs of
 * numbers swapped, and the bull worn down two levels. The player's three darts are in, turned
 * round with the board since they stuck, and the HUD lists the three hazards with their levels.
 */
export function board(): SceneFactory {
  const setup = hazards(["spinning-board", "shuffled-numbers", "shrinking-bull"], 3);
  const shuffle: ShuffleState = {
    ...built(3),
    places: places([
      [0, 5],
      [2, 11],
      [7, 14],
      [3, 9],
      [16, 19],
      [1, 12],
    ]),
  };
  const states: EffectStates = {
    "spinning-board": built(3),
    "shuffled-numbers": shuffle,
    "shrinking-bull": built(2),
  };
  return scripted(createThrowScene({ throw: STEADY, ...setup, effectStates: states }), {
    aims: [
      { fromMs: 0, at: { x: 0, y: 103 } },
      { fromMs: 800, at: { x: 60, y: 84 } },
      { fromMs: 1300, at: { x: -40, y: -120 } },
    ],
    throwsAtMs: [500, 1000, 1500],
  });
}

/**
 * The lights failing in a power cut at full strength, caught at the bottom of a dip, with the
 * floor sticky and the visit timer cut by last call. One dart is in the board.
 */
export function powerCut(): SceneFactory {
  const setup = hazards(["power-cut", "sticky-floor", "last-call"], 3);
  const states: EffectStates = {
    "power-cut": built(3),
    "sticky-floor": built(2),
    "last-call": built(2),
  };
  return scripted(createThrowScene({ throw: STEADY, ...setup, effectStates: states }), {
    aims: [
      { fromMs: 0, at: { x: 0, y: 140 } },
      { fromMs: 1800, at: { x: 40, y: 60 } },
    ],
    throwsAtMs: [1200],
  });
}
