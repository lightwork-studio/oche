import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { legLost, legWon, runWith } from "../core/meta/fixtures";
import { NEW_PROFILE } from "../core/meta/profile";
import { decodeProfile, PROFILE_FORMAT, PROFILE_VERSION } from "../core/meta/profile-save";
import { openUpgrades, UNLOCKS } from "../core/meta/unlocks";
import { checksumOf } from "../core/save-file";
import { createPatience } from "./patience";
import {
  createProfileKeeper,
  PROFILE_RETRY_MS,
  PROFILE_SLOT,
  type ProfileKeeper,
} from "./profile-save";
import { memorySaveStorage, type SaveStorage, slotFiles } from "./save-slot";

const FILES = slotFiles(PROFILE_SLOT);
const [COPY_1, COPY_2] = FILES.corrupt as [string, string];

/** The profile a player who updates has: 4 runs finished, the fifth 4 legs in (`core/meta`). */
const V1_PROFILE = Object.values(
  import.meta.glob<string>("../core/meta/fixtures/profile-v1.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0] as string;

const open = (storage: SaveStorage | null): ProfileKeeper =>
  createProfileKeeper(storage, GAME_CONTENT, createPatience());

/** Storage whose files a test can hold, so reading or writing them fails. */
function holdable(files: Readonly<Record<string, string>> = {}) {
  const storage = memorySaveStorage(files);
  const { read, write } = storage;
  const held = { reads: false, writes: false, tries: 0 };
  storage.read = (name) => {
    if (held.reads) throw new Error("EBUSY");
    return read(name);
  };
  storage.write = (name, text) => {
    held.tries++;
    if (held.writes) throw new Error("EPERM");
    write(name, text);
  };
  return { storage, held };
}

function newerProfile(): string {
  const version = PROFILE_VERSION + 1;
  const data = { bank: 500 };
  const checksum = checksumOf(PROFILE_FORMAT, version, JSON.stringify(data));
  return JSON.stringify({ format: PROFILE_FORMAT, version, checksum, data });
}

const saved = (storage: ReturnType<typeof memorySaveStorage>) =>
  decodeProfile(storage.files.get(FILES.save) ?? "");

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("the player's profile", () => {
  it("starts new, saves what a run adds, and is there the next time", () => {
    const storage = memorySaveStorage();
    const first = open(storage);
    expect(first).toMatchObject({ profile: NEW_PROFILE, notice: null, unsaved: null, saved: null });
    // Looking at it saves nothing.
    first.save();
    expect(storage.files.size).toBe(0);

    expect(first.track(runWith([legWon()]), null)).toEqual([
      { kind: "achievement", id: "first-leg" },
      { kind: "achievement", id: "first-ton" },
      { kind: "achievement", id: "leg-18" },
    ]);
    expect(first.saved).toEqual({ ok: true });
    expect(saved(storage)).toEqual(first.profile);

    const next = open(storage);
    expect(next.loaded).toMatchObject({ status: "loaded", from: "save" });
    expect(next.profile).toEqual(first.profile);
    expect(warn).not.toHaveBeenCalled();
  });

  it("writes only when something changed, and keeps the profile before as the backup", () => {
    const { storage, held } = holdable();
    const keeper = open(storage);
    keeper.track(runWith([legWon()]), null);
    expect(held.tries).toBe(1);
    const before = storage.files.get(FILES.save);
    keeper.track(runWith([legWon()]), null);
    expect(held.tries).toBe(1);
    keeper.track(runWith([legWon(), legWon()]), null);
    expect(storage.files.get(FILES.backup)).toBe(before);
  });

  it("numbers a new run after every one before, and gives it what is open then", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const keeper = open(storage);
    const start = keeper.newRun(0);
    expect(start).toEqual({ number: 6, unlocked: openUpgrades(keeper.profile, GAME_CONTENT) });
    expect(start.unlocked).toContain("encore");
    expect(start.unlocked).not.toContain("cannonballs");
    // A run whose number is past what the profile counted.
    expect(keeper.newRun(9).number).toBe(10);
  });

  it("falls back to the backup when the file is damaged, says so, and keeps a copy", () => {
    const damaged = V1_PROFILE.slice(0, 200);
    const storage = memorySaveStorage({ [FILES.save]: damaged, [FILES.backup]: V1_PROFILE });
    const keeper = open(storage);
    expect(keeper.loaded).toMatchObject({ status: "loaded", from: "backup" });
    expect(keeper).toMatchObject({ profile: decodeProfile(V1_PROFILE), notice: "backup" });
    expect(storage.files.get(COPY_1)).toBe(damaged);
    keeper.dismiss();
    expect(keeper.notice).toBeNull();
    // The good backup isn't replaced by the damaged file as the game goes on.
    keeper.track(runWith([legWon()], { number: 6 }), null);
    expect(saved(storage).totals.runs).toBe(6);
    expect(storage.files.get(FILES.backup)).toBe(V1_PROFILE);
    expect(storage.files.get(COPY_1)).toBe(damaged);
  });

  it("starts a new one when neither can be read, keeps both, says so, and counts the run in play", () => {
    const files = { [FILES.save]: "{", [FILES.backup]: V1_PROFILE.replace('"runs":5', '"runs":6') };
    const storage = memorySaveStorage(files);
    const keeper = open(storage);
    expect(keeper).toMatchObject({ profile: NEW_PROFILE, notice: "unreadable", unsaved: null });
    expect(storage.files.get(COPY_1)).toBe(files[FILES.save]);
    expect(storage.files.get(COPY_2)).toBe(files[FILES.backup]);
    expect(warn).toHaveBeenCalledTimes(1);
    // The run at the oche holds its own legs, so they aren't lost with the profile.
    keeper.track(runWith([legWon(), legWon()], { number: 5 }), null);
    expect(saved(storage)).toMatchObject({
      counted: { run: 5, legs: 2 },
      totals: { runs: 1, legsWon: 2 },
    });
    expect(storage.files.get(COPY_1)).toBe(files[FILES.save]);
    expect(storage.files.get(COPY_2)).toBe(files[FILES.backup]);
  });

  it("leaves a newer game's profile as it is, and counts only for now", () => {
    const storage = memorySaveStorage({ [FILES.save]: newerProfile(), [FILES.backup]: V1_PROFILE });
    const before = new Map(storage.files);
    const keeper = open(storage);
    expect(keeper).toMatchObject({ profile: NEW_PROFILE, notice: "newer", unsaved: "newer" });
    expect(keeper.newRun(0).unlocked).toEqual(openUpgrades(NEW_PROFILE, GAME_CONTENT));
    expect(keeper.track(runWith([legWon()]), null).length).toBeGreaterThan(0);
    expect(keeper.profile.totals.legsWon).toBe(1);
    expect(keeper.reset()).toBe(false);
    expect(keeper.profile.totals.legsWon).toBe(1);
    keeper.retry(10 * PROFILE_RETRY_MS, undefined);
    keeper.save();
    expect(storage.files).toEqual(before);
  });

  it("stops saving once another window's newer game has written the file, and says so", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const keeper = open(storage);
    storage.files.set(FILES.save, newerProfile());
    const before = new Map(storage.files);
    keeper.track(runWith([legWon()], { number: 6 }), null);
    expect(keeper).toMatchObject({ notice: "newer", unsaved: "newer" });
    expect(keeper.reset()).toBe(false);
    expect(storage.files).toEqual(before);
  });

  it("plays on without storage, or with one that can't be written, and tries again", () => {
    const none = open(null);
    none.track(runWith([legWon()]), null);
    expect(none).toMatchObject({ unsaved: "storage", notice: null });
    expect(none.profile.totals.legsWon).toBe(1);

    warn.mockClear();
    const { storage, held } = holdable();
    const keeper = open(storage);
    held.writes = true;
    keeper.track(runWith([legWon()]), null);
    expect(keeper.unsaved).toBe("storage");
    expect(keeper.saved).toMatchObject({ ok: false, reason: "storage" });
    expect(keeper.retry(PROFILE_RETRY_MS - 1, "quick")).toBeNull();
    expect(held.tries).toBe(1);
    keeper.retry(1, "quick");
    expect(held.tries).toBe(2);
    // It isn't warned about at every try.
    expect(warn).toHaveBeenCalledTimes(1);
    held.writes = false;
    keeper.retry(PROFILE_RETRY_MS, "quick");
    expect(keeper.unsaved).toBeNull();
    expect(saved(storage)).toEqual(keeper.profile);
    // Nothing is left to do.
    keeper.retry(PROFILE_RETRY_MS, "quick");
    expect(held.tries).toBe(3);
  });
});

