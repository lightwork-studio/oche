import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { legWon, runWith } from "../core/meta/fixtures";
import {
  COUNTED_RUNS,
  countRun,
  NEW_PROFILE,
  type Profile,
  stillCounts,
} from "../core/meta/profile";
import { decodeProfile, encodeProfile, PROFILE_VERSION } from "../core/meta/profile-save";
import { openUpgrades } from "../core/meta/unlocks";
import { autoplayInput } from "../core/run/autoplay";
import type { NewRun, RunState } from "../core/run/run";
import { decodeRunSave, encodeRunSave, SAVE_VERSION } from "../core/run/save";
import { type RunSession, resumeRunSession } from "../core/run/session";
import { LEAVE_WAIT_MS } from "../platform/leaving";
import { PATIENCE_MS } from "../platform/patience";
import { PROFILE_RETRY_MS, PROFILE_SLOT } from "../platform/profile-save";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage, slotFiles } from "../platform/save-slot";
import { type Haste, SAVE_WAIT_MS } from "../platform/storage";
import { pickStyle } from "../testing/pick-style";
import { EARNED_MS } from "./earned";
import { createRunGame, LOCKED_RETRY_MS, type RunGame, SCREEN_GUARD_MS } from "./run-scene";

/** The run's game with the player's profile: what `run-scene.test.ts` leaves out. */

const STEP = 1000 / 60;
const RUN = slotFiles(RUN_SLOT);
const PROFILE = slotFiles(PROFILE_SLOT);
const ALL = GAME_CONTENT.ofKind("upgrade").map((d) => d.id);
/** What a new player's shops draw from. */
const OPEN = openUpgrades(NEW_PROFILE, GAME_CONTENT);

/** Runs saved by versions before there were profiles: 4 legs won, and 3 (`core/run/save.test.ts`). */
const OLD_SAVES = import.meta.glob<string>("../core/run/fixtures/run-v[89].save", {
  query: "?raw",
  import: "default",
  eager: true,
});
const V8_SAVE = OLD_SAVES["../core/run/fixtures/run-v8.save"] ?? "";
const V9_SAVE = OLD_SAVES["../core/run/fixtures/run-v9.save"] ?? "";
/** Every file an older game left behind: the runs of all versions, and the profiles. */
const RUN_FILES = Object.entries(
  import.meta.glob<string>("../core/run/fixtures/*.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
).map(([path, text]) => [path.replace(/^.*\/|\.save$/g, ""), text] as const);
const PROFILE_FILES = import.meta.glob<string>("../core/meta/fixtures/*.save", {
  query: "?raw",
  import: "default",
  eager: true,
});

type Storage = ReturnType<typeof memorySaveStorage>;

/** Moves `game` on by `ms` at the oche, the player standing still. */
function stand(game: RunGame, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += STEP) {
    game.step({ aim: null, breathe: false, throw: false }, STEP);
  }
}
/** Moves `game` on by `ms` on a screen. */
function idle(game: RunGame, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += STEP) game.idle?.(STEP);
}
/** Lets the opponent win the leg at the oche. */
function lose(game: RunGame): void {
  for (let i = 0; i < 3000 && game.state.phase !== "leg-over"; i++) stand(game, 1000);
  expect(game.state.phase).toBe("leg-over");
}

const savedProfile = (storage: Storage): Profile =>
  decodeProfile(storage.files.get(PROFILE.save) ?? "");
const savedRun = (storage: Storage): RunState =>
  decodeRunSave(storage.files.get(RUN.save) ?? "", PLACEHOLDER_LADDER).run;
/** The run in the slot, picked up as the game would. */
const session = (storage: Storage): RunSession =>
  resumeRunSession(decodeRunSave(storage.files.get(RUN.save) ?? "", PLACEHOLDER_LADDER), {
    ladder: PLACEHOLDER_LADDER,
  });
