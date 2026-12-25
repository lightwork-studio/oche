import type { Career } from "../../core/career/types";
import type { CareerSaveResult, CareerSaves } from "../../platform/career-save";
import type { LoadResult } from "../../platform/save-slot";

/** How keeping a career went. */
export interface Kept {
  /** Whether it is saved now. What isn't is tried again, and asked about before the player leaves. */
  readonly saved: boolean;
  /** What stands over the page from now on, or null for nothing. */
  readonly note: string | null;
  /** The career to go on with instead: another window has played on with it. */
  readonly career?: Career;
}

/** Why there is a career that can't be opened. Nobody new is made over it without asking. */
export interface Trouble {
  readonly title: string;
  readonly text: string;
  /** Whether a new career may take its place, once the player has said so. */
  readonly anew: boolean;
}

const NEWER =
  "A newer version of the game has a career here. It is left alone, and this one isn't saved.";
const ELSEWHERE = "Your career went on in another window. This is where it stands now.";
const UNSAVED = "Your career couldn't be saved. The next thing you do tries again.";

/**
 * Saves the career after every change, and says what is wrong when that doesn't work. As the page is left,
 * `leftMs` says how long that may still wait for held files.
 */
export function keepIn(
  saves: CareerSaves,
  career: Career,
  fresh: boolean,
  leftMs?: () => number,
): Kept {
  const save = (over: boolean): CareerSaveResult =>
    saves.save(career, { over, ...(leftMs === undefined ? {} : { haste: leftMs() }) });
  let kept = save(fresh);
  if (!kept.ok && kept.reason === "locked") {
    // Another program had the file. Until it has been read again, every save would be refused.
    const found = saves.load(leftMs?.());
    if (!fresh && found.status === "loaded" && isAhead(found.value, career)) {
      return { saved: true, career: found.value, note: ELSEWHERE };
    }
    if (found.status !== "locked" && found.status !== "newer") {
      kept = save(true);
    }
  }
  if (!kept.ok && kept.reason === "elsewhere") {
    if (kept.career !== null) return { saved: true, career: kept.career, note: ELSEWHERE };
    // What the other window left can't be read, so this one is the career.
    kept = save(true);
  }
  if (kept.ok) return { saved: true, note: null };
  return { saved: false, note: kept.reason === "read-only" ? NEWER : UNSAVED };
}

/** Whether what is in the file isn't from this window: another career, or this one further on. */
function isAhead(found: Career, career: Career): boolean {
  return found.world.seed !== career.world.seed || found.step > career.step;
}

/** What is said as the career opens, or null when all is well. */
export function noteOf(found: LoadResult<Career>): string | null {
  return found.status === "loaded" && found.from === "backup"
    ? "Your last save couldn't be read. You go on from the one before it."
    : null;
}

/** Why the career that is there can't be opened, or null when it can, or when there is none. */
export function troubleOf(found: LoadResult<Career>): Trouble | null {
  switch (found.status) {
    case "empty":
    case "loaded":
      return null;
    case "locked":
      return {
        title: "Your career can't be opened right now",
        text: "It is there, but another program has its hands on the file. Give it a moment and try again.",
        anew: false,
      };
    case "newer":
      return {
        title: "Your career is ahead of this game",
        text: "A newer version of the game has saved it. Open it with that one. Here it is left alone.",
        anew: false,
      };
    case "unreadable":
      return {
        title: "Your career can't be read",
        text: found.kept
          ? "The file is damaged, and so is the one before it. A copy of both is kept."
          : "The file is damaged, and so is the one before it.",
        anew: true,
      };
  }
}
