import { type Haste, sharedHaste, type TextStorage } from "./storage";

/**
 * Where a save is kept: one named slot with a backup, on a storage that can be swapped.
 *
 * The game's saves go through a `SaveStorage`: a few named text files (`storage.ts`). In the browser
 * that is `localStorage`, and in the desktop build a folder in the user data folder. A storage's
 * `write` must replace the whole file or nothing, as `localStorage.setItem` does (the desktop
 * build writes a temporary file and renames it, `electron/file-store.ts`).
 *
 * A slot named `run` keeps these files:
 * - `run`: the latest save.
 * - `run.backup`: the save before it. Every save first copies the latest save here, if that save
 *   can be read, so one bad write never loses the run. Saving the latest save's text again writes
 *   nothing, so the backup stays a different save.
 * - `run.corrupt.1` to `run.corrupt.8`: copies of saves that couldn't be read, kept for inspection,
 *   the first free number for each new one. A copy is never written over, and text already kept is
 *   not kept again. Once all eight are taken, further unreadable saves aren't kept, and a load
 *   says so (`kept`).
 *
 * **Loading** reads the latest save, and falls back to the backup when it can't be read. When
 * neither can be read, the game starts fresh: both files are copied to `.corrupt` files and left
 * where they are, and the next save goes in beside them. Every read goes through the slot's
 * `decode`, which must throw for anything the game can't use: a damaged file, a version it can't
 * read, a run that doesn't restore.
 *
 * **A save that is there but can't be read now**, because another program holds the file, says
 * nothing about what is in it, so it never counts as no save. The load says `locked`, and every
 * save is refused until a later load has read the files: nothing is written over a run the player
 * hasn't been told about. The backup isn't used in its place, since it may hold another run. An owner
 * that goes on with what it has (`keeps`) when only a damaged save's backup can't be read isn't locked out.
 * Its next save goes ahead unless someone else wrote that backup.
 *
 * **A save from a newer game** (one the codec's `isNewer` picks out) isn't damaged, and the newer
 * game must still find it. Loading one makes the slot read-only: the load says `newer`, nothing is
 * copied, and every save is refused, so the game plays on without saving. A newer save found while
 * saving (another window of a newer game wrote it) makes the slot read-only the same way, and so does
 * the backup of a damaged one, which is read before a save goes over that.
 *
 * **Saving** never puts a file the game can't read in place of a good one: the new text is checked
 * first (`check`, which may be a quicker check than a full `decode`), and isn't written if that
 * fails. A latest save that can't be read is copied to a `.corrupt` file, not to the backup, so the
 * backup keeps the last good save.
 *
 * **Another window** may write the slot's files too: the browser's tabs share one storage. A save goes
 * over what is there. An owner that minds looks first (`look`): the profile loads again when it has
 * changed, since it adds to what is there. A run leaves another window's save alone (`peekOthers`) when it is
 * over, or nothing was played since it was last to be saved.
 *
 * Neither loading nor saving throws. A storage that is missing gives an empty load, a blocked one a
 * locked load, and any that can't write a failed save, and the game plays on.
 */
export type SaveStorage = TextStorage;

export type LoadResult<T> =
  /** No save yet. */
  | { readonly status: "empty"; readonly problems: readonly string[] }
  /** A save was read: the latest, or the backup when the latest couldn't be. */
  | {
      readonly status: "loaded";
      readonly from: "save" | "backup";
      /** Whether it is a backup that this slot has neither read nor written before. */
      readonly foreign?: boolean;
      readonly value: T;
      readonly problems: readonly string[];
    }
  /**
   * There are saves, but neither could be read. `kept` says whether each has its `.corrupt` copy:
   * there may be no room for another, or no way to write it.
   */
  | {
      readonly status: "unreadable";
      readonly kept: boolean;
      readonly problems: readonly string[];
    }
  /** A save is from a newer game. It is left as it is, and the slot is read-only. */
  | { readonly status: "newer"; readonly problems: readonly string[] }
  /** There is a save that can't be read now. Saves are refused until a load has read it. */
  | { readonly status: "locked"; readonly problems: readonly string[] };

export type SaveResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      /**
       * `invalid`: the text can't be read back. `storage`: there is no storage, or it failed.
       * `read-only`: the slot holds a newer game's save. `locked`: it holds a save that hasn't been
       * read yet.
       */
      readonly reason: "invalid" | "storage" | "read-only" | "locked";
      readonly message: string;
    };

