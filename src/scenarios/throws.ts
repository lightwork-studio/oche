import { NO_MODIFIERS } from "../core/board/geometry";
import type { Vec2 } from "../core/vec2";
import { createThrowScene } from "../render/throw-scene";
import type { SceneFactory } from "../render/view";
import { scripted } from "./scripted-input";

const TREBLE_20: Vec2 = { x: 0, y: 103 };

/** Aiming at the treble 20 with the reticle swaying off it. */
export function aim(): SceneFactory {
  return scripted(createThrowScene({ modifiers: NO_MODIFIERS }), {
    aims: [{ fromMs: 0, at: TREBLE_20 }],
  });
}

/** Aiming at the bull with a held breath, the reticle drawn in and the breath half spent. */
export function breathe(): SceneFactory {
  return scripted(createThrowScene(), {
    aims: [{ fromMs: 0, at: { x: 0, y: 0 } }],
    breathe: { fromMs: 400, toMs: 60_000 },
  });
}

/** A dart just out of the hand, on its way to the treble 20. */
export function flight(): SceneFactory {
  return scripted(createThrowScene(), {
    aims: [{ fromMs: 0, at: TREBLE_20 }],
    throwsAtMs: [590],
  });
}

/** Three darts thrown at the treble 20, stuck in the board before they are pulled out. */
export function visit(): SceneFactory {
  return scripted(createThrowScene(), {
    aims: [{ fromMs: 0, at: TREBLE_20 }],
    throwsAtMs: [700, 1300, 1900],
  });
}

/** Three darts that miss: one in the board's black surround, one in the cabinet, one on a door. */
export function misses(): SceneFactory {
  return scripted(createThrowScene(), {
    aims: [
      { fromMs: 0, at: { x: -60, y: 196 } },
      { fromMs: 1000, at: { x: 250, y: -150 } },
      { fromMs: 1600, at: { x: -320, y: -40 } },
    ],
    throwsAtMs: [700, 1300, 1900],
  });
}
