/**
 * Where a save is kept: one named slot with a backup, on a storage that can be swapped.
 *
 * The game's saves go through a `SaveStorage`: a few named text files. In the browser that is
 * `localStorage` (`browserSaveStorage`). The desktop build (M5.T1) gives the slot a storage in the
 * user data folder instead, and nothing else changes. A storage's `write` must replace the whole
 * file or nothing, as `localStorage.setItem` does (a file storage writes a temporary file and
 * renames it).
 *
 * A slot named `run` keeps these files:
 * - `run`: the latest save.
 * - `run.backup`: the save before it. Every save first copies the latest save here, if that save
 *   can be read, so one bad write never loses the run. Saving the latest save's text again writes
 *   nothing, so the backup stays a different save.
 * - `run.corrupt.1` to `run.corrupt.8`: copies of saves that couldn't be read, kept for inspection,
 *   the first free number for each new one. A copy is never written over, and text already kept is
 *   not kept again. Once all eight are taken, further unreadable saves aren't kept.
 *
 * **Loading** reads the latest save, and falls back to the backup when it can't be read. When
 * neither can be read, the game starts fresh: both files are copied to `.corrupt` files and left
 * where they are, and the next save goes in beside them. Every read goes through the slot's
 * `decode`, which must throw for anything the game can't use: a damaged file, a version it can't
 * read, a run that doesn't restore.
 *
 * **A save from a newer game** (one the codec's `isNewer` picks out) isn't damaged, and the newer
 * game must still find it. Loading one makes the slot read-only: the load says `newer`, nothing is
 * copied, and every save is refused, so the game plays on without saving. A newer save found while
 * saving (another window of a newer game wrote it) makes the slot read-only the same way.
 *
 * **Saving** never puts a file the game can't read in place of a good one: the new text is checked
 * first (`check`, which may be a quicker check than a full `decode`), and isn't written if that
 * fails. A latest save that can't be read is copied to a `.corrupt` file, not to the backup, so the
 * backup keeps the last good save.
 *
 * Neither loading nor saving throws. A storage that is missing, blocked or full gives an empty
 * load or a failed save, and the game plays on.
 */
export interface SaveStorage {
  /** The file's text, or null when there is none. May throw when storage is blocked. */
  read(name: string): string | null;
  /** Replaces the file's text, all or nothing. May throw when storage is full or blocked. */
  write(name: string, text: string): void;
}

export type LoadResult<T> =
  /** No save yet. */
  | { readonly status: "empty"; readonly problems: readonly string[] }
  /** A save was read: the latest, or the backup when the latest couldn't be. */
  | {
      readonly status: "loaded";
      readonly from: "save" | "backup";
      readonly value: T;
      readonly problems: readonly string[];
    }
  /** There are saves, but neither could be read. They are kept as `.corrupt` copies. */
  | { readonly status: "unreadable"; readonly problems: readonly string[] }
  /** A save is from a newer game. It is left as it is, and the slot is read-only. */
  | { readonly status: "newer"; readonly problems: readonly string[] };

export type SaveResult =
  | { readonly ok: true }
  | {
      readonly ok: false;
      /**
       * `invalid`: the text can't be read back. `storage`: there is no storage, or it failed.
       * `read-only`: the slot holds a newer game's save.
       */
      readonly reason: "invalid" | "storage" | "read-only";
      readonly message: string;
    };

export interface SaveSlot<T> {
  readonly name: string;
  /** Whether saves are refused, because the slot holds a newer game's save. */
  readonly readOnly: boolean;
  load(): LoadResult<T>;
  save(text: string): SaveResult;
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
  let readOnly = false;

  const read = (file: string, problems: string[]): string | null => {
    try {
      return storage?.read(file) ?? null;
    } catch (error) {
      problems.push(`${file}: can't be read: ${messageOf(error)}`);
      return null;
    }
  };
  const write = (file: string, text: string): string | null => {
    try {
      storage?.write(file, text);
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
   * it. Never writes over a copy.
   */
  const keepCorrupt = (text: string, problems: string[]): void => {
    for (const file of files.corrupt) {
      const failures = problems.length;
      const kept = read(file, problems);
      // A copy that can't be read may still be there: it isn't a free number.
      if (problems.length > failures) continue;
      if (kept === text) return;
      if (kept !== null) continue;
      const failed = write(file, text);
      if (failed !== null) problems.push(`${file}: can't be written: ${failed}`);
      return;
    }
    problems.push(`all ${files.corrupt.length} copies of unreadable saves are taken`);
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
    load() {
      const problems: string[] = [];
      const latest = read(files.save, problems);
      if (latest !== null) {
        const decoded = tryDecode(latest);
        if (decoded.ok) {
          known = latest;
          return { status: "loaded", from: "save", value: decoded.value, problems };
        }
        if (decoded.newer) return newer(files.save, decoded.message, problems);
        problems.push(`${files.save}: ${decoded.message}`);
        keepCorrupt(latest, problems);
      }
      const backup = read(files.backup, problems);
      if (backup !== null) {
        const decoded = tryDecode(backup);
        if (decoded.ok) return { status: "loaded", from: "backup", value: decoded.value, problems };
        if (decoded.newer) return newer(files.backup, decoded.message, problems);
        problems.push(`${files.backup}: ${decoded.message}`);
        keepCorrupt(backup, problems);
      }
      return { status: latest === null && backup === null ? "empty" : "unreadable", problems };
    },
    save(text) {
      if (storage === null) {
        return { ok: false, reason: "storage", message: "there is no storage for saves" };
      }
      if (readOnly) {
        return { ok: false, reason: "read-only", message: "the slot holds a newer game's save" };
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
      // The same text again: the backup keeps the save before it.
      if (previous === text) {
        known = text;
        return { ok: true };
      }
      if (previous !== null) {
        const decoded = previous === known ? null : tryDecode(previous);
        if (decoded !== null && !decoded.ok) {
          if (decoded.newer) {
            readOnly = true;
            return { ok: false, reason: "read-only", message: decoded.message };
          }
          // Kept if there is room. Either way the backup still holds the last good save.
          keepCorrupt(previous, []);
        } else {
          const failed = write(files.backup, previous);
          if (failed !== null) return { ok: false, reason: "storage", message: failed };
        }
      }
      const failed = write(files.save, text);
      if (failed !== null) return { ok: false, reason: "storage", message: failed };
      known = text;
      return { ok: true };
    },
  };
}

/** Storage in `localStorage`, under `oche.save.<name>`, or null when it is missing or blocked. */
export function browserSaveStorage(win: Window): SaveStorage | null {
  let local: Storage | null;
  try {
    local = win.localStorage ?? null;
  } catch {
    return null;
  }
  if (local === null) return null;
  const store = local;
  return {
    read: (name) => store.getItem(`${SAVE_KEY_PREFIX}${name}`),
    write: (name, text) => store.setItem(`${SAVE_KEY_PREFIX}${name}`, text),
  };
}

/** The `localStorage` key prefix for save files. */
export const SAVE_KEY_PREFIX = "oche.save.";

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