describe("a profile another program holds", () => {
  it("isn't written over, and gets what was played meanwhile once it can be read", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    held.reads = true;
    const keeper = open(storage);
    expect(keeper).toMatchObject({ profile: NEW_PROFILE, notice: "locked", unsaved: "locked" });
    expect(keeper.reset()).toBe(false);

    // Two runs start meanwhile. Nobody can know yet that they are the player's sixth and seventh.
    const first = keeper.newRun(0);
    expect(first).toEqual({ number: 1, unlocked: openUpgrades(NEW_PROFILE, GAME_CONTENT) });
    keeper.track(runWith([legWon(), legLost()], first), null);
    keeper.dismiss();
    const second = keeper.newRun(1);
    expect(second.number).toBe(2);
    expect(keeper.notice).toBe("locked");
    keeper.track(runWith([legWon()], second), null);
    expect(storage.files.get(FILES.save)).toBe(V1_PROFILE);
    expect(keeper.retry(PROFILE_RETRY_MS, "quick")).toBeNull();

    held.reads = false;
    expect(keeper.retry(PROFILE_RETRY_MS, "quick")).toEqual({ from: 1, by: 5 });
    const v1 = decodeProfile(V1_PROFILE);
    expect(keeper).toMatchObject({ notice: null, unsaved: null });
    expect(keeper.profile).toMatchObject({
      counted: { run: 7, legs: 1, over: false },
      totals: {
        runs: v1.totals.runs + 2,
        runsLost: v1.totals.runsLost + 1,
        legsWon: v1.totals.legsWon + 2,
        legsLost: v1.totals.legsLost + 1,
      },
      // The first of the two was the fifth run they finished.
      unlocks: [...v1.unlocks, { id: "crowd-pleaser", run: 6 }],
    });
    expect(saved(storage)).toEqual(keeper.profile);
    expect(storage.files.get(FILES.backup)).toBe(V1_PROFILE);
    // The run in play, with its new number, isn't counted again.
    keeper.track(runWith([legWon()], { number: 7 }), null);
    expect(keeper.profile.totals.legsWon).toBe(v1.totals.legsWon + 2);
  });

  it("keeps the number of the saved run, which was there before", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    held.reads = true;
    const keeper = open(storage);
    // The run's own file could be read: it is the fifth, two legs further on.
    const legs = Array(6).fill(legWon());
    keeper.track(runWith(legs, { number: 5 }), null);
    held.reads = false;
    expect(keeper.read()).toBeNull();
    const v1 = decodeProfile(V1_PROFILE);
    expect(keeper.profile.counted).toEqual({ run: 5, legs: 6, over: false });
    expect(keeper.profile.totals.runs).toBe(v1.totals.runs);
    expect(keeper.profile.totals.legsWon).toBe(v1.totals.legsWon + 2);
  });

  it("keeps what was earned in a leg that never ended", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    held.reads = true;
    const keeper = open(storage);
    const start = keeper.newRun(0);
    const inPlay = legWon({ won: false, checkout: null }, { finish: null, bulls: 30 });
    expect(keeper.track(runWith([], start), inPlay)).toContainEqual({
      kind: "unlock",
      id: "cannonballs",
    });
    held.reads = false;
    keeper.read();
    expect(keeper.profile.unlocks.at(-1)).toEqual({ id: "cannonballs", run: 6 });
    // Its bulls don't count until the leg does.
    expect(keeper.profile.totals.bulls).toBe(decodeProfile(V1_PROFILE).totals.bulls);
  });

  it("is the profile that counted meanwhile when the file turns out to be damaged", () => {
    const { storage, held } = holdable({ [FILES.save]: "{" });
    held.reads = true;
    const keeper = open(storage);
    keeper.track(runWith([legWon()], keeper.newRun(0)), null);
    held.reads = false;
    expect(keeper.read()).toBeNull();
    expect(keeper).toMatchObject({ notice: "unreadable", unsaved: null });
    expect(keeper.profile.totals.legsWon).toBe(1);
    expect(saved(storage)).toEqual(keeper.profile);
    expect(storage.files.get(COPY_1)).toBe("{");
  });
});

