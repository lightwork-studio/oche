import { decodeKept, encodeNames, type KeptNames } from "../../core/career/names/file";
import {
  carryOver,
  hasAll,
  hasReturned,
  isNone,
  type Names,
  NO_NAMES,
} from "../../core/career/names/names";
import { type Called, calledWith } from "../../core/career/names/show";
import { checksum } from "../../core/checksum";
import { NewerSaveError } from "../../core/save-file";
import { newRunId } from "../../platform/run-id";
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
/** What has become of the names over a damaged file, for this window's part. */
const damageText = ({ isOther = false, isBack = false } = {}): string =>
  [
    "The file with your names was damaged. The names you had here are still here.",
    ...(isOther ? ["Where another window has a different one, that one counts."] : []),
    ...(isBack ? ["Some whose name was put back have one again."] : []),
    "Have a look at them before you go on.",
  ].join(" ");
const LOST =
  "The file with your names was damaged. If another window had saved names in it, they are missing here.";
const COPIED = " A copy of it is kept.";
const OLDER = "The last change to your names couldn't be read. These are the ones before it.";
const UNKEPT = "The names can't be saved right now. They last until you close the game.";

/** How many states of the file a window remembers. */
const REMEMBERED = 200;

export function nameBook(storage: SaveStorage | null): NameBook {
  const slot = createSaveSlot(storage, NAMES_SLOT, {
    decode: decodeKept,
    isNewer: (error) => error instanceof NewerSaveError,
  });
  let names: Names = NO_NAMES;
  /** The names in the file, as this window last read or wrote it. Others than `names` when they couldn't be saved. */
  let kept: Names = NO_NAMES;
  /** What was in the file before that, or has been here, as far as this window has seen it, the last first. */
  let past: readonly Names[] = [];
  let called = calledWith(names);
  /** What was wrong with the file as it was last read, or null. */
  let notice: string | null = null;
  /** Whether the last try to save failed. */
  let isUnkept = false;
  /** The mark of the file as this window last read or wrote it (`KeptNames.anew`). */
  let mark: string | null = null;
  /** Whether the next save goes over a damaged file. */
  let isDamaged = false;
  /**
   * Whether the names have to go into the file even if this window has changed none: it is damaged, or was begun
   * anew without some of them. `kept` has those, too, so none of them counts as changed here.
   */
  let isDue = false;
  /** How often the file has been read, so that a change can tell what it is the first to find out. */
  let loads = 0;
  const set = (next: Names): void => {
    if (next === names) return;
    names = next;
    called = calledWith(next);
  };
  const remember = (old: Names): void => {
    if (old !== past[0]) past = [old, ...past].slice(0, REMEMBERED);
  };
  const keep = (now: Names): void => {
    if (now !== kept) remember(kept);
    kept = now;
  };
  /**
   * Takes what the file has, with what this window couldn't save over it. If the file was begun anew since, by a
   * window that didn't know all of this one's names, those it lacks go into it again. Says what to tell the
   * player then, or null.
   */
  const take = ({ names: theirs, anew }: KeptNames): string | null => {
    const mine = names;
    const before = [kept, ...past];
    const plain = carryOver(kept, mine, theirs);
    // One that still has to go into the file isn't put back either if that lacks it.
    const isNew = anew !== null && (anew !== mark || isDue);
    isDue = isNew && !hasAll(plain, mine);
    set(isDue ? carryOver(kept, mine, theirs, before) : plain);
    keep(isDue ? carryOver(kept, kept, theirs, before) : theirs);
    mark = anew;
    const isBack = isNew && hasReturned(names, mine, before);
    return isDue || isBack ? damageText({ isOther: !hasAll(names, mine), isBack }) : null;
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
    isDamaged = false;
    const found = slot.load();
    const older =
      found.status === "unreadable" || (found.status === "loaded" && found.from === "backup");
    if (!older) return found;
    const text = textOf(NAMES_SLOT);
    // Whoever takes the file away wants the invented names, and not those from its backup.
    if (text === null) return { status: "empty", problems: [] };
    isDamaged = true;
    return found;
  };
  const isCopied = (): boolean => {
    const text = textOf(NAMES_SLOT);
    return slotFiles(NAMES_SLOT).corrupt.some((file) => textOf(file) === text);
  };
  /** Reads the file, and says whether a change can go on from there. If not, `notice` says why. */
  const load = (): boolean => {
    const found = read();
    loads++;
    notice = null;
    switch (found.status) {
      case "empty":
        take({ names: NO_NAMES, anew: null });
        return true;
      case "loaded":
        if (found.from === "save") {
          notice = take(found.value);
          // Should the file be damaged later, this backup is known to be older than what is here.
          slot.peekBackup("quick");
          return notice === null;
        }
        if (found.foreign !== false) {
          notice = take(found.value) ?? OLDER;
          return false;
        }
        if (isNone(names)) {
          // Nothing to look at first. That there are none goes into it, or the backup's would be back next time.
          isDue = true;
          notice = LOST + (isCopied() ? COPIED : "");
          return true;
        }
        break;
      case "newer":
        notice = isNone(names) ? NEWER : NEWER_SINCE;
        return false;
      case "locked":
        notice = LOCKED;
        return false;
      case "unreadable":
        notice = found.kept ? `${DAMAGED}${COPIED}` : DAMAGED;
    }
    // What this window has is the newest there is. It goes back into the file.
    isDue = !isNone(names);
    if (isDue) notice = damageText();
    return false;
  };
  const isSaved = (): boolean => names === kept && !isDue;
  const save = (): void => {
    // Drawn, since two windows can come to the same names over the same damage.
    const anew = isDamaged || isDue ? checksum(newRunId()) : mark;
    isUnkept = !slot.save(encodeNames(names, anew)).ok;
    if (isUnkept) return;
    keep(names);
    [mark, isDamaged, isDue] = [anew, false, false];
  };
  /** What is wrong, with what to say before it. */
  const troubleNow = (first = notice): string | null => {
    const all = [first, isOpen() && isUnkept && !isSaved() ? UNKEPT : null].filter(Boolean);
    return all.length === 0 ? null : all.join(" ");
  };
  /** `NameBook.look`. Says whether all was well with the file. */
  const look = (): boolean => {
    const isWell = (isOpen() && slot.look() === "same") || load();
    if (!isSaved() && isOpen()) save();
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
      return troubleNow();
    },
    get open() {
      return isOpen();
    },
    look() {
      look();
    },
    change(to) {
      const before = loads;
      if (!look() || !isOpen()) return troubleNow();
      // Whoever has been told of it already needn't hear it again.
      const news = loads === before ? null : notice;
      const next = to(names);
      if (next === names) return isSaved() ? null : troubleNow();
      // Also what never gets into the file: one put back counts as put back then, too.
      remember(names);
      set(next);
      notice = null;
      save();
      return troubleNow(news === null ? null : `The change is made. ${news}`);
    },
    over: (source) => namedSource(source, called),
  };
}
