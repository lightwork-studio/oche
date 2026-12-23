import { PROFILE_SLOT } from "../../src/platform/profile-save";
import { RUN_SLOT } from "../../src/platform/run-save";
import { slotFiles } from "../../src/platform/save-slot";
import type { Haste, TextStorage } from "../../src/platform/storage";
import type { FileStore } from "../file-store";
import type { Replacing, SaveTexts } from "./cloud-files";

/**
 * The player's saves, with a way to replace the run and the profile together, or neither.
 *
 * Two files can't be replaced in one step: the game may stop between them, or another program may
 * hold one. So what is to be replaced is written down first (`SyncState.replacing`), and that is the
 * step that counts. From then on whoever reads here gets the new texts, whether they are in the files
 * yet or not, so the page never sees half of each. What couldn't be written is tried again, also at
 * the next start, unless the page has written the file since.
 *
 * The backups are replaced too, by the same texts. The page counts what a backup holds, and an old
 * one would bring back play that made way. A save the new pair doesn't have is removed with its
 * backup, or a finished run could be gone on with.
 */
export interface Replacement {
  /** The saves as the page is to read and write them. */
  readonly saves: TextStorage;
  /** What `texts` would replace, for `SyncState.replacing`. Throws while a file can't be read. */
  plan(texts: SaveTexts): Replacing;
  /** Replaces the files of `replacing` by `texts`, as far as that works now. */
  carryOut(replacing: Replacing, texts: SaveTexts): void;
  /** Tries again what is still to be done. */
  goOn(haste?: Haste): void;
  /** What is still to be done, or null when nothing is. */
  left(): Replacing | null;
}

export function createReplacement(files: FileStore): Replacement {
  /** What is still to be written, by file, or to be removed where the text is null. */
  const waiting = new Map<string, { readonly was: string | null; readonly text: string | null }>();
  const goOn = (haste?: Haste): void => {
    for (const [name, { was, text }] of waiting) {
      try {
        // Anything else in it was written after this, by a page that had read the new text.
        if (files.read(name, haste) === was) {
          if (text === null) files.remove(name, haste);
          else files.write(name, text, haste);
        }
        waiting.delete(name);
      } catch {
        // Held, or there is no room.
      }
    }
  };
  return {
    saves: {
      read(name, haste) {
        const next = waiting.get(name);
        return next === undefined ? files.read(name, haste) : next.text;
      },
      write(name, text, haste) {
        files.write(name, text, haste);
        waiting.delete(name);
      },
    },
    plan: (texts) =>
      Object.fromEntries(Object.keys(filesOf(texts)).map((name) => [name, files.read(name)])),
    carryOut(replacing, texts) {
      const all = filesOf(texts);
      for (const [name, was] of Object.entries(replacing)) {
        const text = all[name];
        waiting.delete(name);
        if (text !== undefined && text !== was) waiting.set(name, { was, text });
      }
      goOn();
    },
    goOn,
    left: () =>
      waiting.size === 0
        ? null
        : Object.fromEntries([...waiting].map(([name, { was }]) => [name, was])),
  };
}

/** What every file is to hold for `texts`, or null for none: each save, and its backup before it. */
function filesOf({ run, profile }: SaveTexts): Replacing {
  const of = (slot: string, text: string | null): Replacing => {
    const { save, backup } = slotFiles(slot);
    return { [backup]: text, [save]: text };
  };
  return { ...of(RUN_SLOT, run), ...of(PROFILE_SLOT, profile) };
}
