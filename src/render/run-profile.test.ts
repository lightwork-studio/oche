import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { legWon, runWith } from "../core/meta/fixtures";
import { countRun, NEW_PROFILE, type Profile } from "../core/meta/profile";
import { decodeProfile, encodeProfile } from "../core/meta/profile-save";
import { openUpgrades } from "../core/meta/unlocks";
import { autoplayInput } from "../core/run/autoplay";
import type { RunState } from "../core/run/run";
import { decodeRunSave, encodeRunSave } from "../core/run/save";
import { type RunSession, resumeRunSession } from "../core/run/session";
import { PROFILE_RETRY_MS, PROFILE_SLOT } from "../platform/profile-save";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage, slotFiles } from "../platform/save-slot";
import { EARNED_MS } from "./earned";
import { createRunGame, LOCKED_RETRY_MS, type RunGame, SCREEN_GUARD_MS } from "./run-scene";

/** The run's game with the player's profile: what `run-scene.test.ts` leaves out. */

const STEP = 1000 / 60;
const RUN = slotFiles(RUN_SLOT);
const PROFILE = slotFiles(PROFILE_SLOT);
const ALL = GAME_CONTENT.ofKind("upgrade").map((d) => d.id);
/** What a new player's shops draw from. */
const OPEN = openUpgrades(NEW_PROFILE, GAME_CONTENT);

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
  for (let i = 0; i < 600 && game.state.phase !== "leg-over"; i++) stand(game, 1000);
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
    expect(game.run()).toMatchObject({ number: 1, unlocked: OPEN });
    expect(savedRun(storage)).toMatchObject({ number: 1, unlocked: OPEN });
    expect(savedProfile(storage)).toMatchObject({
      counted: { runs: [{ run: 1 }] },
      totals: { runs: 1 },
    });
  });

  it("keeps a run to what was open as it started, and opens what it earned for the next one", () => {
    const storage = memorySaveStorage();
    const game = createRunGame("one", { storage, start: "play" });
    // Losing the first leg gets nowhere near an unlock; a profile that has lost one before does.
    lose(game);
    game.resultAction?.();
    expect(savedProfile(storage).totals).toMatchObject({ runs: 1, runsLost: 1, legsLost: 1 });
    game.newRun?.();
    expect(game.run()).toMatchObject({ number: 2, unlocked: OPEN });
    lose(game);
    expect(ids(savedProfile(storage).unlocks)).toContain("second-wind");
    expect(game.run()?.unlocked).toEqual(OPEN);
    expect(savedRun(storage).unlocked).toEqual(OPEN);
    game.resultAction?.();
    game.newRun?.();
    expect(game.run()?.number).toBe(3);
    expect(game.run()?.unlocked).toContain("second-wind");
    expect(game.run()?.unlocked).toEqual(openUpgrades(savedProfile(storage), GAME_CONTENT));
  });

  it("shows what was earned at the oche for a moment, then in the summary of that run", () => {
    // One lost leg short of the Second Wind.
    const before = { ...NEW_PROFILE, totals: { ...NEW_PROFILE.totals, legsLost: 1 } };
    const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(before) });
    const game = createRunGame("one", { storage, start: "play" });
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
    game.newRun?.();
    expect(game.run()?.number).toBe(2);
    expect(game.run()?.unlocked).not.toEqual(ALL);
  });

  it("plays on when the profile can't be read, tells the player, and keeps the files", () => {
    const storage = memorySaveStorage({ [PROFILE.save]: "{", [PROFILE.backup]: "}" });
    const game = createRunGame("one", { storage });
    expect(game.run()?.notice).toBe("progress-unreadable");
    game.newRun?.();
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
    old.pause?.();
    // A second tab starts another run, and loses it.
    const other = createRunGame("other", { storage });
    other.newRun?.();
    idle(other, SCREEN_GUARD_MS + STEP);
    other.confirmNewRun?.();
    expect(other.run()?.number).toBe(2);
    lose(other);
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 1, legsLost: 1 });
    // The first tab's run ends too.
    old.resume?.();
    lose(old);
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 2, legsLost: 2 });
    expect(ids(savedProfile(storage).unlocks)).toContain("second-wind");
    old.resultAction?.();
    old.newRun?.();
    expect(old.run()?.number).toBe(3);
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
    game.newRun?.();
    expect(order.indexOf(PROFILE.save)).toBeGreaterThanOrEqual(0);
    expect(order.indexOf(PROFILE.save)).toBeLessThan(order.indexOf(RUN.save));
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 1 });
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
    expect(game.run()?.unlocked).toEqual(OPEN);
    expect(savedProfile(storage).totals.runs).toBe(1);
  });
});
