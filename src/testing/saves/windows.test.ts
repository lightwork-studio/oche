import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { decodeProfile } from "../../core/meta/profile-save";
import { decodeRunSave, encodeRunSave } from "../../core/run/save";
import { PROFILE_SLOT } from "../../platform/profile-save";
import { DAILY_SLOT, RUN_SLOT } from "../../platform/run-save";
import type { memorySaveStorage } from "../../platform/save-slot";
import { createDailyGame, type DailyGame } from "../../render/daily-game";
import { FIXED_STEP_MS } from "../../render/loop";
import { SCREEN_GUARD_MS } from "../../render/run-scene";
import { pickStyle } from "../pick-style";
import { type History, type HistoryKind, heldStorage, playHistory } from "./windows";

/**
 * Every run counts once, whatever happens to the files and in however many windows the game is open: its
 * ID says which it is, never its seed, its number or what was thrown in it.
 */

const LONG = import.meta.env.MODE === "saves-long";
/** Histories of each of the twelve kinds. */
const COUNT = LONG ? 60 : 4;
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
  if (game.run()?.screen !== "summary") game.pause?.();
  game.quitToMenu?.();
  idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
}
/** Opens a page, and closes the summary of a run that ended before the player saw it. */
function openAtTitle(seed: string, storage: Storage): DailyGame {
  const game = open(seed, storage);
  if (game.run()?.screen === "summary") {
    idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
    toTitle(game);
  }
  return game;
}
function startRun(game: DailyGame, seed?: string): void {
  game.newRun?.(seed);
  if (game.run()?.screen === "confirm") {
    idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
    game.confirmNewRun?.();
  }
  pickStyle(game);
}
function startDaily(game: DailyGame): void {
  game.startDaily();
  if (game.run()?.screen !== "confirm") return;
  idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
  game.confirmNewRun?.();
}
/** Loses the leg, and with it a run that has no spare one, throwing past the board. */
function lose(game: DailyGame): void {
  for (let i = 0; i < 40_000 && game.state.phase !== "leg-over"; i++) {
    game.step({ aim: { x: 240, y: 0 }, breathe: false, throw: true }, FIXED_STEP_MS);
  }
  expect(game.state.phase).toBe("leg-over");
  game.resultAction();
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
const savedProfile = (storage: Storage) => decodeProfile(storage.files.get(PROFILE_SLOT) ?? "");
const counted = (storage: Storage) => savedProfile(storage).totals.runs;
const tries = (storage: Storage) => savedProfile(storage).daily.days[0]?.tries;

beforeEach(() => {
  vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  vi.restoreAllMocks();
});

describe("a window that played nothing since", () => {
  const ways: [string, string, (game: DailyGame) => void][] = [
    ["run", RUN_SLOT, startRun],
    ["daily run", DAILY_SLOT, startDaily],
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
  it.each([
    ["before a dart", 0, 0],
    ["when both go on with the same first dart", 1, 0],
    ["when each throws a first dart of its own", 0, 1],
  ])("%s, also when the other window gave it its number", (_, together, apart) => {
    for (const daily of [false, true]) {
      const { storage, held } = heldAfterARun();
      const a = open("a", storage);
      if (daily) a.startDaily();
      else startRun(a);
      if (together > 0) throwAt(a, 20);
      const b = open("b", storage);
      if (together + apart > 0) {
        if (daily) b.continueDaily();
        else b.continueRun?.();
        expect(b.run()).toMatchObject({ screen: null, id: a.run()?.id });
        throwAt(b, -80);
        throwAt(a, 60);
      }
      held.clear();
      for (const game of [b, a, b]) {
        if (game.run()?.screen === null) toTitle(game);
        idle(game, 1500);
        expect(counted(storage)).toBe(2);
        if (daily) expect(tries(storage)).toBe(1);
      }
      expect(open("c", storage).run()?.profile?.totals.runs).toBe(2);
    }
  });

  it("when its file can't be read, or has another run, by the time this window counts it", () => {
    for (const what of ["held", "damaged", "gone", "another"]) {
      const { storage, held } = heldAfterARun();
      const a = open("a", storage);
      startRun(a);
      throwAt(a, 20);
      expect(savedRun(storage).provisional).toBe(true);
      const b = open("b", storage);
      held.clear();
      idle(b, 1500);
      const another = what === "another" ? 1 : 0;
      if (what === "held") held.add("read run");
      if (what === "damaged") storage.files.set(RUN_SLOT, "{");
      if (what === "gone") storage.files.delete(RUN_SLOT);
      if (another > 0) {
        startRun(b);
        toTitle(b);
      }
      toTitle(a);
      idle(a, 1500);
      held.clear();
      for (const game of [a, b]) idle(game, 2500);
      expect(counted(storage), what).toBe(2 + another);
      expect(open("c", storage).run()?.profile?.totals.runs, what).toBe(2 + another);
    }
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

  it("when its file and the backup have it under two numbers", () => {
    const { storage } = heldStorage();
    const a = open("a", storage);
    startRun(a);
    toTitle(a);
    a.dispose?.();
    const { files } = storage;
    const text = files.get(RUN_SLOT) ?? "";
    const renumbered = (number: number): string => {
      const save = decodeRunSave(text, PLACEHOLDER_LADDER);
      return encodeRunSave({ ...save, run: { ...save.run, number } });
    };
    files.set(RUN_SLOT, renumbered(4));
    files.set(`${RUN_SLOT}.backup`, renumbered(5));
    for (const name of ["b", "c"]) {
      const game = open(name, storage);
      idle(game, 1500);
      expect(game.run()).toMatchObject({ number: 1, profile: { totals: { runs: 1 } } });
    }
  });
});

describe("two runs count as two", () => {
  it("on a seed that is typed in again, while the profile is held", () => {
    const { storage, held } = heldStorage();
    const first = open("a", storage);
    startRun(first, "GOLD");
    lose(first);
    toTitle(first);
    first.dispose?.();
    held.add("read profile");
    const second = openAtTitle("b", storage);
    startRun(second, "GOLD");
    lose(second);
    toTitle(second);
    second.dispose?.();
    held.clear();
    for (const name of ["c", "d"]) idle(open(name, storage), 1500);
    expect(savedProfile(storage).totals).toMatchObject({ runs: 2, legsLost: 2 });
  });

  it("on a seed that is typed in again, when the file of the second is held at the next start", () => {
    const { storage, held } = heldStorage();
    const first = open("a", storage);
    startRun(first, "same");
    lose(first);
    toTitle(first);
    held.add("write profile");
    startRun(first, "same");
    lose(first);
    toTitle(first);
    first.dispose?.();
    held.add("read run");
    const next = open("b", storage);
    startRun(next, "other");
    toTitle(next);
    held.clear();
    idle(next, 2500);
    next.dispose?.();
    idle(open("c", storage), 2500);
    // The third gave way to the one in the file, and was left without a lost leg.
    expect(savedProfile(storage).totals).toMatchObject({ runs: 3, legsLost: 2 });
  });

  it("in two windows on one seed, or on one day, whatever was thrown in them", () => {
    for (const daily of [false, true]) {
      for (const darts of [[], ["a"], ["a", "b"]]) {
        const { storage, held } = heldStorage();
        held.add("read profile");
        const [a, b] = [open("a", storage), open("b", storage)];
        for (const [name, game] of [
          ["a", a],
          ["b", b],
        ] as const) {
          if (daily) startDaily(game);
          else startRun(game, "same");
          // The same darts in both.
          if (darts.includes(name)) throwAt(game, 20);
        }
        held.clear();
        for (const game of [a, b]) toTitle(game);
        for (const game of [a, b, a, b]) idle(game, 2500);
        expect(counted(storage), `${daily} ${darts}`).toBe(2);
        if (daily) expect(tries(storage)).toBe(2);
      }
    }
  });
});

describe("a player with held and damaged files, and windows that crash", () => {
  const kinds = ([1, 2, 3] as const).flatMap((windows) =>
    [false, true].flatMap((damage) =>
      [false, true].map((sameSeed): HistoryKind => ({ windows, damage, sameSeed, daily: true })),
    ),
  );

  it.each(kinds)("has every run counted once: %o", TIMEOUT, (kind) => {
    for (let i = 0; i < COUNT; i++) check(playHistory(`${i}`, kind), kind.damage);
  });

  it("counts the daily runs of a history in which their file is let go of only at the title", () => {
    // Found among 9,000: hardly any other one has a tab stay open until everything can be written again.
    check(playHistory("392", { windows: 2, damage: false, sameSeed: false, daily: true }), false);
  });

  it("counts a lost leg of a history in which the run comes back from before it", () => {
    // Found among 1,600: the leg is lost while the profile can't be written, and another window's older save of
    // the run is opened in its place.
    check(playHistory("n201", { windows: 3, damage: false, sameSeed: true, daily: true }), false);
  });

  function check(history: History, damage: boolean): void {
    const { log, started, lost, legsLost, excused, twice, overwritten, numbers, profile } = history;
    const what = log.join("\n");
    expect(twice, `a run under two numbers\n${what}`).toBe(false);
    expect(overwritten, `another window's run\n${what}`).toEqual([]);
    for (const [id, under] of numbers) {
      if (!damage) expect([...under], `the numbers of ${id}\n${what}`).toHaveLength(1);
      expect(started.run.has(id) || started.daily.has(id), what).toBe(true);
    }
    const daily = profile.daily.days.reduce((sum, d) => sum + d.tries, 0);
    const counted = { run: profile.totals.runs - daily, daily };
    for (const kind of ["run", "daily"] as const) {
      expect(counted[kind], `${kind}: too many\n${what}`).toBeLessThanOrEqual(started[kind].size);
      // With damage, what was counted already can be lost again.
      if (damage) continue;
      const known = [...started[kind]].filter((id) => !excused.started.has(id));
      expect(counted[kind], `${kind}: too few\n${what}`).toBeGreaterThanOrEqual(known.length);
      const seen = [...numbers.keys()].filter((id) => started[kind].has(id));
      expect(counted[kind], `${kind}: not those in the file\n${what}`).toBe(seen.length);
    }
    expect(profile.totals.legsLost, `lost legs: too many\n${what}`).toBeLessThanOrEqual(legsLost);
    if (damage) return;
    const losers = [...lost.run, ...lost.daily].filter((id) => !excused.lost.has(id));
    expect(profile.totals.legsLost, `lost legs: too few\n${what}`).toBeGreaterThanOrEqual(
      losers.length,
    );
  }
});
