import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { legLost, legWon, runWith } from "../core/meta/fixtures";
import { NEW_PROFILE } from "../core/meta/profile";
import {
  decodeProfile,
  encodeProfile,
  PROFILE_FORMAT,
  PROFILE_VERSION,
} from "../core/meta/profile-save";
import { openUpgrades, UNLOCKS, withMetUnlocks } from "../core/meta/unlocks";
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

/**
 * The profile a player who updates has: a reset after run 2, then four runs finished, one left, and run
 * 8 on the seed `SEED`, 4 legs in (`core/meta`).
 */
const V1_PROFILE = Object.values(
  import.meta.glob<string>("../core/meta/fixtures/profile-v1.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0] as string;

const SEED = "fixture-profile-8";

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
    expect(start).toEqual({
      id: expect.stringMatching(/^[0-9a-f]{32}$/),
      number: 9,
      provisional: false,
      unlocked: openUpgrades(keeper.profile, GAME_CONTENT),
    });
    expect(start.unlocked).toContain("encore");
    expect(start.unlocked).not.toContain("cannonballs");
    // A run whose number is past what the profile counted.
    expect(keeper.newRun(12).number).toBe(13);
  });

  it("has what the player did enough for before there were styles, without telling them later", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    const styles = UNLOCKS.filter((u) => u.kind === "style").map((u) => u.id);
    const ids = (keeper: ProfileKeeper) => keeper.profile.unlocks.map((e) => e.id);
    const keeper = open(storage);
    expect(ids(keeper)).toEqual(expect.arrayContaining(styles));
    // Looking at them writes nothing.
    keeper.save();
    expect(keeper.retry(PROFILE_RETRY_MS, undefined)).toBe(false);
    expect(held.tries).toBe(0);
    // They pick one and start: nothing is news, and the file has the unlocks from then on.
    const run = runWith([], { ...keeper.newRun(0), style: "handful" });
    expect(keeper.track(run, null)).toEqual([]);
    expect(saved(storage)).toEqual(keeper.profile);
    expect(saved(storage).unlocks.map((e) => e.id)).toEqual(expect.arrayContaining(styles));
    // A profile from before them that comes into the file while the game runs is the same.
    storage.write(FILES.save, V1_PROFILE);
    expect(keeper.track(runWith([], { number: 10 }), null)).toEqual([]);
    expect(ids(keeper)).toEqual(expect.arrayContaining(styles));
    // One the profile starts afresh with has nothing.
    expect(keeper.reset(10)).toBe(true);
    expect(ids(keeper)).toEqual([]);
  });

  it("falls back to the backup when the file is damaged, says so, and keeps a copy", () => {
    const damaged = V1_PROFILE.slice(0, 200);
    const storage = memorySaveStorage({ [FILES.save]: damaged, [FILES.backup]: V1_PROFILE });
    const keeper = open(storage);
    expect(keeper.loaded).toMatchObject({ status: "loaded", from: "backup" });
    expect(keeper).toMatchObject({
      profile: withMetUnlocks(decodeProfile(V1_PROFILE)),
      notice: "backup",
    });
    expect(storage.files.get(COPY_1)).toBe(damaged);
    keeper.dismiss();
    expect(keeper.notice).toBeNull();
    // The good backup isn't replaced by the damaged file as the game goes on.
    keeper.track(runWith([legWon()], { number: 9 }), null);
    expect(saved(storage).totals.runs).toBe(7);
    expect(storage.files.get(FILES.backup)).toBe(V1_PROFILE);
    expect(storage.files.get(COPY_1)).toBe(damaged);
  });

  it("starts a new one when neither can be read, keeps both, says so, and counts the run in play", () => {
    const files = { [FILES.save]: "{", [FILES.backup]: V1_PROFILE.replace('"runs":6', '"runs":7') };
    const storage = memorySaveStorage(files);
    const keeper = open(storage);
    expect(keeper).toMatchObject({ profile: NEW_PROFILE, notice: "unreadable", unsaved: null });
    expect(storage.files.get(COPY_1)).toBe(files[FILES.save]);
    expect(storage.files.get(COPY_2)).toBe(files[FILES.backup]);
    expect(warn).toHaveBeenCalledTimes(1);
    // The run at the oche holds its own legs, so they aren't lost with the profile.
    keeper.track(runWith([legWon(), legWon()], { number: 8 }, SEED), null);
    expect(saved(storage)).toMatchObject({
      counted: { runs: [{ run: 8, legs: 2 }] },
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
    // The run's number is a stand-in: only the newer game knows which is next.
    const start = keeper.newRun(0);
    expect(start).toMatchObject({
      provisional: true,
      unlocked: openUpgrades(NEW_PROFILE, GAME_CONTENT),
    });
    const run = runWith([legWon()], start);
    expect(keeper.track(run, null).length).toBeGreaterThan(0);
    expect(keeper.numberOf(run)).toBeNull();
    expect(keeper.profile.totals.legsWon).toBe(1);
    expect(keeper.reset(1)).toBe(false);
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
    keeper.track(runWith([legWon()], { number: 9 }), null);
    expect(keeper).toMatchObject({ notice: "newer", unsaved: "newer" });
    expect(keeper.reset(9)).toBe(false);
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
    expect(keeper.retry(PROFILE_RETRY_MS - 1, "quick")).toBe(false);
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

  it("says so when there was no room or no way to keep what it couldn't read", () => {
    const full = Object.fromEntries(FILES.corrupt.map((name, i) => [name, `damaged ${i}`]));
    const storage = memorySaveStorage({ ...full, [FILES.save]: "{" });
    expect(open(storage)).toMatchObject({ notice: "unreadable-lost", unsaved: null });
    expect(FILES.corrupt.map((name) => storage.files.get(name))).toEqual(Object.values(full));

    const { storage: stuck, held } = holdable({ [FILES.save]: "{" });
    held.writes = true;
    expect(open(stuck).notice).toBe("unreadable-lost");
    // It is there from the time before.
    expect(open(memorySaveStorage({ [FILES.save]: "{", [COPY_1]: "{" })).notice).toBe("unreadable");
  });

  it("isn't saved ahead of a run that couldn't be stored, and is once the run is", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const keeper = open(storage);
    const before = decodeProfile(V1_PROFILE);
    const run = runWith([legWon(), legLost()], { number: 9 });
    expect(keeper.track(run, null, undefined, false).length).toBeGreaterThan(0);
    expect(keeper.profile.totals.runsLost).toBe(before.totals.runsLost + 1);
    expect(keeper.unsaved).toBe("storage");
    // Not by any other way either.
    keeper.save();
    keeper.save(400);
    keeper.retry(10 * PROFILE_RETRY_MS, undefined);
    expect(storage.files.get(FILES.save)).toBe(V1_PROFILE);
    keeper.track(run, null);
    expect(keeper.unsaved).toBeNull();
    expect(saved(storage)).toEqual(keeper.profile);
  });

  it("is saved after the run that is played, whatever becomes of another one's saves", () => {
    const { storage, held } = holdable();
    const keeper = open(storage);
    const waits = runWith([legWon()], { number: 1 }, "waits");
    keeper.track(waits, null, undefined, false);
    expect(storage.files.size).toBe(0);
    held.writes = true;
    const played = runWith([legWon()], { number: 2 }, "played");
    keeper.track(played, null, undefined, true);
    // The one that waits is tried again, in vain, and nothing of it is new.
    keeper.track(waits, null, undefined, false);
    held.writes = false;
    keeper.retry(PROFILE_RETRY_MS, undefined);
    expect(saved(storage).totals).toMatchObject({ runs: 2, legsWon: 2 });
  });

  it("waits for the run that was counted last to be stored, and for no other", () => {
    const storage = memorySaveStorage();
    const keeper = open(storage);
    const over = runWith([legWon()], { number: 1 }, "over");
    const played = runWith([legWon()], { number: 2 }, "played");
    const runs = (): number => {
      keeper.save();
      return saved(storage).totals.runs;
    };
    keeper.track(over, null);
    keeper.track(played, null, undefined, false);
    keeper.stored(over);
    expect(runs()).toBe(1);
    // The first one can't be stored again, but adds nothing the profile would have to wait for.
    keeper.track(over, null, undefined, false);
    keeper.stored(over);
    expect(runs()).toBe(1);
    keeper.stored(played);
    expect(runs()).toBe(2);
  });

  it("starts and saves a run whatever numbers the file holds", () => {
    const last = { run: 1_000_000_000, id: "last", legs: 0, over: "lost" as const };
    const runs = [{ ...last, lostOn: 0, left: null, losses: ["regular"] }];
    const totals = Object.fromEntries(
      Object.keys(NEW_PROFILE.totals).map((k) => [k, Number.MAX_SAFE_INTEGER]),
    ) as unknown as typeof NEW_PROFILE.totals;
    const end = { ...NEW_PROFILE, counted: { floor: 0, runs }, totals };
    const storage = memorySaveStorage({ [FILES.save]: encodeProfile(end) });
    const keeper = open(storage);
    const start = keeper.newRun(0);
    keeper.track(runWith([legWon()], start), null);
    expect(keeper.saved).toEqual({ ok: true });
    expect(saved(storage)).toEqual(keeper.profile);
    expect(keeper.reset(start.number ?? 0)).toBe(true);
    expect(() => runWith([], keeper.newRun(0))).not.toThrow();
  });
});

describe("a profile two windows write", () => {
  const v1 = decodeProfile(V1_PROFILE);

  it("keeps what the other one earned when an old window goes on playing", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const old = open(storage);
    old.track(runWith([], { number: 8 }, SEED), null);
    // Meanwhile a whole run is played in another tab.
    const other = open(storage);
    const bulls = legWon({}, { bulls: 30 });
    other.track(runWith([bulls, bulls, legLost()], other.newRun(0)), null);
    expect(saved(storage).unlocks.map((u) => u.id)).toContain("cannonballs");

    old.track(runWith([...Array(4).fill(legWon()), legWon()], { number: 8 }, SEED), null);
    expect(saved(storage).totals).toMatchObject({
      runs: v1.totals.runs + 1,
      runsLost: v1.totals.runsLost + 1,
      legsWon: v1.totals.legsWon + 3,
      legsLost: v1.totals.legsLost + 1,
    });
    expect(saved(storage).unlocks.map((u) => u.id)).toContain("cannonballs");
    expect(old.profile).toEqual(saved(storage));
    // And the other way round.
    other.track(runWith([legWon()], other.newRun(9)), null);
    expect(saved(storage).totals.legsWon).toBe(v1.totals.legsWon + 4);
  });

  it("never tries a failed save again over what the other one saved since", () => {
    const { storage, held } = holdable();
    const own = open(storage);
    held.writes = true;
    own.track(runWith([legWon()], { number: 1, id: "own" }), null);
    expect(own.saved?.ok).toBe(false);
    held.writes = false;
    const other = open(storage);
    other.track(runWith([legWon()], { number: 1, id: "other" }), null);
    expect(saved(storage).totals.runs).toBe(1);
    // The first read finds the file held, and it is let go of right after.
    const { read } = storage;
    storage.read = () => {
      storage.read = read;
      throw new Error("EBUSY");
    };
    own.retry(PROFILE_RETRY_MS, undefined);
    expect(own.saved?.ok).toBe(false);
    expect(saved(storage).counted.runs.map((r) => r.id)).toEqual(["other"]);
    own.retry(PROFILE_RETRY_MS, undefined);
    expect(own.saved?.ok).toBe(true);
    expect(
      saved(storage)
        .counted.runs.map((r) => r.id)
        .sort(),
    ).toEqual(["other", "own"]);
  });

  it("keeps a lost leg that couldn't be saved when the run comes back from before it", () => {
    const { storage, held } = holdable();
    const own = open(storage);
    const before = runWith([legWon()], { number: 1, id: "both" });
    own.track(before, null);
    // The leg is lost while nothing can be saved, and the other window goes on with the run from before it.
    held.writes = true;
    own.track(runWith([legWon(), legLost()], { number: 1, id: "both" }), null);
    expect(own.profile.totals.legsLost).toBe(1);
    held.writes = false;
    const other = open(storage);
    other.track(runWith([legWon()], other.newRun(1)), null);
    own.track(before, null);
    expect(saved(storage).totals).toMatchObject({ runs: 2, legsWon: 2, legsLost: 1 });
    expect(own.profile).toEqual(saved(storage));
    // Played on, it says itself what became of the leg.
    own.track(runWith([legWon(), legWon()], { number: 1, id: "both" }), null);
    expect(saved(storage).totals).toMatchObject({ runs: 2, legsWon: 3, legsLost: 0 });
  });

  it("starts the next run after the other one's, with what that has unlocked", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const old = open(storage);
    const other = open(storage);
    other.track(runWith([legWon({}, { bulls: 30 })], other.newRun(0)), null);
    const start = old.newRun(8);
    expect(start).toMatchObject({ number: 10, provisional: false });
    expect(start.unlocked).toContain("cannonballs");
  });

  it("keeps what was earned in the leg in play, and doesn't bring back what the other one reset", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const old = open(storage);
    const other = open(storage);
    expect(other.reset(8)).toBe(true);
    const inPlay = legWon({ won: false, checkout: null }, { finish: null, bulls: 30 });
    // Run 5 was reset with the rest.
    old.track(runWith([], { number: 8 }, SEED), inPlay);
    expect(saved(storage)).toMatchObject({ totals: NEW_PROFILE.totals, unlocks: [] });
    // A run started after that counts, from nothing.
    old.track(runWith([], old.newRun(8)), inPlay);
    expect(saved(storage).totals).toEqual({ ...NEW_PROFILE.totals, runs: 1 });
    expect(saved(storage).unlocks).toEqual([{ id: "cannonballs", run: 9 }]);
  });

  it("clears what the other one wrote too when it is reset", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    const old = open(storage);
    const other = open(storage);
    other.track(runWith([legWon()], other.newRun(0)), null);
    held.writes = true;
    expect(old.reset(8)).toBe(true);
    held.writes = false;
    other.track(runWith([legWon()], other.newRun(9)), null);
    old.retry(PROFILE_RETRY_MS, undefined);
    const counted = { floor: 10, runs: [] };
    const daily = { since: 10, counted, days: [] };
    expect(saved(storage)).toEqual({ ...NEW_PROFILE, counted, daily });
  });

  it("keeps its own when the other one left something damaged, with a copy of that", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const keeper = open(storage);
    storage.files.set(FILES.save, "{");
    keeper.track(runWith([legWon()], { number: 9 }), null);
    expect(saved(storage).totals.legsWon).toBe(v1.totals.legsWon + 1);
    expect(storage.files.get(COPY_1)).toBe("{");
  });
});

