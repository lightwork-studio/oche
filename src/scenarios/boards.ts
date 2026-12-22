import { NO_MODIFIERS, scaleRing } from "../core/board/geometry";
import { createBoardScene } from "../render/board-scene";
import type { SceneFactory } from "../render/view";

/** The regulation board, seen from the oche. */
export function defaultBoard(): SceneFactory {
  return createBoardScene(NO_MODIFIERS);
}

/** The board with its treble ring 1.5 times as wide. */
export function wideTreble(): SceneFactory {
  return createBoardScene(scaleRing(NO_MODIFIERS, "treble", 1.5));
}
