import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GAME_CONTENT } from "../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../src/core/content/ladder";
import { legWon, runWith } from "../src/core/meta/fixtures";
import { countRun, NEW_PROFILE, type Totals } from "../src/core/meta/profile";
import { decodeProfile, encodeProfile } from "../src/core/meta/profile-save";
import { autoplayInput } from "../src/core/run/autoplay";
import type { RunState } from "../src/core/run/run";
import { decodeRunSave, encodeRunSave } from "../src/core/run/save";
import { PROFILE_SLOT } from "../src/platform/profile-save";
import { RUN_SLOT } from "../src/platform/run-save";
import { createRunGame, type RunGame } from "../src/render/run-scene";
import { createFileStore } from "./file-store";
import { type HeldFiles, holdFiles } from "./testing/held-files";

/**
 * The game on the real file store while another program really holds the run's file, the profile's or
 * both, and then stops, as in a crash: whatever was written, every leg counts in the profile once.
 */
const STEP = 1000 / 60;
/** Playing legs and holding files take their time on a busy machine. */
const LIMIT = 60_000;
let dir = "";
let holds: HeldFiles[] = [];
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oche-profile-"));
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  for (const held of holds) held.release();
  holds = [];
  vi.restoreAllMocks();
  rmSync(dir, { recursive: true, force: true, maxRetries: 20, retryDelay: 50 });
});

const files = createStore();
function createStore() {
  const open = () => createFileStore({ dir, extension: ".save" });
  return {
    write: (name: string, text: string): void => open().write(name, text),
    /** What the game would find if it started now. */
    profile: (): Totals => decodeProfile(open().read(PROFILE_SLOT) ?? "").totals,
    run: (): RunState => decodeRunSave(open().read(RUN_SLOT) ?? "", PLACEHOLDER_LADDER).run,
    /** Starts the game on what is there. The one before is gone, as after a crash. */
    start: (seed = "held"): RunGame => createRunGame(seed, { storage: open() }),
  };
}

/** Holds the slot's file until it is let go of. */
async function hold(name: string, block: "all" | "writes"): Promise<HeldFiles> {
  const held = await holdFiles([join(dir, `${name}.save`)], block);
  holds.push(held);
  return held;
}
/** Lets go, and waits until the system has. */
async function letGo(held: HeldFiles): Promise<void> {
  held.release();
  await new Promise((done) => setTimeout(done, 300));
}

function stand(game: RunGame, ms: number): void {
  for (let t = 0; t < ms; t += STEP) {
    game.step({ aim: null, breathe: false, throw: false }, STEP);
  }
}
function idle(game: RunGame, ms: number): void {
  for (let t = 0; t < ms; t += STEP) game.idle?.(STEP);
}
/** Plays the leg at the oche to its end, standing still or with the test player. */
function finish(game: RunGame, how: "lose" | "play"): void {
  for (let i = 0; i < 60_000 && game.state.phase !== "leg-over"; i++) {
    game.step(
      how === "play" ? autoplayInput(game) : { aim: null, breathe: false, throw: false },
      STEP,
    );
  }
  expect(game.state.phase).toBe("leg-over");
}
/** New run on the title, with the question before it when there is one. */
function newRun(game: RunGame): void {
  game.newRun?.();
  idle(game, 400);
  game.confirmNewRun?.();
  expect(game.run()?.screen).toBeNull();
}
function toTitle(game: RunGame): void {
  game.pause?.();
  game.quitToMenu?.();
  expect(game.run()?.screen).toBe("title");
}

/** The player's fifth run, one leg won, in both files. */
function fifthRun(): void {
  const run = runWith([legWon()], { number: 5 });
  files.write(RUN_SLOT, encodeRunSave({ run, leg: null }));
  files.write(PROFILE_SLOT, encodeProfile(countRun(NEW_PROFILE, run, GAME_CONTENT)));
}