export interface SaveSlot<T> {
  readonly name: string;
  /** Whether saves are refused, because the last load or save found a newer game's save. */
  readonly readOnly: boolean;
  /** Whether saves are refused, because the last load found a save it couldn't read yet. */
  readonly locked: boolean;
  /**
   * Loads the save. Unless in a hurry, all its files together wait up to `haste` (`SAVE_WAIT_MS`). With
   * `keeps`, a damaged save whose backup can't be read now doesn't lock the slot, and still counts as
   * `changed`: the owner goes on with what it has.
   */
  load(haste?: Haste, keeps?: boolean): LoadResult<T>;
  /**
   * What the backup holds, or null when there is none that can be read. It keeps no copies and changes no
   * file. What it finds was there before, and isn't what someone else has saved since (`peekOthers`).
   */
  peekBackup(haste?: Haste): T | null;
  /**
   * What someone else has saved since this slot last read or wrote its files, `null` for nothing, or `held`
   * when they can't be read now. When the save is damaged, it is what the backup holds, if that isn't what
   * this slot last read or wrote there. It only looks.
   */
  peekOthers(haste?: Haste): T | "held" | null;
  /**
   * Whether the save is still the one this slot last read or wrote (`same`, also when it is gone), or
   * someone else wrote it (`changed`), or it can't be read now (`held`). It only looks, too. With `tried`,
   * it is also the same when it is what the last save that failed was to go over.
   */
  look(haste?: Haste, since?: "tried"): "same" | "changed" | "held";
  /**
   * Looks at a backup that this slot has never been able to read, which needn't be someone else's. If `isOwn`
   * says so of what is in it, it counts as read from the start.
   */
  claimBackup(isOwn: (value: T) => boolean, haste?: Haste): void;
  /** The owner has looked at the backup of a damaged save (`peekOthers`), and may go over it. */
  passBackup(): void;
  /** Saves `text`. Unless in a hurry, all its files together wait up to `haste` (`SAVE_WAIT_MS`). */
  save(text: string, haste?: Haste): SaveResult;
}

/** How many copies of unreadable saves a slot keeps. */
export const MAX_CORRUPT_COPIES = 8;

/** The names of a slot's files. */
export function slotFiles(name: string): {
  readonly save: string;
  readonly backup: string;
  /** The copies of unreadable saves, from the first written to the last. */
  readonly corrupt: readonly string[];
} {
  return {
    save: name,
    backup: `${name}.backup`,
    corrupt: Array.from({ length: MAX_CORRUPT_COPIES }, (_, i) => `${name}.corrupt.${i + 1}`),
  };
}

export interface SaveCodec<T> {
  /** Turns a file's text into what the game uses. Throws when it can't. */
  readonly decode: (text: string) => T;
  /**
   * Throws for text that must not be saved. `decode` by default. Saving runs it on every save, so
   * it can be a quicker check of the file alone, leaving checks that need more work to loading.
   */
  readonly check?: (text: string) => void;
  /** Whether an error `decode` threw means the text is a newer game's save. None are by default. */
  readonly isNewer?: (error: unknown) => boolean;
}

