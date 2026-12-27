import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { REGULATION } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { currentLeg } from "../core/match/match";
import { legLost, legWon, runWith } from "../core/meta/fixtures";
import { COUNTED_RUNS, countRun, NEW_PROFILE, type Profile } from "../core/meta/profile";
import {
  decodeProfile,
  encodeProfile,
  PROFILE_FORMAT,
  PROFILE_VERSION,
} from "../core/meta/profile-save";
import { autoplayInput } from "../core/run/autoplay";
import { contentVersion, dailyRun, dailySeed, dailyStyle } from "../core/run/daily";
import { DAILY_FORMAT, decodeDailySave, encodeDailySave } from "../core/run/daily-save";
import type { RunState } from "../core/run/run";
import {
  checksumOf,
  decodeRunSave,
  encodeRunSave,
  SAVE_FORMAT,
  SAVE_VERSION,
} from "../core/run/save";
import { resumeRunSession } from "../core/run/session";
import { PATIENCE_MS } from "../platform/patience";
import { PROFILE_RETRY_MS, PROFILE_SLOT } from "../platform/profile-save";
import { DAILY_SLOT, RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage, slotFiles } from "../platform/save-slot";
import { createSettingsStore, SETTINGS_FILE, SETTINGS_VERSION } from "../platform/settings";
import { type Haste, SAVE_WAIT_MS, type TextStorage, waitBudget } from "../platform/storage";
import { pickStyle } from "../testing/pick-style";
import { createDailyGame, type DailyGame } from "./daily-game";
import {
  AIMING_SAVE_MS,
  createRunGame,
  LOCKED_RETRY_MS,
  type RunPage,
  SAVE_RETRY_MS,
  SCREEN_GUARD_MS,
} from "./run-scene";

/** The daily run beside the other one, as the page has them: two runs, two slots and one profile. */

const STEP = 1000 / 60;
const DAILY = slotFiles(DAILY_SLOT);
const RUN = slotFiles(RUN_SLOT);
const PROFILE = slotFiles(PROFILE_SLOT);
const LADDER = PLACEHOLDER_LADDER;
const TODAY = contentVersion(LADDER, GAME_CONTENT, SHOP);
const DAY = "2026-12-24";
const NEXT_DAY = "2026-12-25";

type Storage = ReturnType<typeof memorySaveStorage>;

/** A clock that stands still until a test sets it. */
function clockAt(hour = 20, day = 24): { now: () => Date; set(day: number, hour?: number): void } {
  let time = new Date(2026, 11, day, hour);
  return {
    now: () => time,
    set(day, hour = 20) {
      time = new Date(2026, 11, day, hour);
    },
  };
}

function open(storage: Storage, clock = clockAt(), page: RunPage | null = null): DailyGame {
  return createDailyGame("page", { storage, now: clock.now, page });
}

function stand(game: DailyGame, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += STEP) {
    game.step({ aim: null, breathe: false, throw: false }, STEP);
  }
}
function idle(game: DailyGame, ms: number): void {
  for (let t = 0; t < ms - 1e-9; t += STEP) game.idle?.(STEP);
}
function toTitle(game: DailyGame): void {
  game.pause?.();
  game.quitToMenu?.();
  expect(game.run()?.screen).toBe("title");
  idle(game, SCREEN_GUARD_MS + STEP);
}
/** Plays the leg at the oche until the player has won it. */
function winLeg(game: DailyGame): void {
  for (let i = 0; i < 60 * 60 * 20 && game.state.phase !== "leg-over"; i++) {
    game.step(autoplayInput(game), STEP);
  }
}
/** Lets the opponent win until the run is over, and shows its summary. */
function loseRun(game: DailyGame): void {
  for (let legs = 0; legs < 4 && game.run()?.status === "playing"; legs++) {
    if (game.state.phase === "leg-over") game.resultAction();
    for (let i = 0; i < 3000 && game.state.phase !== "leg-over"; i++) stand(game, 1000);
  }
  expect(game.run()?.status).toBe("lost");
  game.resultAction();
  expect(game.run()?.screen).toBe("summary");
  idle(game, SCREEN_GUARD_MS + STEP);
}
/** Starts another run than the daily one. */
function startOther(game: DailyGame): void {
  game.newRun?.();
  if (game.run()?.screen === "confirm") {
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
  }
  pickStyle(game);
  expect(game.run()).toMatchObject({ screen: null, daily: null });
}

const text = (storage: Storage, name: string): string => storage.files.get(name) ?? "";
const savedDaily = (storage: Storage): RunState =>
  decodeDailySave(text(storage, DAILY.save), LADDER).run;
const savedOther = (storage: Storage): RunState =>
  decodeRunSave(text(storage, RUN.save), LADDER).run;
const savedProfile = (storage: Storage): Profile => decodeProfile(text(storage, PROFILE.save));

/** A daily run of `day` between two legs, with `legs` won. */
function dailyWith(legs: number, number: number, day = DAY, content = TODAY): RunState {
  const start = { ...dailyRun(day, content).start, number };
  const won = Array.from({ length: legs }, () => legWon());
  return { ...runWith(won, start, dailySeed(day)), score: legs * 100 };
}
const dailyFile = (run: RunState): string => encodeDailySave({ run, leg: null });
const otherFile = (run: RunState): string => encodeRunSave({ run, leg: null });
const count = (...runs: RunState[]): Profile =>
  runs.reduce((p, r) => countRun(p, r, GAME_CONTENT), NEW_PROFILE);
function sealed(format: string, version: number, data: unknown): string {
  const sum = checksumOf(format, version, JSON.stringify(data));
  return JSON.stringify({ format, version, checksum: sum, data });
}

// Whole runs are played here, which takes a busy machine longer than the usual 5 s.
vi.setConfig({ testTimeout: 120_000 });

