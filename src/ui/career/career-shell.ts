import { switchScenes } from "../../render/scene-switch";
import type { SceneFactory } from "../../render/view";

/**
 * The title and the career as one scene: whichever the player is in has the page to itself, and the other
 * is gone. `title` gets the way to the career, and `career` the way back.
 */
export function createCareerShell(
  title: (onCareer: () => void) => SceneFactory,
  career: (onQuit: () => void) => SceneFactory,
): SceneFactory {
  return switchScenes((go) => {
    const toTitle = (): SceneFactory => title(() => go(toCareer()));
    const toCareer = (): SceneFactory => career(() => go(toTitle()));
    return toTitle();
  });
}
