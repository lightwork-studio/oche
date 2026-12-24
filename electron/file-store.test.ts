import * as nodeFs from "node:fs";
import {
  existsSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  renameSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GAME_CONTENT } from "../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { legWon, runWith } from "../src/core/meta/fixtures";
import { autoplay } from "../src/core/run/autoplay";
import { encodeRunSave } from "../src/core/run/save";
import { startRunSession } from "../src/core/run/session";
import { createPatience } from "../src/platform/patience";
import { createProfileKeeper } from "../src/platform/profile-save";
import { RUN_SLOT, runSaveSlot } from "../src/platform/run-save";
import { type Haste, SAVE_WAIT_MS } from "../src/platform/storage";
import { createFileStore, HELD_WAITS_MS, MAX_TEXT_BYTES, type WriteCalls } from "./file-store";
import { type HeldFiles, holdFiles } from "./testing/held-files";

/** Starting and ending the program that holds a file, or saving dozens of times, takes its time on a busy machine. */
const SLOW = { timeout: 90_000 };
const OPTIONS = { ladder: PLACEHOLDER_LADDER };
let dir = "";
/** Every folder these tests made. */
const made: string[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oche-store-"));
  made.push(dir);
  // What the game says of a file it couldn't read or write.
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});
afterAll(() => {
  expect(made.filter(existsSync), "folders left behind").toEqual([]);
});

const store = (fs?: WriteCalls) =>
  createFileStore({ dir, extension: ".save", ...(fs === undefined ? {} : { fs }) });

/** The real calls, with `before` run ahead of each, which can throw or write less. */
function calls(before: (call: keyof WriteCalls) => void): WriteCalls {
  return {
    mkdir: (path) => {
      before("mkdir");
      nodeFs.mkdirSync(path, { recursive: true });
    },
    open: (path) => {
      before("open");
      return nodeFs.openSync(path, "w");
    },
    // A quarter of the file at a time, so a save can stop in the middle of it.
    write: (fd, data, offset) => {
      before("write");
      return nodeFs.writeSync(
        fd,
        data,
        offset,
        Math.min(Math.ceil(data.length / 4), data.length - offset),
      );
    },
    sync: (fd) => {
      before("sync");
      nodeFs.fsyncSync(fd);
    },
    close: (fd) => {
      // A crash closes the file too, so the test's own process has to.
      nodeFs.closeSync(fd);
      before("close");
    },
    rename: (from, to) => {
      before("rename");
      renameSync(from, to);
    },
    remove: (path) => {
      before("remove");
      rmSync(path, { force: true });
    },
  };
}

/** Three saves of one run, each a second further on. */
function threeSaves(): [string, string, string] {
  const session = startRunSession("files", OPTIONS);
  const next = (): string => {
    autoplay(session, 60, 1000 / 60);
    return encodeRunSave(session.save());
  };
  return [next(), next(), next()];
}

/** The run a restarted game finds, as its save's text. */
function afterRestart(): { from: string; text: string } {
  const loaded = runSaveSlot(store(), OPTIONS).load();
  if (loaded.status !== "loaded") throw new Error(`expected a save, got ${loaded.status}`);
  return { from: loaded.from, text: encodeRunSave(loaded.value.save()) };
}