const runFile = (run: RunState): Record<string, string> => ({
  [RUN.save]: encodeRunSave({ run, leg: null }),
});
const ids = (list: readonly { readonly id: string }[] = []): string[] => list.map((e) => e.id);

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("a run and the player's profile", () => {
  it("starts a new player's run as their first, with what is open, and saves both", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("one", { storage });
    expect(storage.files.size).toBe(0);
    game.newRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ number: 1, unlocked: OPEN });
    expect(savedRun(storage)).toMatchObject({ number: 1, unlocked: OPEN });
    expect(savedProfile(storage)).toMatchObject({
      counted: { runs: [{ run: 1 }] },
      totals: { runs: 1 },
    });
  });

  it("keeps a run to what was open as it started, and opens what it earned for the next one", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("solo", { storage, start: "play" });
    // Losing the first leg gets nowhere near an unlock; a profile that has lost one before does.
    lose(game);
    game.resultAction?.();
    expect(savedProfile(storage).totals).toMatchObject({ runs: 1, runsLost: 1, legsLost: 1 });
    idle(game, SCREEN_GUARD_MS + STEP);
    game.newRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ number: 2, unlocked: OPEN });
    lose(game);
    expect(ids(savedProfile(storage).unlocks)).toContain("second-wind");
    expect(game.run()?.unlocked).toEqual(OPEN);
    expect(savedRun(storage).unlocked).toEqual(OPEN);
    game.resultAction?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.newRun?.();
    pickStyle(game);
    expect(game.run()?.number).toBe(3);
    expect(game.run()?.unlocked).toContain("second-wind");
    expect(game.run()?.unlocked).toEqual(openUpgrades(savedProfile(storage), GAME_CONTENT));
  });

  it("starts only with a style that is open, and offers the last one first the next time", () => {
    const before = { ...NEW_PROFILE, totals: { ...NEW_PROFILE.totals, darts: 300 } };
    const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(before) });
    const game = createRunGame("one", { storage });
    game.newRun?.();
    expect(game.hudRun()?.styles).toMatchObject({
      last: "house-darts",
      open: ["house-darts", "handful"],
    });
    pickStyle(game, "old-pair");
    expect(game.run()).toMatchObject({ screen: "style", saves: 0 });
    pickStyle(game, "handful");
    expect(game.run()).toMatchObject({ screen: null, style: "handful" });
    expect(savedProfile(storage)).toMatchObject({ style: "handful", styles: {} });
    lose(game);
    expect(savedProfile(storage).styles).toEqual({ handful: { won: 0, lost: 1 } });
    // One press more than New run, after a reload too.
    const again = createRunGame("two", { storage });
    again.newRun?.();
    expect(again.hudRun()?.styles?.last).toBe("handful");
    pickStyle(again);
    expect(again.run()).toMatchObject({ number: 2, style: "handful", screen: null });
  });

  it.each(RUN_FILES)(
    "goes on with %s beside no profile and one of every version, and saves it as today's",
    { timeout: 30_000 },
    (_, text) => {
      const old = decodeRunSave(text, PLACEHOLDER_LADDER).run;
      expect(old.status).toBe("playing");
      expect(Object.keys(PROFILE_FILES)).toHaveLength(PROFILE_VERSION);
      for (const profile of [null, ...Object.values(PROFILE_FILES)]) {
        const storage = memorySaveStorage({
          [RUN.save]: text,
          ...(profile === null ? {} : { [PROFILE.save]: profile }),
        });
        const before = profile === null ? NEW_PROFILE : decodeProfile(profile);
        const game = createRunGame("page", { storage });
        expect(game.run()).toMatchObject({ canContinue: true, notice: null });
        game.continueRun?.();
        idle(game, SCREEN_GUARD_MS + STEP);
        game.leaveShop?.();
        idle(game, SCREEN_GUARD_MS + STEP);
        game.chooseOpponent?.("safer");
        for (let i = 0; i < 60 * 90 && game.state.phase !== "leg-over"; i++) {
          game.step(autoplayInput(game), STEP);
        }
        game.pause?.();
        expect(JSON.parse(storage.files.get(RUN.save) ?? "").version).toBe(SAVE_VERSION);
        const run = savedRun(storage);
        expect(run).toMatchObject({ seed: old.seed, style: old.style, gear: old.gear });
        expect(run.results.length).toBeGreaterThan(old.results.length);
        const after = savedProfile(storage);
        if (old.provisional || stillCounts(before, old)) {
          expect(JSON.parse(storage.files.get(PROFILE.save) ?? "").version).toBe(PROFILE_VERSION);
          // One of the profiles has counted the run of its own version already.
          const { runs } = before.counted;
          const counted = runs.some((r) => r.id === old.id);
          expect(after.totals.runs).toBe(before.totals.runs + (counted ? 0 : 1));
          expect(after.totals.darts).toBeGreaterThan(before.totals.darts);
          expect(after.style).toBe(old.style);
        } else {
          // Its number is from before the reset in that profile's past: nothing to write.
          expect(storage.files.get(PROFILE.save)).toBe(profile);
        }
        // And today's files load again.
        const again = createRunGame("again", { storage }).run();
        expect(again).toMatchObject({ seed: old.seed, notice: null, loaded: { status: "loaded" } });
      }
    },
  );

  it("counts a styled run once and under its own style, wherever saving fails as it starts", () => {
    const every = { darts: 300, runsLost: 3 };
    const before = { ...NEW_PROFILE, totals: { ...NEW_PROFILE.totals, ...every } };
    const found = new Set<string>();
    for (let failFrom = 0; failFrom < 12; failFrom++) {
      const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(before) });
      const first = createRunGame("first", { storage });
      first.newRun?.();
      pickStyle(first, "handful");
      stand(first, 500);
      first.pause?.();
      first.quitToMenu?.();
      const { write } = storage;
      let writes = 0;
      storage.write = (name, text) => {
        if (writes++ >= failFrom) throw new Error("EPERM");
        write(name, text);
      };
      first.newRun?.();
      idle(first, SCREEN_GUARD_MS + STEP);
      first.confirmNewRun?.();
      pickStyle(first, "all-weathers");
      expect(first.run()).toMatchObject({ number: 2, style: "all-weathers", screen: null });
      // The game stops there, and starts again with files it can write.
      storage.write = write;
      const at = `${failFrom} writes`;
      createRunGame("second", { storage });
      const run = savedRun(storage);
      const profile = savedProfile(storage);
      found.add(run.style);
      expect(run.number, at).toBe(run.style === "handful" ? 1 : 2);
      expect(profile.totals.runs, at).toBe(run.number);
      expect(
        profile.counted.runs.map((r) => r.run),
        at,
      ).toEqual(run.number === 1 ? [1] : [1, 2]);
      expect(profile.style, at).toBe(run.style);
    }
    // It failed before the second run was saved, and after.
    expect(found).toEqual(new Set(["handful", "all-weathers"]));
  });

  it("shows what was earned at the oche for a moment, then in the summary of that run", () => {
    // One lost leg short of the Second Wind.
    const before = { ...NEW_PROFILE, totals: { ...NEW_PROFILE.totals, legsLost: 1 } };
    const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(before) });
    const game = createRunGame("solo", { storage, start: "play" });
    expect(game.earnedShown).toBe(0);
    lose(game);
    stand(game, 1000);
    const toasts = () => ids(game.hudRun()?.progress?.toasts);
    expect(toasts()).toEqual(["first-run", "second-wind"]);
    expect(game.earnedShown).toBe(2);
    stand(game, EARNED_MS);
    expect(toasts()).toEqual([]);
    game.resultAction?.();
    expect(game.run()?.screen).toBe("summary");
    expect(game.hudRun()?.progress).toMatchObject({
      run: 1,
      profile: {
        unlocks: [{ id: "second-wind", run: 1 }],
        achievements: [{ id: "first-run", run: 1 }],
      },
    });
  });

  it("catches up from the run when the game stopped between the two saves", () => {
    const run = runWith([legWon(), legWon()], { number: 1 });
    // The profile's file is still the one from before the second leg.
    const behind = countRun(NEW_PROFILE, runWith([legWon()], { number: 1 }), GAME_CONTENT);
    const storage = memorySaveStorage({
      ...runFile(run),
      [PROFILE.save]: encodeProfile(behind),
    });
    const game = createRunGame("page", { storage });
    expect(game.run()?.profile?.totals).toMatchObject({ runs: 1, legsWon: 2 });
    expect(savedProfile(storage).totals).toMatchObject({ runs: 1, legsWon: 2 });
    // And once is enough.
    const again = createRunGame("page", { storage });
    expect(again.run()?.profile?.totals).toMatchObject({ runs: 1, legsWon: 2 });
  });

  it("goes on with a run from before there were unlocks as it was, with every upgrade", () => {
    const run = runWith([legWon({ tally: null })]);
    expect(run.unlocked).toEqual(ALL);
    const storage = memorySaveStorage(runFile(run));
    const game = createRunGame("page", { storage });
    game.continueRun?.();
    expect(game.run()).toMatchObject({ number: 1, unlocked: ALL });
    expect(savedProfile(storage).totals).toMatchObject({ runs: 1, legsWon: 1 });
    // The next one is a new player's.
    lose(game);
    game.resultAction?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.newRun?.();
    pickStyle(game);
    expect(game.run()?.number).toBe(2);
    expect(game.run()?.unlocked).not.toEqual(ALL);
  });

  it("plays on when the profile can't be read, tells the player, and keeps the files", () => {
    const storage = memorySaveStorage({ [PROFILE.save]: "{", [PROFILE.backup]: "}" });
    const game = createRunGame("one", { storage });
    expect(game.run()?.notice).toBe("progress-unreadable");
    game.newRun?.();
    pickStyle(game);
    stand(game, 500);
    expect(game.run()).toMatchObject({ number: 1, screen: null, saved: { ok: true } });
    expect(storage.files.get(PROFILE.corrupt[0] ?? "")).toBe("{");
    expect(storage.files.get(PROFILE.corrupt[1] ?? "")).toBe("}");
    game.dismissNotice?.();
    expect(game.run()?.notice).toBeNull();
  });

  it("tells of the run's file first, then of the profile's", () => {
    const storage = memorySaveStorage({ [RUN.save]: "{", [PROFILE.save]: "{" });
    const game = createRunGame("one", { storage });
    expect(game.run()?.notice).toBe("unreadable");
    game.dismissNotice?.();
    expect(game.run()?.notice).toBe("progress-unreadable");
    game.dismissNotice?.();
    expect(game.run()?.notice).toBeNull();
  });

  it("gives a run started while the profile was held its own number once it is let go of", () => {
    const profile = countRun(NEW_PROFILE, runWith([legWon()], { number: 8 }), GAME_CONTENT);
    const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(profile) });
    const { read } = storage;
    let held = true;
    storage.read = (name) => {
      if (held && name.startsWith(PROFILE_SLOT)) throw new Error("EBUSY");
      return read(name);
    };
    const game = createRunGame("one", { storage });
    expect(game.run()?.notice).toBe("progress-locked");
    game.newRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ number: 1, unlocked: OPEN, saved: { ok: true } });
    stand(game, 2 * PROFILE_RETRY_MS);
    expect(game.run()?.number).toBe(1);
    held = false;
    stand(game, PROFILE_RETRY_MS + 2 * STEP);
    expect(game.run()).toMatchObject({ number: 9, notice: null });
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, legsWon: 1 });
    // The run's file has it at once, not only the profile's.
    expect(savedRun(storage)).toMatchObject({ number: 9, provisional: false });
    // On the title, too.
    held = true;
    const title = createRunGame("two", { storage });
    held = false;
    idle(title, LOCKED_RETRY_MS + 2 * STEP);
    expect(title.run()).toMatchObject({ number: 9, notice: null });
    expect(title.run()?.profile?.totals.runs).toBe(2);
  });

  it("keeps what another tab earned when an old one plays on", () => {
    const storage = memorySaveStorage();
    const old = createRunGame("old", { storage });
    old.newRun?.();
    pickStyle(old);
    // A second tab starts another run, and loses it. The first one never stands still for it.
    const other = createRunGame("other", { storage });
    other.newRun?.();
    idle(other, SCREEN_GUARD_MS + STEP);
    other.confirmNewRun?.();
    pickStyle(other);
    expect(other.run()?.number).toBe(2);
    lose(other);
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 1, legsLost: 1 });
    // The first tab's run ends too.
    lose(old);
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 2, legsLost: 2 });
    expect(ids(savedProfile(storage).unlocks)).toContain("second-wind");
    old.resultAction?.();
    idle(old, SCREEN_GUARD_MS + STEP);
    old.newRun?.();
    pickStyle(old);
    expect(old.run()?.number).toBe(3);
  });

  it("counts the run played while the saved one was held, once that takes its place", () => {
    const storage = memorySaveStorage(runFile(runWith([legWon()], { id: "saved", number: 1 })));
    const { read } = storage;
    let held = true;
    storage.read = (name) => {
      if (held && name.startsWith(RUN_SLOT)) throw new Error("EBUSY");
      return read(name);
    };
    const game = createRunGame("one", { storage });
    game.newRun?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    pickStyle(game);
    // The clock throws the player's darts.
    stand(game, 60_000);
    game.pause?.();
    game.quitToMenu?.();
    const { totals } = savedProfile(storage);
    held = false;
    idle(game, LOCKED_RETRY_MS + 2 * STEP);
    expect(game.run()).toMatchObject({ id: "saved", canContinue: true });
    const after = savedProfile(storage).totals;
    expect(after).toMatchObject({ runs: 2, legsWon: 1 });
    // The visits of the leg it was left in count now.
    expect(totals.darts).toBe(0);
    expect(after.darts).toBeGreaterThan(legWon().darts);
  });

  it("counts the leg in play when a new run replaces it, and nothing of it twice", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("one", { storage, start: "play" });
    for (let i = 0; i < 60 * 60; i++) {
      game.step(autoplayInput(game), STEP);
      if ((session(storage).record()?.darts ?? 0) >= 6) break;
    }
    const inPlay = session(storage).record();
    expect(inPlay?.darts).toBeGreaterThanOrEqual(6);
    expect(savedProfile(storage).totals.darts).toBe(0);
    game.pause?.();
    game.quitToMenu?.();
    game.newRun?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    pickStyle(game);
    expect(game.run()?.number).toBe(2);
    const counted = { runs: 2, runsLost: 0, legsWon: 0, legsLost: 0, darts: inPlay?.darts };
    expect(savedProfile(storage).totals).toMatchObject(counted);
    // The run before is still in the backup, with the same leg.
    createRunGame("two", { storage });
    expect(savedProfile(storage).totals).toMatchObject(counted);
  });

  it("saves the profile before a new run replaces the one it was behind on", () => {
    const storage = memorySaveStorage();
    const { write } = storage;
    let held = false;
    const order: string[] = [];
    storage.write = (name, text) => {
      if (held && name.startsWith(PROFILE_SLOT)) throw new Error("EPERM");
      order.push(name);
      write(name, text);
    };
    const game = createRunGame("one", { storage, start: "play" });
    held = true;
    lose(game);
    game.resultAction?.();
    expect(savedProfile(storage).totals.runsLost).toBe(0);
    held = false;
    order.length = 0;
    idle(game, SCREEN_GUARD_MS + STEP);
    game.newRun?.();
    pickStyle(game);
    expect(order.indexOf(PROFILE.save)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(PROFILE.save)).toBeLessThan(order.indexOf(RUN.save));
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 1 });
  });

  it("counts a held run the profile hasn't seen beside the one that got its number meanwhile", () => {
    const profile = countRun(NEW_PROFILE, runWith([legWon()], { number: 5 }), GAME_CONTENT);
    const unseen = runWith([legWon(), legWon()], { number: 6 }, "unseen");
    const storage = memorySaveStorage({
      ...runFile(unseen),
      [PROFILE.save]: encodeProfile(profile),
    });
    const { read, write } = storage;
    let held = true;
    storage.read = (name) => {
      if (held && name.startsWith(RUN_SLOT)) throw new Error("EBUSY");
      return read(name);
    };
    const game = createRunGame("one", { storage });
    game.newRun?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    pickStyle(game);
    lose(game);
    expect(game.run()?.number).toBe(6);
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, legsWon: 1, runsLost: 1 });
    game.resultAction?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.quitToMenu?.();
    held = false;
    const before = new Map(storage.files);
    // The game stops as the run has its number and the profile isn't saved yet.
    let writable = false;
    storage.write = (name, text) => {
      if (!writable && name.startsWith(PROFILE_SLOT)) throw new Error("EPERM");
      write(name, text);
    };
    const both = { runs: 3, legsWon: 3, runsLost: 1 };
    idle(game, LOCKED_RETRY_MS + 2 * STEP);
    expect(game.run()).toMatchObject({ number: 7, canContinue: true });
    expect(game.run()?.profile?.totals).toMatchObject(both);
    expect(savedRun(storage)).toMatchObject({ number: 7, seed: "unseen" });
    expect(storage.files.get(PROFILE.save)).toBe(before.get(PROFILE.save));
    writable = true;
    for (let i = 0; i < 2; i++) {
      const again = createRunGame("two", { storage });
      expect(again.run()?.number).toBe(7);
      expect(savedProfile(storage).totals).toMatchObject(both);
    }
  });

  it("numbers a run from before there were numbers as it is loaded, whatever was played before", () => {
    const totals = { runs: 2, legsWon: 4, runsLost: 1 };
    // Held as the updated game started for the first time, and another run lost meanwhile.
    const storage = memorySaveStorage({ [RUN.save]: V9_SAVE });
    const { read } = storage;
    let held = true;
    storage.read = (name) => {
      if (held && name.startsWith(RUN_SLOT)) throw new Error("EBUSY");
      return read(name);
    };
    const game = createRunGame("one", { storage });
    game.newRun?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    pickStyle(game);
    lose(game);
    game.resultAction?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.quitToMenu?.();
    held = false;
    idle(game, LOCKED_RETRY_MS + 2 * STEP);
    expect(game.run()).toMatchObject({ number: 2, canContinue: true });
    expect(savedProfile(storage).totals).toMatchObject(totals);
    expect(savedRun(storage)).toMatchObject({ number: 2, provisional: false });
    // The save from before the update is the backup now. It is the same run.
    expect(storage.files.get(RUN.backup)).toBe(V9_SAVE);
    createRunGame("two", { storage });
    expect(savedProfile(storage).totals).toMatchObject(totals);
  });

  it("counts the run before the update and the one before that once, wherever the game stops", () => {
    const storage = memorySaveStorage({ [RUN.save]: V9_SAVE, [RUN.backup]: V8_SAVE });
    const legsWon = [V8_SAVE, V9_SAVE]
      .flatMap((text) => decodeRunSave(text, PLACEHOLDER_LADDER).run.results)
      .filter((r) => r.won).length;
    const { write } = storage;
    // The game stops as the run is saved with its number, before the profile is.
    storage.write = (name, text) => {
      if (name.startsWith(PROFILE_SLOT)) throw new Error("EPERM");
      write(name, text);
    };
    const first = createRunGame("one", { storage });
    expect(first.run()?.profile?.totals).toMatchObject({ runs: 2, legsWon });
    expect(savedRun(storage)).toMatchObject({ number: 2, provisional: false });
    expect(storage.files.has(PROFILE.save)).toBe(false);
    storage.write = write;
    // The backup is the later run as it was before it had a number, and the earlier one is gone.
    createRunGame("two", { storage });
    expect(savedProfile(storage).totals.runs).toBe(1);
    expect(savedProfile(storage).counted.runs).toMatchObject([{ run: 2 }]);
  });

  it("counts a run once when its save with a number is damaged and the one without is left", () => {
    // Held as the game starts, or not, when the run in the backup has to be recognised later.
    for (const heldFirst of [false, true]) {
      const storage = memorySaveStorage({ [RUN.save]: V9_SAVE });
      createRunGame("one", { storage });
      expect(storage.files.get(RUN.backup)).toBe(V9_SAVE);
      const { totals } = savedProfile(storage);
      expect(totals).toMatchObject({ runs: 1, legsWon: 4 });
      storage.files.set(RUN.save, "{");
      const { read } = storage;
      let held = heldFirst;
      storage.read = (name) => {
        if (held && name.startsWith(PROFILE_SLOT)) throw new Error("EBUSY");
        return read(name);
      };
      const game = createRunGame("two", { storage });
      held = false;
      idle(game, PROFILE_RETRY_MS + 2 * STEP);
      expect(game.run()).toMatchObject({ number: 1, canContinue: true });
      expect(savedProfile(storage).totals, `${heldFirst}`).toEqual(totals);
      expect(savedRun(storage)).toMatchObject({ number: 1, provisional: false });
    }
  });

  it("counts the run before the saved one that never got its number, and no run from before the IDs twice", () => {
    const starting = (last: RunState, before: RunState, ...counted: RunState[]) => {
      const profile = counted.reduce((p, r) => countRun(p, r, GAME_CONTENT), NEW_PROFILE);
      const storage = memorySaveStorage({
        ...runFile(last),
        [RUN.backup]: encodeRunSave({ run: before, leg: null }),
        [PROFILE.save]: encodeProfile(profile),
      });
      createRunGame("one", { storage });
      return savedProfile(storage);
    };
    // Another run was counted under its number, before the window it was played in crashed.
    const [last, taker] = [
      runWith([], { id: "last", number: 3 }),
      runWith([], { id: "taker", number: 2 }),
    ];
    for (const provisional of [false, true]) {
      const before = runWith([legWon()], { id: "before", number: 2, provisional });
      const { totals, counted } = starting(last, before, taker);
      expect(totals).toMatchObject({ runs: 3, legsWon: 1 });
      expect(counted.runs).toMatchObject([
        { id: "taker", run: 2 },
        { id: "before", run: 3 },
        { id: "last", run: 4 },
      ]);
    }
    // The older version had counted this one as the player's second, and saved it so after the backup.
    const old = (start: NewRun) => runWith([legWon()], start, "old");
    const [now, waiting] = [old({ number: 2 }), old({ number: 1, provisional: true })];
    expect([now.id, waiting.id]).toEqual(["2 old", "1? old"]);
    const first = runWith([], { number: 1 }, "first");
    expect(starting(now, waiting, first, now).totals).toMatchObject({ runs: 2, legsWon: 1 });
  });

  it("says at Continue when the saved run is too old to count, and lets the player go on", () => {
    const old = runWith([legWon()], { number: 1 }, "old");
    const title = (runsAfter: number) => {
      let profile = countRun(NEW_PROFILE, old, GAME_CONTENT);
      for (let n = 2; n < 2 + runsAfter; n++) {
        profile = countRun(profile, runWith([], { number: n }), GAME_CONTENT);
      }
      const files = { ...runFile(old), [PROFILE.save]: encodeProfile(profile) };
      const storage = memorySaveStorage(files);
      return { game: createRunGame("page", { storage }), storage };
    };
    expect(title(COUNTED_RUNS - 1).game.hudRun()?.progress?.counts).toBe(true);
    const { game, storage } = title(COUNTED_RUNS);
    expect(game.hudRun()).toMatchObject({ canContinue: true, progress: { counts: false } });
    const { totals } = savedProfile(storage);
    game.continueRun?.();
    lose(game);
    expect(savedProfile(storage).totals).toEqual(totals);
    // The next one counts again.
    game.resultAction?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.newRun?.();
    pickStyle(game);
    expect(game.hudRun()?.progress?.counts).toBe(true);
    expect(savedProfile(storage).totals.runs).toBe(totals.runs + 1);
  });

  it("says when the damaged run couldn't be kept", () => {
    const full = Object.fromEntries(RUN.corrupt.map((name, i) => [name, `damaged ${i}`]));
    const game = createRunGame("one", { storage: memorySaveStorage({ ...full, [RUN.save]: "{" }) });
    expect(game.run()?.notice).toBe("unreadable-lost");
  });

  it("leaves a scene without a profile as it was: everything unlocked, and nothing counted", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("one", { storage, start: "play", profile: false });
    expect(game.run()).toMatchObject({ unlocked: ALL, profile: null });
    expect(game.hudRun()?.progress).toBeNull();
    lose(game);
    expect([...storage.files.keys()].filter((name) => name.startsWith(PROFILE_SLOT))).toEqual([]);
    expect(game.resetProgress?.()).toBe(false);
  });
});