let warn: MockInstance<typeof console.warn>;
beforeEach(() => {
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => warn.mockRestore());

describe("the daily run in the game", () => {
  it("leaves the title's seeds alone, also where the title is made anew with them", () => {
    const storage = memorySaveStorage();
    const seeds = { used: 0 };
    const game = createDailyGame("page", { storage, now: clockAt().now, seeds });
    game.startDaily();
    expect(game.run()?.seed).toBe(dailySeed(DAY));
    expect(seeds.used).toBe(0);
    toTitle(game);
    startOther(game);
    expect(game.run()?.seed).toBe("page");
    expect(seeds.used).toBe(1);
  });

  it("starts from the title with nothing to choose, and is saved in a slot of its own", () => {
    const storage = memorySaveStorage();
    const game = open(storage);
    expect(game.daily()).toMatchObject({
      ...{ day: DAY, content: TODAY, style: dailyStyle(DAY), tier: "thursday" },
      ...{ today: null, days: [], inPlay: null, loaded: "empty", unsaved: null, notice: null },
    });
    expect(storage.files.size).toBe(0);
    game.startDaily();
    expect(game.run()).toMatchObject({
      ...{ screen: null, seed: dailySeed(DAY), style: dailyStyle(DAY), number: 1 },
      daily: { day: DAY, content: TODAY, eased: false },
    });
    expect(savedDaily(storage)).toMatchObject({ number: 1, daily: { day: DAY } });
    expect(storage.files.has(RUN.save)).toBe(false);
    expect(savedProfile(storage)).toMatchObject({
      counted: { runs: [] },
      daily: { counted: { runs: [{ run: 1 }] }, days: [{ day: DAY, tries: 1, best: null }] },
      totals: { runs: 1 },
    });
  });

  it("plays the same run for a new player and for one with everything", () => {
    const many = Array.from({ length: 40 }, (_, i) =>
      runWith([legWon()], { number: i + 1 }, `${i}`),
    );
    const rich = { ...count(...many), unlocks: [{ id: "encore", run: 1 }], style: "handful" };
    const [fresh, full] = [memorySaveStorage(), memorySaveStorage()];
    full.files.set(PROFILE.save, encodeProfile({ ...rich, tier: "saturday", hints: false }));
    for (const storage of [fresh, full]) open(storage).startDaily();
    const { id: _, number, ...one } = savedDaily(fresh);
    const { id: __, number: later, ...other } = savedDaily(full);
    expect(other).toEqual(one);
    expect([number, later]).toEqual([1, 41]);
    // And it leaves the next run's choices as the player had them.
    expect(savedProfile(full)).toMatchObject({ style: "handful", tier: "saturday", hints: false });
  });

  it("shows the best and the tries of the day, and lets the player try again", () => {
    const storage = memorySaveStorage({
      [DAILY.save]: dailyFile(dailyWith(3, 1)),
      [PROFILE.save]: encodeProfile(count(dailyWith(3, 1))),
    });
    const game = open(storage);
    game.continueDaily();
    expect(game.run()).toMatchObject({ number: 1, screen: "choice", daily: { day: DAY } });
    idle(game, SCREEN_GUARD_MS + STEP);
    game.chooseOpponent?.("safer");
    loseRun(game);
    const best = { won: false, legs: 3 };
    expect(game.daily()?.today).toMatchObject({ tries: 1, best });
    // Once more from the summary, and nothing asks: that run is over.
    game.newRun?.();
    expect(game.run()).toMatchObject({ number: 2, screen: null, seed: dailySeed(DAY) });
    loseRun(game);
    expect(game.daily()?.today).toMatchObject({ tries: 2, best });
    game.quitToMenu?.();
    expect(game.daily()).toMatchObject({ inPlay: null, today: { tries: 2, best } });
    expect(open(storage).daily()?.today).toMatchObject({ tries: 2, best });
  });

  it("asks before an unfinished daily run is lost, and keeps the score it got to", () => {
    const storage = memorySaveStorage({ [DAILY.save]: dailyFile(dailyWith(2, 1)) });
    const game = open(storage);
    game.startDaily();
    expect(game.run()).toMatchObject({ screen: "confirm", number: 1 });
    expect(game.hudRun()?.daily).toMatchObject({
      ...{ on: true, asked: DAY, inPlay: { day: DAY, leg: 2, legs: 13 } },
      run: { day: DAY, score: { won: false, legs: 2 } },
    });
    // Too soon: the second click of a double click.
    game.confirmNewRun?.();
    expect(game.run()?.screen).toBe("confirm");
    game.back?.();
    expect(game.run()?.screen).toBe("title");
    expect(savedDaily(storage).number).toBe(1);
    idle(game, SCREEN_GUARD_MS + STEP);
    game.startDaily();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    expect(game.run()).toMatchObject({ screen: null, number: 2 });
    expect(game.daily()?.today).toMatchObject({ tries: 2, best: { won: false, legs: 2 } });
    expect(savedDaily(storage).number).toBe(2);
  });

  it("asks before one is lost that another tab started since", () => {
    const storage = memorySaveStorage();
    const second = open(storage);
    expect(second.daily()?.inPlay).toBeNull();
    const first = open(storage);
    first.startDaily();
    toTitle(first);
    const before = text(storage, DAILY.save);
    second.startDaily();
    expect(second.run()).toMatchObject({ screen: "confirm", daily: { day: DAY }, number: 1 });
    expect(text(storage, DAILY.save)).toBe(before);
    second.back?.();
    expect(second.daily()?.inPlay).toMatchObject({ day: DAY });
    idle(second, SCREEN_GUARD_MS + STEP);
    second.startDaily();
    idle(second, SCREEN_GUARD_MS + STEP);
    second.confirmNewRun?.();
    expect(savedDaily(storage).number).toBe(2);
    expect(savedProfile(storage).totals.runs).toBe(2);
  });

  it("asks again when another tab started one behind the question", () => {
    const storage = memorySaveStorage({ [DAILY.save]: dailyFile(dailyWith(2, 1)) });
    const second = open(storage);
    second.startDaily();
    expect(second.run()).toMatchObject({ screen: "confirm", number: 1 });
    const first = open(storage);
    const again = (game: DailyGame): void => {
      idle(game, SCREEN_GUARD_MS + STEP);
      game.confirmNewRun?.();
    };
    first.startDaily();
    again(first);
    const before = text(storage, DAILY.save);
    again(second);
    expect(second.run()).toMatchObject({ screen: "confirm", number: 2 });
    expect(text(storage, DAILY.save)).toBe(before);
    again(second);
    expect(second.run()).toMatchObject({ screen: null, number: 3 });
  });

  it("doesn't start with the second press of a double click that led to the title", () => {
    const storage = memorySaveStorage();
    const game = open(storage);
    const goBack: Record<string, () => void> = {
      "the pause menu of the other run": () => {
        startOther(game);
        game.pause?.();
        game.quitToMenu?.();
      },
      "the record book": () => {
        game.openBook?.();
        game.back?.();
      },
      "the question before a new run": () => {
        game.newRun?.();
        game.back?.();
      },
    };
    for (const [from, back] of Object.entries(goBack)) {
      back();
      game.startDaily();
      idle(game, SCREEN_GUARD_MS - 2 * STEP);
      game.startDaily();
      expect(game.run()?.screen, from).toBe("title");
      idle(game, 3 * STEP);
    }
    expect(storage.files.has(DAILY.save)).toBe(false);
    game.startDaily();
    expect(game.run()).toMatchObject({ screen: null, daily: { day: DAY } });
    // From a daily run, and its summary, no other try starts.
    game.pause?.();
    game.quitToMenu?.();
    game.startDaily();
    expect(game.run()?.screen).toBe("title");
    idle(game, SCREEN_GUARD_MS + STEP);
    game.continueDaily();
    loseRun(game);
    game.quitToMenu?.();
    game.startDaily();
    expect(game.run()?.screen).toBe("title");
    expect(game.daily()?.today?.tries).toBe(1);
  });

  it("shows its summary before a second press on the last result can try again", () => {
    const lost = runWith([legLost(), legLost()], { ...dailyRun(DAY, TODAY).start }, dailySeed(DAY));
    const storage = memorySaveStorage({ [DAILY.save]: dailyFile(lost) });
    const game = createDailyGame("page", { storage, now: clockAt().now, start: "daily" });
    expect(game.run()?.screen).toBe("summary");
    game.newRun?.();
    idle(game, SCREEN_GUARD_MS - 2 * STEP);
    game.newRun?.();
    expect(game.run()?.screen).toBe("summary");
    expect(game.daily()?.today?.tries).toBe(1);
    idle(game, 3 * STEP);
    game.newRun?.();
    expect(game.run()).toMatchObject({ screen: null, daily: { day: DAY } });
  });

  it("goes on with the unfinished one from that question, once a double click is over", () => {
    const storage = memorySaveStorage({ [DAILY.save]: dailyFile(dailyWith(2, 1)) });
    const game = open(storage);
    game.startDaily();
    game.continueDaily();
    expect(game.run()?.screen).toBe("confirm");
    idle(game, SCREEN_GUARD_MS + STEP);
    game.continueDaily();
    expect(game.run()).toMatchObject({ screen: "boss", number: 1, leg: 2 });
    expect(savedDaily(storage).number).toBe(1);
  });

  it("gives the HUD the run at the oche with what is kept of its day, and none at the title", () => {
    const storage = memorySaveStorage({
      [DAILY.save]: dailyFile(dailyWith(3, 1)),
      [PROFILE.save]: encodeProfile(count(dailyWith(3, 1))),
    });
    const game = open(storage);
    expect(game.hudRun()?.daily).toMatchObject({
      ...{ day: DAY, on: false, run: null },
      today: { tries: 1, best: { legs: 3 } },
    });
    game.continueDaily();
    expect(game.hudRun()?.daily).toMatchObject({
      on: true,
      run: { day: DAY, score: { legs: 3 }, kept: { tries: 1, best: { legs: 3 } } },
    });
    toTitle(game);
    startOther(game);
    expect(game.hudRun()?.daily).toMatchObject({ on: false, run: null });
  });

  it("tells at the title of the other run's file first, and then of its own", () => {
    const storage = memorySaveStorage({ [RUN.save]: "{", [DAILY.save]: "{" });
    const game = open(storage);
    expect(game.hudRun()?.notice).toBe("unreadable");
    game.dismissNotice?.();
    expect(game.hudRun()).toMatchObject({ notice: null, daily: { notice: "unreadable" } });
    game.dismissNotice?.();
    expect(game.hudRun()).toMatchObject({ notice: null, daily: { notice: null } });
  });

  it("only starts at the title, and there is none without a profile", () => {
    const storage = memorySaveStorage();
    const game = open(storage);
    startOther(game);
    game.startDaily();
    game.continueDaily();
    expect(game.run()?.daily).toBeNull();
    expect(storage.files.has(DAILY.save)).toBe(false);
    const none = createDailyGame("page", { storage: memorySaveStorage(), profile: false });
    none.startDaily();
    none.continueDaily();
    expect(none.daily()).toBeNull();
    expect(none.run()).toMatchObject({ screen: "title", profile: null });
  });
});

describe("the clock", () => {
  it("passes midnight at the title: the next run is the new day's", () => {
    const clock = clockAt(23);
    const game = open(memorySaveStorage(), clock);
    expect(game.daily()?.day).toBe(DAY);
    clock.set(25, 0);
    expect(game.daily()).toMatchObject({ day: NEXT_DAY, style: dailyStyle(NEXT_DAY) });
    game.startDaily();
    expect(game.run()).toMatchObject({ seed: dailySeed(NEXT_DAY), daily: { day: NEXT_DAY } });
  });

  it("passes midnight in a run: it stays the old day's, once, and the new day's is another", () => {
    const clock = clockAt(23);
    const storage = memorySaveStorage();
    const game = open(storage, clock);
    game.startDaily();
    stand(game, 500);
    clock.set(25, 0);
    toTitle(game);
    expect(game.daily()).toMatchObject({ day: NEXT_DAY, today: null, inPlay: { day: DAY } });
    // After a reload too.
    const again = open(storage, clock);
    expect(again.daily()?.inPlay?.day).toBe(DAY);
    again.continueDaily();
    loseRun(again);
    expect(savedProfile(storage).daily.days).toMatchObject([
      { day: DAY, tries: 1, best: { won: false, legs: 0 } },
    ]);
    again.newRun?.();
    expect(again.run()?.daily?.day).toBe(NEXT_DAY);
    expect(savedProfile(storage).daily.days).toMatchObject([
      { day: DAY, tries: 1 },
      { day: NEXT_DAY, tries: 1 },
    ]);
  });

  it("passes midnight as the button is pressed: the run is of the day that was on it", () => {
    const clock = clockAt(23);
    const game = open(memorySaveStorage(), clock);
    const shown = game.daily()?.day;
    clock.set(25, 0);
    game.startDaily(shown);
    expect(game.run()).toMatchObject({ seed: dailySeed(DAY), daily: { day: DAY } });
    // What isn't a day is today.
    const other = open(memorySaveStorage(), clock);
    other.startDaily("tomorrow");
    expect(other.run()?.daily?.day).toBe(NEXT_DAY);
  });

  it("passes midnight while the game asks: it plays the day the question names", () => {
    const clock = clockAt(23);
    const storage = memorySaveStorage({ [DAILY.save]: dailyFile(dailyWith(1, 1)) });
    const game = open(storage, clock);
    game.startDaily();
    clock.set(25, 0);
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    expect(game.run()).toMatchObject({ seed: dailySeed(DAY), daily: { day: DAY } });
    expect(savedProfile(storage).daily.days).toMatchObject([
      { day: DAY, tries: 2, best: { legs: 1 } },
    ]);
  });

  it("is set back, or is in another time zone: no day's score is lost or counted twice", () => {
    const clock = clockAt();
    const storage = memorySaveStorage({
      [DAILY.save]: dailyFile(dailyWith(4, 1)),
      [PROFILE.save]: encodeProfile(count(dailyWith(4, 1))),
    });
    const game = open(storage, clock);
    const four = { day: DAY, tries: 1, best: { legs: 4 } };
    // The day before, as in a time zone to the west.
    clock.set(23);
    expect(game.daily()).toMatchObject({ day: "2026-12-23", today: null, inPlay: { day: DAY } });
    game.startDaily();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    loseRun(game);
    toTitle(game);
    const three = { day: "2026-12-23", tries: 1, best: { legs: 0 } };
    expect(savedProfile(storage).daily.days).toMatchObject([four, three]);
    // And back: the day has its score, and another try is one more.
    clock.set(24);
    expect(game.daily()?.today).toMatchObject(four);
    game.startDaily();
    loseRun(game);
    expect(savedProfile(storage).daily.days).toMatchObject([three, { ...four, tries: 2 }]);
    expect(savedProfile(storage).totals.runs).toBe(3);
  });
});

describe("the daily run and the other run", () => {
  it("wait for each other, each where the player left it, over a reload too", () => {
    const storage = memorySaveStorage();
    let game = open(storage);
    startOther(game);
    stand(game, 3000);
    toTitle(game);
    let other = text(storage, RUN.save);
    game.startDaily();
    expect(game.run()).toMatchObject({ screen: null, number: 2 });
    stand(game, 3000);
    toTitle(game);
    expect(text(storage, RUN.save)).toBe(other);
    let daily = text(storage, DAILY.save);
    for (const reload of [false, true]) {
      if (reload) game = open(storage);
      expect(game.run()).toMatchObject({ canContinue: true, daily: null, number: 1 });
      expect(game.daily()?.inPlay).toMatchObject({ day: DAY });
      game.continueRun?.();
      expect(game.run()).toMatchObject({ screen: null, daily: null, number: 1 });
      toTitle(game);
      expect(text(storage, DAILY.save)).toBe(daily);
      other = text(storage, RUN.save);
      game.continueDaily();
      expect(game.run()).toMatchObject({ screen: null, number: 2, daily: { day: DAY } });
      toTitle(game);
      expect(text(storage, RUN.save)).toBe(other);
      daily = text(storage, DAILY.save);
    }
    expect(savedProfile(storage).totals.runs).toBe(2);
  });

  it("replace only their own kind, and ask only about that", () => {
    const storage = memorySaveStorage({
      [RUN.save]: otherFile(runWith([legWon()], { number: 1 }, "parked")),
      [DAILY.save]: dailyFile(dailyWith(2, 2)),
    });
    const game = open(storage);
    startOther(game);
    toTitle(game);
    expect(savedDaily(storage)).toMatchObject({ number: 2, leg: 2 });
    game.startDaily();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
    toTitle(game);
    expect(savedOther(storage)).toMatchObject({ number: 3 });
    expect(savedDaily(storage)).toMatchObject({ number: 4, leg: 0 });
    // The backups are their own runs' too.
    expect(decodeRunSave(text(storage, RUN.backup), LADDER).run.daily).toBeUndefined();
    expect(decodeDailySave(text(storage, DAILY.backup), LADDER).run.daily).toBeDefined();
    expect(savedProfile(storage).totals).toMatchObject({ runs: 4, legsWon: 3 });
  });

  it("still counts the parked run after more daily tries than a profile remembers", () => {
    const parked = runWith([legWon()], { number: 1 }, "parked");
    const lost = Array.from({ length: COUNTED_RUNS + 1 }, (_, i): RunState => {
      const start = { ...dailyRun(DAY, TODAY).start, number: i + 2 };
      return runWith([legLost(), legLost()], start, dailySeed(DAY));
    });
    const storage = memorySaveStorage({
      [RUN.save]: otherFile(parked),
      [DAILY.save]: dailyFile(lost.at(-1) as RunState),
      [PROFILE.save]: encodeProfile(count(parked, ...lost)),
    });
    const game = open(storage);
    // The last try is over, so its summary comes first.
    idle(game, SCREEN_GUARD_MS + STEP);
    toTitle(game);
    game.startDaily();
    toTitle(game);
    expect(game.daily()?.today?.tries).toBe(COUNTED_RUNS + 2);
    expect(game.hudRun()?.progress).toMatchObject({ run: 1, counts: true });
    // The leg it plays on is counted.
    const before = savedProfile(storage).totals;
    game.continueRun?.();
    idle(game, SCREEN_GUARD_MS + STEP);
    for (let i = 0; i < 3000 && game.state.phase !== "leg-over"; i++) stand(game, 1000);
    expect(savedProfile(storage).totals.legsLost).toBe(before.legsLost + 1);
  });

  it("both stop counting with a reset, and go on", () => {
    const storage = memorySaveStorage({
      [RUN.save]: otherFile(runWith([legWon()], { number: 1 }, "parked")),
      [DAILY.save]: dailyFile(dailyWith(2, 2)),
    });
    const game = open(storage);
    expect(savedProfile(storage).totals.legsWon).toBe(3);
    expect(game.resetProgress?.()).toBe(true);
    game.continueDaily();
    idle(game, SCREEN_GUARD_MS + STEP);
    stand(game, 2000);
    expect(game.hudRun()?.daily?.run).toMatchObject({ kept: null, counts: "nothing" });
    toTitle(game);
    const again = open(storage);
    expect(again.daily()).toMatchObject({ today: null, days: [], inPlay: { day: DAY } });
    expect(savedProfile(storage).totals).toMatchObject({ runs: 0, legsWon: 0, darts: 0 });
    again.startDaily();
    idle(again, SCREEN_GUARD_MS + STEP);
    again.confirmNewRun?.();
    expect(again.daily()?.today).toMatchObject({ tries: 1 });
    expect(again.hudRun()?.daily?.run?.counts).toBe("all");
  });

  it("are named in the question before a reset, the one that is played and the ones that wait", () => {
    const storage = memorySaveStorage();
    const game = open(storage);
    expect(game.resetRuns?.()).toEqual({ inRun: false, saved: 0 });
    startOther(game);
    game.pause?.();
    expect(game.resetRuns?.()).toEqual({ inRun: true, saved: 0 });
    toTitle(game);
    expect(game.resetRuns?.()).toEqual({ inRun: false, saved: 1 });
    game.startDaily();
    game.pause?.();
    expect(game.resetRuns?.()).toEqual({ inRun: true, saved: 1 });
    toTitle(game);
    expect(game.resetRuns?.()).toEqual({ inRun: false, saved: 2 });
    game.continueRun?.();
    expect(game.resetRuns?.()).toEqual({ inRun: true, saved: 1 });
    // One that is over isn't gone on with.
    loseRun(game);
    game.quitToMenu?.();
    expect(game.resetRuns?.()).toEqual({ inRun: false, saved: 1 });
  });

  it("tell the HUD what the daily run still counts for", () => {
    const run = dailyWith(2, 2);
    const counts = (floor: number, since: number, days = count(run).daily.days) => {
      const daily = { since, counted: { floor, runs: [] }, days };
      const profile = { ...count(run), daily };
      const game = open(
        memorySaveStorage({ [DAILY.save]: dailyFile(run), [PROFILE.save]: encodeProfile(profile) }),
      );
      game.startDaily();
      return game.hudRun()?.daily?.run?.counts;
    };
    expect(counts(1, 1)).toBe("all");
    expect(counts(2, 1)).toBe("day");
    expect(counts(2, 2)).toBe("nothing");
    // A day that made way for others doesn't come back.
    expect(counts(2, 1, [])).toBe("nothing");
  });
});

describe("the room to get ready", () => {
  const rooms = (game: DailyGame) => [game.venue, game.nextVenue ?? null];
  const settle = (game: DailyGame) => idle(game, SCREEN_GUARD_MS + STEP);
  const parked = (legs: number) =>
    otherFile(
      runWith(
        Array.from({ length: legs }, () => legWon()),
        { number: 1 },
        "parked",
      ),
    );

  it("is a new daily run's at the title, and the title's while the daily run is left", () => {
    const game = open(memorySaveStorage({ [RUN.save]: parked(3) }));
    expect(rooms(game)).toEqual(["harbour-bar", "back-room"]);
    // The record book leads back to the title, so the room stays ready.
    game.openBook?.();
    expect(rooms(game)).toEqual(["harbour-bar", "back-room"]);
    game.back?.();
    settle(game);
    game.startDaily();
    expect(rooms(game)).toEqual(["back-room", null]);
    game.pause?.();
    expect(rooms(game)).toEqual(["back-room", "harbour-bar"]);
    game.resume?.();
    expect(rooms(game)).toEqual(["back-room", null]);
    // The settings only lead back to the leg, so nothing has to be built behind them.
    game.settingsOver?.(true);
    expect(game).toMatchObject({ paused: true, held: true });
    expect(rooms(game)).toEqual(["back-room", null]);
    game.settingsOver?.(false);
    // The press that leads to the title doesn't have to build a room too.
    game.pause?.();
    game.quitToMenu?.();
    expect(rooms(game)).toEqual(["harbour-bar", null]);
    settle(game);
    expect(rooms(game)).toEqual(["harbour-bar", "back-room"]);
    game.continueDaily();
    loseRun(game);
    expect(rooms(game)).toEqual(["back-room", "harbour-bar"]);
  });

  it("stays the next leg's while the daily run is paused between two legs", () => {
    const storage = { [RUN.save]: parked(7), [DAILY.save]: dailyFile(dailyWith(2, 2)) };
    const game = open(memorySaveStorage(storage));
    expect(game.venue).toBe("ski-lodge");
    game.continueDaily();
    settle(game);
    game.stepUp?.();
    // At the oche a pause may lead to the title.
    game.pause?.();
    expect(rooms(game)).toEqual(["back-room", "ski-lodge"]);
    game.resume?.();
    winLeg(game);
    game.resultAction();
    expect(game.run()?.screen).toBe("shop");
    expect(rooms(game)).toEqual(["back-room", "harbour-bar"]);
    game.pause?.();
    expect(rooms(game)).toEqual(["back-room", "harbour-bar"]);
    game.resume?.();
    expect(rooms(game)).toEqual(["back-room", "harbour-bar"]);
  });

  it("is the unfinished daily run's at the title, and a new one's at the question", () => {
    const storage = memorySaveStorage({ [DAILY.save]: dailyFile(dailyWith(7, 2)) });
    const game = open(storage);
    const daily = game.nextVenue;
    expect(["back-room", "harbour-bar", null]).not.toContain(daily);
    expect(rooms(game)).toEqual(["back-room", daily]);
    // A new run of the other kind has its styles to get its own ready behind.
    game.newRun?.();
    expect(rooms(game)).toEqual(["back-room", "back-room"]);
    game.back?.();
    settle(game);
    game.startDaily();
    expect(rooms(game)).toEqual([daily, null]);
    settle(game);
    expect(rooms(game)).toEqual([daily, "back-room"]);
    // Where that one is on show, it is the title's, for the way back.
    const first = open(
      memorySaveStorage({ [RUN.save]: parked(3), [DAILY.save]: dailyFile(dailyWith(1, 2)) }),
    );
    first.startDaily();
    settle(first);
    expect(rooms(first)).toEqual(["back-room", "harbour-bar"]);
  });

  it("fits the board it will have, and is another one for a board of another size", () => {
    const ways = (day: number) => {
      const run = dailyWith(3, 2, `2026-12-${day}`);
      const storage = { [RUN.save]: parked(3), [DAILY.save]: dailyFile(run) };
      const clock = clockAt(20, day);
      const game = open(memorySaveStorage(storage), clock);
      const title = [...rooms(game), game.nextWidest];
      game.continueDaily();
      idle(game, 1000);
      game.chooseOpponent?.("safer");
      const { radius } = game.state.boards[0]?.geometry ?? { radius: 0 };
      loseRun(game);
      const over = [...rooms(game), game.nextWidest];
      // After midnight the button starts the new day's.
      clock.set(day + 1);
      return { title, radius, over, later: [...rooms(game), game.nextWidest] };
    };
    // The Old Pair's double is a wide one.
    expect(dailyStyle("2026-12-25")).toBe("old-pair");
    const old = ways(25);
    expect(old.radius).toBeGreaterThan(REGULATION.doubleOuter);
    expect(old.title).toEqual(["harbour-bar", "harbour-bar", old.radius]);
    // Another try's is next, rather than the title's, which would be this one with a smaller board.
    expect(old.over).toEqual(["harbour-bar", "back-room", old.radius]);
    // With the House Darts the title and the run share a room.
    expect(dailyStyle("2026-12-21")).toBe("house-darts");
    const house = ways(21);
    expect(house.title).toEqual(["harbour-bar", null, null]);
    expect(house.over).toEqual(["harbour-bar", "back-room", REGULATION.doubleOuter]);
    expect(dailyStyle("2026-12-22")).toBe("all-weathers");
    expect(house.later).toEqual(["harbour-bar", "back-room", expect.closeTo(170.6)]);
  });
});

it("saves the profile as the player quits, when that failed at the leg's end and at the pause", {
  timeout: 30_000,
}, () => {
  const storage = memorySaveStorage();
  const game = open(storage);
  startOther(game);
  const { write } = storage;
  storage.write = (name, content, haste) => {
    if (Object.values(PROFILE).includes(name)) throw new Error("EBUSY");
    write(name, content, haste);
  };
  winLeg(game);
  game.pause?.();
  // The run is saved with its leg, so it has nothing new, but the profile's file doesn't have the leg yet.
  const run = text(storage, RUN.save);
  expect(savedOther(storage).results).toHaveLength(1);
  expect(savedProfile(storage).totals.legsWon).toBe(0);
  storage.write = write;
  game.quitToMenu?.();
  // At once, before the title has taken a step.
  expect(game.run()?.screen).toBe("title");
  expect(savedProfile(storage).totals.legsWon).toBe(1);
  expect(text(storage, RUN.save)).toBe(run);
});

// Whole legs are played out, which takes a busy PC a while.
describe("the summary of a run that is over", { timeout: 30_000 }, () => {
  /** A ladder of one leg, so that a run can be won in a test. */
  const SHORT = {
    ...LADDER,
    venues: LADDER.venues.slice(0, 1),
    legs: LADDER.legs.slice(0, 1),
  };
  /** What a player's PC keeps, and the page they open on it. */
  function pc() {
    const saves = memorySaveStorage();
    const files = new Map<string, string>();
    const texts: TextStorage = {
      read: (name) => files.get(name) ?? null,
      write: (name, value) => void files.set(name, value),
    };
    const load = (page: RunPage | null = null): DailyGame =>
      createDailyGame("page", {
        page,
        storage: saves,
        settings: createSettingsStore({ storage: texts }),
        now: clockAt().now,
        ladder: SHORT,
      });
    return { saves, texts, load };
  }
  const start = (game: DailyGame, kind: "daily" | "other"): void => {
    if (kind === "daily") game.startDaily();
    else startOther(game);
  };
  /** Plays the only leg until its result card is up, and the run is over. */
  const playOut = (game: DailyGame, won: boolean): void => {
    if (won) winLeg(game);
    const playing = (): boolean => game.run()?.status === "playing";
    while (playing()) {
      stand(game, 1000);
      // The daily run has a spare leg. The result that ends a run stays on show.
      if (playing() && game.state.phase === "leg-over") game.resultAction();
    }
    // Past anything that holds a press on the result off.
    stand(game, 1000);
    expect(game.run()).toMatchObject({ screen: null, status: won ? "won" : "lost" });
  };
  const quit = (game: DailyGame): void => {
    game.pause?.();
    game.quitToMenu?.();
  };
  const cases = (["daily", "other"] as const).flatMap((kind) =>
    [true, false].map((won) => ({ kind, won, how: won ? "won" : "lost" })),
  );

  it.each(cases)("comes up once after a reload: $kind, $how", ({ kind, won }) => {
    const { saves, load } = pc();
    const game = load();
    start(game, kind);
    playOut(game, won);
    const seed = game.run()?.seed;
    const profile = savedProfile(saves);
    expect(profile.totals).toMatchObject({ runs: 1, runsWon: won ? 1 : 0 });

    const again = load();
    expect(again.run()).toMatchObject({ screen: "summary", seed, status: won ? "won" : "lost" });
    // It lists what the run earned, which isn't counted or announced again.
    expect(again.earnedShown).toBe(0);
    expect(again.hudRun()?.progress?.toasts).toEqual([]);
    expect(savedProfile(saves)).toEqual(profile);
    idle(again, SCREEN_GUARD_MS + STEP);
    again.quitToMenu?.();
    expect(again.run()?.screen).toBe("title");
    idle(again, 2000);
    expect(again.run()?.screen).toBe("title");

    const third = load();
    idle(third, 2000);
    expect(third.run()?.screen).toBe("title");
    expect(savedProfile(saves)).toEqual(profile);
  });

  it.each(cases)("comes before the title when the player quits: $kind, $how", ({ kind, won }) => {
    const { saves, load } = pc();
    const game = load();
    start(game, kind);
    playOut(game, won);
    const profile = savedProfile(saves);
    quit(game);
    expect(game.run()).toMatchObject({ screen: "summary", paused: false });
    expect(game.hudRun()?.progress?.toasts).toEqual([]);
    // The second click of a double click on Quit doesn't take it away again, or start another run.
    idle(game, 100);
    game.quitToMenu?.();
    game.newRun?.();
    expect(game.run()?.screen).toBe("summary");
    idle(game, SCREEN_GUARD_MS);
    game.quitToMenu?.();
    expect(game.run()?.screen).toBe("title");
    idle(game, 2000);
    expect(game.run()?.screen).toBe("title");
    expect(savedProfile(saves)).toEqual(profile);
    expect(load().run()?.screen).toBe("title");
  });

  it.each(cases.flatMap((one) => [true, false].map((leaves) => ({ ...one, leaves }))))(
    "isn't shown again after the player went there from the result: $kind, $how, and left: $leaves",
    ({ kind, won, leaves }) => {
      const { load } = pc();
      const game = load();
      start(game, kind);
      playOut(game, won);
      game.resultAction();
      expect(game.run()?.screen).toBe("summary");
      idle(game, SCREEN_GUARD_MS + STEP);
      if (leaves) game.quitToMenu?.();
      expect(load().run()?.screen).toBe("title");
    },
  );

  it.each(cases)("stays when Main menu gets a double click's second: $kind, $how", (one) => {
    const { load } = pc();
    const game = load();
    start(game, one.kind);
    playOut(game, one.won);
    game.resultAction();
    idle(game, 50);
    game.quitToMenu?.();
    expect(game.run()?.screen).toBe("summary");
    // Nor does it count as seen by that.
    expect(load().run()?.screen).toBe("summary");
    idle(game, SCREEN_GUARD_MS);
    game.quitToMenu?.();
    expect(game.run()?.screen).toBe("title");
  });

  it.each(cases)("comes up until it was really on show: $kind, $how", ({ kind, won }) => {
    const { load } = pc();
    const game = load();
    start(game, kind);
    playOut(game, won);
    // Starts that stop before a frame is drawn, or right after the first.
    for (const ms of [0, 0, STEP, 100]) {
      const again = load();
      expect(again.run()?.screen).toBe("summary");
      idle(again, ms);
    }
    idle(load(), SCREEN_GUARD_MS + STEP);
    expect(load().run()?.screen).toBe("title");
  });

  const waysOut: Record<string, (tab: DailyGame) => void> = {
    "Main menu": (tab) => tab.quitToMenu?.(),
    "New run and back": (tab) => {
      // The newer run is found and asked about, and going back leaves it on the title.
      tab.newRun?.();
      expect(tab.run()?.screen).toBe("confirm");
      idle(tab, SCREEN_GUARD_MS + STEP);
      tab.back?.();
      expect(tab.run()).toMatchObject({ screen: "title", canContinue: true });
      idle(tab, SCREEN_GUARD_MS + STEP);
    },
    "closing the tab": (tab) => tab.flush?.(),
  };
  it.each(
    // The tab opened on the summary, or went there from the last result.
    Object.keys(waysOut).flatMap((way) => ["opened", "played"].map((tab) => ({ way, tab }))),
  )(
    "never writes its run over a newer one from another tab: $way, in a tab that $tab",
    ({ way, tab: which }) => {
      const { saves, load } = pc();
      const first = load();
      startOther(first);
      playOut(first, false);
      const second = load();
      const [stays, plays] = which === "opened" ? [second, first] : [first, second];
      for (const tab of [first, second]) {
        if (tab === first) tab.resultAction();
        expect(tab.run()?.screen).toBe("summary");
        idle(tab, SCREEN_GUARD_MS + STEP);
      }
      plays.newRun?.();
      pickStyle(plays);
      toTitle(plays);
      const newer = text(saves, RUN.save);
      expect(savedOther(saves)).toMatchObject({ number: 2, status: "playing" });

      waysOut[way]?.(stays);
      expect(text(saves, RUN.save)).toBe(newer);
      expect(load().run()).toMatchObject({ screen: "title", canContinue: true });
    },
  );

  it("leaves the settings of a newer version as they are, though it was seen", () => {
    const { texts, load } = pc();
    const game = load();
    start(game, "other");
    playOut(game, false);
    const newer = JSON.stringify({ version: SETTINGS_VERSION + 1, volume: 11 });
    texts.write(SETTINGS_FILE, newer);
    const again = load();
    expect(again.run()?.screen).toBe("summary");
    idle(again, SCREEN_GUARD_MS + STEP);
    again.quitToMenu?.();
    expect(again.run()?.screen).toBe("title");
    expect(texts.read(SETTINGS_FILE)).toBe(newer);
  });

  it.each(["daily", "other"] as const)(
    "comes up instead of a new run that would replace a run which ended in another tab: %s",
    (kind) => {
      const { saves, load } = pc();
      const first = load();
      start(first, kind);
      const second = load();
      if (kind === "daily") second.startDaily();
      else second.newRun?.();
      expect(second.run()?.screen).toBe("confirm");
      playOut(first, false);
      const ended = file(saves, kind);
      idle(second, SCREEN_GUARD_MS + STEP);
      second.confirmNewRun?.();
      if (kind === "other") pickStyle(second);
      expect(second.run()).toMatchObject({ screen: "summary", status: "lost", number: 1 });
      expect(file(saves, kind)).toBe(ended);
    },
  );

  it.each(["daily", "other"] as const)(
    "doesn't come up in a tab when the player has seen it in another: %s",
    (kind) => {
      const { load } = pc();
      const first = load();
      start(first, kind);
      const second = load();
      playOut(first, false);
      first.resultAction();
      idle(first, SCREEN_GUARD_MS + STEP);
      // The run it still offers to continue is over by now.
      if (kind === "daily") second.continueDaily();
      else second.continueRun?.();
      expect(second.run()).toMatchObject({ screen: "title", canContinue: false });
      expect(second.daily()?.inPlay).toBeNull();
    },
  );

  /** A tab the player can switch away from, back to, and close. */
  function tabOn(load: (page: RunPage) => DailyGame) {
    const events = new EventTarget();
    let hidden = false;
    const see = (is: boolean): void => {
      hidden = is;
      if (is) events.dispatchEvent(new Event("blur"));
      events.dispatchEvent(new Event("visibilitychange"));
    };
    return {
      game: load({ events, hidden: () => hidden }),
      hide: () => see(true),
      show: () => see(false),
      close: () => events.dispatchEvent(new Event("pagehide")),
    };
  }
  type Tab = ReturnType<typeof tabOn>;
  const file = (saves: Storage, kind: "daily" | "other"): string =>
    text(saves, kind === "daily" ? DAILY.save : RUN.save);
  /** What the player does back in a tab that stands still over a leg's result. */
  const backAtResult: Record<string, (tab: Tab) => void> = {
    "Quit to menu": ({ game }) => game.quitToMenu?.(),
    "Resume, and to another tab": (tab) => {
      tab.game.resume?.();
      stand(tab.game, 1000);
      tab.hide();
    },
    "Resume, and close it": (tab) => {
      tab.game.resume?.();
      stand(tab.game, 1000);
      tab.close();
    },
    "Resume, and the settings": (tab) => {
      tab.game.resume?.();
      stand(tab.game, 1000);
      tab.game.settingsOver?.(true);
      tab.game.settingsOver?.(false);
      stand(tab.game, 1000);
      tab.close();
    },
    "close it": (tab) => tab.close(),
  };

  it.each(
    (["daily", "other"] as const).flatMap((kind) =>
      Object.keys(backAtResult).map((way) => ({ kind, way })),
    ),
  )("never goes over a newer run from the last result: $kind, $way", ({ kind, way }) => {
    const { saves, load } = pc();
    const tab = tabOn(load);
    start(tab.game, kind);
    playOut(tab.game, false);
    // Another tab shows its summary and starts the next run.
    tab.hide();
    const other = load();
    idle(other, SCREEN_GUARD_MS + STEP);
    if (kind === "daily") other.startDaily();
    else startOther(other);
    stand(other, 1000);
    other.flush?.();
    const newer = file(saves, kind);
    const saved = (kind === "daily" ? savedDaily : savedOther)(saves);
    expect(saved).toMatchObject({ number: 2, status: "playing" });

    tab.show();
    backAtResult[way]?.(tab);
    expect(file(saves, kind)).toBe(newer);
  });

  it.each(Object.keys(backAtResult))(
    "nor does a run that goes on, from a leg's result: %s",
    (way) => {
      const { saves, load } = pc();
      const tab = tabOn(load);
      tab.game.startDaily();
      while (tab.game.state.phase !== "leg-over") stand(tab.game, 1000);
      stand(tab.game, 1000);
      expect(tab.game.run()).toMatchObject({ screen: null, status: "playing" });
      tab.hide();
      const other = load();
      idle(other, SCREEN_GUARD_MS + STEP);
      other.continueDaily();
      if (other.state.phase === "leg-over") other.resultAction();
      stand(other, 5000);
      other.flush?.();
      const newer = file(saves, "daily");
      expect(decodeDailySave(newer, LADDER).leg).not.toBeNull();

      tab.show();
      backAtResult[way]?.(tab);
      expect(file(saves, "daily")).toBe(newer);
    },
  );

  it("nor does a paused leg, when the player quits it", () => {
    const { saves, load } = pc();
    const tab = tabOn(load);
    startOther(tab.game);
    stand(tab.game, 2000);
    tab.hide();
    const other = load();
    other.continueRun?.();
    stand(other, 9000);
    other.flush?.();
    const newer = file(saves, "other");
    tab.show();
    tab.game.quitToMenu?.();
    expect(tab.game.run()?.screen).toBe("title");
    expect(file(saves, "other")).toBe(newer);
  });

  it("is saved after all when that failed as the run ended", () => {
    const { saves, load } = pc();
    const game = load();
    startOther(game);
    const { write } = saves;
    saves.write = () => {
      throw new Error("EBUSY");
    };
    playOut(game, false);
    expect(savedOther(saves).status).toBe("playing");
    game.pause?.();
    saves.write = write;
    game.quitToMenu?.();
    expect(savedOther(saves).status).toBe("lost");
  });

  it.each(
    (["daily", "other"] as const).flatMap((kind) =>
      ["Main menu", "closing the tab"].map((way) => ({ kind, way })),
    ),
  )("saves its run after all when that failed as it ended: $kind, $way", ({ kind, way }) => {
    const { saves, load } = pc();
    const tab = tabOn(load);
    start(tab.game, kind);
    const { write } = saves;
    saves.write = () => {
      throw new Error("EBUSY");
    };
    playOut(tab.game, false);
    tab.game.resultAction();
    expect(tab.game.run()?.screen).toBe("summary");
    expect((kind === "daily" ? savedDaily : savedOther)(saves).status).toBe("playing");
    idle(tab.game, SCREEN_GUARD_MS + STEP);
    // The files can be written again, and the player leaves before the game has tried.
    saves.write = write;
    if (way === "Main menu") tab.game.quitToMenu?.();
    else tab.close();

    expect((kind === "daily" ? savedDaily : savedOther)(saves).status).toBe("lost");
    load();
    expect(savedProfile(saves).totals).toMatchObject({ runs: 1, runsLost: 1 });
  });

  it("comes up for each try at a day's run, also when two went the same way", () => {
    const { saves, load } = pc();
    const game = load();
    start(game, "daily");
    playOut(game, false);
    const { results } = savedDaily(saves);
    game.resultAction();
    idle(game, SCREEN_GUARD_MS + STEP);
    // Another try, from the summary, also lost without a dart. The game is closed at its last result.
    game.startDaily();
    playOut(game, false);
    expect(savedDaily(saves)).toMatchObject({ number: 2, results });
    expect(load().run()).toMatchObject({ screen: "summary", number: 2 });
  });

  it.each(["daily", "other"] as const)(
    "doesn't come up again with the run's real number: %s",
    (kind) => {
      const { saves, load } = pc();
      const old = runWith([legWon()], { number: 4 }, "old");
      saves.files.set(PROFILE.save, encodeProfile(count(old)));
      const { read } = saves;
      saves.read = (name) => {
        if (name.startsWith(PROFILE_SLOT)) throw new Error("EBUSY");
        return read(name);
      };
      const game = load();
      start(game, kind);
      playOut(game, false);
      game.resultAction();
      idle(game, SCREEN_GUARD_MS + STEP);
      expect(game.run()).toMatchObject({ screen: "summary", number: 1 });
      saves.read = read;
      const again = load();
      idle(again, SCREEN_GUARD_MS + STEP);
      expect(again.run()?.screen).toBe("title");
      const saved = (kind === "daily" ? savedDaily : savedOther)(saves);
      expect(saved).toMatchObject({ number: 5, provisional: false, status: "lost" });
      expect(load().run()?.screen).toBe("title");
    },
  );

  it("comes up once more after an update that notes it in another way", () => {
    const { texts, load } = pc();
    const before = load();
    start(before, "other");
    playOut(before, false);
    const settings = createSettingsStore({ storage: texts });
    settings.sawSummary("run", "0123abcd");
    settings.flush();
    const game = load();
    expect(game.run()?.screen).toBe("summary");
    idle(game, SCREEN_GUARD_MS + STEP);
    expect(load().run()?.screen).toBe("title");
  });

  it("comes up for both kinds of run, one after the other", () => {
    const { saves, load } = pc();
    const game = load();
    start(game, "other");
    playOut(game, true);
    const elsewhere = pc();
    const daily = elsewhere.load();
    start(daily, "daily");
    playOut(daily, false);
    saves.files.set(DAILY.save, text(elsewhere.saves, DAILY.save));

    const last = load();
    expect(last.run()).toMatchObject({ screen: "summary", status: "won", daily: null });
    idle(last, SCREEN_GUARD_MS + STEP);
    last.quitToMenu?.();
    idle(last, STEP);
    expect(last.run()).toMatchObject({ screen: "summary", status: "lost", daily: { day: DAY } });
    // The click that closed the first may have been a double click.
    last.quitToMenu?.();
    expect(last.run()?.screen).toBe("summary");
    idle(last, SCREEN_GUARD_MS + STEP);
    last.quitToMenu?.();
    idle(last, 1000);
    expect(last.run()?.screen).toBe("title");
    const reloaded = load();
    idle(reloaded, 1000);
    expect(reloaded.run()?.screen).toBe("title");
  });

  it("comes up once its file can be read, also when New run would have replaced it", () => {
    for (const pressed of [false, true]) {
      const { saves, load } = pc();
      const game = load();
      start(game, "other");
      playOut(game, false);
      const { read } = saves;
      saves.read = () => {
        throw new Error("EBUSY");
      };
      const held = load();
      idle(held, LOCKED_RETRY_MS + STEP);
      expect(held.run()?.screen).toBe("title");
      saves.read = read;
      if (pressed) held.newRun?.();
      else idle(held, LOCKED_RETRY_MS + STEP);
      expect(held.run()).toMatchObject({ screen: "summary", status: "lost" });
    }
  });

  it("isn't taken for that of the run started after it", () => {
    const { saves, load } = pc();
    const game = load();
    start(game, "other");
    playOut(game, false);
    quit(game);
    idle(game, SCREEN_GUARD_MS + STEP);
    game.newRun?.();
    pickStyle(game);
    toTitle(game);
    expect(load().run()).toMatchObject({ screen: "title", canContinue: true });
    game.continueRun?.();
    playOut(game, false);
    expect(savedProfile(saves).totals.runs).toBe(2);
    expect(load().run()).toMatchObject({ screen: "summary", number: 2 });
  });
});

describe("the daily run's files", () => {
  it("catch the profile up when the game stopped between the two saves, once", () => {
    const storage = memorySaveStorage({
      [DAILY.save]: dailyFile(dailyWith(3, 2)),
      [DAILY.backup]: dailyFile(dailyWith(5, 1)),
      [PROFILE.save]: encodeProfile(count(dailyWith(1, 1))),
    });
    for (let i = 0; i < 3; i++) {
      const best = { won: false, legs: 5, points: 750, eased: false };
      expect(open(storage).daily()?.today).toMatchObject({ tries: 2, best });
      expect(savedProfile(storage).totals).toMatchObject({ runs: 2, legsWon: 8 });
    }
  });

  it("start a daily run whole, wherever saving fails: no try and no score is lost or doubled", () => {
    const seen = new Set<number>();
    for (let failFrom = 0; failFrom < 10; failFrom++) {
      const storage = memorySaveStorage({
        [DAILY.save]: dailyFile(dailyWith(2, 1)),
        [RUN.save]: otherFile(runWith([legWon()], { number: 2 }, "parked")),
      });
      const game = open(storage);
      const { write } = storage;
      let writes = 0;
      storage.write = (name, content) => {
        if (writes++ >= failFrom) throw new Error("EPERM");
        write(name, content);
      };
      game.startDaily();
      idle(game, SCREEN_GUARD_MS + STEP);
      game.confirmNewRun?.();
      // The game stops there, and starts again with files it can write.
      storage.write = write;
      const again = open(storage);
      const { number } = savedDaily(storage);
      seen.add(number);
      const at = `${failFrom} writes`;
      expect(again.daily()?.today, at).toMatchObject({
        tries: number === 1 ? 1 : 2,
        best: { legs: 2 },
      });
      expect(savedProfile(storage).totals.runs, at).toBe(number === 1 ? 2 : 3);
      expect(savedOther(storage), at).toMatchObject({ number: 2, seed: "parked" });
    }
    expect(seen).toEqual(new Set([1, 3]));
  });

  it("fall back to the backup, keep a copy of the damaged one, and leave the other run alone", () => {
    const other = otherFile(runWith([legWon()], { number: 1 }, "parked"));
    const [older, damaged] = [dailyFile(dailyWith(2, 2)), `${dailyFile(dailyWith(3, 2))} `];
    const broken = damaged.replace('"eased":false', '"eased":true');
    const storage = memorySaveStorage({
      [RUN.save]: other,
      [DAILY.save]: broken,
      [DAILY.backup]: older,
      [PROFILE.save]: encodeProfile(
        count(runWith([legWon()], { number: 1 }, "parked"), dailyWith(3, 2)),
      ),
    });
    const game = open(storage);
    expect(game.daily()).toMatchObject({
      ...{ loaded: "loaded", notice: "backup", inPlay: { day: DAY } },
      // What the lost save had reached is still the day's best.
      today: { tries: 1, best: { legs: 3 } },
    });
    expect(game.run()).toMatchObject({ notice: null, canContinue: true });
    expect(text(storage, DAILY.corrupt[0] ?? "")).toBe(broken);
    expect(text(storage, DAILY.backup)).toBe(older);
    expect(text(storage, RUN.save)).toBe(other);
    game.continueDaily();
    expect(game.run()).toMatchObject({ number: 2, daily: { day: DAY } });
  });

  it.each([
    ["not JSON", "{"],
    ["the other run's file", otherFile(runWith([], {}, dailySeed(DAY)))],
    ["nothing", ""],
  ])("start afresh from %s, with a copy kept", (_, content) => {
    const storage = memorySaveStorage({ [DAILY.save]: content });
    const game = open(storage);
    expect(game.daily()).toMatchObject({
      loaded: "unreadable",
      notice: "unreadable",
      inPlay: null,
    });
    expect(text(storage, DAILY.corrupt[0] ?? "none")).toBe(content);
    game.startDaily();
    expect(game.run()).toMatchObject({ screen: null, daily: { day: DAY } });
    expect(savedDaily(storage).daily?.day).toBe(DAY);
  });

  it("don't let a daily run into the other run's slot", () => {
    const daily = dailyFile(dailyWith(1, 1));
    const storage = memorySaveStorage({ [RUN.save]: daily });
    expect(createRunGame("page", { storage }).run()).toMatchObject({
      ...{ notice: "unreadable", canContinue: false },
    });
    expect(text(storage, RUN.corrupt[0] ?? "")).toBe(daily);
  });

  it("are left alone when they are from a newer game, and the other run is still saved", () => {
    const newer = sealed(DAILY_FORMAT, 2, { more: true });
    const storage = memorySaveStorage({ [DAILY.save]: newer });
    const game = open(storage);
    expect(game.daily()).toMatchObject({ loaded: "newer", unsaved: "newer", inPlay: null });
    game.startDaily();
    stand(game, 2000);
    toTitle(game);
    expect(text(storage, DAILY.save)).toBe(newer);
    startOther(game);
    expect(savedOther(storage).status).toBe("playing");
  });

  it("are read once another program lets go of them, and nothing is written over them until then", () => {
    const saved = dailyFile(dailyWith(2, 1));
    const storage = memorySaveStorage({ [DAILY.save]: saved });
    const { read } = storage;
    storage.read = (name) => {
      if (name === DAILY.save) throw new Error("EBUSY");
      return read(name);
    };
    const game = open(storage);
    expect(game.daily()).toMatchObject({ loaded: "locked", unsaved: "locked", notice: "locked" });
    startOther(game);
    expect(savedOther(storage).number).toBe(1);
    toTitle(game);
    storage.read = read;
    idle(game, LOCKED_RETRY_MS + STEP);
    // Another run got its number meanwhile, so it has the next.
    expect(game.daily()).toMatchObject({ loaded: "loaded", inPlay: { day: DAY }, notice: null });
    expect(savedDaily(storage)).toMatchObject({ number: 2, leg: 2 });
    expect(savedProfile(storage)).toMatchObject({
      totals: { runs: 2, legsWon: 2 },
      daily: { days: [{ tries: 1, best: { legs: 2 } }] },
    });
  });

  it("are saved again at the title when that failed, and the profile waits while they are played", () => {
    const storage = memorySaveStorage();
    const game = open(storage);
    startOther(game);
    toTitle(game);
    const { write } = storage;
    let held = true;
    storage.write = (name, content) => {
      if (held && name.startsWith(DAILY_SLOT)) throw new Error("EPERM");
      write(name, content);
    };
    game.startDaily();
    stand(game, 3000);
    toTitle(game);
    idle(game, PROFILE_RETRY_MS + STEP);
    expect(storage.files.has(DAILY.save)).toBe(false);
    expect(savedProfile(storage).daily.days).toEqual([]);
    held = false;
    idle(game, 10 * SAVE_RETRY_MS + 1000);
    expect(savedDaily(storage).number).toBe(2);
    expect(savedProfile(storage).daily.days).toMatchObject([{ day: DAY, tries: 1 }]);
  });

  it.each([
    ["daily run's", DAILY_SLOT],
    ["other run's", RUN_SLOT],
  ])("don't keep what is played besides from being saved: the %s can't be written", (_, slot) => {
    const storage = memorySaveStorage();
    const { write } = storage;
    storage.write = (name, content) => {
      if (name.startsWith(slot)) throw new Error("EPERM");
      write(name, content);
    };
    const game = open(storage);
    const startDaily = (): void => {
      game.startDaily();
      idle(game, SCREEN_GUARD_MS + STEP);
      game.confirmNewRun?.();
    };
    const [fails, works] =
      slot === DAILY_SLOT
        ? [startDaily, () => startOther(game)]
        : [() => startOther(game), startDaily];
    // It is left behind, and tried again all the while.
    fails();
    stand(game, 1000);
    toTitle(game);
    works();
    loseRun(game);
    game.quitToMenu?.();
    idle(game, 2 * PROFILE_RETRY_MS);
    expect(storage.files.has(slotFiles(slot).save)).toBe(false);
    // The game stops here, and starts again.
    const { totals } = savedProfile(storage);
    expect(totals).toMatchObject({ runs: 2, runsLost: 1 });
    expect(open(storage).daily()?.today).toMatchObject({ tries: 1 });
    expect(savedProfile(storage).totals).toEqual(totals);
  });

  it("hold the profile back while they may bring back a run with a stand-in number", () => {
    const before = count(runWith([legWon()], { number: 1 }, "old"));
    const standIn = { ...dailyWith(2, 1), provisional: true };
    const storage = memorySaveStorage({
      [PROFILE.save]: encodeProfile(before),
      [DAILY.save]: dailyFile(standIn),
    });
    const { write } = storage;
    let held = true;
    storage.write = (name, content) => {
      if (held && name.startsWith(DAILY_SLOT)) throw new Error("EPERM");
      write(name, content);
    };
    const game = open(storage);
    startOther(game);
    toTitle(game);
    expect(savedDaily(storage).provisional).toBe(true);
    expect(savedProfile(storage)).toEqual(before);
    held = false;
    idle(game, 10 * SAVE_RETRY_MS + 1000);
    const { totals } = savedProfile(storage);
    expect(totals).toMatchObject({ runs: 3, legsWon: 3 });
    open(storage);
    expect(savedProfile(storage).totals).toEqual(totals);
  });

  it("are saved as the page is left, whichever run is on", () => {
    const events = new EventTarget();
    const storage = memorySaveStorage();
    const game = open(storage, clockAt(), { events, hidden: () => false });
    game.startDaily();
    stand(game, 100);
    const before = text(storage, DAILY.save);
    events.dispatchEvent(new Event("pagehide"));
    expect(text(storage, DAILY.save)).not.toBe(before);
    events.dispatchEvent(new Event("blur"));
    expect(game.paused).toBe(true);
    game.dispose?.();
  });
});

describe("runs started while the profile's file is held", () => {
  it("both get numbers of their own once it is read, and are saved with them before it is", () => {
    const before = count(...[1, 2, 3].map((n) => runWith([legWon()], { number: n }, `old-${n}`)));
    const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(before) });
    const { read, write } = storage;
    storage.read = (name) => {
      if (name === PROFILE.save) throw new Error("EBUSY");
      return read(name);
    };
    const game = open(storage);
    startOther(game);
    toTitle(game);
    game.startDaily();
    loseRun(game);
    game.newRun?.();
    stand(game, 200);
    toTitle(game);
    expect(savedOther(storage).provisional).toBe(true);
    expect(savedDaily(storage).provisional).toBe(true);
    const order: string[] = [];
    storage.write = (name, content) => {
      if (!name.includes(".")) order.push(name);
      write(name, content);
    };
    storage.read = read;
    idle(game, PROFILE_RETRY_MS + STEP);
    expect(order.at(-1)).toBe(PROFILE.save);
    expect(new Set(order)).toEqual(new Set([RUN.save, DAILY.save, PROFILE.save]));
    const profile = savedProfile(storage);
    expect(profile.totals).toMatchObject({ runs: 6, legsWon: 3 });
    expect(profile.daily.days).toMatchObject([{ day: DAY, tries: 2, best: { legs: 0 } }]);
    const [other, daily] = [savedOther(storage), savedDaily(storage)];
    expect([other.provisional, daily.provisional]).toEqual([false, false]);
    expect(new Set([other.number, daily.number]).size).toBe(2);
    expect(profile.counted.runs.at(-1)?.run).toBe(other.number);
    expect(profile.daily.counted.runs.at(-1)?.run).toBe(daily.number);
    // Loaded again, none of them counts once more.
    open(storage);
    expect(savedProfile(storage)).toEqual(profile);
  });

  it("get them too when starting the daily run is what reads it", () => {
    const before = count(runWith([legWon()], { number: 1 }, "old"));
    const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(before) });
    const { read, write } = storage;
    storage.read = (name) => {
      if (name === PROFILE.save) throw new Error("EBUSY");
      return read(name);
    };
    const game = open(storage);
    startOther(game);
    toTitle(game);
    expect(savedOther(storage).provisional).toBe(true);
    storage.read = read;
    // The run that waits is saved with its number before the profile is, which has counted it.
    const seen: boolean[] = [];
    storage.write = (name, content) => {
      if (name === PROFILE.save) seen.push(savedOther(storage).provisional);
      write(name, content);
    };
    game.startDaily();
    expect(seen.length).toBeGreaterThan(0);
    expect(seen).not.toContain(true);
    expect(savedOther(storage)).toMatchObject({ number: 2, provisional: false });
    expect(savedDaily(storage)).toMatchObject({ number: 3, provisional: false });
    const { totals } = savedProfile(storage);
    expect(totals.runs).toBe(3);
    open(storage);
    expect(savedProfile(storage).totals).toEqual(totals);
  });

  /** Starts a run, over the one there is if need be, once the summary of one that is over was up. */
  function start(game: DailyGame, daily: boolean): void {
    if (game.run()?.screen === "summary") {
      idle(game, SCREEN_GUARD_MS + STEP);
      toTitle(game);
    }
    if (daily) game.startDaily();
    else startOther(game);
    if (game.run()?.screen !== "confirm") return;
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
  }
  /**
   * Two tabs. The first can't read the profile, nor use any file in `held`, and stands at the result its run
   * is over with. What `before` holds can't be saved since the run started. The second has a newer run.
   */
  function twoTabs(daily: boolean, before: (held: Set<string>) => void) {
    const storage = memorySaveStorage();
    const held = new Set([PROFILE_SLOT]);
    const check = (name: string): void => {
      if (held.has(name.startsWith(PROFILE_SLOT) ? PROFILE_SLOT : name)) throw new Error("EBUSY");
    };
    const events = new EventTarget();
    let hidden = false;
    let looks = 0;
    const files = {
      ...storage,
      read: (name: string) => {
        if (name === (daily ? DAILY : RUN).save) looks++;
        check(name);
        return storage.read(name);
      },
      write: (name: string, content: string) => {
        check(name);
        storage.write(name, content);
      },
    };
    const first = open(files, clockAt(), { events, hidden: () => hidden });
    start(first, daily);
    before(held);
    for (let i = 0; i < 9000 && first.run()?.status === "playing"; i++) {
      if (first.state.phase === "leg-over") first.resultAction();
      stand(first, 1000);
    }
    expect(first.run()).toMatchObject({ screen: null, status: "lost" });
    const second = open(storage);
    start(second, daily);
    expect(second.run()).toMatchObject({ screen: null, status: "playing" });
    const close = (): void => void events.dispatchEvent(new Event("pagehide"));
    const hide = (): void => {
      hidden = true;
      events.dispatchEvent(new Event("visibilitychange"));
    };
    /** How often the first has read its run's file. */
    const read = (): number => looks;
    return { storage, first, held, second, close, hide, read };
  }
  /** Quits from the last result, which leads to the summary first. */
  function toSummaryAndTitle(game: DailyGame): void {
    game.pause?.();
    game.quitToMenu?.();
    expect(game.run()?.screen).toBe("summary");
    idle(game, SCREEN_GUARD_MS + STEP);
    toTitle(game);
  }

  it.each(
    [true, false].flatMap((daily) =>
      ["closes it", "switches tabs", "goes to the menu"].map((way) => ({ daily, way })),
    ),
  )(
    "leave another tab's run alone when the player resumes and $way, the profile still held (daily: $daily)",
    ({ daily, way }) => {
      const { storage, first, second, close, hide } = twoTabs(daily, () => {});
      second.dispose?.();
      const slot = (daily ? DAILY : RUN).save;
      const file = text(storage, slot);
      first.pause?.();
      first.resume?.();
      stand(first, 200);
      if (way === "closes it") close();
      else if (way === "switches tabs") hide();
      else {
        first.resultAction();
        idle(first, SCREEN_GUARD_MS + STEP);
        toTitle(first);
      }
      expect(text(storage, slot)).toBe(file);
    },
  );

  // The profile is read again at the summary, or because the run of the other kind starts.
  it.each([
    [true, false],
    [true, true],
    [false, false],
    [false, true],
  ])(
    "leave another tab's run alone when they were over before (daily: %s, starts the other: %s)",
    (daily, goesOn) => {
      const storage = memorySaveStorage();
      let held = true;
      const first = open({
        ...storage,
        read: (name) => {
          if (held && name.startsWith(PROFILE_SLOT)) throw new Error("EBUSY");
          return storage.read(name);
        },
      });
      start(first, daily);
      loseRun(first);
      const over = first.run()?.id;
      const second = open(storage);
      start(second, daily);
      const theirs = second.run()?.id;
      expect(theirs).not.toBe(over);
      const slot = (daily ? DAILY : RUN).save;
      const file = text(storage, slot);
      if (goesOn) toTitle(first);
      held = false;
      if (goesOn) start(first, !daily);
      else idle(first, PROFILE_RETRY_MS + 2 * STEP);
      first.flush();
      expect(text(storage, slot)).toBe(file);
      expect((daily ? savedDaily : savedOther)(storage).id).toBe(theirs);
      expect(first.run()).toMatchObject({ saved: { ok: true } });
      const { totals, counted, daily: days } = savedProfile(storage);
      expect(totals).toMatchObject({ runs: goesOn ? 3 : 2, runsLost: 1 });
      const all = [...counted.runs, ...days.counted.runs];
      expect(all.filter((r) => r.id === over || r.id === theirs)).toHaveLength(2);
      expect(new Set(all.map((r) => r.run)).size).toBe(all.length);
    },
  );

  it.each([true, false])(
    "leave another tab's run alone at the last result, and as the player quits (daily: %s)",
    (daily) => {
      const { storage, first, held, second } = twoTabs(daily, () => {});
      const theirs = second.run()?.id;
      const file = text(storage, (daily ? DAILY : RUN).save);
      held.clear();
      stand(first, PROFILE_RETRY_MS + 2 * STEP);
      expect(first.run()).toMatchObject({ screen: null, status: "lost" });
      toSummaryAndTitle(first);
      expect(text(storage, (daily ? DAILY : RUN).save)).toBe(file);
      expect((daily ? savedDaily : savedOther)(storage).id).toBe(theirs);
      expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 1 });
    },
  );

  it.each([true, false])(
    "leave it alone too when saving how they ended had failed (daily: %s)",
    (daily) => {
      const slot = daily ? DAILY : RUN;
      const { storage, first, held, second, close, read } = twoTabs(daily, (held) =>
        held.add(slot.save),
      );
      const file = text(storage, slot.save);
      expect((daily ? savedDaily : savedOther)(storage).id).toBe(second.run()?.id);
      held.clear();
      stand(first, PROFILE_RETRY_MS + 2 * STEP);
      toSummaryAndTitle(first);
      // It isn't tried again.
      const looks = read();
      close();
      expect(read()).toBe(looks);
      expect(text(storage, slot.save)).toBe(file);
      expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 1 });
    },
  );

  it.each(
    [true, false].flatMap((daily) =>
      ["before", "after"].flatMap((opens) =>
        ["stays open", "closes"].map((then) => ({ daily, opens, then })),
      ),
    ),
  )(
    "never go over another tab's run (daily: $daily), opened $opens this one, which $then",
    ({ daily, opens, then }) => {
      const storage = memorySaveStorage();
      const { read } = storage;
      let held = true;
      storage.read = (name) => {
        if (held && name.startsWith(PROFILE_SLOT)) throw new Error("EBUSY");
        return read(name);
      };
      const step = (game: DailyGame): void => {
        if (game.state.phase === "leg-over") game.resultAction();
        stand(game, STEP);
      };
      // How long the run takes to be lost.
      let steps = 0;
      const twin = open(memorySaveStorage());
      start(twin, daily);
      for (; twin.run()?.status === "playing"; steps++) step(twin);

      const before = opens === "before" ? open(storage) : null;
      const events = new EventTarget();
      const first = open(storage, clockAt(), { events, hidden: () => false });
      start(first, daily);
      for (let i = 0; i < steps - 5; i++) step(first);
      const played = (daily ? savedDaily : savedOther)(storage);
      expect(played).toMatchObject({ id: first.run()?.id, status: "playing", provisional: true });
      // The other tab's run is in the file and in its backup by the time this one is over.
      const second = before ?? open(storage);
      start(second, daily);
      stand(second, 30_000);
      const theirs = second.run()?.id;
      second.dispose?.();
      const slot = daily ? DAILY : RUN;
      const files = [slot.save, slot.backup].map((name) => text(storage, name));
      for (let i = 0; i < 10; i++) stand(first, STEP);
      expect(first.run()?.status).toBe("lost");

      if (then === "closes") events.dispatchEvent(new Event("pagehide"));
      else stand(first, 2 * PROFILE_RETRY_MS);
      expect([slot.save, slot.backup].map((name) => text(storage, name))).toEqual(files);
      held = false;
      if (then === "stays open") {
        stand(first, PROFILE_RETRY_MS + 2 * STEP);
        expect(text(storage, slot.save)).toBe(files[0]);
        const { totals } = twin.run()?.profile ?? {};
        expect(savedProfile(storage).totals).toEqual(totals);
      }
      first.dispose?.();
      const next = open(storage);
      idle(next, 1000);
      expect((daily ? savedDaily : savedOther)(storage).id).toBe(theirs);
      // What only the closed tab knew is gone with it.
      const { runs, runsLost } = savedProfile(storage).totals;
      expect({ runs, runsLost }).toEqual(
        then === "closes" ? { runs: 1, runsLost: 0 } : { runs: 2, runsLost: 1 },
      );
    },
  );

  it("are counted as soon as their file can be written, with the player at the title", () => {
    const storage = memorySaveStorage();
    const { read, write } = storage;
    storage.read = (name) => {
      if (name.startsWith(PROFILE_SLOT)) throw new Error("EBUSY");
      return read(name);
    };
    storage.write = (name, content) => {
      if (name.startsWith(DAILY_SLOT)) throw new Error("EPERM");
      write(name, content);
    };
    const game = open(storage);
    for (let i = 0; i < 2; i++) {
      start(game, true);
      stand(game, 200);
      toTitle(game);
    }
    Object.assign(storage, { read, write });
    idle(game, 3 * PROFILE_RETRY_MS);
    const { totals, daily } = savedProfile(storage);
    expect(totals.runs).toBe(2);
    expect(daily.days).toMatchObject([{ day: DAY, tries: 2 }]);
  });

  it.each([true, false])(
    "are counted though their file can't be read once another tab's run has it (daily: %s)",
    (daily) => {
      const slot = daily ? DAILY : RUN;
      const { storage, first, held, second, close } = twoTabs(daily, (held) => held.add(slot.save));
      second.dispose?.();
      // The save of the end is tried again, and leaves the other run alone. The profile is still held.
      held.delete(slot.save);
      first.flush();
      expect(first.run()?.saved).toEqual({ ok: true });
      held.add(slot.save);
      held.delete(PROFILE_SLOT);
      stand(first, 5 * PROFILE_RETRY_MS);
      close();
      expect(savedProfile(storage).totals).toMatchObject({ runsLost: 1 });
    },
  );

  it.each([true, false])(
    "leave another tab's run alone when the first look at their file fails (daily: %s)",
    (daily) => {
      const slot = daily ? DAILY : RUN;
      const { storage, first, held } = twoTabs(daily, (held) => held.add(slot.save));
      const file = text(storage, slot.save);
      held.delete(slot.save);
      const { get } = storage.files;
      let fails = 1;
      storage.files.get = (name) => {
        if (name === slot.save && fails-- > 0) throw new Error("EBUSY");
        return get.call(storage.files, name);
      };
      toSummaryAndTitle(first);
      idle(first, 3 * SAVE_RETRY_MS);
      expect(fails).toBeLessThan(0);
      expect(text(storage, slot.save)).toBe(file);
    },
  );

  it.each([true, false])(
    "leave another tab's run alone in the backup when its save is damaged (daily: %s)",
    (daily) => {
      const slot = daily ? DAILY : RUN;
      const { storage, first, held, second } = twoTabs(daily, (held) => held.add(slot.save));
      const theirs = second.run()?.id;
      stand(second, 30_000);
      second.dispose?.();
      storage.files.set(slot.save, "{");
      held.clear();
      stand(first, PROFILE_RETRY_MS + 2 * STEP);
      toSummaryAndTitle(first);
      expect(text(storage, slot.save)).toBe("{");
      expect(savedProfile(storage).totals).toMatchObject({ runs: 2, runsLost: 1 });
      const saved = open(storage);
      expect((daily ? saved.daily()?.inPlay : saved.run()?.id) ?? null).not.toBeNull();
      const backup = text(storage, slot.backup);
      const { run } = (daily ? decodeDailySave : decodeRunSave)(backup, LADDER);
      expect(run.id).toBe(theirs);
    },
  );

  it.each([true, false])(
    "are counted when a newer game has written their file, which can't be read as they end (daily: %s)",
    (daily) => {
      const slot = daily ? DAILY : RUN;
      const newer = daily
        ? sealed(DAILY_FORMAT, 2, { more: true })
        : sealed(SAVE_FORMAT, SAVE_VERSION + 1, { more: true });
      const storage = memorySaveStorage();
      const events = new EventTarget();
      const game = open(storage, clockAt(), { events, hidden: () => false });
      start(game, daily);
      storage.files.set(slot.save, newer);
      stand(game, 30_000);
      expect(game.run()).toMatchObject({ status: "playing", notice: "newer" });
      const { read } = storage;
      storage.read = (name) => {
        if (name === slot.save) throw new Error("EBUSY");
        return read(name);
      };
      for (let i = 0; i < 9000 && game.run()?.status === "playing"; i++) {
        if (game.state.phase === "leg-over") game.resultAction();
        stand(game, 1000);
      }
      events.dispatchEvent(new Event("pagehide"));
      expect(savedProfile(storage).totals).toMatchObject({ runs: 1, runsLost: 1 });
      expect(text(storage, slot.save)).toBe(newer);
    },
  );

  it.each([true, false])(
    "keep their file when the backup has a run from before the page opened (daily: %s)",
    (daily) => {
      const slot = daily ? DAILY : RUN;
      const storage = memorySaveStorage();
      const before = open(storage);
      start(before, daily);
      stand(before, 200);
      toTitle(before);
      const left = text(storage, slot.save);
      start(before, daily);
      toTitle(before);
      before.dispose?.();
      storage.files.set(slot.backup, left);
      const { id } = (daily ? savedDaily : savedOther)(storage);

      const { write } = storage;
      storage.write = (name, content) => {
        if (name === slot.save) throw new Error("EPERM");
        write(name, content);
      };
      const game = open(storage);
      if (daily) game.continueDaily();
      else game.continueRun?.();
      storage.files.set(slot.save, "{");
      loseRun(game);
      expect(game.run()?.id).toBe(id);
      storage.write = write;
      idle(game, 3 * SAVE_RETRY_MS);
      game.flush();
      expect((daily ? savedDaily : savedOther)(storage)).toMatchObject({ id, status: "lost" });
    },
  );

  it("have a number after the other run's, though the profile doesn't know that one", () => {
    const old = runWith([legWon()], { number: 4 }, "old");
    const parked = runWith([legWon()], { number: 5 }, "parked");
    const storage = memorySaveStorage({
      [PROFILE.save]: encodeProfile(count(old, parked)),
      [RUN.save]: otherFile(parked),
    });
    const game = open(storage);
    // Something puts an older profile back while the game is open.
    storage.files.set(PROFILE.save, encodeProfile(count(old)));
    game.startDaily();
    expect(savedDaily(storage).number).toBe(6);
  });

  it("don't make a run of what is only on show behind the title", () => {
    const before = count(runWith([legWon()], { number: 1 }, "old"));
    const storage = memorySaveStorage({ [PROFILE.save]: encodeProfile(before) });
    const { read } = storage;
    storage.read = (name) => {
      if (name === PROFILE.save) throw new Error("EBUSY");
      return read(name);
    };
    const game = open(storage);
    storage.read = read;
    idle(game, PROFILE_RETRY_MS + STEP);
    expect(game.run()?.profile?.totals.runs).toBe(1);
    expect([...storage.files.keys()]).toEqual([PROFILE.save]);
  });
});