describe("the file store", () => {
  it("keeps the save slot's files in the folder, and reads them back after a restart", () => {
    const [a, b] = threeSaves();
    const slot = runSaveSlot(store(), OPTIONS);
    expect(slot.load()).toEqual({ status: "empty", problems: [] });
    expect(slot.save(a)).toEqual({ ok: true });
    expect(slot.save(b)).toEqual({ ok: true });
    expect(readdirSync(dir).sort()).toEqual(["run.backup.save", "run.save"]);
    expect(readFileSync(join(dir, "run.save"), "utf8")).toBe(b);
    expect(readFileSync(join(dir, "run.backup.save"), "utf8")).toBe(a);
    expect(afterRestart()).toEqual({ from: "save", text: b });
  });

  it("writes text in any script whole, and makes the folder first", () => {
    const inside = { dir: join(dir, "not", "there", "yet"), extension: ".save" };
    const text = "Größe 180 🎯 ".repeat(50);
    createFileStore({ ...inside, fs: calls(() => {}) }).write(RUN_SLOT, text);
    expect(createFileStore(inside).read(RUN_SLOT)).toBe(text);
  });

  it("removes a file, and doesn't mind when there is none", () => {
    store().write(RUN_SLOT, "x");
    store().write("profile", "y");
    store().remove(RUN_SLOT);
    store().remove(RUN_SLOT);
    expect(store().read(RUN_SLOT)).toBeNull();
    expect(store().read("profile")).toBe("y");
    expect(() => store().remove("../profile")).toThrow("isn't a file name");
  });

  it("flushes the new text to the disk before it takes the old file's place", () => {
    const made: string[] = [];
    store(calls((call) => made.push(call))).write(RUN_SLOT, "x");
    expect(made).toEqual(["mkdir", "open", "write", "sync", "close", "rename"]);
  });

  it("never loses the previous save, wherever in a save the game crashes", SLOW, () => {
    const [a, b, c] = threeSaves();
    let crashes = 0;
    let finished = false;
    for (let at = 0; !finished; at++) {
      rmSync(dir, { recursive: true, force: true });
      const before = runSaveSlot(store(), OPTIONS);
      before.save(a);
      before.save(b);

      // From call number `at` on, nothing reaches the disk any more: the process is gone.
      let made = 0;
      const dying = calls(() => {
        if (made++ >= at) throw new Error("crashed");
      });
      finished = runSaveSlot(store(dying), OPTIONS).save(c).ok;
      if (!finished) crashes++;
      const found = afterRestart();
      expect(found.from, `crashed at call ${at}`).toBe("save");
      expect(found.text, `crashed at call ${at}`).toBe(finished ? c : b);
      // The next save works, whatever the crash left behind.
      expect(runSaveSlot(store(), OPTIONS).save(c)).toEqual({ ok: true });
      expect(afterRestart()).toEqual({ from: "save", text: c });
    }
    // Every call of both writes, the backup's and the save's: folder, open, four parts, flush, close
    // and rename.
    expect(crashes).toBe(2 * 9);
  });

  it("keeps the previous save when the disk is full, says so, and leaves no half file", () => {
    const [a, b, c] = threeSaves();
    const before = runSaveSlot(store(), OPTIONS);
    before.save(a);
    before.save(b);
    let writes = 0;
    const full = calls((call) => {
      if (call === "write" && ++writes > 2) throw new Error("ENOSPC: no space left on device");
    });
    const slot = runSaveSlot(store(full), OPTIONS);
    expect(slot.save(c)).toEqual({
      ok: false,
      reason: "storage",
      message: "ENOSPC: no space left on device",
    });
    expect(afterRestart()).toEqual({ from: "save", text: b });
    expect(readdirSync(dir).sort()).toEqual(["run.backup.save", "run.save"]);
  });

  it("falls back to the backup when the save file itself is damaged, and keeps a copy of it", () => {
    const [a, b] = threeSaves();
    const slot = runSaveSlot(store(), OPTIONS);
    slot.save(a);
    slot.save(b);
    writeFileSync(join(dir, "run.save"), b.slice(0, 200));
    expect(afterRestart()).toEqual({ from: "backup", text: a });
    expect(readFileSync(join(dir, "run.corrupt.1.save"), "utf8")).toBe(b.slice(0, 200));
  });

  it("refuses text far longer than any save, and keeps what is there", () => {
    store().write(RUN_SLOT, "short");
    store().write(RUN_SLOT, "x".repeat(MAX_TEXT_BYTES));
    // Counted in bytes, not in characters.
    for (const text of ["x".repeat(MAX_TEXT_BYTES + 1), "ß".repeat(MAX_TEXT_BYTES / 2 + 1)]) {
      expect(() => store().write(RUN_SLOT, text)).toThrow("too long to keep");
    }
    expect(store().read(RUN_SLOT)).toHaveLength(MAX_TEXT_BYTES);
  });

  it("refuses names that lead out of the folder", () => {
    for (const name of ["", ".", "..", "../run", "a/b", "a\\b", "C:run", "run.", "run\0", "RUN"]) {
      expect(() => store().read(name), name).toThrow("isn't a file name");
      expect(() => store().write(name, "x"), name).toThrow("isn't a file name");
    }
    expect(readdirSync(dir)).toEqual([]);
  });
});

