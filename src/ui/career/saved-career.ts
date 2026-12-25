import { CAREER, TOUR } from "../../core/career/game";
import type { Career } from "../../core/career/types";
import { careerSaves } from "../../platform/career-save";
import { desktopBridge } from "../../platform/desktop";
import type { SaveStorage } from "../../platform/save-slot";
import { OPPONENT_PACES } from "../../platform/settings";
import { createCareerGame } from "../../render/career-game";
import { switchScenes } from "../../render/scene-switch";
import { ocheScene } from "../../render/throw-scene";
import type { SceneFactory } from "../../render/view";
import { createBoardHud } from "./board-hud";
import { createCareerScene } from "./career-scene";
import type { DeskOptions } from "./desk";
import { keepIn, noteOf } from "./keeper";
import type { Page } from "./page";

export interface SavedCareerOptions extends Pick<DeskOptions, "onQuit"> {
  /** The career to begin with where none is saved. Left out, the player makes one first. */
  readonly begin?: () => Career;
  /** Opens at the board, if a match is at it, rather than on the page before the match. */
  readonly atBoard?: boolean;
}

/**
 * The player's own career, as the game plays it: the office and its pages, and the board for the matches
 * (`render/career-game.ts`). It goes on where the save stands, or begins with making a player, and is saved
 * after every change and every leg. What keeps it from being saved stands over the page.
 */
export function createSavedCareer(
  storage: SaveStorage | null,
  options: SavedCareerOptions = {},
): SceneFactory {
  return (ctx) => {
    const { onQuit, begin, atBoard = false } = options;
    const saves = careerSaves(storage);
    const found = saves.load();
    const from =
      found.status === "loaded"
        ? found.value
        : found.status === "empty"
          ? (begin?.() ?? null)
          : null;
    /** The match that was at the board last, by its seed. The player walks on to each only once. */
    let begun = from?.match?.snapshot.rng.seed ?? null;
    return switchScenes((go) => {
      const office = (career: Career | null, page: Page, note: string | null): SceneFactory =>
        createCareerScene({
          api: CAREER,
          tour: TOUR,
          career,
          page,
          note,
          keep: (next, fresh) => keepIn(saves, next, fresh),
          onMatch: (next) => go(board(next)),
          ...(onQuit === undefined ? {} : { onQuit }),
        });
      const board =
        (career: Career): SceneFactory =>
        (at) => {
          const seed = career.match?.snapshot.rng.seed ?? null;
          const isNew = seed !== begun;
          begun = seed;
          const game = createCareerGame({
            career,
            api: CAREER,
            page: {
              events: window,
              hidden: () => document.visibilityState === "hidden",
              reloads: desktopBridge(window) === null,
            },
            keep: (next) => keepIn(saves, next, false),
            pace: () => at.settings.get().opponentPace ?? OPPONENT_PACES[0],
            walksOn: () => isNew && !at.settings.reducedMotion(),
            onDone: (next, note) => go(office(next, { kind: "match-result" }, note)),
            onLeave: (next, note) => go(office(next, waitingPage(next), note)),
          });
          return ocheScene(at, game, { hud: (root, hud) => createBoardHud(root, hud, game) });
        };
      if (atBoard && from !== null && from.match !== null) return board(from);
      return office(from, waitingPage(from), noteOf(found));
    })(ctx);
  };
}

/** A match that is at the board is what the player comes back to. */
function waitingPage(career: Career | null): Page {
  return career === null || career.match === null ? { kind: "office" } : { kind: "match" };
}
