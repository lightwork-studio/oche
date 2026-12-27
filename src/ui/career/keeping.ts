import type { Career } from "../../core/career/types";
import { careerSaves } from "../../platform/career-save";
import type { SaveStorage } from "../../platform/save-slot";
import type { Opening } from "./desk";
import { type Kept, keepIn, leftBehind, NEWER, noteOf, troubleOf, UNPROVEN } from "./keeper";

/**
 * What the office and the board share of the career's save: what is in it now, as either may be left with
 * something that isn't, and whether what isn't is somebody new.
 */
export interface Keeping {
  /** Reads what is saved. */
  open(): Opening;
  /** Saves `career`, and reads it back at once unless `later`, where nobody has the time. */
  keep(career: Career, how: { fresh: boolean; later?: boolean; leftMs?: () => number }): Kept;
  /** Whether another window has gone on with what is saved, which the next `keep` finds. It only looks. */
  overtaken(): boolean;
  /** Reads back what was saved last. Gives what to tell the player when that can't be done, or null. */
  prove(): string | null;
  /** What the player would come back to without `career` (`leftBehind`). Undefined when it is saved. */
  behind(career: Career | null): Career | null | undefined;
}

export function keepCareer(storage: SaveStorage | null): Keeping {
  const saves = careerSaves(storage);
  let saved: Career | null = null;
  /** Whether what isn't saved is a new career, which may take the place of the one before. */
  let anew = false;
  /** Whether the last save failed, so that more than the next change would be lost. */
  let failed = false;
  const open = (): Opening => {
    const found = saves.load();
    saved = found.status === "loaded" ? found.value : null;
    failed = false;
    return { career: saved, note: noteOf(found), trouble: troubleOf(found) };
  };
  const prove = (): string | null => {
    if (saves.prove()) return null;
    // The one before it is what the player would come back to, or what another window has made of that.
    const found = saves.reload();
    saved = found.status === "loaded" ? found.value : null;
    failed = true;
    return found.status === "newer" ? NEWER : UNPROVEN;
  };
  return {
    open,
    overtaken: () => saves.overtaken(),
    prove,
    keep(career, { fresh, later = false, leftMs }) {
      anew ||= fresh;
      const kept = keepIn(saves, career, anew, leftMs);
      if (!kept.saved) {
        failed = true;
        return kept;
      }
      const asks = kept.career !== undefined && (failed || kept.asks === true);
      failed = false;
      saved = kept.career ?? career;
      const unproven = later ? null : prove();
      if (unproven !== null) return { saved: false, note: unproven };
      anew = false;
      return asks ? { ...kept, asks } : kept;
    },
    behind: (career) => (career === saved ? undefined : leftBehind(career, anew, saved)),
  };
}

/** What a match at the board needs of the career's save (`CareerGameOptions`). */
export interface BoardKeeping {
  keep(career: Career, leftMs?: () => number): Kept;
  overtaken(): boolean;
  prove(): string | null;
  /** Whether the career it sits down with isn't saved yet. */
  readonly unsaved: boolean;
  /** The career that found another one in its place, once the player has to say which one goes on. */
  refused(): Career | null;
}

export function boardKeeping(keeping: Keeping, career: Career): BoardKeeping {
  let refused: Career | null = null;
  return {
    keep(next, leftMs) {
      const how = { fresh: false, later: true };
      const kept = keeping.keep(next, leftMs === undefined ? how : { ...how, leftMs });
      if (kept.asks === true) refused = next;
      return kept;
    },
    overtaken: keeping.overtaken,
    prove: keeping.prove,
    unsaved: keeping.behind(career) !== undefined,
    refused: () => refused,
  };
}
