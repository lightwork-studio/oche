import { decodeKept, encodeKept } from "../../core/career/names/file";
import {
  changedTo,
  comeBackTo,
  type DatedNames,
  goneFrom,
  isNone,
  isOverruled,
  joined,
  KEPT_CAREERS,
  type Names,
  NO_NAMES,
  NONE_DATED,
  shownOf,
  withoutOldest,
} from "../../core/career/names/names";
import { type Called, calledWith } from "../../core/career/names/show";
import { NewerSaveError } from "../../core/save-file";
import {
  createSaveSlot,
  type LoadResult,
  type SaveStorage,
  slotFiles,
} from "../../platform/save-slot";
import { fullName, plural } from "./format";
import { type CareerSource, namedSource } from "./source";

/** The names' own files, beside the career's: without them everybody is called what the game calls them. */
export const NAMES_SLOT = "career-names";

/**
 * The player's names as this window has them, and the file they are kept in. The career's save knows nothing of
 * them. When the file can't be read, the career goes on under the names this window knows, and nothing is
 * written over what may still be good.
 *
 * There is one for as long as the game is open (`saved-career.ts`). So names that couldn't be saved stay, and
 * are tried again whenever the file is looked at. Whatever can be read of the file then, or of its backup, is
 * joined with what this window has, and for each name the last change counts (`joined`). It is only written if
 * that isn't what it says already. So it makes no difference which window looks first, and once each has looked
 * they have the same names.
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
   * that. Gives what to tell the player when they weren't changed or couldn't be kept, or when names of this
   * window have gone, or null.
   */
  change(to: (names: Names) => Names): string | null;
  /**
   * Reads the file again if it couldn't be read before, or if another window has written it, and tries again to
   * save what couldn't be. `world` is the career the player comes to, if it is one (`worldMark`): its names are
   * the last to go from then on.
   */
  look(world?: string): void;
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
/** What has gone of the names this window had, where something has. */
function lossText(
  mine: DatedNames,
  kept: DatedNames,
  now: DatedNames,
  here: string | null,
): readonly string[] {
  const losses = isOverruled(mine, kept, now)
    ? ["Another window has a later name for something you have changed here. That one counts."]
    : [];
  const careers = goneFrom(mine, now, here);
  const own = careers.find(({ world }) => world === here);
  const [first] = (own ?? careers[0])?.people ?? [];
  if (first === undefined) return losses;
  const others = careers.reduce((sum, { people }) => sum + people.length, -1);
  const who = `“${fullName(first)}”${others === 0 ? " is" : ` and ${plural(others, "other name")} are`}`;
  const older = careers.length - (own === undefined ? 0 : 1);
  const earlier = older === 0 ? [] : [older === 1 ? "an earlier career" : "earlier careers"];
  const from = [...(own === undefined ? [] : ["this career"]), ...earlier].join(" and ");
  return [
    ...losses,
    `${who} gone, from ${from}: another window has names from later ones, and only those of ${KEPT_CAREERS} careers are kept.`,
  ];
}
/** The same, where the file was damaged. */
const damageText = (losses: readonly string[]): string =>
  [
    "The file with your names was damaged.",
    ...(losses.length === 0 ? ["The names you had here are still here."] : losses),
    "Have a look at them before you go on.",
  ].join(" ");
const COPIED = " A copy of it is kept.";
const OLDER = "The last change to your names couldn't be read. These are the ones before it.";
const UNKEPT = "The names can't be saved right now. They last until you close the game.";

const inSeconds = (): number => Math.floor(Date.now() / 1000);
const entriesOf = ({ events, careers }: Names): object => [[...events], careers];
const isSame = (one: DatedNames, other: DatedNames): boolean =>
  one === other || encodeKept(one) === encodeKept(other);

