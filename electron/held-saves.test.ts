import * as nodeFs from "node:fs";
import { mkdtempSync, readFileSync, renameSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { decodeProfile } from "../src/core/meta/profile-save";
import { decodeRunSave } from "../src/core/run/save";
import { LEAVE_WAIT_MS } from "../src/platform/leaving";
import { PATIENCE_MS } from "../src/platform/patience";
import { createSettingsStore, parseSettings } from "../src/platform/settings";
import { SAVE_WAIT_MS } from "../src/platform/storage";
import { createRunGame, type RunPage, SCREEN_GUARD_MS } from "../src/render/run-scene";
import { pickStyle } from "../src/testing/pick-style";
import { createFileStore } from "./file-store";

/**
 * The run's game on the real file store, while a virus scanner holds the files. Time is the test's
 * own. `electron/e2e/` does the same with a real program that holds real files.
 */
const STEP = 1000 / 60;
let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oche-held-"));
  vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true });
});

function heldGame() {
  /** What the store has waited, on top of the clock. */
  let waited = 0;
  const clock = performance.now.bind(performance);
  const now = (): number => clock() + waited;
  // The page's clock runs on while the store waits.
  vi.spyOn(performance, "now").mockImplementation(now);
  /** Each new file is held for `eachMs` from when it is made, and all of them until `untilMs`. */
  const scanner = { eachMs: 0, untilMs: 0 };
  let madeAt = 0;
  const held = (extension: string) =>
    createFileStore({
      dir,
      extension,
      wait: (ms) => {
        waited += ms;
      },
      fs: {
        mkdir: (path) => nodeFs.mkdirSync(path, { recursive: true }),
        open: (path) => {
          madeAt = now();
          return nodeFs.openSync(path, "w");
        },
        write: (fd, data, offset) => nodeFs.writeSync(fd, data, offset),
        sync: () => {},
        close: nodeFs.closeSync,
        rename: (from, to) => {
          if (now() < Math.max(madeAt + scanner.eachMs, scanner.untilMs)) {
            throw Object.assign(new Error("EPERM"), { code: "EPERM" });
          }
          renameSync(from, to);
        },
        remove: (path) => rmSync(path, { force: true }),
      },
    });
  const events = new EventTarget();
  const page: RunPage = { events, hidden: () => false };
  // The settings come first, as in the app, and are stored last.
  const settings = createSettingsStore({ storage: held(".json"), page: events });
  const storage = held(".save");
  const game = createRunGame("held", { storage, page, start: "play" });
  const play = (steps: number): void => {
    for (let i = 0; i < steps; i++) game.step({ aim: null, breathe: false, throw: false }, STEP);
  };
  /** Whether the save on disk is the run as it is now. */
  const upToDate = (): boolean =>
    decodeRunSave(readFileSync(join(dir, "run.save"), "utf8"), PLACEHOLDER_LADDER).leg?.play
      .phaseMs === game.state.phaseMs;
  /** Holds every file long enough that a save waits in vain. */
  const waitInVain = (forMs: number): void => {
    scanner.untilMs = now() + forMs;
  };
  return {
    game,
    settings,
    scanner,
    play,
    upToDate,
    waitInVain,
    now,
    leave: () => events.dispatchEvent(new Event("pagehide")),
  };
}

describe("a virus scanner that opens every new file for a moment", () => {
  it("holds up the saves for a while after one waited in vain, not for good", () => {
    const { game, scanner, play, upToDate, waitInVain } = heldGame();
    play(30);
    waitInVain(1000);
    game.pause?.();
    expect(upToDate()).toBe(false);
    scanner.untilMs = 0;
    scanner.eachMs = 60;
    const saved: boolean[] = [];
    for (let i = 0; i < 24; i++) {
      game.resume?.();
      play(3);
      vi.advanceTimersByTime(1000);
      game.pause?.();
      saved.push(upToDate());
    }
    // Every pause saves again once the patience is back.
    const lost = PATIENCE_MS / 1000;
    expect(saved.slice(lost)).toEqual(saved.slice(lost).map(() => true));
    // Each save is written and read for real, which takes a while on a busy machine.
  }, 30_000);

  it("lets a game that only stays paused save too", () => {
    const { game, scanner, play, upToDate, waitInVain } = heldGame();
    play(30);
    waitInVain(1000);
    game.pause?.();
    scanner.untilMs = 0;
    scanner.eachMs = 60;
    vi.advanceTimersByTime(PATIENCE_MS / 2);
    expect(upToDate()).toBe(false);
    vi.advanceTimersByTime(PATIENCE_MS);
    expect(upToDate()).toBe(true);
  });
});