describe("the time the game stands still while the profile is held", () => {
  /** The clock stands still but for what the storage waits. */
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  /** A run at the oche with something to save, and the profile's file held. */
  function heldGame(what: "reads" | "writes", slot = PROFILE_SLOT) {
    const storage = memorySaveStorage();
    const { read, write } = storage;
    let held = false;
    let waited = 0;
    const hold = (name: string, haste: Haste | undefined): void => {
      if (!held || !name.startsWith(slot)) return;
      const ms = haste === "quick" ? 0 : Math.min(haste ?? SAVE_WAIT_MS, SAVE_WAIT_MS);
      waited += ms;
      vi.advanceTimersByTime(ms);
      throw new Error("EBUSY");
    };
    storage.read = (name, haste) => {
      if (what === "reads") hold(name, haste);
      return read(name);
    };
    storage.write = (name, text, haste) => {
      hold(name, haste);
      write(name, text);
    };
    const events = new EventTarget();
    const page = { events, hidden: () => false };
    const game = createRunGame("one", { storage, page, start: "play" });
    lose(game);
    game.resultAction?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.newRun?.();
    pickStyle(game);
    // The second run's loss is what the profile can't save.
    held = true;
    lose(game);
    // Long enough for the next save to wait again.
    vi.advanceTimersByTime(PATIENCE_MS);
    waited = 0;
    return {
      game,
      storage,
      close: () => events.dispatchEvent(new Event("pagehide")),
      waited: () => waited,
      letGo: () => {
        held = false;
      },
    };
  }

  it.each([
    ["reads", "closing"],
    ["reads", "quitting"],
    ["writes", "closing"],
    ["writes", "quitting"],
  ] as const)(
    "is one wait for a run that is over, its own file held against %s: %s",
    (what, way) => {
      const { game, close, waited } = heldGame(what, RUN_SLOT);
      if (way === "closing") close();
      else {
        game.pause?.();
        vi.advanceTimersByTime(PATIENCE_MS);
        const paused = waited();
        game.quitToMenu?.();
        expect(waited() - paused).toBeLessThanOrEqual(SAVE_WAIT_MS);
      }
      expect(waited()).toBeGreaterThan(0);
      if (way === "closing") expect(waited()).toBeLessThanOrEqual(LEAVE_WAIT_MS);
    },
  );

  for (const what of ["reads", "writes"] as const) {
    it(`is one wait for everything as the page closes, held against ${what}`, () => {
      const { game, close, waited } = heldGame(what);
      stand(game, STEP);
      close();
      expect(waited()).toBeGreaterThan(0);
      expect(waited()).toBeLessThanOrEqual(LEAVE_WAIT_MS);
    });

    it(`is one wait at a new run and none soon after, held against ${what}`, () => {
      const { game, storage, waited, letGo } = heldGame(what);
      stand(game, STEP);
      game.resultAction?.();
      idle(game, SCREEN_GUARD_MS + STEP);
      game.newRun?.();
      pickStyle(game);
      expect(game.run()).toMatchObject({ number: 3, screen: null });
      expect(waited()).toBeGreaterThan(0);
      expect(waited()).toBeLessThanOrEqual(SAVE_WAIT_MS);
      const once = waited();
      for (let i = 0; i < 3; i++) {
        stand(game, 200);
        game.pause?.();
        game.resume?.();
      }
      expect(waited()).toBe(once);
      // Then a pause may wait, once as well.
      vi.advanceTimersByTime(PATIENCE_MS);
      stand(game, STEP);
      game.pause?.();
      expect(waited()).toBeLessThanOrEqual(once + SAVE_WAIT_MS);
      // Nothing is lost by it.
      letGo();
      game.resume?.();
      stand(game, PROFILE_RETRY_MS + 2 * STEP);
      expect(savedProfile(storage).totals).toMatchObject({ runs: 3, runsLost: 2 });
    });

    it(`is one wait at a reset, held against ${what}`, () => {
      const { game, waited } = heldGame(what);
      expect(game.resetProgress?.()).toBe(true);
      expect(waited()).toBeLessThanOrEqual(SAVE_WAIT_MS);
    });
  }
});

