import { checkCareerFile, decodeCareer, encodeCareer } from "../core/career/save/save";
import type { Career } from "../core/career/types";
import { NewerSaveError } from "../core/save-file";
import {
  createSaveSlot,
  type LoadResult,
  type SaveResult,
  type SaveSlot,
  type SaveStorage,
} from "./save-slot";
import { type Haste, sharedHaste } from "./storage";

/**
 * The career's own save slot: the files `career`, `career.backup` and so on. Nothing here reads or writes
 * the run's, the daily run's or the profile's files.
 */
export const CAREER_SLOT = "career";

export type CareerSaveResult =
  | SaveResult
  /**
   * Another window has saved since this one last loaded or saved. Nothing was written. `career` is what
   * is in the file now, or null when it can't be read. Go on with it, or save over it with `over`.
   */
  | { readonly ok: false; readonly reason: "elsewhere"; readonly career: Career | null };

/**
 * Loads and saves the career, after every decision and every leg.
 *
 * **Two windows** share the file. The one that saves second would throw away what the other has played,
 * so it looks first: if the file isn't the one it knows, it doesn't write and gives back what is there.
 */
export interface CareerSaves {
  /** Whether saves are refused: the file is a newer game's, or couldn't be read yet. */
  readonly readOnly: boolean;
  readonly locked: boolean;
  load(haste?: Haste): LoadResult<Career>;
  /**
   * Saves `career`. With `over` it takes the place of whatever is there, for a new career the player has
   * confirmed. The one before stays as the backup until the next save.
   */
  save(career: Career, how?: { readonly haste?: Haste; readonly over?: boolean }): CareerSaveResult;
}

export function careerSaves(storage: SaveStorage | null): CareerSaves {
  const slot: SaveSlot<Career> = createSaveSlot(storage, CAREER_SLOT, {
    decode: decodeCareer,
    check: checkCareerFile,
    isNewer: (error) => error instanceof NewerSaveError,
  });
  return {
    get readOnly() {
      return slot.readOnly;
    },
    get locked() {
      return slot.locked;
    },
    load: (haste) => slot.load(haste),
    save(career, { haste, over = false } = {}) {
      const left = sharedHaste(haste);
      if (!over && !slot.readOnly && !slot.locked && slot.look(left()) === "changed") {
        const found = slot.load(left());
        if (found.status === "newer") {
          return { ok: false, reason: "read-only", message: "the slot holds a newer game's save" };
        }
        if (found.status === "locked") {
          return { ok: false, reason: "locked", message: "the slot's save hasn't been read yet" };
        }
        return {
          ok: false,
          reason: "elsewhere",
          career: found.status === "loaded" ? found.value : null,
        };
      }
      return slot.save(encodeCareer(career), left());
    },
  };
}