describe("resetting the profile", () => {
  it("clears the file, keeps the one before as the backup, and counts from the next run on", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const keeper = open(storage);
    expect(keeper.reset()).toBe(true);
    expect(saved(storage)).toEqual(keeper.profile);
    expect(storage.files.get(FILES.backup)).toBe(V1_PROFILE);
    expect(openUpgrades(keeper.profile, GAME_CONTENT)).toHaveLength(
      GAME_CONTENT.ofKind("upgrade").length - UNLOCKS.length,
    );
    // The run in play goes on, but it was the old profile's.
    expect(keeper.track(runWith([legWon()], { number: 5 }), null)).toEqual([]);
    expect(keeper.profile.totals).toEqual(NEW_PROFILE.totals);
    const next = keeper.newRun(5);
    keeper.track(runWith([legWon()], next), null);
    expect(open(storage).profile.totals).toMatchObject({ runs: 1, legsWon: 1 });
  });

  it("is made up for later when the file can't be written now", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    const keeper = open(storage);
    held.writes = true;
    expect(keeper.reset()).toBe(true);
    expect(keeper.unsaved).toBe("storage");
    held.writes = false;
    keeper.retry(PROFILE_RETRY_MS, undefined);
    expect(saved(storage).totals).toEqual(NEW_PROFILE.totals);
  });
});
