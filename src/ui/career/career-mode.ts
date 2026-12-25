import { careerApi } from "../../core/career/career";
import { TOUR } from "../../core/career/tour/tour";
import type { Career } from "../../core/career/types";
import { careerSaves } from "../../platform/career-save";
import { desktopBridge } from "../../platform/desktop";
import { OPPONENT_PACES } from "../../platform/settings";
import type { SaveStorage } from "../../platform/save-slot";
import { createCareerGame } from "../../render/career-game";
import type { RunPage } from "../../render/run-scene";
import { type GoTo, switchScenes } from "../../render/scene-switch";
import { ocheScene } from "../../render/throw-scene";
import type { SceneFactory } from "../../render/view";
import { createBoardHud } from "./board-hud";
import { createCareerScene } from "./career-scene";
import type { Page } from "./page";

export interface CareerModeOptions {
  /** Where the career is kept, or null to keep nothing. */
  readonly storage: SaveStorage | null;
  /** The career to go on with when none is kept. Left out, the player makes one first. */
  readonly fresh?: () => Career;
  /** Goes straight to the match at the board, if there is one, rather than to the page before it. */
  readonly atBoard?: boolean;
  /** Leaves the career for the title. */
  readonly onQuit?: () => void;
}

/**
 * The career as the player has it: the office and its pages, and the board for the matches, with the career
 * kept in its own slot after every change (`platform/career-save.ts`). A match that was left goes on from
 * where it was, also after the page was closed.
 */
export function createCareerMode(options: CareerModeOptions): SceneFactory {
  const { storage, onQuit } = options;
  const api = careerApi(TOUR);
  const saves = storage === null ? null : careerSaves(storage);
  const loaded = saves?.load();
  const kept = loaded?.status === "loaded" ? loaded.value : (options.fresh?.() ?? null);

  /** Keeps `career`, and says what the player should know if it can't be. */
  const keep = (career: Career): string | null => {
    const result = saves?.save(career) ?? { ok: true };
    if (result.ok) return null;
    return "reason" in result && result.reason === "elsewhere"
      ? "Another window has gone on with this career. What you do here isn't kept."
      : "This can't be kept right now. It only lasts until you close the game.";
  };

  return switchScenes((go: GoTo) => {
    const office = (career: Career | null, page: Page = { kind: "office" }): SceneFactory =>
      createCareerScene({
        api,
        tour: TOUR,
        career,
        page,
        keep: (next) => {
          keep(next);
        },
        onMatch: (next) => go(board(next)),
        ...(onQuit === undefined ? {} : { onQuit }),
      });
    const board = (career: Career): SceneFactory => {
      return (ctx) => {
        const page: RunPage = {
          events: window,
          hidden: () => document.visibilityState === "hidden",
          reloads: desktopBridge(window) === null,
        };
        const game = createCareerGame({
          career,
          api,
          page,
          keep,
          pace: () => ctx.settings.get().opponentPace ?? OPPONENT_PACES[0],
          onDone: (next) => go(office(next, { kind: "match-result" })),
          onLeave: (next) => go(office(next, { kind: "match" })),
        });
        return ocheScene(ctx, game, { hud: (root, hud) => createBoardHud(root, hud, game) });
      };
    };
    if (kept?.match != null) {
      return options.atBoard === true ? board(kept) : office(kept, { kind: "match" });
    }
    const waits = kept !== null && api.waiting(kept).kind === "match";
    return office(kept, waits ? { kind: "match" } : { kind: "office" });
  });
}
