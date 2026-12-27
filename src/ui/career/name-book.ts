import { decodeNames, encodeNames } from "../../core/career/names/file";
import { carryOver, isNone, type Names, NO_NAMES } from "../../core/career/names/names";
import { type Called, calledWith } from "../../core/career/names/show";
import { NewerSaveError } from "../../core/save-file";
import { createSaveSlot, type LoadResult, type SaveStorage } from "../../platform/save-slot";
import { type CareerSource, namedSource } from "./source";

/** The names' own files, beside the career's: without them everybody is called what the game calls them. */
export const NAMES_SLOT = "career-names";

/**
 * The player's names as this window has them, and the file they are kept in. The career's save knows nothing of
 * them. When the file can't be read, the career goes on under the names this window knows, and nothing is
 * written over what may still be good.
 *
 * There is one for as long as the game is open (`saved-career.ts`). So names that couldn't be saved stay, and
 * are tried again whenever the file is looked at. What another window has kept in the meantime stays, too: only
 * what this one has changed goes over it (`carryOver`).
 */
export interface NameBook {
  readonly names: Names;
  readonly called: Called;
  /** What is wrong with the file, in a sentence, or null. */
  readonly trouble: string | null;
  /** Whether the names can be changed now. Not over a newer game's, or a file nobody can read yet. */
  readonly open: boolean;
  /**
   * Changes the names and keeps them. If another window has changed them since, it is that window's that are
   * changed. If something turns out to be wrong with the file, nothing is changed before the player has read
   * that. Gives what to tell the player when they weren't changed or couldn't be kept, or null.
   */
  change(to: (names: Names) => Names): string | null;
  /**
   * Reads the file again if it couldn't be read before, or if another window has written it, and tries again to
   * save what couldn't be.
   */
  look(): void;
  /** `source` with the names over all that it says. */
  over(source: CareerSource): CareerSource;
}

const NEWER =
  "A newer version of the game has kept names here. They are left alone, so here everybody has the name the game gave them.";
const NEWER_SINCE =
  "A newer version of the game has kept names here. They are left alone. The ones you see last until you close the game.";
const LOCKED =
  "Your names are there, but another program has its hands on the file. Give it a moment and come back to this page.";
const DAMAGED =
  "The file with your names is damaged, so everybody has the name the game gave them.";
const RESTORED =
  "The file with your names was damaged. The names you had here are in it again. Have a look at them before you go on.";
const OLDER = "The last change to your names couldn't be read. These are the ones before it.";
const UNKEPT = "The names can't be saved right now. They last until you close the game.";

export function nameBook(storage: SaveStorage | null): NameBook {
  const slot = createSaveSlot(storage, NAMES_SLOT, {
    decode: decodeNames,
    isNewer: (error) => error instanceof NewerSaveError,
  });
  let names: Names = NO_NAMES;
  /** The names in the file, as this window last read or wrote it. Others than `names` when they couldn't be saved. */
  let kept: Names = NO_NAMES;
  let called = calledWith(names);
  let trouble: string | null = null;
  const set = (next: Names): void => {
    if (next === names) return;
    names = next;
    called = calledWith(next);
  };
  /** Takes what the file has, with what this window couldn't save over it. */
  const take = (theirs: Names): void => {
    set(carryOver(kept, names, theirs));
    kept = theirs;
  };
  const isOpen = (): boolean => !slot.locked && !slot.readOnly;
  /** Whoever takes the file away wants the invented names, and not those from its backup. */
  const isGone = (): boolean => {
    try {
      return storage === null || storage.read(NAMES_SLOT) === null;
    } catch {
      return false;
    }
  };
  const read = (): LoadResult<Names> => {
    const found = slot.load();
    const older =
      found.status === "unreadable" || (found.status === "loaded" && found.from === "backup");
    return older && isGone() ? { status: "empty", problems: [] } : found;
  };
  /** Reads the file, and says whether all is well with it. */
  const load = (): boolean => {
    const found = read();
    trouble = null;
    switch (found.status) {
      case "empty":
        take(NO_NAMES);
        return true;
      case "loaded":
        if (found.from === "save") {
          take(found.value);
          // Should the file be damaged later, this backup is known to be older than what is here.
          slot.peekBackup("quick");
          return true;
        }
        if (found.foreign !== false) {
          take(found.value);
          trouble = OLDER;
          return false;
        }
        break;
      case "newer":
        trouble = isNone(names) ? NEWER : NEWER_SINCE;
        return false;
      case "locked":
        trouble = LOCKED;
        return false;
      case "unreadable":
        trouble = found.kept ? `${DAMAGED} A copy of it is kept.` : DAMAGED;
    }
    // What this window has is the newest there is. It goes back into the file.
    kept = NO_NAMES;
    if (!isNone(names)) trouble = RESTORED;
    // Without any there is nothing to read first, and a change can go on.
    return trouble === null;
  };
  const save = (): boolean => {
    const isKept = slot.save(encodeNames(names)).ok;
    if (isKept) kept = names;
    return isKept;
  };
  /** `NameBook.look`. Says whether all was well with the file. */
  const look = (): boolean => {
    const isWell = (isOpen() && slot.look() === "same") || load();
    if (names !== kept && isOpen()) {
      if (!save()) trouble = UNKEPT;
      else if (isWell) trouble = null;
    }
    return isWell;
  };
  load();
  return {
    get names() {
      return names;
    },
    get called() {
      return called;
    },
    get trouble() {
      return trouble;
    },
    get open() {
      return isOpen();
    },
    look() {
      look();
    },
    change(to) {
      if (!look() || !isOpen()) return trouble;
      const next = to(names);
      if (next !== names) {
        set(next);
        trouble = save() ? null : UNKEPT;
      }
      return names === kept ? null : trouble;
    },
    over: (source) => namedSource(source, called),
  };
}
