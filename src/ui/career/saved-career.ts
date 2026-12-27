import { CAREER, TOUR } from "../../core/career/game";
import { worldMark } from "../../core/career/names/names";
import { namedApi } from "../../core/career/names/show";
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
import { boardKeeping, keepCareer } from "./keeping";
import { type NameBook, nameBook } from "./name-book";
import type { Page } from "./page";

export interface SavedCareerOptions extends Pick<DeskOptions, "onQuit"> {
  /** The career to begin with where none is saved. Left out, the player makes one first. */
  readonly begin?: () => Career;
  /** Opens at the board, if a match is at it, rather than on the page before the match. */
  readonly atBoard?: boolean;
  /** The player's names. Left out, they are read from `storage`, and last as long as this scene. */
  readonly names?: NameBook;
}

/** The way into the career for as long as the game is open. The names are the same ones each time. */
export function savedCareers(
  storage: SaveStorage | null,
): (options: Pick<SavedCareerOptions, "onQuit">) => SceneFactory {
  const names = nameBook(storage);
  return (options) => createSavedCareer(storage, { ...options, names });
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
    const { names = nameBook(storage) } = options;
    const from = opening.career ?? (opening.trouble === null ? (begin?.() ?? null) : null);
    names.look(from === null ? undefined : worldMark(from.world));
    /** The match that was at the board last, by its seed. The player walks on to each only once. */
    let begun = from?.match?.snapshot.rng.seed ?? null;
    return switchScenes((go) => {
      const office = (
        career: Career | null,
        page: Page,
        note: string | null,
        refused: Career | null,
        after = true,
      ): SceneFactory => {
        const behind = keeping.behind(career);
        return createCareerScene({
          api: CAREER,
          tour: TOUR,
          names,
          career,
          page,
          note,
          refused,
          after,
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
          const seed = career.match?.snapshot.rng.seed ?? null;
          const isNew = seed !== begun;
          begun = seed;
          const { refused, ...kept } = boardKeeping(keeping, career);
          const game = createCareerGame({
            career,
            api: namedApi(CAREER, names.called),
            page: {
              events: window,
              hidden: () => document.visibilityState === "hidden",
              reloads: desktopBridge(window) === null,
            },
            ...kept,
            pace: () => at.settings.get().opponentPace ?? OPPONENT_PACES[0],
            walksOn: () => isNew && !at.settings.reducedMotion(),
            onDone: (next, note) => go(office(next, { kind: "match-result" }, note, null)),
            onLeave: (next, note) => go(office(next, waitingPage(next), note, refused())),
          });
          return ocheScene(at, game, { hud: (root, hud) => createBoardHud(root, hud, game) });
        };
      if (atBoard && from !== null && from.match !== null) return board(from);
      // Without a title there was nothing before it.
      return office(from, waitingPage(from), opening.note, null, onQuit !== undefined);
    })(ctx);
  };
}

/** A match that is at the board is what the player comes back to. */
function waitingPage(career: Career | null): Page {
  return career === null || career.match === null ? { kind: "office" } : { kind: "match" };
}
