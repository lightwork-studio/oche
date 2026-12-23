import {
  closeSync,
  fsyncSync,
  mkdirSync,
  openSync,
  readFileSync,
  renameSync,
  rmSync,
  writeSync,
} from "node:fs";
import { join } from "node:path";
import { type Haste, SAVE_WAIT_MS, type TextStorage } from "../src/platform/storage";

/**
 * A folder of small text files that a crash or a full disk can't damage.
 *
 * A write never touches the file it replaces until the new text is safe: it goes to a temporary
 * file beside it, is flushed to the disk, and then takes the file's place with a rename, which
 * happens whole or not at all. So the old text is there until the new one is, whenever the game,
 * the system or the power stops. A temporary file left behind is never read, and the next write
 * replaces it.
 *
 * Windows refuses to read or replace a file while a virus scanner or a backup program holds it,
 * mostly for a few milliseconds. Unless the caller is in a hurry (`Haste`), such a call is tried
 * again a few times before it fails.
 */
export interface FileStoreOptions {
  /** The folder. It is made on the first write. */
  readonly dir: string;
  /** Added to every name: the file `run` is `run.save` with `.save`. */
  readonly extension: string;
  /** The file system calls that change a file, for tests that break them. */
  readonly fs?: WriteCalls;
  /** Stops everything for `ms` milliseconds, for tests that let go of a file meanwhile. */
  readonly wait?: (ms: number) => void;
}

/** The pauses between tries at a file another program holds, in milliseconds: `SAVE_WAIT_MS` in all. */
export const HELD_WAITS_MS: readonly number[] = [20, 40, 80, 160];

/** The longest text the store takes, in bytes. A save is a few kilobytes. */
export const MAX_TEXT_BYTES = 1_000_000;

export interface WriteCalls {
  mkdir(dir: string): void;
  open(path: string): number;
  /** Writes some of `data` from `offset` on, and says how many bytes. */
  write(fd: number, data: Uint8Array, offset: number): number;
  sync(fd: number): void;
  close(fd: number): void;
  rename(from: string, to: string): void;
  remove(path: string): void;
}

const NODE_FS: WriteCalls = {
  mkdir: (dir) => mkdirSync(dir, { recursive: true }),
  open: (path) => openSync(path, "w"),
  write: (fd, data, offset) => writeSync(fd, data, offset),
  sync: fsyncSync,
  close: closeSync,
  rename: renameSync,
  remove: (path) => rmSync(path, { force: true }),
};

/** What Windows says of a file another program holds, and any system of one that is off limits. */
const HELD: ReadonlySet<string | undefined> = new Set(["EBUSY", "EPERM", "EACCES"]);
/** There is no such file, or not even a folder where it would be. */
const MISSING: ReadonlySet<string | undefined> = new Set(["ENOENT", "ENOTDIR"]);

const codeOf = (error: unknown): string | undefined => (error as NodeJS.ErrnoException).code;

function sleep(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

/** Names like `run` and `run.corrupt.1`: nothing that leads out of the folder. */
const NAME = /^[a-z0-9-]+(\.[a-z0-9-]+)*$/;

/** The page only ever reads and writes (`TextStorage`). Removing is for this process. */
export interface FileStore extends TextStorage {
  /** Removes the file, if there is one. Throws when another program holds it. */
  remove(name: string, haste?: Haste): void;
}

export function createFileStore(options: FileStoreOptions): FileStore {
  const { dir, extension } = options;
  const fs = options.fs ?? NODE_FS;
  const wait = options.wait ?? sleep;
  /** Makes `call`, and again after each of `waits` while another program holds the file. */
  const insist = <T>(waits: number[], call: () => T): T => {
    for (;;) {
      try {
        return call();
      } catch (error) {
        const ms = HELD.has(codeOf(error)) ? waits.shift() : undefined;
        if (ms === undefined) throw error;
        wait(ms);
      }
    }
  };
  /** The pauses a call may make: `HELD_WAITS_MS`, cut off where `haste` says. */
  const waitsFor = (haste: Haste = SAVE_WAIT_MS): number[] => {
    const waits: number[] = [];
    let left = haste === "quick" ? 0 : haste;
    for (const ms of HELD_WAITS_MS) {
      if (left <= 0) break;
      waits.push(Math.min(ms, left));
      left -= ms;
    }
    return waits;
  };
  const pathOf = (name: string): string => {
    if (!NAME.test(name)) throw new Error(`"${name}" isn't a file name the game uses`);
    return join(dir, `${name}${extension}`);
  };

  return {
    read(name, haste) {
      const path = pathOf(name);
      try {
        return insist(waitsFor(haste), () => readFileSync(path, "utf8"));
      } catch (error) {
        if (MISSING.has(codeOf(error))) return null;
        throw error;
      }
    },
    write(name, text, haste) {
      const path = pathOf(name);
      const temporary = `${path}.tmp`;
      const data = new TextEncoder().encode(text);
      if (data.length > MAX_TEXT_BYTES) {
        throw new Error(`"${name}" is too long to keep: ${data.length} bytes`);
      }
      // One budget for the whole write, so it never takes longer than the waits add up to.
      const waits = waitsFor(haste);
      fs.mkdir(dir);
      try {
        const fd = insist(waits, () => fs.open(temporary));
        try {
          for (let at = 0; at < data.length; ) at += fs.write(fd, data, at);
          fs.sync(fd);
        } finally {
          fs.close(fd);
        }
        insist(waits, () => fs.rename(temporary, path));
      } catch (error) {
        try {
          fs.remove(temporary);
        } catch {
          // Left behind. It is never read, and the next write replaces it.
        }
        throw error;
      }
    },
    remove(name, haste) {
      const path = pathOf(name);
      insist(waitsFor(haste), () => fs.remove(path));
    },
  };
}