describe("the player's profile in the folder", () => {
  const keeper = (fs?: WriteCalls) =>
    createProfileKeeper(
      store(fs),
      GAME_CONTENT,
      createPatience(() => 0),
    );
  /** A run with its first `legs` legs won. */
  const won = (legs: number) => runWith(Array(legs).fill(legWon()), { number: 1 });

  it("has files of its own beside the run's, and is there after a restart", () => {
    const first = keeper();
    first.track(won(1), null);
    first.track(won(2), null);
    runSaveSlot(store(), OPTIONS).save(threeSaves()[0]);
    expect(readdirSync(dir).sort()).toEqual(["profile.backup.save", "profile.save", "run.save"]);
    const again = keeper();
    expect(again).toMatchObject({ notice: null, profile: first.profile });
    expect(again.profile.totals.legsWon).toBe(2);
  });

  it(
    "is never lost, wherever in a save the game crashes, and catches up from the run",
    SLOW,
    () => {
      let finished = false;
      let crashes = 0;
      for (let at = 0; !finished; at++) {
        rmSync(dir, { recursive: true, force: true });
        const before = keeper();
        before.track(won(1), null);
        before.track(won(2), null);
        let made = 0;
        const dying = keeper(
          calls(() => {
            if (made++ >= at) throw new Error("crashed");
          }),
        );
        dying.track(won(3), null);
        finished = dying.saved?.ok === true;
        if (!finished) crashes++;
        const found = keeper();
        expect(found.loaded, `crashed at call ${at}`).toMatchObject({ from: "save" });
        expect(found.profile.totals.legsWon, `crashed at call ${at}`).toBe(finished ? 3 : 2);
        // The run was saved before it, and has the leg.
        found.track(won(3), null);
        expect(keeper().profile).toEqual(dying.profile);
      }
      expect(crashes).toBe(2 * 9);
    },
  );

  it("falls back to the backup when its file is damaged, and keeps a copy", () => {
    const first = keeper();
    first.track(won(1), null);
    first.track(won(2), null);
    writeFileSync(join(dir, "profile.save"), "not a profile");
    const found = keeper();
    expect(found).toMatchObject({ notice: "backup", profile: { totals: { legsWon: 1 } } });
    expect(readFileSync(join(dir, "profile.corrupt.1.save"), "utf8")).toBe("not a profile");
  });
});

