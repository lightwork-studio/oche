import { CAREER, TOUR } from "../../core/career/game";
import type { Career } from "../../core/career/types";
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
import { keepCareer } from "./keeping";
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
    const keeping = keepCareer(storage);
    const opening = keeping.open();
    const from = opening.career ?? (opening.trouble === null ? (begin?.() ?? null) : null);
    return switchScenes((go) => {
      const office = (
        career: Career | null,
        page: Page,
        note: string | null,
        refused: Career | null = null,
      ): SceneFactory => {
        const behind = keeping.behind(career);
        return createCareerScene({
          api: CAREER,
          tour: TOUR,
          career,
          page,
          note,
          refused,
          trouble: career === null ? opening.trouble : null,
          reopen: keeping.open,
          keep: (next, fresh, leftMs) =>
            keeping.keep(next, leftMs === undefined ? { fresh } : { fresh, later: true, leftMs }),
          ...(behind === undefined ? {} : { saved: behind }),
          onMatch: (next) => go(board(next)),
          ...(onQuit === undefined ? {} : { onQuit }),
        });
      };
      const board =
        (career: Career): SceneFactory =>
        (at) => {
          /** A new career that found another one in its place. */
          let refused: Career | null = null;
          const game = createCareerGame({
            career,
            api: CAREER,
            page: {
              events: window,
              hidden: () => document.visibilityState === "hidden",
              reloads: desktopBridge(window) === null,
            },
            keep(next, leftMs) {
              const kept = keeping.keep(next, {
                fresh: false,
                later: true,
                ...(leftMs === undefined ? {} : { leftMs }),
              });
              if (kept.asks === true) refused = next;
              return kept;
            },
            unsaved: keeping.behind(career) !== undefined,
            prove: keeping.prove,
            pace: () => at.settings.get().opponentPace ?? OPPONENT_PACES[0],
            onDone: (next, note) => go(office(next, { kind: "match-result" }, note)),
            onLeave: (next, note) => go(office(next, waitingPage(next), note, refused)),
          });
          return ocheScene(at, game, { hud: (root, hud) => createBoardHud(root, hud, game) });
        };
      if (atBoard && from !== null && from.match !== null) return board(from);
      return office(from, waitingPage(from), opening.note);
    })(ctx);
  };
}

/** A match that is at the board is what the player comes back to. */
function waitingPage(career: Career | null): Page {
  return career === null || career.match === null ? { kind: "office" } : { kind: "match" };
}