/** The slot `name` on `storage`, or a slot that keeps nothing when `storage` is null. */
export function createSaveSlot<T>(
  storage: SaveStorage | null,
  name: string,
  codec: SaveCodec<T>,
): SaveSlot<T> {
  const { decode } = codec;
  const check = codec.check ?? decode;
  const isNewer = codec.isNewer ?? (() => false);
  const files = slotFiles(name);
  /** The text this slot last wrote or read successfully, which needn't be decoded again. */
  let known: string | null = null;
  /** The text the save had when this slot last read or wrote it, whether it could be used or not. */
  let seen: string | null = null;
  /** The text the last save would have replaced, if it failed after reading that. */
  let tried: string | null = null;
  /** What this slot last wrote to the backup. Another window may have written there since. */
  let backedUp: string | null = null;
  /** What the backup had when this slot last read or wrote it, or undefined while it never could. */
  let seenBackup: string | null | undefined;
  /** Whether the save was damaged when the backup couldn't be read, so nobody knows whose that is. */
  let backupUnread = false;
  let readOnly = false;
  let locked = false;
  /** How long the load or save under way may still wait for a file another program holds. */
  let haste: () => Haste = sharedHaste();

  const read = (file: string, problems: string[]): string | null => {
    try {
      return storage?.read(file, haste()) ?? null;
    } catch (error) {
      problems.push(`${file}: can't be read: ${messageOf(error)}`);
      return null;
    }
  };
  const write = (file: string, text: string): string | null => {
    try {
      storage?.write(file, text, haste());
      return null;
    } catch (error) {
      return messageOf(error);
    }
  };
  type Decoded = { ok: true; value: T } | { ok: false; newer: boolean; message: string };
  const tryDecode = (text: string): Decoded => {
    try {
      return { ok: true, value: decode(text) };
    } catch (error) {
      return { ok: false, newer: isNewer(error), message: messageOf(error) };
    }
  };
  /**
   * Keeps a copy of unreadable `text` in the first free `.corrupt` file, unless one already holds
   * it. Never writes over a copy. Says whether there is one now.
   */
  const keepCorrupt = (text: string, problems: string[]): boolean => {
    for (const file of files.corrupt) {
      const failures = problems.length;
      const kept = read(file, problems);
      // A copy that can't be read may still be there: it isn't a free number.
      if (problems.length > failures) continue;
      if (kept === text) return true;
      if (kept !== null) continue;
      const failed = write(file, text);
      if (failed !== null) problems.push(`${file}: can't be written: ${failed}`);
      return failed === null;
    }
    problems.push(`all ${files.corrupt.length} copies of unreadable saves are taken`);
    return false;
  };
  /** Reads the save or its backup for a load, or gives null when it is there but can't be read. */
  const open = (file: string, problems: string[]): { readonly text: string | null } | null => {
    const failures = problems.length;
    const text = read(file, problems);
    locked = problems.length > failures;
    return locked ? null : { text };
  };
  /** Takes note of `text` as the save that is there now. */
  const stored = (text: string): SaveResult => {
    known = text;
    seen = text;
    return { ok: true };
  };
  /** Why no save may go over a damaged one, for what its backup holds. */
  const refusedByBackup = (): SaveResult | null => {
    const problems: string[] = [];
    const text = read(files.backup, problems);
    if (problems.length > 0) {
      return { ok: false, reason: "storage", message: problems.join("; ") };
    }
    const wasUnread = backupUnread;
    backupUnread = false;
    // Known or not, it may be a newer game's: a load that found one there has seen it, too.
    const decoded = text === null ? null : tryDecode(text);
    if (decoded?.ok) {
      // It may be what this slot saved last, if someone else has saved once since.
      if (!wasUnread || text === seenBackup || text === seen) return null;
      // Someone else's. The next load finds it.
      locked = true;
      return { ok: false, reason: "locked", message: "the slot's backup hasn't been read yet" };
    }
    if (!decoded?.newer) return null;
    readOnly = true;
    return { ok: false, reason: "read-only", message: decoded.message };
  };
  const newer = (file: string, message: string, problems: string[]): LoadResult<T> => {
    readOnly = true;
    problems.push(`${file}: ${message}`);
    return { status: "newer", problems };
  };

  return {
    name,
    get readOnly() {
      return readOnly;
    },
    get locked() {
      return locked;
    },
    load(hurry, keeps = false) {
      haste = sharedHaste(hurry);
      // A newer save that is still there sets it again. One that is only in the backup now, behind a save that
      // can be read, gives way to the next save, as it does in a slot opened anew.
      readOnly = false;
      const problems: string[] = [];
      let kept = true;
      const save = open(files.save, problems);
      if (save === null) return { status: "locked", problems };
      const latest = save.text;
      const before = seen;
      seen = latest;
      tried = null;
      backupUnread = false;
      if (latest !== null) {
        const decoded = tryDecode(latest);
        if (decoded.ok) {
          known = latest;
          return { status: "loaded", from: "save", value: decoded.value, problems };
        }
        // It may be what this slot wrote, which `check` let through. It must not become the backup.
        known = null;
        if (decoded.newer) return newer(files.save, decoded.message, problems);
        problems.push(`${files.save}: ${decoded.message}`);
        kept = keepCorrupt(latest, problems);
      }
      const older = open(files.backup, problems);
      if (older === null) {
        if (keeps && latest !== null) {
          locked = false;
          backupUnread = true;
          seen = before;
        }
        return { status: "locked", problems };
      }
      const backup = older.text;
      const foreign = backup !== seenBackup && backup !== before;
      seenBackup = backup;
      if (backup !== null) {
        const decoded = tryDecode(backup);
        if (decoded.ok) {
          return { status: "loaded", from: "backup", foreign, value: decoded.value, problems };
        }
        if (decoded.newer) return newer(files.backup, decoded.message, problems);
        problems.push(`${files.backup}: ${decoded.message}`);
        kept = keepCorrupt(backup, problems) && kept;
      }
      return latest === null && backup === null
        ? { status: "empty", problems }
        : { status: "unreadable", kept, problems };
    },
    peekBackup(hurry) {
      haste = sharedHaste(hurry);
      const problems: string[] = [];
      const text = read(files.backup, problems);
      if (problems.length === 0) seenBackup = text;
      if (text === null) return null;
      const decoded = tryDecode(text);
      return decoded.ok ? decoded.value : null;
    },
    peekOthers(hurry) {
      haste = sharedHaste(hurry);
      const problems: string[] = [];
      for (const file of [files.save, files.backup]) {
        const text = read(file, problems);
        if (problems.length > 0) return "held";
        const own = text === seen || (file === files.backup && text === seenBackup);
        if (text === null || own) return null;
        const decoded = tryDecode(text);
        if (decoded.ok) return decoded.value;
        if (decoded.newer) return null;
      }
      return null;
    },
    look(hurry, since) {
      haste = sharedHaste(hurry);
      const problems: string[] = [];
      const text = read(files.save, problems);
      if (problems.length > 0) return "held";
      if (text === null || text === seen) return "same";
      return since === "tried" && text === tried ? "same" : "changed";
    },
    claimBackup(isOwn, hurry) {
      if (seenBackup !== undefined) return;
      haste = sharedHaste(hurry);
      const text = read(files.backup, []);
      const decoded = text === null ? null : tryDecode(text);
      if (decoded?.ok && isOwn(decoded.value)) seenBackup = text;
    },
    passBackup() {
      backupUnread = false;
      locked = false;
    },
    save(text, hurry) {
      haste = sharedHaste(hurry);
      if (storage === null) {
        return { ok: false, reason: "storage", message: "there is no storage for saves" };
      }
      if (readOnly) {
        return { ok: false, reason: "read-only", message: "the slot holds a newer game's save" };
      }
      if (locked) {
        return { ok: false, reason: "locked", message: "the slot's save hasn't been read yet" };
      }
      try {
        check(text);
      } catch (error) {
        return { ok: false, reason: "invalid", message: messageOf(error) };
      }
      const problems: string[] = [];
      const previous = read(files.save, problems);
      if (problems.length > 0) {
        return { ok: false, reason: "storage", message: problems.join("; ") };
      }
      tried = previous;
      // The same text again: the backup keeps the save before it.
      if (previous === text) return stored(text);
      if (previous !== null) {
        const decoded = previous === known ? null : tryDecode(previous);
        if (decoded !== null && !decoded.ok) {
          if (decoded.newer) {
            readOnly = true;
            return { ok: false, reason: "read-only", message: decoded.message };
          }
          const refused = refusedByBackup();
          if (refused !== null) {
            tried = null;
            return refused;
          }
          // Kept if there is room. Either way the backup still holds the last good save.
          keepCorrupt(previous, []);
        } else {
          // When the last try wrote the backup but not the save, the backup is right already, and
          // the whole wait is left for the save. Unless another window has saved in between.
          if (backedUp !== previous || read(files.backup, []) !== previous) {
            const failed = write(files.backup, previous);
            if (failed !== null) return { ok: false, reason: "storage", message: failed };
            backedUp = previous;
          }
          // Read or written, it is this slot's own.
          seenBackup = previous;
        }
      }
      const failed = write(files.save, text);
      if (failed !== null) return { ok: false, reason: "storage", message: failed };
      return stored(text);
    },
  };
}

/** Storage in memory, for tests and scenarios. `files` is the storage's content. */
export function memorySaveStorage(initial: Readonly<Record<string, string>> = {}): SaveStorage & {
  readonly files: Map<string, string>;
} {
  const files = new Map(Object.entries(initial));
  return {
    files,
    read: (name) => files.get(name) ?? null,
    write: (name, text) => {
      files.set(name, text);
    },
  };
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