describe("a save that failed and is tried again", () => {
  type Kind = "daily" | "other";
  const kinds = ["daily", "other"] as const;
  const slotOf = (kind: Kind) => (kind === "daily" ? DAILY : RUN);
  const savedOf = (kind: Kind, storage: Storage): RunState =>
    (kind === "daily" ? savedDaily : savedOther)(storage);
  function start(game: DailyGame, kind: Kind): void {
    if (kind === "daily") game.startDaily();
    else startOther(game);
    if (game.run()?.screen !== "confirm") return;
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
  }
  const goOn = (game: DailyGame, kind: Kind): void => {
    if (kind === "daily") game.continueDaily();
    else game.continueRun?.();
    expect(game.run()).toMatchObject({ screen: null, status: "playing" });
  };
  const unsaved = (kind: Kind, game: DailyGame) =>
    kind === "daily" ? game.daily()?.unsaved : game.hudRun()?.unsaved;
  /**
   * A tab whose last save failed, paused. Nothing in `failing` can be written by it, or, with `reads`, read
   * by it either. What is in `held` can't be read by it in any case.
   */
  function failed(kind: Kind, reads = false) {
    const storage = memorySaveStorage();
    const failing = new Set<string>();
    const held = new Set<string>();
    const check = (name: string): void => {
      if (failing.has(name.replace(".backup", ""))) throw new Error("EBUSY");
    };
    const files: Storage = {
      ...storage,
      read: (name) => {
        if (held.has(name)) throw new Error("EBUSY");
        if (reads) check(name);
        return storage.read(name);
      },
      write: (name, content) => {
        check(name);
        storage.write(name, content);
      },
    };
    const events = new EventTarget();
    const tab = open(files, clockAt(), { events, hidden: () => false });
    start(tab, kind);
    stand(tab, 2000);
    failing.add(slotOf(kind).save);
    stand(tab, 3000);
    tab.pause?.();
    expect(tab.run()).toMatchObject({ paused: true, saved: { ok: false, reason: "storage" } });
    expect(unsaved(kind, tab)).toBe("storage");
    const close = () => events.dispatchEvent(new Event("pagehide"));
    /** Resumes while the file can't be read, so the tab can't know that another one has written it. */
    const resumeBlind = (): void => {
      held.add(slotOf(kind).save);
      tab.resume?.();
      held.clear();
      expect(tab.run()).toMatchObject({ screen: null, paused: false });
    };
    return { storage, failing, tab, close, resumeBlind };
  }

  beforeEach(() => void vi.useFakeTimers());
  afterEach(() => void vi.useRealTimers());

  /** What the player does in the tab, which plays nothing. `free` lets go of the file. */
  const ways: Record<string, (tab: DailyGame, free: () => void, close: () => void) => void> = {
    "stays paused": (_, free) => {
      free();
      vi.advanceTimersByTime(3 * AIMING_SAVE_MS);
    },
    quits: (tab, free) => {
      free();
      tab.quitToMenu?.();
    },
    "waits at the title": (tab, free) => {
      tab.quitToMenu?.();
      free();
      idle(tab, 3 * AIMING_SAVE_MS);
    },
    "closes it": (_, free, close) => {
      free();
      close();
    },
    // The title goes away with it, and nothing of it is left to try again.
    "goes to the career": (tab, free) => {
      tab.quitToMenu?.();
      free();
      tab.leave(waitBudget(SAVE_WAIT_MS));
      tab.dispose?.();
    },
  };
  const all = kinds.flatMap((kind) =>
    Object.keys(ways).flatMap((way) =>
      [true, false].flatMap((same) => [true, false].map((reads) => ({ kind, way, same, reads }))),
    ),
  );
  it.each(all)(
    "never goes over what another tab saved since: $kind, the player $way (same run: $same, reads fail: $reads)",
    ({ kind, way, same, reads }) => {
      const { storage, failing, tab, close } = failed(kind, reads);
      const mine = tab.run()?.id;
      const other = open(storage);
      if (same) goOn(other, kind);
      else start(other, kind);
      stand(other, 9000);
      other.flush();
      const slot = slotOf(kind);
      const files = [slot.save, slot.backup].map((name) => text(storage, name));
      expect(savedOf(kind, storage).id === mine).toBe(same);

      ways[way]?.(tab, () => failing.clear(), close);
      expect([slot.save, slot.backup].map((name) => text(storage, name))).toEqual(files);
      expect(unsaved(kind, tab)).toBeNull();
      expect(savedProfile(storage).totals.runs).toBe(same ? 1 : 2);
      if (way === "closes it" || way === "goes to the career") return;
      // The tab offers the other's run by then.
      if (tab.run()?.screen !== "title") tab.quitToMenu?.();
      idle(tab, SCREEN_GUARD_MS + STEP);
      goOn(tab, kind);
      expect(tab.run()?.id).toBe(other.run()?.id);
      expect(tab.state.match).toEqual(other.state.match);
    },
  );

  it.each(kinds.flatMap((kind) => Object.keys(ways).map((way) => ({ kind, way }))))(
    "is made after all when nobody else saved: $kind, the player $way",
    ({ kind, way }) => {
      const { storage, failing, tab, close } = failed(kind);
      const mine = tab.run()?.id;
      const before = text(storage, slotOf(kind).save);
      ways[way]?.(tab, () => failing.clear(), close);
      expect(unsaved(kind, tab)).toBeNull();
      const after = text(storage, slotOf(kind).save);
      expect(after).not.toBe(before);
      expect(savedOf(kind, storage).id).toBe(mine);
    },
  );

  it.each(["written", "read"])(
    "counts every run on the way to the career, when the profile couldn't be %s until then",
    (what) => {
      const storage = memorySaveStorage();
      let failing = true;
      const check = (name: string): void => {
        if (failing && name.startsWith(PROFILE_SLOT)) throw new Error("EBUSY");
      };
      const files: Storage = {
        ...storage,
        read: (name) => {
          if (what === "read") check(name);
          return storage.read(name);
        },
        write: (name, content) => {
          check(name);
          storage.write(name, content);
        },
      };
      const game = open(files);
      // The saved run and its backup would be counted by the next title. The first one is only known here.
      for (let runs = 0; runs < 3; runs++) {
        startOther(game);
        loseRun(game);
      }
      game.quitToMenu?.();
      expect(game.run()?.screen).toBe("title");
      failing = false;
      game.leave(waitBudget(SAVE_WAIT_MS));
      game.dispose?.();
      expect(savedProfile(storage).totals).toMatchObject({ runs: 3, runsLost: 3 });
      open(storage);
      expect(savedProfile(storage).totals.runs).toBe(3);
    },
  );

  /**
   * A tab in play, and another one that has gone on with its run, or started one of its own, and closed. From
   * then on the first can't write the run's file, and with `reads` it can't read it either.
   */
  function overtaken(kind: Kind, same: boolean, reads = false) {
    const storage = memorySaveStorage();
    let failing = false;
    const files: Storage = {
      ...storage,
      read: (name) => {
        if (failing && reads && name === slotOf(kind).save) throw new Error("EBUSY");
        return storage.read(name);
      },
      write: (name, content) => {
        if (failing && name.startsWith(slotOf(kind).save)) throw new Error("EPERM");
        storage.write(name, content);
      },
    };
    const tab = open(files);
    start(tab, kind);
    stand(tab, 2000);
    tab.flush();
    const other = open(storage);
    if (same) goOn(other, kind);
    else start(other, kind);
    stand(other, 5000);
    toTitle(other);
    other.dispose?.();
    failing = true;
    const free = (): void => {
      failing = false;
    };
    return { storage, tab, free };
  }

  it.each(kinds)(
    "doesn't bring back a run that is over as another tab had saved it: %s",
    (kind) => {
      const { storage, tab, free } = overtaken(kind, true);
      for (let i = 0; i < 9000 && tab.run()?.status === "playing"; i++) {
        if (tab.state.phase === "leg-over") tab.resultAction();
        stand(tab, 1000);
      }
      const mine = tab.run()?.id;
      expect(tab.run()).toMatchObject({ status: "lost", saved: { ok: false } });
      expect(savedOf(kind, storage)).toMatchObject({ id: mine, status: "playing" });
      // Nor does New run offer it, as long as it can't be saved.
      tab.resultAction();
      idle(tab, SCREEN_GUARD_MS + STEP);
      if (kind === "other") {
        tab.newRun?.();
        expect(tab.run()).toMatchObject({ screen: "style", id: mine, canContinue: false });
        idle(tab, SCREEN_GUARD_MS + STEP);
        tab.back?.();
      }
      free();
      idle(tab, 3 * AIMING_SAVE_MS);
      expect(savedOf(kind, storage)).toMatchObject({ id: mine, status: "lost" });
      expect(open(storage).run()).toMatchObject({ screen: "summary", canContinue: false });
    },
  );

  it.each(
    kinds.flatMap((kind) =>
      [true, false].flatMap((same) => [true, false].map((reads) => ({ kind, same, reads }))),
    ),
  )(
    "goes over what was there already when it was played: $kind (same run: $same), unless that couldn't be read ($reads)",
    ({ kind, same, reads }) => {
      const { storage, tab, free } = overtaken(kind, same, reads);
      const theirs = text(storage, slotOf(kind).save);
      const mine = tab.run()?.id;
      stand(tab, 9000);
      tab.pause?.();
      expect(tab.run()?.saved?.ok).toBe(false);
      const { match } = tab.state;
      tab.quitToMenu?.();
      idle(tab, SCREEN_GUARD_MS + STEP);
      goOn(tab, kind);
      expect(tab.run()?.id).toBe(mine);
      expect(tab.state.match).toEqual(match);
      tab.pause?.();
      free();
      vi.advanceTimersByTime(3 * AIMING_SAVE_MS);
      if (reads) expect(text(storage, slotOf(kind).save)).toBe(theirs);
      else {
        expect(text(storage, slotOf(kind).save)).not.toBe(theirs);
        expect(savedOf(kind, storage).id).toBe(mine);
      }
      expect(savedProfile(storage).totals.runs).toBe(same ? 1 : 2);
    },
  );

  /** A tab that has left the file to another one, which went on with the same run and is closed. */
  function gaveWay(kind: Kind) {
    const made = failed(kind);
    const { storage, failing, tab } = made;
    const other = open(storage);
    goOn(other, kind);
    stand(other, 5000);
    toTitle(other);
    other.dispose?.();
    failing.clear();
    vi.advanceTimersByTime(3 * AIMING_SAVE_MS);
    expect(unsaved(kind, tab)).toBeNull();
    return { ...made, theirs: text(storage, slotOf(kind).save) };
  }

  it.each(kinds)("is tried again once more was played after the tab gave way: %s", (kind) => {
    const { storage, failing, tab, theirs, resumeBlind } = gaveWay(kind);
    expect(text(storage, slotOf(kind).save)).toBe(theirs);
    failing.add(slotOf(kind).save);
    resumeBlind();
    stand(tab, 5000);
    tab.pause?.();
    expect(unsaved(kind, tab)).toBe("storage");
    failing.clear();
    vi.advanceTimersByTime(3 * AIMING_SAVE_MS);
    expect(unsaved(kind, tab)).toBeNull();
    expect(text(storage, slotOf(kind).save)).not.toBe(theirs);
  });

  it.each(kinds)("isn't due when the tab gave way and the file is held later: %s", (kind) => {
    const storage = memorySaveStorage();
    const held = new Set<string>([PROFILE_SLOT]);
    const check = (name: string): void => {
      if (held.has(name.replace(".backup", ""))) throw new Error("EBUSY");
    };
    const files: Storage = {
      ...storage,
      read: (name) => {
        check(name);
        return storage.read(name);
      },
      write: (name, content) => {
        check(name);
        storage.write(name, content);
      },
    };
    const slot = slotOf(kind).save;
    const tab = open(files);
    start(tab, kind);
    held.add(slot);
    stand(tab, 3000);
    tab.pause?.();
    const other = open(storage);
    goOn(other, kind);
    stand(other, 5000);
    toTitle(other);
    other.dispose?.();
    held.delete(slot);
    tab.quitToMenu?.();
    expect(unsaved(kind, tab)).toBeNull();
    // The run gets its number as the profile is read, and the file isn't needed for that any more.
    held.add(slot);
    held.delete(PROFILE_SLOT);
    idle(tab, 2 * PROFILE_RETRY_MS);
    expect(unsaved(kind, tab)).toBeNull();
    held.clear();
    const theirs = text(storage, slot);
    idle(tab, 2 * PROFILE_RETRY_MS);
    expect(text(storage, slot)).toBe(theirs);
    expect(savedProfile(storage).totals.runs).toBe(1);
  });

  it.each(kinds)(
    "gives the run its number once the tab has read what it gave way to: %s",
    (kind) => {
      const storage = memorySaveStorage();
      const held = new Set<string>([PROFILE_SLOT]);
      const { read, write } = storage;
      const check = (name: string): void => {
        if (held.has(name.replace(".backup", ""))) throw new Error("EBUSY");
      };
      storage.read = (name) => {
        check(name);
        return read(name);
      };
      storage.write = (name, content) => {
        check(name);
        write(name, content);
      };
      const slot = slotOf(kind).save;
      const tab = open(storage);
      start(tab, kind);
      held.add(slot);
      stand(tab, 3000);
      tab.pause?.();
      held.delete(slot);
      const other = open(storage);
      goOn(other, kind);
      stand(other, 5000);
      toTitle(other);
      other.dispose?.();
      tab.quitToMenu?.();
      idle(tab, SCREEN_GUARD_MS + STEP);
      goOn(tab, kind);
      expect(tab.state.match).toEqual(other.state.match);
      expect(savedOf(kind, storage).provisional).toBe(true);
      tab.pause?.();
      held.clear();
      tab.quitToMenu?.();
      idle(tab, 2 * PROFILE_RETRY_MS);
      expect(savedOf(kind, storage).provisional).toBe(false);
    },
  );

  it.each(kinds)("goes over a damaged file whose backup was there before this tab: %s", (kind) => {
    const storage = memorySaveStorage();
    const slot = slotOf(kind);
    const before = open(storage);
    start(before, kind);
    stand(before, 9000);
    toTitle(before);
    before.dispose?.();
    const older = text(storage, slot.backup);
    expect(older).not.toBe("");
    const { write } = storage;
    const tab = open(storage);
    goOn(tab, kind);
    storage.write = () => {
      throw new Error("EPERM");
    };
    stand(tab, 3000);
    tab.pause?.();
    expect(tab.run()?.saved?.ok).toBe(false);
    storage.files.set(slot.save, "{");
    storage.write = write;
    vi.advanceTimersByTime(3 * AIMING_SAVE_MS);
    expect(savedOf(kind, storage).id).toBe(tab.run()?.id);
    expect(text(storage, slot.backup)).toBe(older);
  });

  it.each(kinds)("isn't offered over another tab's run in a damaged file's backup: %s", (kind) => {
    const { storage, failing, tab } = failed(kind);
    const other = open(storage);
    start(other, kind);
    stand(other, 9000);
    other.dispose?.();
    const theirs = other.run()?.id;
    storage.files.set(slotOf(kind).save, "{");
    failing.clear();
    tab.quitToMenu?.();
    idle(tab, SCREEN_GUARD_MS + STEP);
    if (kind === "daily") tab.startDaily();
    else tab.newRun?.();
    expect(tab.run()).toMatchObject({ screen: "confirm", id: theirs });
    expect(text(storage, slotOf(kind).save)).toBe("{");
  });

  it.each(kinds)("goes over the other tab's once the player plays on in this one: %s", (kind) => {
    const { storage, failing, tab, resumeBlind } = failed(kind);
    const other = open(storage);
    start(other, kind);
    failing.clear();
    vi.advanceTimersByTime(3 * AIMING_SAVE_MS);
    expect(savedOf(kind, storage).id).toBe(other.run()?.id);
    resumeBlind();
    stand(tab, 9000);
    expect(savedOf(kind, storage).id).toBe(tab.run()?.id);
    // Both runs count, whichever is in the file.
    expect(savedProfile(storage).totals.runs).toBe(2);
  });
});

