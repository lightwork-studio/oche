import type { Career } from "../../core/career/types";
import type { CareerSaves } from "../../platform/career-save";
import type { LoadResult } from "../../platform/save-slot";

/** How keeping a career went. */
export interface Kept {
  /** What stands over the page from now on, or null for nothing. */
  readonly note: string | null;
  /** The career to go on with instead: another window has played on with it. */
  readonly career?: Career;
}

const NEWER =
  "A newer version of the game has a career here. It is left alone, and this one isn't saved.";
const ELSEWHERE = "Your career went on in another window. This is where it stands now.";
const UNSAVED = "Your career couldn't be saved. The next thing you do tries again.";

/** Saves the career after every change, and says what is wrong when that doesn't work. */
export function keepIn(saves: CareerSaves, career: Career, fresh: boolean): Kept {
  let kept = saves.save(career, { over: fresh });
  if (!kept.ok && kept.reason === "elsewhere") {
    if (kept.career !== null) return { career: kept.career, note: ELSEWHERE };
    // What the other window left can't be read, so this one is the career.
    kept = saves.save(career);
  }
  return { note: kept.ok ? null : kept.reason === "read-only" ? NEWER : UNSAVED };
}

/** What is said as the career opens, or null when all is well. */
export function noteOf(found: LoadResult<Career>): string | null {
  switch (found.status) {
    case "empty":
      return null;
    case "loaded":
      return found.from === "save"
        ? null
        : "Your last save couldn't be read. You go on from the one before it.";
    case "unreadable":
      return found.kept
        ? "Your career couldn't be read. A copy of it is kept."
        : "Your career couldn't be read.";
    case "newer":
      return NEWER;
    case "locked":
      return "Your career can't be read right now. Go back to the title and try again.";
  }
}
