import type { Career } from "../../core/career/types";
import { careerSaves } from "../../platform/career-save";
import type { SaveStorage } from "../../platform/save-slot";
import type { Opening } from "./desk";
import { type Kept, keepIn, noteOf, troubleOf, UNPROVEN } from "./keeper";

/**
 * What the office and the board share of the career's save: what is in it now, as either may be left with
 * something that isn't, and whether what isn't is somebody new.
 */
export interface Keeping {
  /** Reads what is saved. */
  open(): Opening;
  /** Saves `career`, and reads it back at once unless `later`, where nobody has the time. */
  keep(career: Career, how: { fresh: boolean; later?: boolean; leftMs?: () => number }): Kept;
  /** Reads back what was saved last. Gives what to tell the player when that can't be done, or null. */
  prove(): string | null;
  /** What `career` would leave behind if it were dropped: what is saved instead. Undefined when it is saved. */
  behind(career: Career | null): Career | null | undefined;
}

export function keepCareer(storage: SaveStorage | null): Keeping {
  const saves = careerSaves(storage);
  let saved: Career | null = null;
  /** Whether what isn't saved is a new career, which may take the place of the one before. */
  let anew = false;
  const open = (): Opening => {
    const found = saves.load();
    saved = found.status === "loaded" ? found.value : null;
    return { career: saved, note: noteOf(found), trouble: troubleOf(found) };
  };
  const prove = (): string | null => {
    if (saves.prove()) return null;
    // The one before it is what the player would come back to.
    open();
    return UNPROVEN;
  };
  return {
    open,
    prove,
    keep(career, { fresh, later = false, leftMs }) {
      anew ||= fresh;
      const kept = keepIn(saves, career, anew, leftMs);
      if (!kept.saved) return kept;
      saved = kept.career ?? career;
      const unproven = later ? null : prove();
      if (unproven !== null) return { saved: false, note: unproven };
      anew = false;
      return kept;
    },
    behind: (career) => (career === saved ? undefined : anew ? null : saved),
  };
}