describe("a run that stood still while another tab had its file", () => {
  type Kind = "daily" | "other";
  const kinds = ["daily", "other"] as const;
  const slotOf = (kind: Kind) => (kind === "daily" ? DAILY : RUN);
  const start = (game: DailyGame, kind: Kind): void => {
    if (kind === "other") startOther(game);
    else game.startDaily();
    if (game.run()?.screen !== "confirm") return;
    idle(game, SCREEN_GUARD_MS + STEP);
    game.confirmNewRun?.();
  };
  const goOn = (game: DailyGame, kind: Kind): void => {
    if (kind === "daily") game.continueDaily();
    else game.continueRun?.();
  };
  const visits = (game: DailyGame): number =>
    currentLeg(game.state.match).visits.filter((v) => v.player === 0).length;
  /** Plays until the player has thrown another visit. */
  const visit = (game: DailyGame): void => {
    const before = visits(game);
    for (let i = 0; i < 9000 && visits(game) === before; i++) {
      game.step(autoplayInput(game), STEP);
    }
    expect(visits(game)).toBe(before + 1);
  };
  const offered = (game: DailyGame, kind: Kind): boolean | undefined =>
    kind === "daily" ? game.daily()?.inPlay !== null : game.run()?.canContinue;
  const noticeOf = (game: DailyGame, kind: Kind) =>
    kind === "daily" ? game.daily()?.notice : game.run()?.notice;
  const newerFile = (kind: Kind): string =>
    kind === "daily"
      ? sealed(DAILY_FORMAT, 2, { more: true })
      : sealed(SAVE_FORMAT, SAVE_VERSION + 1, { more: true });
  const stops = ["the pause menu", "the settings"] as const;
  type Stop = (typeof stops)[number];
  const stop = (game: DailyGame, by: Stop): void => {
    if (by === "the pause menu") game.pause?.();
    else game.settingsOver?.(true);
    expect(game.run()).toMatchObject({ screen: null, paused: true });
  };
  const resume = (game: DailyGame, by: Stop): void => {
    if (by === "the pause menu") game.resume?.();
    else game.settingsOver?.(false);
    expect(game.run()?.paused).toBe(false);
  };
  /**
   * A tab whose run stands still behind `by`. It can't read what is in `held`, and after `holdAfter(n)` it
   * reads the run's file, or the one with `name`, only `n` more times.
   */
  function still(
    kind: Kind,
    by: Stop,
    heldBefore: readonly string[] = [],
    from: Readonly<Record<string, string>> = {},
  ) {
    const storage = memorySaveStorage(from);
    const held = new Set<string>(heldBefore);
    const reads: string[] = [];
    let left = Number.POSITIVE_INFINITY;
    let limited = slotOf(kind).save;
    const holdAfter = (n: number, name = slotOf(kind).save): void => {
      left = n;
      limited = name;
    };
    const files: Storage = {
      ...storage,
      read: (name) => {
        reads.push(name);
        if (name === limited && --left < 0) held.add(name);
        if (held.has(name)) throw new Error("EBUSY");
        return storage.read(name);
      },
    };
    const tab = open(files);
    start(tab, kind);
    stand(tab, 2000);
    stop(tab, by);
    return { storage, held, reads, tab, holdAfter };
  }
  const cases = kinds.flatMap((kind) => stops.map((by) => ({ kind, by })));

  it.each(cases.flatMap((c) => [true, false].map((same) => ({ ...c, same }))))(
    "goes to the title, which offers what the file holds: $kind, behind $by (same run: $same)",
    ({ kind, by, same }) => {
      const { storage, tab } = still(kind, by);
      const mine = tab.run()?.id;
      const other = open(storage);
      if (same) goOn(other, kind);
      else start(other, kind);
      visit(other);
      const { state } = other;
      const theirs = other.run()?.id;
      toTitle(other);
      other.dispose?.();
      const { save, backup } = slotOf(kind);
      const files = [save, backup].map((name) => text(storage, name));
      resume(tab, by);
      expect(tab.run()?.screen).toBe("title");
      expect(offered(tab, kind)).toBe(true);
      stand(tab, 9000);
      idle(tab, SCREEN_GUARD_MS + STEP);
      expect([save, backup].map((name) => text(storage, name))).toEqual(files);
      goOn(tab, kind);
      expect(tab.run()).toMatchObject({ screen: null, id: theirs });
      expect(theirs === mine).toBe(same);
      expect(tab.state.match).toEqual(state.match);
      expect(savedProfile(storage).totals.runs).toBe(same ? 1 : 2);
    },
  );

  it.each(cases)("goes on at once when nobody else saved: $kind, behind $by", ({ kind, by }) => {
    const { reads, tab } = still(kind, by);
    const { match } = tab.state;
    reads.length = 0;
    resume(tab, by);
    expect(tab.run()?.screen).toBeNull();
    expect(tab.state.match).toEqual(match);
    // One look at one small file is all it costs.
    expect(reads).toEqual([slotOf(kind).save]);
  });

  it.each(cases)(
    "goes on when the file can't be read or is damaged: $kind, $by",
    ({ kind, by }) => {
      const { storage, held, tab } = still(kind, by);
      const { save } = slotOf(kind);
      const id = tab.run()?.id;
      held.add(save);
      resume(tab, by);
      expect(tab.run()).toMatchObject({ screen: null, id });
      held.clear();
      stop(tab, by);
      storage.files.set(save, "{ cut off");
      const { match } = tab.state;
      resume(tab, by);
      expect(tab.run()).toMatchObject({ screen: null, id });
      expect(tab.state.match).toEqual(match);
    },
  );

  /** A tab that can neither read nor write what is in `held`, or not write it when that says so. `busy` says how long a call would have waited. */
  function holding(storage: Storage, held: Set<string>, busy?: (haste?: Haste) => void): DailyGame {
    const check = (name: string, haste?: Haste): void => {
      if (!held.has(name)) return;
      busy?.(haste);
      throw new Error("EBUSY");
    };
    return open({
      ...storage,
      read: (name, haste) => {
        check(name, haste);
        return storage.read(name);
      },
      write: (name, content, haste) => {
        check(name, haste);
        check(`${name}, writing`, haste);
        storage.write(name, content);
      },
    });
  }
  const never = kinds.flatMap((kind) => [
    ...["resumes", "quits", "plays on"].map((next) => ({ kind, next, whose: "its own" })),
    ...["a run that went further", "a run a leg further", "another run"].map((whose) => ({
      ...{ kind, next: "resumes", whose },
    })),
  ]);
  it.each(never)(
    "finds $whose in a backup it could never read, and $next: $kind",
    ({ kind, next, whose }) => {
      const storage = memorySaveStorage();
      const before = open(storage);
      start(before, kind);
      visit(before);
      toTitle(before);
      before.dispose?.();
      const { save, backup } = slotOf(kind);
      const held = new Set([backup]);
      const tab = holding(storage, held);
      goOn(tab, kind);
      const id = tab.run()?.id;
      visit(tab);
      stop(tab, "the pause menu");
      expect(tab.run()).toMatchObject({ saved: { ok: false, reason: "storage" } });
      const theirs = memorySaveStorage(Object.fromEntries(storage.files));
      const other = open(theirs);
      if (whose === "another run") start(other, kind);
      else goOn(other, kind);
      // Another run isn't this one, however far it is.
      if (whose === "a run a leg further") {
        winLeg(other);
        toNextLeg(other);
      } else for (let i = 0; i < (whose === "another run" ? 1 : 3); i++) visit(other);
      if (whose !== "its own") storage.files.set(backup, text(theirs, save));
      storage.files.set(save, "{ cut off");
      if (next === "plays on") {
        resume(tab, "the pause menu");
        visit(tab);
      }
      held.clear();
      if (next === "resumes") resume(tab, "the pause menu");
      if (whose !== "its own") {
        expect(tab.run()?.screen).toBe("title");
        idle(tab, SCREEN_GUARD_MS + STEP);
        goOn(tab, kind);
        expect(tab.run()?.id).toBe(other.run()?.id);
        expect(tab.state.match).toEqual(other.state.match);
        return;
      }
      expect(tab.run()).toMatchObject({ screen: null, id });
      if (next !== "quits") visit(tab);
      const { match } = tab.state;
      toTitle(tab);
      expect(noticeOf(tab, kind)).toBeNull();
      const again = open(storage);
      goOn(again, kind);
      expect(again.run()?.id).toBe(id);
      expect(again.state.match).toEqual(match);
    },
  );

  /** Goes from a leg the player has won to the next one. */
  const toNextLeg = (game: DailyGame): void => {
    game.resultAction();
    for (let i = 0; i < 9 && game.run()?.screen !== null; i++) {
      idle(game, SCREEN_GUARD_MS + STEP);
      if (game.run()?.screen === "shop") game.leaveShop?.();
      else if (game.run()?.screen === "choice") game.chooseOpponent?.("safer");
      else game.stepUp?.();
    }
    expect(game.run()?.screen).toBeNull();
  };
  /** How the first tab finds the profile when it takes the other one's run over. */
  const profiles = [
    "saved",
    "cut off",
    "held",
    "held once it is loaded",
    "held since the start",
    "a newer version's",
    "behind the run",
  ] as const;

  it.each(kinds.flatMap((kind) => profiles.map((profile) => ({ kind, profile }))))(
    "tells once what another tab's run earned, and counts it once: $kind, the profile is $profile",
    ({ kind, profile }) => {
      const files = [PROFILE.save, PROFILE.backup];
      const start = profile === "held since the start" ? files : [];
      // The game has read one before.
      const known = { [PROFILE.save]: encodeProfile(NEW_PROFILE) };
      const { storage, held, tab, holdAfter } = still(kind, "the pause menu", start, known);
      const before = storage.files.get(PROFILE.save) ?? "";
      const other = open(storage);
      goOn(other, kind);
      winLeg(other);
      toNextLeg(other);
      winLeg(other);
      toNextLeg(other);
      stand(other, 5000);
      const told = other.earnedShown ?? 0;
      const leg = other.run()?.leg;
      expect(told).toBeGreaterThan(2);
      toTitle(other);
      other.dispose?.();
      const counted = savedProfile(storage);
      expect(counted.totals).toMatchObject({ runs: 1, legsWon: 2 });
      const newer = sealed(PROFILE_FORMAT, PROFILE_VERSION + 1, { more: true });
      if (profile === "held") for (const name of files) held.add(name);
      if (profile === "a newer version's") storage.files.set(PROFILE.save, newer);
      if (profile === "cut off") storage.files.set(PROFILE.save, "{ cut off");
      if (profile === "held once it is loaded") holdAfter(1, PROFILE.save);
      // The other tab couldn't save it, so nobody has counted what the run holds.
      if (profile === "behind the run") storage.files.set(PROFILE.save, before);

      resume(tab, "the pause menu");
      expect(tab.run()?.screen).toBe("title");
      idle(tab, SCREEN_GUARD_MS + STEP);
      goOn(tab, kind);
      expect(tab.run()).toMatchObject({ screen: null, leg });
      stand(tab, 15_000);
      expect(tab.earnedShown).toBe(profile === "behind the run" ? told : 0);

      if (profile === "held once it is loaded") expect(held).toContain(PROFILE.save);
      holdAfter(Number.POSITIVE_INFINITY);
      held.clear();
      toTitle(tab);
      idle(tab, 2 * PROFILE_RETRY_MS);
      tab.dispose?.();
      if (profile === "a newer version's") {
        expect(text(storage, PROFILE.save)).toBe(newer);
        return;
      }
      const { totals, unlocks, achievements } = savedProfile(storage);
      expect(totals).toMatchObject({ runs: 1, legsWon: 2, darts: counted.totals.darts });
      // Counted in one go, they come in another order.
      const ids = (earned: readonly { id: string }[]) => earned.map((e) => e.id).sort();
      expect([ids(unlocks), ids(achievements)]).toEqual([
        ids(counted.unlocks),
        ids(counted.achievements),
      ]);
    },
  );

  /**
   * A tab that stands still in a run it went on with. Its backup has been held from the start, and holds what
   * `then` leaves in another tab. The file has been damaged since.
   */
  function unread(kind: Kind, now: (game: DailyGame) => void, then: typeof now) {
    const { save, backup } = slotOf(kind);
    const storage = memorySaveStorage();
    const before = open(storage);
    start(before, kind);
    now(before);
    toTitle(before);
    before.dispose?.();
    const files = memorySaveStorage(Object.fromEntries(storage.files));
    const other = open(files);
    goOn(other, kind);
    idle(other, SCREEN_GUARD_MS + STEP);
    then(other);
    const theirs = other.run();
    toTitle(other);
    storage.files.set(backup, text(files, save));
    const held = new Set([backup]);
    const tab = holding(storage, held);
    goOn(tab, kind);
    tab.pause?.();
    storage.files.set(save, "{ cut off");
    return { held, tab, theirs };
  }
  const intoShop = (game: DailyGame): void => {
    winLeg(game);
    game.resultAction();
    expect(game.run()?.screen).toBe("shop");
    idle(game, SCREEN_GUARD_MS + STEP);
  };
  const shopping = {
    rerolled: (game: DailyGame) => {
      expect(game.shopAction?.({ type: "reroll" })).toMatchObject({ ok: true });
    },
    bought: (game: DailyGame) => {
      const item = { staple: "bar-towel" };
      expect(game.shopAction?.({ type: "buy", item })).toMatchObject({ ok: true });
    },
    left: (game: DailyGame) => {
      game.leaveShop?.();
      expect(game.run()?.screen).not.toBe("shop");
    },
  };
  it.each(
    kinds.flatMap((kind) =>
      (["rerolled", "bought", "left"] as const).map((what) => ({ kind, what })),
    ),
  )(
    "offers what another tab $what in the same shop, from a backup it could never read: $kind",
    ({ kind, what }) => {
      const { held, tab, theirs } = unread(kind, intoShop, shopping[what]);
      held.clear();
      tab.resume?.();
      expect(tab.run()?.screen).toBe("title");
      idle(tab, SCREEN_GUARD_MS + STEP);
      goOn(tab, kind);
      const { id, shop, upgrades } = theirs ?? {};
      expect(tab.run()).toMatchObject({ id, shop, upgrades });
    },
  );
  const since = {
    "no visit": (game: DailyGame) => {
      const thrown = visits(game);
      stand(game, 3000);
      expect(visits(game)).toBe(thrown);
    },
    "a leg": (game: DailyGame) => {
      winLeg(game);
      toNextLeg(game);
      expect(visits(game)).toBe(0);
    },
  };
  it.each(
    kinds.flatMap((kind) => (["no visit", "a leg"] as const).map((than) => ({ kind, than }))),
  )(
    "knows its run in a backup it could never read, which is older by $than: $kind",
    ({ kind, than }) => {
      const { save, backup } = slotOf(kind);
      const storage = memorySaveStorage();
      const before = open(storage);
      start(before, kind);
      visit(before);
      before.pause?.();
      const earlier = text(storage, save);
      before.resume?.();
      since[than](before);
      toTitle(before);
      before.dispose?.();
      expect(text(storage, save)).not.toBe(earlier);
      storage.files.set(backup, earlier);
      const held = new Set([backup]);
      const tab = holding(storage, held);
      goOn(tab, kind);
      const { id, leg } = tab.run() ?? {};
      stop(tab, "the pause menu");
      storage.files.set(save, "{ cut off");
      held.clear();
      resume(tab, "the pause menu");
      expect(tab.run()).toMatchObject({ screen: null, id, leg });
    },
  );

  const replacing = ["resumes", "resumes before it can read it", "quits"] as const;
  it.each(
    kinds.flatMap((kind) => [
      ...replacing.map((next) => ({ kind, next, further: false })),
      { kind, next: "resumes" as const, further: true },
    ]),
  )(
    "finds the run it has replaced in a backup it could never read, and $next: $kind (gone on with: $further)",
    ({ kind, next, further }) => {
      const { save, backup } = slotOf(kind);
      const storage = memorySaveStorage();
      const before = open(storage);
      start(before, kind);
      visit(before);
      before.pause?.();
      const earlier = text(storage, save);
      before.resume?.();
      visit(before);
      toTitle(before);
      before.dispose?.();
      const files = memorySaveStorage(Object.fromEntries(storage.files));
      const other = open(files);
      goOn(other, kind);
      if (further) visit(other);
      const theirs = { id: other.run()?.id, match: other.state.match };
      toTitle(other);
      storage.files.set(backup, further ? text(files, save) : earlier);
      const held = new Set([backup]);
      const tab = holding(storage, held);
      start(tab, kind);
      const id = tab.run()?.id;
      expect(id).not.toBe(theirs.id);
      visit(tab);
      visit(tab);
      stop(tab, "the pause menu");
      storage.files.set(save, "{ cut off");
      if (next === "resumes before it can read it") {
        resume(tab, "the pause menu");
        visit(tab);
      }
      held.clear();
      if (next === "resumes") resume(tab, "the pause menu");
      if (further) {
        expect(tab.run()?.screen).toBe("title");
        idle(tab, SCREEN_GUARD_MS + STEP);
        goOn(tab, kind);
        expect(tab.run()?.id).toBe(theirs.id);
        expect(tab.state.match).toEqual(theirs.match);
        return;
      }
      expect(tab.run()).toMatchObject({ screen: null, id });
      const { match } = tab.state;
      toTitle(tab);
      const again = open(storage);
      goOn(again, kind);
      expect(again.run()?.id).toBe(id);
      expect(again.state.match).toEqual(match);
    },
  );

  const waits = [
    { what: "the profile", profile: true },
    { what: "the run's backup", backup: true },
    { what: "both", profile: true, backup: true },
    { what: "the backup of a damaged file", backup: true, damaged: true },
    { what: "the backup, with a run without a number", backup: true, unnumbered: true },
    { what: "the backup, and the profile against writes", backup: true, uncounted: true },
  ];
  it.each(kinds.flatMap((kind) => waits.map((w) => ({ kind, ...w }))))(
    "stands still once on Resume for what is held, $what: $kind",
    ({ kind, profile, backup, damaged, unnumbered, uncounted }) => {
      vi.useFakeTimers({ toFake: ["performance", "setTimeout", "clearTimeout"] });
      try {
        const { save, backup: older } = slotOf(kind);
        const profileFiles = [PROFILE.save, PROFILE.backup];
        const storage = memorySaveStorage();
        const before = open(storage);
        start(before, kind);
        visit(before);
        toTitle(before);
        before.dispose?.();
        const held = new Set(backup ? [older] : []);
        let waited = 0;
        const tab = holding(storage, held, (haste = SAVE_WAIT_MS) => {
          const ms = haste === "quick" ? 0 : Math.min(haste, SAVE_WAIT_MS);
          waited += ms;
          vi.advanceTimersByTime(ms);
        });
        goOn(tab, kind);
        stop(tab, "the pause menu");
        const other = holding(storage, new Set(unnumbered || uncounted ? profileFiles : []));
        if (unnumbered) start(other, kind);
        else goOn(other, kind);
        // The profile only has something new to save once a leg is over.
        if (uncounted) {
          winLeg(other);
          toNextLeg(other);
        } else visit(other);
        toTitle(other);
        if (damaged) storage.files.set(save, "{ cut off");
        if (profile) for (const name of profileFiles) held.add(name);
        if (uncounted) for (const name of profileFiles) held.add(`${name}, writing`);
        // Long enough for the next read to wait again.
        vi.advanceTimersByTime(PATIENCE_MS);
        waited = 0;
        resume(tab, "the pause menu");
        expect(tab.run()?.screen).toBe(damaged ? null : "title");
        expect(waited).toBeGreaterThan(0);
        expect(waited).toBeLessThanOrEqual(SAVE_WAIT_MS);
      } finally {
        vi.useRealTimers();
      }
    },
  );

  it.each(stops)(
    "doesn't start a daily run with a double click that led to the title: %s",
    (by) => {
      const { storage, tab } = still("other", by);
      const other = open(storage);
      start(other, "other");
      other.dispose?.();
      resume(tab, by);
      expect(tab.run()?.screen).toBe("title");
      tab.startDaily();
      expect(tab.run()?.screen).toBe("title");
      idle(tab, SCREEN_GUARD_MS + STEP);
      tab.startDaily();
      expect(tab.run()).toMatchObject({ screen: null, daily: { day: DAY } });
    },
  );

  it.each(kinds)("goes on unsaved when a newer version wrote the file: %s", (kind) => {
    const { storage, tab } = still(kind, "the pause menu");
    const { save, backup } = slotOf(kind);
    storage.files.set(save, newerFile(kind));
    const names = [...storage.files.keys()].filter((name) => !name.startsWith(PROFILE_SLOT));
    const files = names.map((name) => text(storage, name));
    const id = tab.run()?.id;
    resume(tab, "the pause menu");
    expect(tab.run()).toMatchObject({ screen: null, id });
    expect(noticeOf(tab, kind)).toBe("newer");
    visit(tab);
    toTitle(tab);
    idle(tab, 3 * AIMING_SAVE_MS);
    expect(offered(tab, kind)).toBe(false);
    expect(names).toContain(save);
    expect(text(storage, backup)).toBe(files[names.indexOf(backup)] ?? "");
    expect(names.map((name) => text(storage, name))).toEqual(files);
    expect([...storage.files.keys()].filter((name) => !name.startsWith(PROFILE_SLOT))).toEqual(
      names,
    );
  });

  /** A tab like `still`'s with more in its run than its backup has. Then the file is damaged and that held. */
  function damaged(kind: Kind, by: Stop) {
    const one = still(kind, by);
    resume(one.tab, by);
    visit(one.tab);
    stop(one.tab, by);
    const { save, backup } = slotOf(kind);
    const last = text(one.storage, save);
    one.storage.files.set(save, "{ cut off");
    one.held.add(backup);
    return { ...one, last };
  }

  it.each(cases)(
    "keeps the run while a damaged file's backup stays held: $kind, behind $by",
    ({ kind, by }) => {
      const { storage, held, tab } = damaged(kind, by);
      const { match } = tab.state;
      const id = tab.run()?.id;
      for (let i = 0; i < 3; i++) {
        resume(tab, by);
        expect(tab.run()).toMatchObject({ screen: null, id });
        expect(tab.state.match).toEqual(match);
        stop(tab, by);
      }
      resume(tab, by);
      toTitle(tab);
      goOn(tab, kind);
      expect(tab.run()).toMatchObject({ screen: null, id });
      expect(tab.state.match).toEqual(match);
      visit(tab);
      const later = tab.state.match;
      toTitle(tab);
      held.clear();
      idle(tab, 3 * AIMING_SAVE_MS);
      expect(noticeOf(tab, kind)).toBeNull();
      const again = open(storage);
      goOn(again, kind);
      expect(again.run()?.id).toBe(id);
      expect(again.state.match).toEqual(later);
    },
  );

  it.each(kinds)("saves a new run once a damaged file's backup is let go of: %s", (kind) => {
    const { storage, held, tab } = damaged(kind, "the pause menu");
    const before = tab.run()?.id;
    toTitle(tab);
    start(tab, kind);
    const id = tab.run()?.id;
    expect(id).not.toBe(before);
    visit(tab);
    expect(tab.run()).toMatchObject({ saved: { ok: false, reason: "storage" } });
    held.clear();
    visit(tab);
    expect(tab.run()).toMatchObject({ screen: null, id, saved: { ok: true } });
    const { state } = tab;
    toTitle(tab);
    const again = open(storage);
    goOn(again, kind);
    expect(again.run()?.id).toBe(id);
    expect(again.state.match).toEqual(state.match);
  });

  it.each(
    kinds.flatMap((kind) =>
      ["resumes", "starts a new run"].flatMap((way) =>
        ["a newer version's", "another tab's"].map((whose) => ({ kind, way, whose })),
      ),
    ),
  )("leaves the backup alone if it turns out to be $whose: $kind, $way", ({ kind, way, whose }) => {
    const { storage, held, tab } = damaged(kind, "the pause menu");
    const { save, backup } = slotOf(kind);
    const theirs = memorySaveStorage();
    const other = open(theirs);
    start(other, kind);
    visit(other);
    other.dispose?.();
    const newer = whose === "a newer version's";
    storage.files.set(backup, newer ? newerFile(kind) : text(theirs, save));
    const files = [save, backup].map((name) => text(storage, name));
    if (way === "resumes") resume(tab, "the pause menu");
    else {
      toTitle(tab);
      start(tab, kind);
    }
    expect(tab.run()?.screen).toBeNull();
    visit(tab);
    held.clear();
    visit(tab);
    visit(tab);
    expect(noticeOf(tab, kind)).toBe(newer ? "newer" : "locked");
    expect([save, backup].map((name) => text(storage, name))).toEqual(files);
    toTitle(tab);
    idle(tab, 2 * LOCKED_RETRY_MS);
    expect(text(storage, backup)).toBe(files[1]);
    expect(offered(tab, kind)).toBe(!newer);
    if (newer) {
      expect(text(storage, save)).toBe(files[0]);
      return;
    }
    // The title has found it, and may have saved it with the number it gets here.
    goOn(tab, kind);
    expect(tab.run()?.id).toBe(other.run()?.id);
    expect(tab.state.match).toEqual(other.state.match);
  });

  it.each(kinds.flatMap((kind) => [true, false].map((played) => ({ kind, played }))))(
    "offers another tab's run at the next Resume after its backup was held: $kind (played: $played)",
    ({ kind, played }) => {
      const { storage, held, tab } = damaged(kind, "the pause menu");
      const { save, backup } = slotOf(kind);
      const theirs = memorySaveStorage();
      const other = open(theirs);
      start(other, kind);
      visit(other);
      other.dispose?.();
      storage.files.set(backup, text(theirs, save));
      resume(tab, "the pause menu");
      if (played) visit(tab);
      stop(tab, "the pause menu");
      held.clear();
      resume(tab, "the pause menu");
      expect(tab.run()?.screen).toBe("title");
      expect(offered(tab, kind)).toBe(true);
      idle(tab, SCREEN_GUARD_MS + STEP);
      goOn(tab, kind);
      expect(tab.run()?.id).toBe(other.run()?.id);
      expect(tab.state.match).toEqual(other.state.match);
    },
  );

  it.each(kinds)("ends for good though the held backup had it in play elsewhere: %s", (kind) => {
    const { storage, held, tab } = still(kind, "the pause menu");
    const { save, backup } = slotOf(kind);
    const other = open(storage);
    goOn(other, kind);
    visit(other);
    other.dispose?.();
    storage.files.set(backup, text(storage, save));
    storage.files.set(save, "{ cut off");
    held.add(backup);
    resume(tab, "the pause menu");
    const id = tab.run()?.id;
    for (let i = 0; i < 9000 && tab.run()?.status === "playing"; i++) {
      if (tab.state.phase === "leg-over") tab.resultAction();
      stand(tab, 1000);
    }
    expect(tab.run()).toMatchObject({ screen: null, id, status: "lost" });
    held.clear();
    stand(tab, 3 * AIMING_SAVE_MS);
    tab.resultAction();
    idle(tab, SCREEN_GUARD_MS + STEP);
    toTitle(tab);
    idle(tab, 2 * LOCKED_RETRY_MS + 3 * AIMING_SAVE_MS);
    expect(noticeOf(tab, kind)).toBeNull();
    expect(offered(tab, kind)).toBe(false);
    const run = (kind === "daily" ? savedDaily : savedOther)(storage);
    expect(run).toMatchObject({ id, status: "lost" });
  });

  it.each(
    kinds.flatMap((kind) =>
      ["on the result", "before it ends", "before it ends, and is held again"].map((freed) => ({
        ...{ kind, freed },
      })),
    ),
  )("ends for good when the backup is let go of $freed: $kind", ({ kind, freed }) => {
    const { storage, held, tab } = still(kind, "the pause menu");
    const { save, backup } = slotOf(kind);
    const other = open(storage);
    goOn(other, kind);
    visit(other);
    other.dispose?.();
    storage.files.set(backup, text(storage, save));
    storage.files.set(save, "{ cut off");
    held.add(backup);
    resume(tab, "the pause menu");
    const id = tab.run()?.id;
    visit(tab);
    if (freed !== "on the result") {
      held.clear();
      visit(tab);
      expect(noticeOf(tab, kind)).toBe("locked");
    }
    const again = freed.endsWith("again");
    if (again) held.add(backup);
    for (let i = 0; i < 9000 && tab.run()?.status === "playing"; i++) {
      if (tab.state.phase === "leg-over") tab.resultAction();
      stand(tab, 1000);
    }
    if (again) {
      tab.resultAction();
      idle(tab, SCREEN_GUARD_MS + STEP);
      toTitle(tab);
    }
    held.clear();
    if (again) idle(tab, 2 * LOCKED_RETRY_MS + 3 * AIMING_SAVE_MS);
    // One try is enough, as when the page is closed.
    else tab.flush();
    expect(noticeOf(tab, kind)).toBeNull();
    // It may be closed here, without the title.
    tab.dispose?.();
    const run = (kind === "daily" ? savedDaily : savedOther)(storage);
    expect(run).toMatchObject({ id, status: "lost" });
  });

  it.each(
    kinds.flatMap((kind) => ["plays on", "resumes again", "quits"].map((then) => ({ kind, then }))),
  )(
    "knows its own last save in the backup once that is let go of, and $then: $kind",
    ({ kind, then }) => {
      const { storage, held, tab, last } = damaged(kind, "the pause menu");
      // Another tab has saved once, which made this one's save the backup, and that tab's is damaged.
      storage.files.set(slotOf(kind).backup, last);
      const id = tab.run()?.id;
      resume(tab, "the pause menu");
      visit(tab);
      if (then !== "plays on") stop(tab, "the pause menu");
      held.clear();
      if (then === "resumes again") resume(tab, "the pause menu");
      if (then !== "quits") {
        expect(tab.run()).toMatchObject({ screen: null, id });
        visit(tab);
      }
      const { match } = tab.state;
      toTitle(tab);
      expect(noticeOf(tab, kind)).toBeNull();
      const again = open(storage);
      goOn(again, kind);
      expect(again.run()?.id).toBe(id);
      expect(again.state.match).toEqual(match);
    },
  );

  it.each(kinds)(
    "leaves another tab's run whose backup is let go of between two looks: %s",
    (kind) => {
      const { storage, held, tab } = damaged(kind, "the pause menu");
      const { save, backup } = slotOf(kind);
      const theirs = memorySaveStorage();
      const other = open(theirs);
      start(other, kind);
      visit(other);
      other.dispose?.();
      storage.files.set(backup, text(theirs, save));
      // Held for the first look at it only.
      const { has } = held;
      held.has = (name) => {
        const is = has.call(held, name);
        if (name === backup) held.clear();
        return is;
      };
      resume(tab, "the pause menu");
      expect(held.size).toBe(0);
      if (tab.run()?.screen === null) {
        visit(tab);
        visit(tab);
        visit(tab);
      }
      expect(text(storage, backup)).toBe(text(theirs, save));
      tab.pause?.();
      if (tab.run()?.screen === null) toTitle(tab);
      idle(tab, 2 * LOCKED_RETRY_MS);
      goOn(tab, kind);
      expect(tab.run()?.id).toBe(other.run()?.id);
      expect(tab.state.match).toEqual(other.state.match);
    },
  );

  it.each(kinds)(
    "leaves a newer version's backup alone when the file is damaged in play: %s",
    (kind) => {
      const { storage, tab } = still(kind, "the pause menu");
      const { save, backup } = slotOf(kind);
      resume(tab, "the pause menu");
      visit(tab);
      storage.files.set(save, "{ cut off");
      storage.files.set(backup, newerFile(kind));
      visit(tab);
      visit(tab);
      expect(noticeOf(tab, kind)).toBe("newer");
      toTitle(tab);
      expect([save, backup].map((name) => text(storage, name))).toEqual([
        "{ cut off",
        newerFile(kind),
      ]);
    },
  );

  it.each(kinds)("waits for the saved run though a new one was played meanwhile: %s", (kind) => {
    const storage = memorySaveStorage();
    const before = open(storage);
    start(before, kind);
    visit(before);
    const { state } = before;
    const id = before.run()?.id;
    toTitle(before);
    before.dispose?.();
    const { save, backup } = slotOf(kind);
    const saved = text(storage, save);
    const held = new Set([save]);
    const tab = open({
      ...storage,
      read: (name) => {
        if (held.has(name)) throw new Error("EBUSY");
        return storage.read(name);
      },
    });
    start(tab, kind);
    visit(tab);
    toTitle(tab);
    // Its file is damaged, and now the backup is held in its place.
    storage.files.set(save, "{ cut off");
    storage.files.set(backup, saved);
    held.clear();
    held.add(backup);
    idle(tab, 2 * LOCKED_RETRY_MS);
    expect(noticeOf(tab, kind)).toBe("locked");
    held.clear();
    idle(tab, 2 * LOCKED_RETRY_MS);
    expect(noticeOf(tab, kind)).toBe("backup");
    expect(offered(tab, kind)).toBe(true);
    goOn(tab, kind);
    expect(tab.run()?.id).toBe(id);
    expect(tab.state.match).toEqual(state.match);
  });

  it.each(kinds)("goes on with a run started while the saved one was held: %s", (kind) => {
    const storage = memorySaveStorage();
    const before = open(storage);
    start(before, kind);
    visit(before);
    toTitle(before);
    before.dispose?.();
    let held = true;
    const tab = open({
      ...storage,
      read: (name) => {
        if (held && name === slotOf(kind).save) throw new Error("EBUSY");
        return storage.read(name);
      },
    });
    start(tab, kind);
    visit(tab);
    const { match } = tab.state;
    tab.pause?.();
    held = false;
    tab.resume?.();
    // Only the title reads the saved one, as the notice said when this one started.
    expect(tab.run()).toMatchObject({ screen: null, paused: false });
    expect(tab.state.match).toEqual(match);
  });

  it.each(kinds)("shows the summary if the run ended there unseen: %s", (kind) => {
    const { storage, tab } = still(kind, "the pause menu");
    const other = open(storage);
    goOn(other, kind);
    for (let i = 0; i < 9000 && other.run()?.status === "playing"; i++) {
      if (other.state.phase === "leg-over") other.resultAction();
      stand(other, 1000);
    }
    other.dispose?.();
    tab.resume?.();
    expect(tab.run()).toMatchObject({ screen: "summary", status: "lost", canContinue: false });
  });

  it.each(kinds)("stays on the result of a run that is over: %s", (kind) => {
    const storage = memorySaveStorage();
    const tab = open(storage);
    start(tab, kind);
    for (let i = 0; i < 9000 && tab.run()?.status === "playing"; i++) {
      if (tab.state.phase === "leg-over") tab.resultAction();
      stand(tab, 1000);
    }
    const mine = tab.run()?.id;
    tab.pause?.();
    const other = open(storage);
    idle(other, SCREEN_GUARD_MS + STEP);
    start(other, kind);
    tab.resume?.();
    expect(tab.run()).toMatchObject({ screen: null, id: mine, status: "lost" });
  });

  it.each([
    ...cases.map((c) => ({ ...c, from: "resumes behind" })),
    ...kinds.map((kind) => ({ kind, by: "the pause menu" as const, from: "continues after" })),
  ])(
    "waits at the title while what another tab saved can't be loaded: $kind, $from $by",
    ({ kind, by, from }) => {
      const { storage, held, tab, holdAfter } = still(kind, by);
      const continues = from === "continues after";
      if (continues) {
        tab.quitToMenu?.();
        idle(tab, SCREEN_GUARD_MS + STEP);
      }
      const other = open(storage);
      goOn(other, kind);
      visit(other);
      const { state } = other;
      toTitle(other);
      other.dispose?.();
      // It can be looked at, and a moment later not any more.
      const { save } = slotOf(kind);
      const theirs = text(storage, save);
      holdAfter(1);
      if (continues) goOn(tab, kind);
      else resume(tab, by);
      holdAfter(Number.POSITIVE_INFINITY);
      expect(held.size).toBe(1);
      expect(tab.run()?.screen).toBe("title");
      expect(kind === "daily" ? tab.daily()?.notice : tab.run()?.notice).toBe("locked");
      idle(tab, 2 * LOCKED_RETRY_MS);
      goOn(tab, kind);
      expect(tab.run()?.screen).toBe("title");
      held.clear();
      idle(tab, 2 * LOCKED_RETRY_MS);
      expect(kind === "daily" ? tab.daily()?.notice : tab.run()?.notice).toBeNull();
      goOn(tab, kind);
      expect(tab.run()?.screen).toBeNull();
      expect(tab.state.match).toEqual(state.match);
      expect(text(storage, save)).toBe(theirs);
    },
  );

  it.each(kinds)(
    "counts the darts of a run that makes way, though they weren't saved: %s",
    (kind) => {
      const storage = memorySaveStorage();
      let fails = false;
      const files: Storage = {
        ...storage,
        write: (name, content) => {
          if (fails && name.startsWith(slotOf(kind).save)) throw new Error("EPERM");
          storage.write(name, content);
        },
      };
      const tab = open(files);
      start(tab, kind);
      fails = true;
      visit(tab);
      const other = open(storage);
      start(other, kind);
      other.dispose?.();
      fails = false;
      expect(savedProfile(storage).totals.darts).toBe(0);
      toTitle(tab);
      goOn(tab, kind);
      expect(tab.run()?.id).toBe(other.run()?.id);
      toTitle(tab);
      expect(savedProfile(storage).totals.darts).toBe(3);
    },
  );
});