describe("the last chance to save, while a file stays held", () => {
  for (const [way, leaves] of [
    ["leaving the page", true],
    ["quitting to the title", false],
  ] as const) {
    it(`waits on ${way}, right after a pause waited in vain`, () => {
      const { game, play, upToDate, waitInVain, now, leave } = heldGame();
      play(30);
      waitInVain(470);
      game.pause?.();
      expect(upToDate()).toBe(false);
      game.resume?.();
      play(3);
      const before = now();
      if (leaves) {
        leave();
      } else {
        game.pause?.();
        game.quitToMenu?.();
      }
      expect(upToDate()).toBe(true);
      expect(now() - before).toBeLessThanOrEqual(leaves ? LEAVE_WAIT_MS : SAVE_WAIT_MS);
    });
  }
});

describe("the player's profile, while a file stays held", () => {
  it("is saved with the run, soon after the files are let go of, and as the page is left", () => {
    const { game, scanner, play, waitInVain, leave } = heldGame();
    const runs = (): number =>
      decodeProfile(readFileSync(join(dir, "profile.save"), "utf8")).totals.runs;
    expect(runs()).toBe(1);
    const next = (): void => {
      while (game.state.phase !== "leg-over") play(60);
      game.resultAction();
      // The summary ignores a press in its first moment.
      game.idle?.(SCREEN_GUARD_MS);
      game.newRun?.();
      pickStyle(game);
    };
    waitInVain(60_000);
    next();
    expect(runs()).toBe(1);
    expect(game.run()?.profile?.totals.runs).toBe(2);
    // Let go of: the leg at the oche tries again on its own.
    scanner.untilMs = 0;
    play(90);
    expect(runs()).toBe(2);
    expect(game.hudRun()?.progress?.unsaved).toBeNull();

    waitInVain(60_000);
    next();
    waitInVain(150);
    leave();
    expect(runs()).toBe(3);
    // It plays on for many saves, which takes a while on a busy machine.
  }, 30_000);
});

describe("the time one save may take", () => {
  it("is all that a new run takes, however many files a scanner holds up, and nothing is lost", () => {
    const { game, scanner, play, upToDate, waitInVain, now } = heldGame();
    // The end of the lost run isn't saved, so New run saves that, the profile and the new run.
    play(30);
    waitInVain(60_000);
    while (game.state.phase !== "leg-over") play(60);
    game.resultAction();
    game.idle?.(SCREEN_GUARD_MS);
    vi.advanceTimersByTime(PATIENCE_MS);
    // Each file gets through, but only after a wait of its own.
    scanner.untilMs = 0;
    scanner.eachMs = 130;
    const before = now();
    game.newRun?.();
    pickStyle(game);
    expect(game.run()).toMatchObject({ number: 2, screen: null });
    expect(now() - before).toBeGreaterThanOrEqual(scanner.eachMs);
    expect(now() - before).toBeLessThanOrEqual(SAVE_WAIT_MS);
    // What didn't fit in it is saved once a save may wait again.
    play(30);
    vi.advanceTimersByTime(PATIENCE_MS);
    game.pause?.();
    expect(upToDate()).toBe(true);
    const profile = decodeProfile(readFileSync(join(dir, "profile.save"), "utf8"));
    expect(profile.totals).toMatchObject({ runs: 2, runsLost: 1 });
    // It plays on for many saves, which takes a while on a busy machine.
  }, 30_000);

  it("is shared by the backup and the run", () => {
    const { game, scanner, play, now } = heldGame();
    play(30);
    // The backup gets through at the end of the wait, so nothing is left for the run.
    scanner.eachMs = 200;
    const before = now();
    game.pause?.();
    expect(game.run()?.saved).toMatchObject({ ok: false, reason: "storage" });
    expect(now() - before).toBeGreaterThanOrEqual(200);
    expect(now() - before).toBeLessThanOrEqual(SAVE_WAIT_MS);
  });

  it("is shared by the run and the settings as the page is left, and the run goes first", () => {
    const { game, settings, scanner, play, upToDate, now, leave } = heldGame();
    const storedVolume = () =>
      parseSettings(readFileSync(join(dir, "settings.json"), "utf8")).volume;
    settings.update({ volume: 10 });
    play(30);
    settings.drag({ volume: 20 });
    scanner.eachMs = 60;
    let before = now();
    leave();
    expect(upToDate()).toBe(true);
    expect(storedVolume()).toBe(20);
    expect(now() - before).toBeLessThanOrEqual(LEAVE_WAIT_MS);

    // With a slower scanner there isn't time for both. The run has it.
    play(3);
    settings.drag({ volume: 30 });
    scanner.eachMs = 130;
    before = now();
    leave();
    expect(upToDate()).toBe(true);
    expect(storedVolume()).toBe(20);
    expect(now() - before).toBeLessThanOrEqual(LEAVE_WAIT_MS);
    expect(LEAVE_WAIT_MS).toBeLessThan(500);
    expect(game.run()?.saved).toEqual({ ok: true });
  });
});
