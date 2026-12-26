import type { Career } from "../../core/career/types";
import type { CareerSaveResult, CareerSaves } from "../../platform/career-save";
import type { LoadResult } from "../../platform/save-slot";
import { fullName } from "./format";

/** How keeping a career went. */
export interface Kept {
  /** Whether it is saved now. What isn't is tried again, and asked about before the player leaves. */
  readonly saved: boolean;
  /** What stands over the page from now on, or null for nothing. */
  readonly note: string | null;
  /** The career to go on with instead: another window has played on with it. */
  readonly career?: Career;
  /**
   * Whether the player has to say which one goes on, `career` or the one that was to be kept: that one is new,
   * or has more to it than the last change that is saved nowhere.
   */
  readonly asks?: boolean;
  /** Whether a newer game's save is there, so that this game can come back to none. */
  readonly ahead?: true;
}

/** Why there is a career that can't be opened. Nobody new is made over it without asking. */
export interface Trouble {
  readonly title: string;
  readonly text: string;
  /** Whether a new career may take its place, once the player has said so. */
  readonly anew: boolean;
}

export const NEWER =
  "A newer version of the game has a career here. It is left alone, and this one isn't saved.";
const ELSEWHERE = "Your career went on in another window. This is where it stands now.";
const UNSAVED = "Your career couldn't be saved. The next thing you do tries again.";
export const UNPROVEN =
  "Your last steps can't be saved yet. All before them is safe. Play on, and the next step tries again, or leave and go on from the last save.";

/**
 * Saves the career after every change, and says what is wrong when that doesn't work. A `fresh` one takes the
 * place of the career that was there when the player was asked, and of no other. As the page is left,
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
  if (!kept.ok && kept.reason === "elsewhere") {
    if (kept.career !== null) {
      return {
        saved: true,
        career: kept.career,
        note: ELSEWHERE,
        ...(fresh || kept.unproven === true ? { asks: true } : {}),
      };
    }
    // What the other window left can't be read, so this one is the career.
    kept = save(true);
  }
  if (kept.ok) return { saved: true, note: null };
  const notes = { "read-only": NEWER, invalid: UNPROVEN } as const;
  return {
    saved: false,
    note: Object.hasOwn(notes, kept.reason) ? notes[kept.reason as keyof typeof notes] : UNSAVED,
    ...(kept.reason === "read-only" ? { ahead: true } : {}),
  };
}

/**
 * Whether two careers are one, however far each has gone. Two windows can begin with the same seed, and make
 * somebody else each.
 */
export function isSameCareer(a: Career, b: Career): boolean {
  const name = ({ world }: Career): string => {
    const you = world.people.find((p) => p.id === world.playerId);
    return you === undefined ? "" : fullName(you);
  };
  return a.world.seed === b.world.seed && name(a) === name(b);
}

/**
 * What the player comes back to if they drop `career`, which isn't saved: the one that is, or null where that
 * is somebody else's, as nothing of a new one is saved. One that was to take the place of another window's is
 * `fresh` as well, and yet the same career.
 */
export function leftBehind(
  career: Career | null,
  fresh: boolean,
  saved: Career | null,
): Career | null {
  const same = career !== null && saved !== null && isSameCareer(career, saved);
  return fresh && !same ? null : saved;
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