describe("files from before there was a daily run", () => {
  const V3 = Object.values(
    import.meta.glob<string>("../core/meta/fixtures/profile-v3.save", {
      query: "?raw",
      import: "default",
      eager: true,
    }),
  )[0] as string;

  it("go on as they were, and the first daily run comes after them", () => {
    const was = JSON.parse(V3).data;
    const last = was.counted.runs.at(-1);
    const parked = runWith([legWon(), legWon(), legWon()], { number: last.run }, last.seed);
    const storage = memorySaveStorage({ [PROFILE.save]: V3, [RUN.save]: otherFile(parked) });
    const game = open(storage);
    expect(game.run()).toMatchObject({ canContinue: true, number: 5, notice: null });
    expect(game.daily()).toMatchObject({ loaded: "empty", days: [], notice: null });
    game.startDaily();
    toTitle(game);
    const profile = savedProfile(storage);
    expect(profile).toMatchObject({
      totals: { ...was.totals, runs: was.totals.runs + 1 },
      ...{ style: was.style, tier: was.tier, hints: was.hints },
      counted: decodeProfile(V3).counted,
      daily: { days: [{ day: DAY, tries: 1, best: null }] },
    });
    expect(savedDaily(storage).number).toBe(6);
    // The profile's file from before the update is its backup.
    expect(text(storage, PROFILE.backup)).toBe(V3);
    // Going back to the older build finds a newer file, which that leaves alone.
    expect(JSON.parse(text(storage, PROFILE.save))).toMatchObject({
      format: PROFILE_FORMAT,
      version: PROFILE_VERSION,
    });
    expect(() =>
      resumeRunSession(decodeRunSave(text(storage, RUN.save), LADDER), { ladder: LADDER }),
    ).not.toThrow();
  });

  it("show a score of another content version, and don't compare it with today's", () => {
    const old = dailyWith(6, 1, DAY, "0badc0de");
    const storage = memorySaveStorage({
      [DAILY.save]: dailyFile(old),
      [PROFILE.save]: encodeProfile(count(old)),
    });
    const game = open(storage);
    expect(game.daily()).toMatchObject({
      today: null,
      days: [{ content: "0badc0de", best: { legs: 6 } }],
      inPlay: { day: DAY, content: "0badc0de" },
    });
    // It goes on under the version it was started with.
    game.continueDaily();
    idle(game, SCREEN_GUARD_MS + STEP);
    game.chooseOpponent?.("safer");
    loseRun(game);
    game.newRun?.();
    expect(game.run()?.daily?.content).toBe(TODAY);
    expect(game.daily()).toMatchObject({
      today: { content: TODAY, tries: 1, best: null },
      days: [{ content: "0badc0de", tries: 1, best: { legs: 6 } }, { content: TODAY }],
    });
  });
});