describe("the profile, while another program holds the files", () => {
  it(
    "goes on counting the saved run after another one was played while its file was held",
    async () => {
      fifthRun();
      const held = await hold(RUN_SLOT, "all");
      const game = files.start();
      expect(game.run()).toMatchObject({ canContinue: false, notice: "locked" });
      newRun(game);
      expect(game.run()?.number).toBe(6);
      stand(game, 1000);
      toTitle(game);
      expect(files.profile()).toMatchObject({ runs: 2, legsWon: 1 });

      await letGo(held);
      idle(game, 1500);
      game.continueRun?.();
      expect(game.run()).toMatchObject({ number: 5, screen: null });
      finish(game, "lose");
      expect(files.profile()).toMatchObject({ runs: 2, legsWon: 1, legsLost: 1, runsLost: 1 });
    },
    LIMIT,
  );

  it(
    "isn't ahead when only the run can't be written, so the run that comes back still counts",
    async () => {
      fifthRun();
      const game = files.start();
      const held = await hold(RUN_SLOT, "writes");
      newRun(game);
      stand(game, 1000);
      expect(game.run()).toMatchObject({ number: 6, saved: { ok: false, reason: "storage" } });
      expect(files.profile()).toMatchObject({ runs: 1, legsWon: 1 });

      await letGo(held);
      const again = files.start();
      again.continueRun?.();
      expect(again.run()).toMatchObject({ number: 5, screen: null });
      finish(again, "lose");
      expect(files.profile()).toMatchObject({ runs: 1, legsLost: 1, runsLost: 1 });
    },
    LIMIT,
  );

  it(
    "has no loss the player gets to play again, and counts the win",
    async () => {
      // The test player wins the first leg of this seed.
      const game = files.start("fixture-v2");
      game.newRun?.();
      const held = await hold(RUN_SLOT, "writes");
      finish(game, "lose");
      expect(game.run()?.profile?.totals).toMatchObject({ runsLost: 1, legsLost: 1 });

      await letGo(held);
      const again = files.start();
      again.continueRun?.();
      expect(again.run()).toMatchObject({ seed: "fixture-v2", status: "playing" });
      finish(again, "play");
      expect(again.run()?.stats.legsWon).toBe(1);
      expect(files.profile()).toMatchObject({ runs: 1, runsLost: 0, legsWon: 1, legsLost: 0 });
    },
    LIMIT,
  );

  it(
    "counts the saved run once when both files were held as another run started",
    async () => {
      fifthRun();
      const heldRun = await hold(RUN_SLOT, "all");
      const heldProfile = await hold(PROFILE_SLOT, "all");
      const game = files.start();
      newRun(game);
      stand(game, 500);
      toTitle(game);

      await letGo(heldRun);
      idle(game, 1500);
      expect(game.run()).toMatchObject({ number: 5, canContinue: true });
      await letGo(heldProfile);
      idle(game, 1500);
      expect(game.run()).toMatchObject({ number: 5, notice: null });
      expect(files.profile()).toMatchObject({ runs: 2, legsWon: 1 });
      game.continueRun?.();
      finish(game, "lose");
      expect(files.profile()).toMatchObject({ runs: 2, legsWon: 1, legsLost: 1, runsLost: 1 });
    },
    LIMIT,
  );

  it(
    "gives a run its number in the run's file first, wherever the game stops",
    async () => {
      fifthRun();
      const held = await hold(PROFILE_SLOT, "all");
      const game = files.start();
      newRun(game);
      stand(game, 500);
      // Stopped while the profile is still held: the number is only a stand-in, and the file says so.
      const { provisional } = files.run();
      await letGo(held);
      const second = files.start();
      expect(second.run()?.number).toBe(6);
      expect(provisional).toBe(true);
      expect(files.run()).toMatchObject({ number: 6, provisional: false });
      expect(files.profile()).toMatchObject({ runs: 2, legsWon: 1 });

      // Held again, and stopped just as the profile was read and saved.
      const heldAgain = await hold(PROFILE_SLOT, "all");
      const third = files.start();
      newRun(third);
      await letGo(heldAgain);
      for (let i = 0; i < 600 && third.run()?.profile?.totals.runs !== 3; i++) stand(third, STEP);
      expect(files.profile().runs).toBe(3);
      const fourth = files.start();
      expect(fourth.run()?.number).toBe(7);
      fourth.continueRun?.();
      finish(fourth, "lose");
      expect(files.profile()).toMatchObject({ runs: 3, legsLost: 1, runsLost: 1 });
    },
    LIMIT,
  );

  it(
    "catches up with the run a new one has replaced while the profile couldn't be written",
    async () => {
      fifthRun();
      const game = files.start();
      game.continueRun?.();
      const held = await hold(PROFILE_SLOT, "writes");
      finish(game, "lose");
      game.resultAction();
      game.newRun?.();
      expect(game.run()).toMatchObject({ number: 6, screen: null });
      expect(files.profile().legsLost).toBe(0);

      await letGo(held);
      const again = files.start();
      const runs = (again.run()?.number ?? 0) - 4;
      expect(files.profile()).toMatchObject({ runs, legsWon: 1, legsLost: 1, runsLost: 1 });
    },
    LIMIT,
  );
});
