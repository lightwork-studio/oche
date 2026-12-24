import { GAME_CONTENT } from "../../core/content/game";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { decodeRunSave } from "../../core/run/save";
import type { RunSave } from "../../core/run/session";
import type { InputTracker } from "../../platform/input";
import { RUN_SLOT } from "../../platform/run-save";
import { memorySaveStorage } from "../../platform/save-slot";
import { createRunGame } from "../../render/run-scene";
import { ocheScene } from "../../render/throw-scene";
import type { SceneFactory, SceneView } from "../../render/view";
import { BREATHE, THROW } from "../scripted-input";
import { inputAt, STORE_MOMENTS, type StoreMomentName } from "./moments";
import RUNS from "./runs.json";

/** The save the moment `name` starts from. `runs.json` has the text of each as the game writes it to its file. */
export function storeSave(name: StoreMomentName): RunSave {
  return decodeRunSave(RUNS[name], PLACEHOLDER_LADDER, { content: GAME_CONTENT });
}

/**
 * A moment of a real run at the oche, for the store's pictures and the trailer: the game goes on from the save
 * of the moment the seed names (`moments.ts`), and the test player throws.
 */
export function storeRun(): SceneFactory {
  return (ctx) => {
    const name = ctx.seed;
    if (!isMoment(name)) {
      const known = Object.keys(STORE_MOMENTS).join(", ");
      throw new RangeError(`no store moment "${name}" (known: ${known})`);
    }
    const storage = memorySaveStorage({ [RUN_SLOT]: RUNS[name] });
    const game = createRunGame(ctx.seed, { storage, start: "play", profile: false });
    let pointer: { x: number; y: number } | null = null;
    let breathing = false;
    let presses = 0;
    const input: InputTracker = {
      snapshot: () => ({ pointer, buttons: [], keys: breathing ? [BREATHE] : [] }),
      presses: (code) => (code === THROW ? presses : 0),
      dispose() {},
    };
    const inner: SceneView = ocheScene({ ...ctx, input }, game);
    return {
      ...inner,
      update(dtMs) {
        const { aim, breathe, throw: throws } = inputAt(name, game);
        if (aim !== null) pointer = inner.boardToViewport?.(aim) ?? null;
        breathing = breathe;
        if (throws && !game.waiting) presses++;
        inner.update(dtMs);
      },
    };
  };
}

function isMoment(name: string): name is StoreMomentName {
  return Object.hasOwn(STORE_MOMENTS, name);
}
