import { decodeNames, encodeNames } from "../../core/career/names/file";
import { type Names, NO_NAMES } from "../../core/career/names/names";
import { type Called, calledWith } from "../../core/career/names/show";
import { NewerSaveError } from "../../core/save-file";
import { createSaveSlot, type LoadResult, type SaveStorage } from "../../platform/save-slot";
import { type CareerSource, namedSource } from "./source";

/** The names' own files, beside the career's: without them everybody is called what the game calls them. */
export const NAMES_SLOT = "career-names";

/**
 * The player's names as this window has them, and the file they are kept in. The career's save knows nothing of
 * them. When the file can't be read, the career goes on under the invented names, and nothing is written over
 * what may still be good.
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
   * changed. Gives what to tell the player when they couldn't be kept, or null.
   */
  change(to: (names: Names) => Names): string | null;
  /** Reads the file again if it couldn't be read before, or if another window has written it. */
  look(): void;
  /** `source` with the names over all that it says. */
  over(source: CareerSource): CareerSource;
}

const NEWER =
  "A newer version of the game has kept names here. They are left alone, so here everybody has the name the game gave them.";
const LOCKED =
  "Your names are there, but another program has its hands on the file. Give it a moment and come back to this page.";
const DAMAGED =
  "The file with your names is damaged, so everybody has the name the game gave them.";

export function nameBook(storage: SaveStorage | null): NameBook {
  const slot = createSaveSlot(storage, NAMES_SLOT, {
    decode: decodeNames,
    isNewer: (error) => error instanceof NewerSaveError,
  });
  let names: Names = NO_NAMES;
  let called = calledWith(names);
  let trouble: string | null = null;
  const set = (next: Names): void => {
    if (next === names) return;
    names = next;
    called = calledWith(next);
  };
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
  const load = (): void => {
    const found = read();
    trouble = troubleOf(found);
    // What this window has is better than nothing while the file is held.
    if (found.status === "loaded") set(found.value);
    else if (found.status !== "locked") set(NO_NAMES);
  };
  const look = (): void => {
    if (slot.locked || slot.readOnly || slot.look() !== "same") load();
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
      return !slot.locked && !slot.readOnly;
    },
    look,
    change(to) {
      look();
      if (slot.locked || slot.readOnly) return trouble;
      const next = to(names);
      if (next === names) return null;
      set(next);
      const kept = slot.save(encodeNames(next));
      trouble = kept.ok ? null : UNKEPT;
      return trouble;
    },
    over: (source) => namedSource(source, called),
  };
}

const UNKEPT = "The names can't be saved right now. They last until you close the game.";

function troubleOf(found: LoadResult<Names>): string | null {
  switch (found.status) {
    case "empty":
      return null;
    case "loaded":
      return found.from === "backup"
        ? "The last change to your names couldn't be read. These are the ones before it."
        : null;
    case "newer":
      return NEWER;
    case "locked":
      return LOCKED;
    case "unreadable":
      return found.kept ? `${DAMAGED} A copy of it is kept.` : DAMAGED;
  }
}