describe("the record book and the reset", () => {
  it("opens from the title and nowhere else, and goes back to it with the run still there", () => {
    const storage = memorySaveStorage(runFile(runWith([legWon()])));
    const game = createRunGame("page", { storage });
    game.openBook?.();
    expect(game.run()).toMatchObject({ screen: "book", canContinue: true });
    // Nothing plays behind it, and nothing of the title's works through it.
    const { state } = game;
    stand(game, 200);
    expect(game.state).toBe(state);
    game.continueRun?.();
    game.newRun?.();
    expect(game.run()?.screen).toBe("book");
    game.back?.();
    expect(game.run()?.screen).toBe("title");
    game.continueRun?.();
    game.openBook?.();
    expect(game.run()?.screen).toBeNull();
  });

  it("clears the profile, lets the run go on without counting, and starts the next one from scratch", () => {
    const rich = {
      ...countRun(NEW_PROFILE, runWith([legWon()]), GAME_CONTENT),
      unlocks: [{ id: "encore", run: 1 }],
    };
    const storage = memorySaveStorage({
      ...runFile(runWith([legWon()])),
      [PROFILE.save]: encodeProfile(rich),
    });
    const game = createRunGame("page", { storage });
    game.continueRun?.();
    expect(game.resetProgress?.()).toBe(true);
    expect(savedProfile(storage)).toMatchObject({ totals: NEW_PROFILE.totals, unlocks: [] });
    lose(game);
    expect(game.run()).toMatchObject({ number: 1, unlocked: ALL, status: "lost" });
    expect(game.hudRun()?.progress?.toasts).toEqual([]);
    expect(savedProfile(storage).totals).toEqual(NEW_PROFILE.totals);
    // A reload doesn't bring it back either.
    expect(createRunGame("page", { storage }).run()?.profile?.totals).toEqual(NEW_PROFILE.totals);
    game.resultAction?.();
    idle(game, SCREEN_GUARD_MS);
    game.newRun?.();
    pickStyle(game);
    expect(game.run()?.unlocked).toEqual(OPEN);
    expect(savedProfile(storage).totals.runs).toBe(1);
  });
});
