import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { decodeProfile } from "../../core/meta/profile-save";
import { decodeRunSave } from "../../core/run/save";
import { PROFILE_SLOT } from "../../platform/profile-save";
import { DAILY_SLOT, RUN_SLOT } from "../../platform/run-save";
import type { memorySaveStorage } from "../../platform/save-slot";
import { createDailyGame, type DailyGame } from "../../render/daily-game";
import { FIXED_STEP_MS } from "../../render/loop";
import { SCREEN_GUARD_MS } from "../../render/run-scene";
import { pickStyle } from "../pick-style";
import { type HistoryKind, heldStorage, playHistory } from "./windows";

/**
 * No run counts twice, whatever happens to the files and in however many windows the game is open. The
 * other way round it can happen: two runs may count as one when nothing tells them apart (`docs/plan.md`).
 */

const LONG = import.meta.env.MODE === "saves-long";
/** Histories of each of the eight kinds. */
const COUNT = LONG ? 300 : 5;
const TIMEOUT = { timeout: LONG ? 1_200_000 : 120_000 };

const NOW = new Date(2026, 11, 24, 20);
type Storage = ReturnType<typeof memorySaveStorage>;

const open = (seed: string, storage: Storage): DailyGame =>
  createDailyGame(seed, { storage, now: () => NOW });
function idle(game: DailyGame, ms: number): void {
  for (let t = 0; t < ms; t += FIXED_STEP_MS) game.idle?.(FIXED_STEP_MS);
}
function throwAt(game: DailyGame, x: number, ms = 1500): void {
  for (let t = 0; t < ms; t += FIXED_STEP_MS) {
    game.step({ aim: { x, y: 0 }, breathe: false, throw: true }, FIXED_STEP_MS);
  }
}
function toTitle(game: DailyGame): void {
  game.pause?.();
  game.quitToMenu?.();
  idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
}
function startRun(game: DailyGame): void {
  game.newRun?.();
  if (game.run()?.screen === "confirm") {
    idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
    game.confirmNewRun?.();
  }
  pickStyle(game);
}
/** The files after one run, with the profile held. */
function heldAfterARun() {
  const files = heldStorage();
  const before = open("before", files.storage);
  startRun(before);
  toTitle(before);
  before.dispose?.();
  files.held.add("read profile");
  return files;
}
const savedRun = (storage: Storage) =>
  decodeRunSave(storage.files.get(RUN_SLOT) ?? "", PLACEHOLDER_LADDER).run;
const counted = (storage: Storage) =>
  decodeProfile(storage.files.get(PROFILE_SLOT) ?? "").totals.runs;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("a window that played nothing since", () => {
  const ways: [string, string, (game: DailyGame) => void][] = [
    ["run", RUN_SLOT, startRun],
    [
      "daily run",
      DAILY_SLOT,
      (game) => {
        game.startDaily();
        idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
        game.confirmNewRun?.();
      },
    ],
  ];
  it.each(ways)("never writes its %s over a newer one to give it its number", (_, slot, start) => {
    const { storage, held } = heldAfterARun();
    const a = open("a", storage);
    start(a);
    toTitle(a);
    const b = open("b", storage);
    start(b);
    throwAt(b, 20);
    toTitle(b);
    const newer = storage.files.get(slot);
    held.clear();
    idle(a, 2500);
    expect(a.run()?.profile?.loaded.status).toBe("loaded");
    expect(storage.files.get(slot)).toBe(newer);
    // The window whose run it is gives it its number, and both runs count.
    idle(b, 2500);
    expect(counted(storage)).toBe(3);
  });
});

describe("a run in two windows counts once", () => {
  it("when the other window gave it its number, while the profile was held here", () => {
    for (const throwing of [false, true]) {
      const { storage, held } = heldAfterARun();
      const a = open("a", storage);
      startRun(a);
      expect(savedRun(storage).provisional).toBe(true);
      if (throwing) throwAt(a, 20);
      const b = open("b", storage);
      held.clear();
      idle(b, 1500);
      if (throwing) {
        // Both windows play on, each in its own way.
        b.continueRun?.();
        throwAt(b, -80);
        throwAt(a, 60);
      }
      toTitle(a);
      idle(a, 1500);
      expect(counted(storage)).toBe(2);
      idle(b, 1500);
      expect(counted(storage)).toBe(2);
      expect(open("c", storage).run()?.profile?.totals.runs).toBe(2);
    }
  });

  it("when the other window has another run in the file by the time this one looks", () => {
    const { storage, held } = heldAfterARun();
    const a = open("a", storage);
    startRun(a);
    throwAt(a, 20);
    const b = open("b", storage);
    held.clear();
    idle(b, 1500);
    startRun(b);
    toTitle(b);
    toTitle(a);
    idle(a, 1500);
    idle(b, 1500);
    expect(counted(storage)).toBe(3);
    expect(open("c", storage).run()?.profile?.totals.runs).toBe(3);
  });

  it("when a daily run in the other window got the same number, and the window crashed", () => {
    const { storage, held } = heldStorage();
    const a = open("a", storage);
    const b = open("b", storage);
    startRun(a);
    toTitle(a);
    held.add("write profile");
    a.startDaily();
    toTitle(a);
    startRun(b);
    toTitle(b);
    expect([a, b].map((game) => game.run()?.number)).toEqual([1, 2]);
    b.dispose?.();
    const again = open("c", storage);
    held.clear();
    for (const game of [a, again, a, again]) idle(game, 2500);
    expect(counted(storage)).toBe(3);
  });

  it("but two tries at a day's run count as two, once a dart tells them apart", () => {
    const { storage, held } = heldStorage();
    held.add("read profile");
    const a = open("a", storage);
    const b = open("b", storage);
    a.startDaily();
    throwAt(a, 20);
    b.startDaily();
    idle(b, SCREEN_GUARD_MS + FIXED_STEP_MS);
    b.confirmNewRun?.();
    throwAt(b, -80);
    held.clear();
    for (const game of [a, b]) toTitle(game);
    for (const game of [a, b]) idle(game, 2500);
    expect(counted(storage)).toBe(2);
  });
});

describe("a player with held and damaged files, and windows that crash", () => {
  const kinds = [1, 2].flatMap((windows) =>
    [false, true].flatMap((damage) =>
      [false, true].map((sameSeed) => ({ windows, damage, sameSeed, daily: true }) as HistoryKind),
    ),
  );

  it("never has a run or a lost leg counted twice", TIMEOUT, () => {
    // One of those that did.
    const known = [
      ["64", kinds[5]],
      ["26", kinds[7]],
    ] as const;
    const all = kinds.flatMap((kind) =>
      Array.from({ length: COUNT }, (_, i) => [`${i}`, kind] as const),
    );
    for (const [seed, kind] of [...known, ...all]) {
      if (kind === undefined) continue;
      const { log, started, lost, profile } = playHistory(seed, kind);
      const { runs, legsLost } = profile.totals;
      const what = `${seed} ${JSON.stringify(kind)}\n${log.join("\n")}`;
      expect(runs, what).toBeLessThanOrEqual(started);
      expect(legsLost, what).toBeLessThanOrEqual(lost);
    }
  });
});