export function nameBook(storage: SaveStorage | null, clock: () => number = inSeconds): NameBook {
  const slot = createSaveSlot(storage, NAMES_SLOT, {
    decode: decodeKept,
    isNewer: (error) => error instanceof NewerSaveError,
  });
  /** What this window has. */
  let mine: DatedNames = NONE_DATED;
  /** What is in the file, as this window last read or wrote it. */
  let kept: DatedNames = NONE_DATED;
  let names: Names = NO_NAMES;
  let called = calledWith(names);
  /** What was wrong with the file as it was last read, or null. */
  let notice: string | null = null;
  /** Whether the last try to save failed. */
  let isUnkept = false;
  /** Whether the next save goes over a damaged file. */
  let isDamaged = false;
  /** Whether something has to go into the file. */
  let isDue = false;
  /** The career the player is in, and whether the names have still to be told. */
  let here: string | null = null;
  let isComing = false;
  /** How often the file has been read, so that a change can tell what it is the first to find out. */
  let loads = 0;
  const set = (next: DatedNames): void => {
    if (!isSame(next, mine)) {
      mine = next;
      const shown = shownOf(next);
      // Only another date changes nothing that is on show.
      if (JSON.stringify(entriesOf(shown)) !== JSON.stringify(entriesOf(names))) {
        names = shown;
        called = calledWith(shown);
      }
    }
    // Where there never were any names, a damaged file is left as it is.
    isDue = isDamaged ? mine.events.size + mine.careers.size > 0 : !isSame(mine, kept);
  };
  /** Adds what can be read of the file to what this window has. Says what of that has gone by it. */
  const take = (theirs: DatedNames): readonly string[] => {
    const next = withoutOldest(joined(mine, theirs));
    const losses = lossText(mine, kept, next, here);
    if (!isDamaged) kept = theirs;
    set(next);
    return losses;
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
  const read = (): LoadResult<DatedNames> => {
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
    const hadNone = isNone(names);
    loads++;
    notice = null;
    switch (found.status) {
      case "empty":
        // What couldn't be saved yet stays.
        kept = NONE_DATED;
        set(isDue ? mine : NONE_DATED);
        return true;
      case "newer":
        notice = hadNone ? NEWER : NEWER_SINCE;
        return false;
      case "locked":
        notice = LOCKED;
        return false;
      case "loaded": {
        const losses = take(found.value);
        if (found.from === "save") {
          notice = losses.length === 0 ? null : losses.join(" ");
          return true;
        }
        if (hadNone && !isNone(names)) notice = OLDER;
        else if (!hadNone) notice = damageText(losses);
        break;
      }
      case "unreadable":
        set(mine);
        if (!hadNone) notice = damageText([]);
    }
    notice ??= DAMAGED + (isCopied() ? COPIED : "");
    return false;
  };
  const save = (): void => {
    isUnkept = !slot.save(encodeKept(mine)).ok;
    if (isUnkept) return;
    kept = mine;
    [isDamaged, isDue] = [false, false];
  };
  /** What is wrong, with what to say before it. */
  const troubleNow = (first = notice): string | null => {
    const all = [first, isOpen() && isUnkept && isDue ? UNKEPT : null].filter(Boolean);
    return all.length === 0 ? null : all.join(" ");
  };
  /** `NameBook.look`. Says whether all was well with the file. */
  const look = (): boolean => {
    const isWell = (isOpen() && slot.look() === "same") || load();
    if (isComing && here !== null && isOpen()) {
      isComing = false;
      set(comeBackTo(mine, here, clock()));
    }
    if (isDue && isOpen()) save();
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
    look(world) {
      // Once for each time they come from another one, or two windows would go on taking turns.
      if (world !== undefined && world !== here) [here, isComing] = [world, true];
      look();
    },
    change(to) {
      const before = loads;
      if (!look() || !isOpen()) return troubleNow();
      // Whoever has been told of it already needn't hear it again.
      const news = loads === before ? null : notice;
      const next = to(names);
      if (next === names) return isDue ? troubleNow() : null;
      set(withoutOldest(changedTo(mine, next, clock())));
      notice = null;
      if (isDue) save();
      return troubleNow(news === null ? null : `The change is made. ${news}`);
    },
    over: (source) => namedSource(source, called),
  };
}
