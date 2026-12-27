import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { decodeProfile } from "../../src/core/meta/profile-save";
import { decodeDailySave, encodeDailySave } from "../../src/core/run/daily-save";
import { plainId } from "../../src/core/run/run";
import { PROFILE_SLOT } from "../../src/platform/profile-save";
import { DAILY_SLOT, RUN_SLOT } from "../../src/platform/run-save";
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
 *
 * **The daily run** stays on its PC, and its files are left alone, but for one case: when the new profile was
 * reset on another PC, the daily run here is from before that. It gets a number that says so, with its
 * backup, and nothing of it counts any more (`Profile.daily`).
 */
export interface Replacement {
  /** The saves as the page is to read and write them. */
  readonly saves: TextStorage;
  /**
   * What `texts` would replace, for `SyncState.replacing`. Throws while a file can't be read. `afterReset`
   * says that their profile was reset after the daily run on this PC was started.
   */
  plan(texts: SaveTexts, afterReset?: boolean): Replacing;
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
    plan(texts, afterReset = false) {
      // Also when it is still to be done since an earlier reset.
      const daily = afterReset || DAILY_FILES.some((name) => waiting.has(name));
      const names = [...(daily ? DAILY_FILES : []), ...Object.keys(filesOf(texts))];
      return Object.fromEntries(names.map((name) => [name, files.read(name)]));
    },
    carryOut(replacing, texts) {
      const all = filesOf(texts);
      for (const [name, was] of Object.entries(replacing)) {
        const text = DAILY_FILES.includes(name) ? beforeReset(was, texts.profile) : all[name];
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

const DAILY_FILES: readonly string[] = [slotFiles(DAILY_SLOT).backup, slotFiles(DAILY_SLOT).save];

/** The daily run's file `text` with a number from before the last reset of `profile`. */
function beforeReset(text: string | null, profile: string | null): string | null {
  if (text === null || profile === null) return text;
  try {
    const { run, leg } = decodeDailySave(text, PLACEHOLDER_LADDER);
    const { since } = decodeProfile(profile).daily;
    if (since === 0 || (run.number <= since && !run.provisional)) return text;
    // With an ID to match: one from its old number (`plainId`) may be that of a run counted since.
    const before = { number: since, provisional: false };
    const id = plainId({ ...before, seed: run.seed });
    return encodeDailySave({ run: { ...run, ...before, id }, leg });
  } catch {
    // Damaged, or a newer game's: the page can't play it either.
    return text;
  }
}

/** What every file is to hold for `texts`, or null for none: each save, and its backup before it. */
function filesOf({ run, profile }: SaveTexts): Replacing {
  const of = (slot: string, text: string | null): Replacing => {
    const { save, backup } = slotFiles(slot);
    return { [backup]: text, [save]: text };
  };
  return { ...of(RUN_SLOT, run), ...of(PROFILE_SLOT, profile) };
}
