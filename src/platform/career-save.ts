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
   * `unproven` says that what this window saved last couldn't be read back either, so that it is in no file.
   */
  | {
      readonly ok: false;
      readonly reason: "elsewhere";
      readonly career: Career | null;
      readonly unproven?: true;
    };

/**
 * Loads and saves the career, after every decision and every leg.
 *
 * **Two windows** share the file. The one that saves second would throw away what the other has played,
 * so it looks first: if the file isn't the one it knows, it doesn't write and gives back what is there.
 * What the backup holds of this window's own is no other window's, so it goes on over that.
 * It goes on refusing until it is told which career to go on with: by a `load`, by saving a career that was
 * made from the one it gave back, or by `over`, once the player has seen what that would take the place of.
 *
 * **The backup** only ever is a career that has been read back in full. That takes longer than a frame
 * for an old career, so `prove` does it when nobody is waiting, and `save` when nobody has.
 *
 * **A career that can't be read back** would be lost with the window. Once one has been written, every save
 * is read back before it is written, until one can be: the others are refused as `invalid`, and the file and
 * its backup stay as they are.
 */
export interface CareerSaves {
  /** Whether saves are refused: the file is a newer game's, or couldn't be read yet. */
  readonly readOnly: boolean;
  readonly locked: boolean;
  load(haste?: Haste): LoadResult<Career>;
  /**
   * Saves `career`. With `over` it takes the place of the career this window loaded, saved or was given back
   * last, for a new one the player has confirmed. One that has come there since is given back first, as it is
   * without `over`. The one before stays as the backup until the next save.
   */
  save(career: Career, how?: { readonly haste?: Haste; readonly over?: boolean }): CareerSaveResult;
  /**
   * Reads what was saved last back in full (some 10 to 80 ms), so that the next save doesn't have to.
   * To be called in a pause: on a screen's way in, or between two legs. Says whether it can be loaded. If
   * it can't, `reload` gives the one before it.
   */
  prove(): boolean;
  /**
   * Loads what is saved without the player seeing it. Unlike after a `load`, another window's career that is
   * found there is still given back by the next save.
   */
  reload(haste?: Haste): LoadResult<Career>;
}

/**
 * Marks the career that was given back to a window. Every change to a career copies its fields, and the
 * mark with them, and no file ever has it.
 */
const GIVEN_BACK = Symbol("given back");
type Marked = Career & { readonly [GIVEN_BACK]?: number };
const marked = (career: Career, by: number): Marked => ({ ...career, [GIVEN_BACK]: by });

/**
 * How many of the careers a window has loaded or saved it still knows. The save and its backup are two of them,
 * and the backup falls further behind while saves are damaged.
 */
const KNOWN = 4;

export function careerSaves(storage: SaveStorage | null): CareerSaves {
  const open = (): SaveSlot<Career> =>
    createSaveSlot(storage, CAREER_SLOT, {
      decode: decodeCareer,
      check: checkCareerFile,
      isNewer: (error) => error instanceof NewerSaveError,
    });
  let slot = open();
  /** What was saved last, and what of it has been read back. */
  let written: string | null = null;
  let proven: string | null = null;
  /** The last refusal nobody has answered yet, by its number, with what was given back. */
  let refusals = 0;
  let refused: Career | null | undefined;
  /** What this window loaded or saved last, as a file's text or as it was read from one. */
  let last: string | Career | null = null;
  /** What it had before that, and what it found in the backup, the last first. */
  let before: readonly (string | Career)[] = [];
  const remember = (career: string | Career | null): void => {
    if (career !== null) before = [career, ...before].slice(0, KNOWN);
  };
  /** Whether the last career that was read back couldn't be, so that the next one is before it is written. */
  let doubtful = false;

  const prove = (): boolean => {
    if (written === proven) return true;
    try {
      if (written !== null) decodeCareer(written);
    } catch {
      doubtful = true;
      return false;
    }
    proven = written;
    return true;
  };

  /**
   * Whether what was found is this window's. In the backup that is any it has loaded or saved. In the save
   * itself only the last: an older one is there because another window has gone back to it. All are read, as
   * that puts their fields in order.
   */
  const isOwn = (found: Career, from: "save" | "backup"): boolean => {
    const text = encodeCareer(found);
    return [last, ...(from === "backup" ? before : [])].some((known) => {
      if (known === null) return false;
      if (known === text) return true;
      try {
        return encodeCareer(typeof known === "string" ? decodeCareer(known) : known) === text;
      } catch {
        // It couldn't be read back, so it isn't the one that was found.
        return false;
      }
    });
  };

  const load = (haste?: Haste): LoadResult<Career> => {
    written = null;
    proven = null;
    // The slot takes the backup for what it last wrote there, and another window may have written there since.
    // With that same career back in the save, the next save would leave the other's in the backup. A new slot
    // knows nothing of it.
    if (doubtful) slot = open();
    return slot.load(haste);
  };

  /** Loads what is there, and takes note of whose it is: what isn't this window's is given back by a save. */
  const reload = (haste?: Haste): LoadResult<Career> => {
    const found = load(haste);
    if (found.status === "newer" || found.status === "locked") return found;
    refusals++;
    if (found.status !== "loaded") refused = found.status === "empty" ? undefined : null;
    else if (isOwn(found.value, found.from)) {
      if (found.from === "backup") remember(found.value);
      refused = undefined;
    } else refused = marked(found.value, refusals);
    return found;
  };

  return {
    get readOnly() {
      return slot.readOnly;
    },
    get locked() {
      return slot.locked;
    },
    load(haste) {
      refused = undefined;
      const found = load(haste);
      if (found.status === "loaded") {
        remember(last);
        last = found.value;
      }
      return found;
    },
    reload,
    prove,
    save(career, { haste, over = false } = {}) {
      const left = sharedHaste(haste);
      if (!slot.readOnly) {
        // Nobody knows what is in a file that couldn't be read the last time.
        const look = slot.locked ? "changed" : slot.look(left());
        if (look === "held") {
          const message = "the save can't be read now, so nobody knows whose it is";
          return { ok: false, reason: "storage", message };
        }
        let unproven = false;
        if (look === "changed") {
          unproven = !prove();
          const found = reload(left());
          if (found.status === "newer") {
            return {
              ok: false,
              reason: "read-only",
              message: "the slot holds a newer game's save",
            };
          }
          if (found.status === "locked") {
            return { ok: false, reason: "locked", message: "the slot's save hasn't been read yet" };
          }
        }
        // What was given back before is what the player has seen.
        const answered = over || (career as Marked)[GIVEN_BACK] === refusals;
        if (refused !== undefined && !(look === "same" && answered)) {
          const answer = { ok: false, reason: "elsewhere", career: refused } as const;
          return unproven ? { ...answer, unproven } : answer;
        }
      }
      if (!prove()) load(left());
      const text = encodeCareer(career);
      if (doubtful) {
        try {
          decodeCareer(text);
        } catch (error) {
          const message = error instanceof Error ? error.message : String(error);
          return { ok: false, reason: "invalid", message };
        }
      }
      const result = slot.save(text, left());
      if (result.ok) {
        if (doubtful) proven = text;
        doubtful = false;
        // The career that was given back is the backup now, and the player has chosen this one.
        remember(last);
        if (refused) remember(refused);
        last = text;
        written = text;
        refused = undefined;
      }
      return result;
    },
  };
}
