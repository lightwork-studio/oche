import type { SaveStorage } from "./platform/save-slot";
import { pageStorage } from "./platform/storage";
import { createRunScene } from "./render/run-scene";
import type { SceneFactory } from "./render/view";
import { createCareerShell } from "./ui/career/career-shell";
import { onDemand } from "./ui/career/on-demand";
import "./ui/career/styles";
import { CAREER_PLAIN, careerLine } from "./ui/career/title-line";

type SavedCareer = typeof import("./ui/career/saved-career");

/**
 * The whole game: the title with its runs, and the career behind it. Both keep their files in `storage`,
 * the page's by default, or nothing with null. Only the one the player is in is there, so nobody else writes.
 *
 * The career's code is a script of its own, loaded while the title stands. Nothing here, nor anything the
 * title or the run uses, may import it in any other way: `e2e/career-loading.spec.ts` looks at what is in
 * the main script.
 */
export function createGame(storage?: SaveStorage | null): SceneFactory {
  return (ctx) => {
    const saves = storage === undefined ? pageStorage(window).saves : storage;
    // The title is made anew each time the player comes back to it. It goes on with its seeds, and doesn't
    // tell them once more about their settings.
    const seeds = { used: 0 };
    const settingsTold = { told: false };
    const code = onDemand(() => import("./ui/career/saved-career"));
    let careers: ReturnType<SavedCareer["savedCareers"]> | null = null;
    const careerTile = { plain: CAREER_PLAIN, read: () => careerLine(saves), code };
    return createCareerShell(
      (onCareer) => createRunScene({ storage: saves, seeds, settingsTold, onCareer, careerTile }),
      (onQuit) => {
        // The title only goes there once it has been loaded.
        if (code.now === null) throw new Error("the career isn't loaded yet");
        careers ??= code.now.savedCareers(saves);
        return careers({ onQuit });
      },
    )(ctx);
  };
}