describe("a file another program holds", SLOW, () => {
  let held: HeldFiles | null = null;
  afterEach(async () => {
    await held?.release();
    held = null;
  }, SLOW.timeout);
  const fileOf = (name: string): string => join(dir, `${name}.save`);
  /** The store, which counts its pauses and lets go of the held files in pause number `letGoIn`. */
  function waiting(letGoIn = Number.POSITIVE_INFINITY) {
    const waits: number[] = [];
    const files = createFileStore({
      dir,
      extension: ".save",
      wait: (ms) => {
        waits.push(ms);
        if (waits.length === letGoIn) held?.releaseNow();
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
      },
    });
    return { files, waits };
  }

  it("is read once it is let go of", async () => {
    store().write(RUN_SLOT, "a run");
    held = await holdFiles([fileOf(RUN_SLOT)], "all");
    const { files, waits } = waiting(2);
    expect(files.read(RUN_SLOT)).toBe("a run");
    expect(waits.length).toBeGreaterThanOrEqual(2);
  });

  it("is an error to read while it stays held, never a missing file", async () => {
    store().write(RUN_SLOT, "a run");
    held = await holdFiles([fileOf(RUN_SLOT)], "all");
    const { files, waits } = waiting();
    expect(() => files.read(RUN_SLOT)).toThrow(/EBUSY|EPERM|EACCES/);
    expect(waits).toEqual(HELD_WAITS_MS);
    // In a hurry, it doesn't wait at all.
    expect(() => files.read(RUN_SLOT, "quick")).toThrow(/EBUSY|EPERM|EACCES/);
    expect(waits).toEqual(HELD_WAITS_MS);
    expect(files.read("missing")).toBeNull();
  });

  it("is replaced once it is let go of", async () => {
    store().write(RUN_SLOT, "old");
    held = await holdFiles([fileOf(RUN_SLOT)], "writes");
    const { files, waits } = waiting(2);
    files.write(RUN_SLOT, "new");
    expect(waits.length).toBeGreaterThanOrEqual(2);
    expect(store().read(RUN_SLOT)).toBe("new");
    expect(readdirSync(dir)).toEqual(["run.save"]);
  });

  it("keeps its text when it stays held, after 200 to 500 ms or at once in a hurry", async () => {
    store().write(RUN_SLOT, "old");
    held = await holdFiles([fileOf(RUN_SLOT)], "writes");
    const { files, waits } = waiting();
    expect(() => files.write(RUN_SLOT, "new", "quick")).toThrow(/EBUSY|EPERM|EACCES/);
    expect(waits).toEqual([]);
    expect(() => files.write(RUN_SLOT, "new")).toThrow(/EBUSY|EPERM|EACCES/);
    const waited = waits.reduce((sum, ms) => sum + ms, 0);
    expect(waited).toBeGreaterThanOrEqual(200);
    expect(waited).toBeLessThanOrEqual(500);
    await held.release();
    expect(store().read(RUN_SLOT)).toBe("old");
    expect(readdirSync(dir)).toEqual(["run.save"]);
  });

  it("is waited for only as long as the caller says", async () => {
    store().write(RUN_SLOT, "old");
    held = await holdFiles([fileOf(RUN_SLOT)], "writes");
    const { files, waits } = waiting();
    const waitsFor = (haste: Haste): number[] => {
      expect(() => files.write(RUN_SLOT, "new", haste)).toThrow(/EBUSY|EPERM|EACCES/);
      return waits.splice(0);
    };
    expect(waitsFor(100)).toEqual([20, 40, 40]);
    expect(waitsFor(60)).toEqual([20, 40]);
    expect(waitsFor(0)).toEqual([]);
    expect(waitsFor(SAVE_WAIT_MS)).toEqual(HELD_WAITS_MS);
    expect(waitsFor(10_000)).toEqual(HELD_WAITS_MS);
  });

  it("isn't waited for when the error is another one", () => {
    const { files, waits } = waiting();
    expect(files.read(RUN_SLOT)).toBeNull();
    writeFileSync(join(dir, "file"), "");
    const inside = createFileStore({ dir: join(dir, "file"), extension: ".save" });
    expect(inside.read(RUN_SLOT)).toBeNull();
    expect(waits).toEqual([]);
  });

  it("never makes the saved run look missing: nothing is saved over it until it is read", async () => {
    const [a, b, c] = threeSaves();
    const before = runSaveSlot(store(), OPTIONS);
    before.save(a);
    before.save(b);
    held = await holdFiles([fileOf("run"), fileOf("run.backup")], "all");
    const slot = runSaveSlot(store(), OPTIONS);
    expect(slot.load()).toMatchObject({ status: "locked", problems: [expect.any(String)] });
    expect(slot.save(c)).toMatchObject({ ok: false, reason: "locked" });

    // Let go of, it still isn't written over before it has been read.
    await held.release();
    expect(slot.save(c)).toMatchObject({ ok: false, reason: "locked" });
    expect(slot.load()).toMatchObject({ status: "loaded", from: "save" });
    expect(slot.locked).toBe(false);
    expect(afterRestart()).toEqual({ from: "save", text: b });
    expect(slot.save(c)).toEqual({ ok: true });
  });
});
