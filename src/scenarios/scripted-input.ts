import type { Vec2 } from "../core/vec2";
import { BINDINGS } from "../platform/bindings";
import type { InputSnapshot, InputTracker } from "../platform/input";
import type { SceneFactory, SceneView } from "../render/view";

/** What the script presses: the keys the game comes with. */
export const [THROW = ""] = BINDINGS.throw.keys;
export const [BREATHE = ""] = BINDINGS.breathe.keys;

/**
 * Input a scenario plays by itself, so a screenshot can show a throw in progress. It goes through
 * the scene's input tracker like a real mouse and keyboard: the pointer sits where the board
 * point appears on screen, and clicks and the breathe key follow the clock.
 */
export interface InputScript {
  /** Where to aim from each moment on, in time order, in board millimetres. */
  readonly aims: readonly { readonly fromMs: number; readonly at: Vec2 }[];
  /** Moments to click the primary button. */
  readonly throwsAtMs?: readonly number[];
  /** When to hold the breathe key. */
  readonly breathe?: { readonly fromMs: number; readonly toMs: number };
}

/** Runs `scene` with `script` in place of the player's input. */
export function scripted(scene: SceneFactory, script: InputScript): SceneFactory {
  return (ctx) => {
    let timeMs = 0;
    let view: SceneView | null = null;

    const pointer = (): { x: number; y: number } | null => {
      let aim: Vec2 | null = null;
      for (const step of script.aims) if (step.fromMs <= timeMs) aim = step.at;
      if (aim === null || view === null) return null;
      if (!view.boardToViewport) {
        throw new Error("a scripted input needs a scene with a board");
      }
      return view.boardToViewport(aim);
    };
    const input: InputTracker = {
      snapshot(): InputSnapshot {
        const b = script.breathe;
        return {
          pointer: pointer(),
          buttons: [],
          keys: b && timeMs >= b.fromMs && timeMs < b.toMs ? [BREATHE] : [],
        };
      },
      presses(code) {
        return code === THROW ? (script.throwsAtMs ?? []).filter((t) => t <= timeMs).length : 0;
      },
      dispose() {},
    };

    const inner = scene({ ...ctx, input });
    view = inner;
    return {
      ...inner,
      update(dtMs) {
        timeMs += dtMs;
        inner.update(dtMs);
      },
    };
  };
}
