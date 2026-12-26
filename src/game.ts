import type { SaveStorage } from "./platform/save-slot";
import { pageStorage } from "./platform/storage";
import { createRunScene } from "./render/run-scene";
import type { SceneFactory } from "./render/view";
import { createCareerShell } from "./ui/career/career-shell";
import { createSavedCareer } from "./ui/career/saved-career";
import { CAREER_PLAIN, careerLine as careerLineOf } from "./ui/career/title-line";

/**
 * The whole game: the title with its runs, and the career behind it. Both keep their files in `storage`,
 * the page's by default, or nothing with null. Only the one the player is in is there, so nobody else writes.
 */
export function createGame(storage?: SaveStorage | null): SceneFactory {
  return (ctx) => {
    const saves = storage === undefined ? pageStorage(window).saves : storage;
    // The title is made anew each time the player comes back to it. It goes on with its seeds, and doesn't
    // tell them once more about their settings.
    const seeds = { used: 0 };
    const settingsTold = { told: false };
    const careerLine = { plain: CAREER_PLAIN, read: () => careerLineOf(saves) };
    return createCareerShell(
      (onCareer) => createRunScene({ storage: saves, seeds, settingsTold, onCareer, careerLine }),
      (onQuit) => createSavedCareer(saves, { onQuit }),
    )(ctx);
  };
}
