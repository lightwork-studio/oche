import { CAREER, TOUR } from "../../core/career/game";
import { careerSaves } from "../../platform/career-save";
import type { SaveStorage } from "../../platform/save-slot";
import type { SceneFactory } from "../../render/view";
import { createCareerScene } from "./career-scene";
import type { DeskOptions, Opening } from "./desk";
import { keepIn, noteOf, troubleOf } from "./keeper";

/**
 * The player's own career, as the game plays it: it goes on where the save stands, or begins with making
 * a player, and is saved after every change. What keeps it from being saved stands over the page.
 */
export function createSavedCareer(
  storage: SaveStorage | null,
  options: Pick<DeskOptions, "onQuit" | "onMatch"> = {},
): SceneFactory {
  return (ctx) => {
    const saves = careerSaves(storage);
    const open = (): Opening => {
      const found = saves.load();
      return {
        career: found.status === "loaded" ? found.value : null,
        note: noteOf(found),
        trouble: troubleOf(found),
      };
    };
    return createCareerScene({
      ...options,
      api: CAREER,
      tour: TOUR,
      ...open(),
      reopen: open,
      keep: (career, fresh) => keepIn(saves, career, fresh),
    })(ctx);
  };
}
