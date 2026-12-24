import { NO_MODIFIERS, scaleRing } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import { maxLevel } from "../core/content/schema";
import { styleOf } from "../core/content/styles";
import { createPipeline } from "../core/effects/pipeline";
import { ownedEffects } from "../core/run/shop";
import { gearEffects } from "../core/run/style";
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

/**
 * The widest rings a run can have, a full case with the starting style that has the widest: the treble
 * reaches in to 87 mm and the outer bull out to 81.
 */
export function widestRings(): SceneFactory {
  const upgrades = ["fat-wire", "dinner-plate", "bullseye-lens", "old-faithful"];
  const levels = Object.fromEntries(upgrades.map((id) => [id, maxLevel(GAME_CONTENT.get(id))]));
  const effects = [
    ...gearEffects(styleOf("old-pair").gear),
    ...ownedEffects({ upgrades, levels }, GAME_CONTENT),
  ];
  return createBoardScene(createPipeline(effects).board(NO_MODIFIERS, {}));
}
