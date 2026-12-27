import { decodeKept, encodeNames, type KeptNames } from "../../core/career/names/file";
import { carryOver, hasAll, isNone, type Names, NO_NAMES } from "../../core/career/names/names";
import { type Called, calledWith } from "../../core/career/names/show";
import { checksum } from "../../core/checksum";
import { NewerSaveError } from "../../core/save-file";
import {
  createSaveSlot,
  type LoadResult,
  type SaveStorage,
  slotFiles,
} from "../../platform/save-slot";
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
   * that, unless this window had none to put into it again. Gives what to tell the player when they weren't
   * changed, couldn't be kept or went over a damaged file, or null.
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
const MERGED =
  "The file with your names was damaged. The names you had here are in it again. Where another window has a different one, that one counts. Have a look at them before you go on.";
const LOST =
  "The file with your names was damaged. Names from another window that were only in it are missing here.";
const COPIED = " A copy of it is kept.";
const OLDER = "The last change to your names couldn't be read. These are the ones before it.";
const UNKEPT = "The names can't be saved right now. They last until you close the game.";

export function nameBook(storage: SaveStorage | null): NameBook {
  const slot = createSaveSlot(storage, NAMES_SLOT, {
    decode: decodeKept,
    isNewer: (error) => error instanceof NewerSaveError,
  });
  let names: Names = NO_NAMES;
  /** The names in the file, as this window last read or wrote it. Others than `names` when they couldn't be saved. */
  let kept: Names = NO_NAMES;
  let called = calledWith(names);
  let trouble: string | null = null;
  /** The mark of the file as this window last read or wrote it (`KeptNames.anew`). */
  let mark: string | null = null;
  /** The damaged text that the next save goes over, or null. */
  let damaged: string | null = null;
  /** How often the file has been read, so that a change can tell what it is the first to find out. */
  let loads = 0;
  const set = (next: Names): void => {
    if (next === names) return;
    names = next;
    called = calledWith(next);
  };
  /**
   * Takes what the file has, with what this window couldn't save over it. If the file was begun anew since, by a
   * window that didn't know all of this one's names, those it lacks go into it again. Says whether this window's
   * names have come through as they were, or the player has to be told.
   */
  const take = ({ names: theirs, anew }: KeptNames): boolean => {
    const plain = carryOver(kept, names, theirs);
    const isWhole = anew === null || anew === mark || hasAll(plain, names);
    set(isWhole ? plain : carryOver(kept, names, theirs, true));
    kept = theirs;
    mark = anew;
    return isWhole;
  };
  const isOpen = (): boolean => !slot.locked && !slot.readOnly;
  /** What a file has, undefined when it can't be read now. */
  const textOf = (file: string): string | null | undefined => {
    try {
      return storage?.read(file) ?? null;
    } catch {
      return undefined;
    }
  };
  const read = (): LoadResult<KeptNames> => {
    damaged = null;
    const found = slot.load();
    const older =
      found.status === "unreadable" || (found.status === "loaded" && found.from === "backup");
    if (!older) return found;
    const text = textOf(NAMES_SLOT);
    // Whoever takes the file away wants the invented names, and not those from its backup.
    if (text === null) return { status: "empty", problems: [] };
    damaged = text ?? "";
    return found;
  };
  const isCopied = (): boolean =>
    slotFiles(NAMES_SLOT).corrupt.some((file) => textOf(file) === damaged);
  /** Reads the file, and says whether a change can go on from there. If not, `trouble` says why. */
  const load = (): boolean => {
    const found = read();
    loads++;
    trouble = null;
    switch (found.status) {
      case "empty":
        take({ names: NO_NAMES, anew: null });
        return true;
      case "loaded":
        if (found.from === "save") {
          if (!take(found.value)) trouble = MERGED;
          // Should the file be damaged later, this backup is known to be older than what is here.
          slot.peekBackup("quick");
          return trouble === null;
        }
        if (found.foreign !== false) {
          trouble = take(found.value) ? OLDER : MERGED;
          return false;
        }
        if (isNone(names)) {
          // Nothing to put into it again, and nothing to look at first.
          kept = NO_NAMES;
          trouble = LOST + (isCopied() ? COPIED : "");
          return true;
        }
        break;
      case "newer":
        trouble = isNone(names) ? NEWER : NEWER_SINCE;
        return false;
      case "locked":
        trouble = LOCKED;
        return false;
      case "unreadable":
        trouble = found.kept ? `${DAMAGED}${COPIED}` : DAMAGED;
    }
    // What this window has is the newest there is. It goes back into the file.
    kept = NO_NAMES;
    if (!isNone(names)) trouble = RESTORED;
    return false;
  };
  const save = (): boolean => {
    const anew = damaged === null ? mark : checksum(`${mark} ${damaged} ${encodeNames(names)}`);
    const isKept = slot.save(encodeNames(names, anew)).ok;
    if (isKept) [kept, mark, damaged] = [names, anew, null];
    return isKept;
  };
  /** `NameBook.look`. Says whether all was well with the file. */
  const look = (): boolean => {
    const isWell = (isOpen() && slot.look() === "same") || load();
    if (names !== kept && isOpen()) {
      if (!save()) trouble = UNKEPT;
      else if (isWell && trouble === UNKEPT) trouble = null;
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
      const before = loads;
      if (!look() || !isOpen()) return trouble;
      // Whoever has been told of it already needn't hear it again.
      const news = loads === before ? null : trouble;
      const next = to(names);
      if (next === names) return names === kept ? null : trouble;
      set(next);
      trouble = save() ? null : UNKEPT;
      return trouble ?? (news === null ? null : `The change is made. ${news}`);
    },
    over: (source) => namedSource(source, called),
  };
}