describe("two runs that got the same number", () => {
  it("counts both, whichever window or file they come from", () => {
    const storage = memorySaveStorage({ [FILES.save]: V1_PROFILE });
    const old = open(storage);
    const other = open(storage);
    other.track(runWith([legWon()], { id: "theirs", number: 9 }), null);
    // This window counts its run 9 on top of a file that has another one by now.
    const mine = runWith([legWon(), legWon()], { id: "mine", number: 9 });
    old.track(mine, null);
    const v1 = decodeProfile(V1_PROFILE);
    const both = { runs: v1.totals.runs + 2, legsWon: v1.totals.legsWon + 3 };
    expect(saved(storage).totals).toMatchObject(both);
    expect(old.numberOf(mine)).toBe(10);
    // Whether the run has its new number by then or not.
    for (const number of [9, 10]) {
      old.track({ ...mine, number }, null);
      expect(saved(storage).totals, `${number}`).toMatchObject(both);
    }
    // And after a start, when only the profile was saved with it.
    const again = open(storage);
    expect(again.numberOf(mine)).toBe(10);
    again.track(mine, null);
    expect(saved(storage).totals).toMatchObject(both);
  });
});

describe("a profile another program holds", () => {
  it("isn't written once it can be read when nothing was played, whatever unlocks it has met", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    held.reads = true;
    const keeper = open(storage);
    held.reads = false;
    expect(keeper.retry(PROFILE_RETRY_MS, undefined)).toBe(true);
    keeper.save();
    keeper.retry(PROFILE_RETRY_MS, undefined);
    expect(keeper.profile).toEqual(withMetUnlocks(decodeProfile(V1_PROFILE)));
    expect(storage.files.get(FILES.save)).toBe(V1_PROFILE);
  });

  it("isn't written over, and gets what was played meanwhile once it can be read", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    held.reads = true;
    const keeper = open(storage);
    expect(keeper).toMatchObject({ profile: NEW_PROFILE, notice: "locked", unsaved: "locked" });
    expect(keeper.reset(0)).toBe(false);

    // Two runs start meanwhile. Nobody can know yet that they are the player's sixth and seventh.
    const first = keeper.newRun(0);
    expect(first).toEqual({
      id: expect.any(String),
      number: 1,
      provisional: true,
      unlocked: openUpgrades(NEW_PROFILE, GAME_CONTENT),
    });
    keeper.track(runWith([legWon(), legLost()], first), null);
    keeper.dismiss();
    const second = keeper.newRun(1);
    expect(second.number).toBe(2);
    expect(keeper.notice).toBe("locked");
    const run = runWith([legWon()], second);
    keeper.track(run, null);
    expect(storage.files.get(FILES.save)).toBe(V1_PROFILE);
    expect(keeper.retry(PROFILE_RETRY_MS, "quick")).toBe(false);
    expect(keeper.numberOf(run)).toBeNull();

    held.reads = false;
    expect(keeper.retry(PROFILE_RETRY_MS, "quick")).toBe(true);
    // The run in play gets its number, and is saved with it, before the profile is.
    expect(keeper.numberOf(run)).toBe(10);
    expect(storage.files.get(FILES.save)).toBe(V1_PROFILE);
    keeper.save();
    const v1 = decodeProfile(V1_PROFILE);
    expect(keeper).toMatchObject({ notice: null, unsaved: null });
    expect(keeper.profile).toMatchObject({
      counted: {
        runs: [
          { run: 3 },
          { run: 4 },
          { run: 5 },
          { run: 6 },
          { run: 7 },
          { run: 8, over: null },
          { run: 9, over: "lost" },
          { run: 10, legs: 1, over: null },
        ],
      },
      totals: {
        runs: v1.totals.runs + 2,
        runsLost: v1.totals.runsLost + 1,
        legsWon: v1.totals.legsWon + 2,
        legsLost: v1.totals.legsLost + 1,
      },
      // The first of the two was the fifth run they finished, with their second lost leg.
      // They had done enough for all the styles by their last run in the file, before there were any.
      unlocks: [
        ...v1.unlocks,
        { id: "old-pair", run: 0 },
        { id: "handful", run: 0 },
        { id: "all-weathers", run: 0 },
        { id: "second-wind", run: 9 },
        { id: "crowd-pleaser", run: 9 },
      ],
    });
    expect(saved(storage)).toEqual(keeper.profile);
    expect(storage.files.get(FILES.backup)).toBe(V1_PROFILE);
    // The run in play, with its new number, isn't counted again.
    keeper.track({ ...run, number: 10, provisional: false }, null);
    expect(keeper.profile.totals.legsWon).toBe(v1.totals.legsWon + 2);
  });

  it("keeps the number of the saved run, which was there before", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    held.reads = true;
    const keeper = open(storage);
    // The run's own file could be read: it is the fifth, two legs further on.
    const legs = Array(6).fill(legWon());
    keeper.track(runWith(legs, { number: 8 }, SEED), null);
    held.reads = false;
    expect(keeper.read()).toBe(true);
    const v1 = decodeProfile(V1_PROFILE);
    expect(keeper.profile.counted.runs.at(-1)).toMatchObject({ run: 8, legs: 6, over: null });
    expect(keeper.profile.totals.runs).toBe(v1.totals.runs);
    expect(keeper.profile.totals.legsWon).toBe(v1.totals.legsWon + 2);
  });

  it("counts the saved run once when another one is started meanwhile, whichever comes first", () => {
    const v1 = decodeProfile(V1_PROFILE);
    const legs = Array(6).fill(legWon());
    for (const savedFirst of [true, false]) {
      const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
      held.reads = true;
      const keeper = open(storage);
      const fifth = runWith(legs, { number: 8 }, SEED);
      if (savedFirst) keeper.track(fifth, null);
      const started = runWith([legWon()], keeper.newRun(savedFirst ? 5 : 0));
      keeper.track(started, null);
      if (!savedFirst) keeper.track(fifth, null);
      held.reads = false;
      keeper.read();
      expect(keeper.numberOf(fifth)).toBeNull();
      expect(keeper.numberOf(started)).toBe(9);
      expect(keeper.profile.totals).toMatchObject({
        runs: v1.totals.runs + 1,
        legsWon: v1.totals.legsWon + 3,
      });
    }
  });

  it("gives a run saved with a stand-in the next number", () => {
    const keeper = open(memorySaveStorage({ [FILES.save]: V1_PROFILE }));
    expect(keeper.numberOf(runWith([], { number: 1, provisional: true }))).toBe(9);
    expect(keeper.numberOf(runWith([], { number: 1 }))).toBeNull();
    // A run that has one keeps it, unless another run was counted under it.
    expect(keeper.numberOf(runWith([], { number: 8 }, SEED))).toBeNull();
    expect(keeper.numberOf(runWith([], { number: 8 }))).toBe(9);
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
    keeper.save();
    expect(saved(storage)).toEqual(keeper.profile);
    expect(keeper.profile.unlocks.at(-1)).toEqual({ id: "cannonballs", run: 9 });
    // Its bulls don't count until the leg does.
    expect(keeper.profile.totals.bulls).toBe(decodeProfile(V1_PROFILE).totals.bulls);
  });

  it("counts a run once that started as the file was damaged and the backup held", () => {
    const storage = memorySaveStorage();
    const { read } = storage;
    let held = false;
    storage.read = (name) => {
      if (held && name === FILES.backup) throw new Error("EBUSY");
      return read(name);
    };
    const keeper = open(storage);
    for (const seed of ["one", "two"]) {
      keeper.track(runWith([legWon()], keeper.newRun(0), seed), null);
    }
    storage.files.set(FILES.save, "{");
    storage.files.set(FILES.backup, "{");
    held = true;
    const start = keeper.newRun(2);
    expect(start).toMatchObject({ number: 3, provisional: true });
    const run = runWith([legWon(), legLost()], start, "three");
    keeper.track(run, null);
    expect(keeper.unsaved).toBe("locked");
    held = false;
    expect(keeper.read()).toBe(true);
    expect(keeper.numberOf(run)).toBe(3);
    keeper.track({ ...run, number: 3, provisional: false }, null);
    expect(saved(storage).totals).toMatchObject({ runs: 3, legsWon: 3, legsLost: 1 });
  });

  it("is the profile that counted meanwhile when the file turns out to be damaged", () => {
    const { storage, held } = holdable({ [FILES.save]: "{" });
    held.reads = true;
    const keeper = open(storage);
    keeper.track(runWith([legWon()], keeper.newRun(0)), null);
    held.reads = false;
    expect(keeper.read()).toBe(true);
    keeper.save();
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
    expect(keeper.reset(8)).toBe(true);
    expect(saved(storage)).toEqual(keeper.profile);
    expect(storage.files.get(FILES.backup)).toBe(V1_PROFILE);
    expect(openUpgrades(keeper.profile, GAME_CONTENT)).toHaveLength(
      GAME_CONTENT.ofKind("upgrade").length - UNLOCKS.filter((u) => u.kind === "upgrade").length,
    );
    // The run in play goes on, but it was the old profile's.
    expect(keeper.track(runWith([legWon()], { number: 8 }, SEED), null)).toEqual([]);
    expect(keeper.profile.totals).toEqual(NEW_PROFILE.totals);
    const next = keeper.newRun(8);
    keeper.track(runWith([legWon()], next), null);
    expect(open(storage).profile.totals).toMatchObject({ runs: 1, legsWon: 1 });
  });

  it("is made up for later when the file can't be written now", () => {
    const { storage, held } = holdable({ [FILES.save]: V1_PROFILE });
    const keeper = open(storage);
    held.writes = true;
    expect(keeper.reset(8)).toBe(true);
    expect(keeper.unsaved).toBe("storage");
    held.writes = false;
    keeper.retry(PROFILE_RETRY_MS, undefined);
    expect(saved(storage).totals).toEqual(NEW_PROFILE.totals);
  });
});
