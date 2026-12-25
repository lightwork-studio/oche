import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import type { CountedRun, Profile } from "../../core/meta/profile";
import { decodeProfile } from "../../core/meta/profile-save";
import { createRng, type Rng } from "../../core/rng";
import { decodeDailySave } from "../../core/run/daily-save";
import type { RunState } from "../../core/run/run";
import { decodeRunSave } from "../../core/run/save";
import { PROFILE_SLOT } from "../../platform/profile-save";
import { DAILY_SLOT, RUN_SLOT } from "../../platform/run-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { createDailyGame, type DailyGame } from "../../render/daily-game";
import { FIXED_STEP_MS } from "../../render/loop";
import { type RunPage, SCREEN_GUARD_MS } from "../../render/run-scene";
import { pickStyle } from "../pick-style";

/**
 * Random histories of a player with up to three windows of the game on one storage, whose files other
 * programs hold and damage, and whose windows crash. What the player did is written down beside what the
 * profile says of it, run by run, so a run that counts twice shows also when another one is lost.
 */
export interface HistoryKind {
  /** How many windows there are. */
  readonly windows: 1 | 2 | 3;
  /** Whether files get damaged. */
  readonly damage: boolean;
  /** Whether the player types in the same seed now and then. */
  readonly sameSeed: boolean;
  readonly daily: boolean;
}

export interface History {
  /** What the player did, a line each, to follow a failure. */
  readonly log: readonly string[];
  /** The IDs of the runs that were started, and of those with a lost leg. */
  readonly started: Kinds;
  readonly lost: Kinds;
  /** How many legs were lost, in all windows together. */
  readonly legsLost: number;
  /**
   * Those of them that may be missing from the profile: every window that knew of one crashed, or was
   * closed, before the profile's file had it, and later no run's file or backup had it any more either. A
   * window knows the runs it played, and those in the files as it first read them.
   */
  readonly excused: { readonly started: ReadonlySet<string>; readonly lost: ReadonlySet<string> };
  /** Whether the profile's file ever had one run under two numbers. */
  readonly twice: boolean;
  /**
   * What went over another window's run in a run's file, though it mustn't: a run that was over, or a window in
   * which nothing was played since another one saved. A run the player started over it may.
   */
  readonly overwritten: readonly string[];
  /**
   * The numbers each run was counted under in the profile's file, at any time. There can be two only when
   * the first one was lost with a damaged file.
   */
  readonly numbers: ReadonlyMap<string, ReadonlySet<number>>;
  /** What the profile says in the end. */
  readonly profile: Profile;
}

/** Runs by their IDs: the ordinary ones and the daily ones. */
interface Kinds {
  readonly run: ReadonlySet<string>;
  readonly daily: ReadonlySet<string>;
}

const NOW = new Date(2026, 11, 24, 20);
const SLOTS = [PROFILE_SLOT, RUN_SLOT, DAILY_SLOT] as const;

interface Window {
  readonly name: string;
  game: DailyGame | null;
  events: EventTarget;
  /** The runs it started, and those it lost a leg of, that the profile's file hasn't yet. */
  readonly owes: { readonly started: Set<string>; readonly lost: Set<string> };
  /** Whether the last thing the player did in it was to play, so that it may have something to save. */
  played: boolean;
  /** The runs that were in the files as the player started another one here. */
  readonly over: Set<string>;
  /** What was in each run's file when it last couldn't write it. */
  readonly tried: Map<string, string | undefined>;
  /** The slots of its runs that it hasn't read yet: somebody held them. */
  readonly unread: Set<string>;
}

/** What the player does in a window without playing. */
const IDLE: readonly string[] = ["pause", "title", "wait", "crash", "close"];
/** What they do in none. */
const OUTSIDE: readonly string[] = ["hold", "free", "damage"];

/**
 * Storage whose files other programs hold: with `read profile` in `held` nobody can read or write the
 * profile's files, and with `write profile` nobody can write them.
 */
export function heldStorage() {
  const held = new Set<string>();
  const storage = memorySaveStorage();
  const { read, write } = storage;
  storage.read = (name) => {
    if (held.has(`read ${slotOf(name)}`)) throw new Error("EBUSY");
    return read(name);
  };
  storage.write = (name, text) => {
    if (held.has(`read ${slotOf(name)}`) || held.has(`write ${slotOf(name)}`)) {
      throw new Error("EPERM");
    }
    write(name, text);
  };
  return { storage, held };
}

/** Plays the history `seed`, `steps` things long, and what the player's files say after it. */
export function playHistory(seed: string, kind: HistoryKind, steps = 24): History {
  const rng = createRng(`windows:${seed}`);
  const log: string[] = [];
  const { storage, held } = heldStorage();
  const started = { run: new Set<string>(), daily: new Set<string>() };
  const lost = { run: new Set<string>(), daily: new Set<string>() };
  const excused = { started: new Set<string>(), lost: new Set<string>() };
  /** What only windows that are gone knew, and the files. */
  const left = { started: new Set<string>(), lost: new Set<string>() };
  const numbers = new Map<string, Set<number>>();
  let twice = false;
  let legsLost = 0;
  let opened = 0;
  const newWindow = (name: string): Window => ({
    ...{ name, game: null, events: new EventTarget() },
    owes: { started: new Set(), lost: new Set() },
    unread: new Set(),
    played: false,
    over: new Set(),
    tried: new Map(),
  });
  const windows = ["A", "B", "C"].slice(0, kind.windows).map(newWindow);
  const overwritten: string[] = [];
  /** The window something happens in, and whether it may have something new to save. */
  let acting: { readonly w: Window; readonly news: boolean } | null = null;
  /** Which window wrote each run's file last. */
  const writers = new Map<string, Window>();
  const { write } = storage;
  storage.write = (name, text) => {
    const there = storage.files.get(name);
    const before = runIn(name, there);
    try {
      write(name, text);
    } catch (error) {
      // The backup is written first.
      const slot = slotOf(name);
      acting?.w.tried.set(slot, storage.files.get(slot));
      throw error;
    }
    if (acting === null || (name !== RUN_SLOT && name !== DAILY_SLOT)) return;
    const { w, news } = acting;
    const theirs = before !== null && writers.get(name) !== w && !w.over.has(before.id);
    writers.set(name, w);
    const run = runIn(name, text);
    if (!theirs || run === null) return;
    const other = run.id !== before.id;
    if (other && run.status !== "playing")
      overwritten.push(`${name}: ${w.name}, a run that is over`);
    // What it plays goes over what was there by then, also when it is only saved later.
    const isLate = w.tried.get(name) === there;
    const isOlder = run.status === "playing" && run.results.length < before.results.length;
    if (!news && !isLate && (other || isOlder)) {
      overwritten.push(`${name}: ${w.name}, with nothing new`);
    }
  };
  /** Does `what` in `w`, and says so to whoever watches the files. */
  const act = <T>(w: Window, idle: boolean, what: () => T): T => {
    acting = { w, news: !idle || w.played };
    const result = what();
    w.played = !idle;
    acting = null;
    return result;
  };
  /** Notes what the profile's file has by now. */
  const look = (): void => {
    const inFile = countedIn(storage.files.get(PROFILE_SLOT));
    twice ||= new Set(inFile.map((r) => r.id)).size < inFile.length;
    for (const { id, run, over, losses } of inFile) {
      numbers.set(id, (numbers.get(id) ?? new Set()).add(run));
      for (const owes of [left, ...windows.map((w) => w.owes)]) {
        owes.started.delete(id);
        if (over === "lost" || losses.length > 0) owes.lost.delete(id);
      }
    }
    if (left.started.size + left.lost.size === 0) return;
    const saved = savedIn(storage.files);
    for (const what of ["started", "lost"] as const) {
      for (const id of left[what]) {
        if (saved[what].has(id)) continue;
        left[what].delete(id);
        excused[what].add(id);
      }
    }
  };
  /** The window is gone, with all that only it knew. */
  const gone = (w: Window): void => {
    w.game = null;
    for (const what of ["started", "lost"] as const) {
      for (const id of w.owes[what]) left[what].add(id);
      w.owes[what].clear();
    }
    look();
  };

  const open = (w: Window): DailyGame => {
    w.events = new EventTarget();
    const page: RunPage = { events: w.events, hidden: () => false };
    // Every page has a seed of its own (`main.ts`).
    w.unread.clear();
    for (const slot of [RUN_SLOT, DAILY_SLOT]) w.unread.add(slot);
    return reads(w, () => {
      w.game = createDailyGame(`page-${++opened}`, { storage, page, now: () => NOW });
      return w.game;
    });
  };
  /** Does something in which `w` may read a slot for the first time. From then on it knows what was there. */
  const reads = <T>(w: Window, act: () => T): T => {
    const before = [...w.unread].map((slot) => ({ slot, saved: savedIn(storage.files, slot) }));
    const result = act();
    for (const { slot, saved } of before) {
      const { game } = w;
      const loaded = slot === RUN_SLOT ? game?.run()?.loaded.status : game?.daily()?.loaded;
      // While the daily run is on, the game doesn't say how the other one's file was found.
      const unsure = slot === RUN_SLOT && game?.run()?.daily !== null;
      if (loaded === undefined || loaded === "locked" || unsure) continue;
      w.unread.delete(slot);
      for (const what of ["started", "lost"] as const) {
        for (const id of saved[what]) if (left[what].delete(id)) w.owes[what].add(id);
      }
    }
    return result;
  };
  const start = (w: Window, game: DailyGame, begin: () => void, daily: boolean): boolean => {
    const there = runIn(
      daily ? DAILY_SLOT : RUN_SLOT,
      storage.files.get(daily ? DAILY_SLOT : RUN_SLOT),
    );
    if (there !== null) w.over.add(there.id);
    begin();
    // It asks once more when the other window's run turns up only then.
    for (let i = 0; i < 3 && game.run()?.screen === "confirm"; i++) {
      idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
      game.confirmNewRun?.();
      if (!daily && game.run()?.screen === "style") pickStyle(game);
    }
    if (!daily && game.run()?.screen === "style") pickStyle(game);
    const now = game.run();
    if (now?.screen !== null) return false;
    started[daily ? "daily" : "run"].add(now.id);
    w.owes.started.add(now.id);
    return true;
  };
  const toTitle = (game: DailyGame): void => {
    // The summary of a run that is over comes before the title, one for each kind of run.
    for (let i = 0; i < 5 && game.run()?.screen !== "title"; i++) {
      if (game.run()?.screen !== "summary") game.pause?.();
      game.quitToMenu?.();
      idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
    }
  };
  const deeds: Record<string, (w: Window, game: DailyGame) => string | null> = {
    run(w, game) {
      toTitle(game);
      const typed = kind.sameSeed && rng.next() < 0.4 ? "same" : undefined;
      return start(w, game, () => game.newRun?.(typed), false)
        ? `run ${game.run()?.seed} (${game.run()?.number})`
        : null;
    },
    daily(w, game) {
      if (!kind.daily) return null;
      toTitle(game);
      return start(w, game, () => game.startDaily(), true) ? `daily (${game.run()?.number})` : null;
    },
    goOn(_w, game) {
      toTitle(game);
      if (kind.daily && rng.next() < 0.5) game.continueDaily();
      else game.continueRun?.();
      const run = game.run();
      return run?.screen === null
        ? `goes on with ${run.daily === null ? run.seed : "daily"} (${run.number})`
        : null;
    },
    pause(_w, game) {
      if (game.run()?.screen !== null || game.paused === true) return null;
      game.pause?.();
      return "stands still";
    },
    lose(w, game) {
      // It may lead to the title, or to another run than the one that stood still.
      game.resume?.();
      const run = game.run();
      if (run?.screen !== null) return null;
      for (let i = 0; i < 40_000 && game.state.phase !== "leg-over"; i++) {
        // Past the board, each time somewhere else.
        const aim = { x: 230 + Math.floor(rng.next() * 40), y: 0 };
        game.step({ aim, breathe: false, throw: true }, FIXED_STEP_MS);
      }
      if (game.state.phase !== "leg-over") throw new Error("the leg didn't end");
      legsLost++;
      lost[run.daily === null ? "run" : "daily"].add(run.id);
      w.owes.lost.add(run.id);
      game.resultAction();
      return "loses the leg";
    },
    play(_w, game) {
      game.resume?.();
      const ms = 100 + Math.round(rng.next() * 2400);
      pass(game, ms, rng);
      return `${ms} ms`;
    },
    title(_w, game) {
      toTitle(game);
      return "title";
    },
    wait(_w, game) {
      toTitle(game);
      idle(game, 1500);
      return "waits at the title";
    },
    crash(w, game) {
      game.dispose?.();
      gone(w);
      return "crashes";
    },
    close(w, game) {
      w.events.dispatchEvent(new Event("pagehide"));
      game.dispose?.();
      gone(w);
      return "is closed";
    },
    hold() {
      const what = `${pick(rng, ["read", "write"])} ${pick(rng, SLOTS)}`;
      held.add(what);
      return `holds: ${what}`;
    },
    free() {
      if (held.size === 0) return null;
      const what = pick(rng, [...held]);
      held.delete(what);
      return `lets go: ${what}`;
    },
    damage() {
      if (!kind.damage) return null;
      const files = slotFiles(pick(rng, SLOTS));
      const name = rng.next() < 0.7 ? files.save : files.backup;
      const text = storage.files.get(name);
      if (text === undefined) return null;
      storage.files.set(name, text.slice(0, text.length / 2));
      return `damages ${name}`;
    },
  };
  // How often each comes up.
  const often = [
    ...["run", "run", "daily", "daily", "goOn", "goOn", "play", "play", "play", "pause", "lose"],
    ...[
      "title",
      "wait",
      "wait",
      "crash",
      "close",
      "hold",
      "hold",
      "hold",
      "free",
      "free",
      "damage",
    ],
  ];
  const tell = (w: Window, did: string): void => {
    look();
    const run = storage.files.get(PROFILE_SLOT);
    log.push(`${w.name} ${did} | profile ${run === undefined ? "-" : runsIn(run)}`);
  };
  for (let i = 0; i < steps; i++) {
    const w = pick(rng, windows);
    if (w.game === null) {
      act(w, true, () => open(w));
      tell(w, "opens");
      continue;
    }
    const { game } = w;
    const what = pick(rng, often);
    const deed = (): string | null => reads(w, () => deeds[what]?.(w, game) ?? null);
    const did = OUTSIDE.includes(what) ? deed() : act(w, IDLE.includes(what), deed);
    if (did !== null) tell(w, did);
  }
  // Everything is let go of, and each window stands at the title for a while.
  held.clear();
  for (let round = 0; round < 2; round++) {
    for (const w of windows) {
      act(w, true, () => {
        const game = w.game ?? open(w);
        reads(w, () => {
          toTitle(game);
          idle(game, 2500);
        });
      });
      tell(w, "stands at the title at last");
    }
  }
  for (const { game } of windows) game?.dispose?.();
  // And once more, as the player finds it the next day.
  const last = newWindow("The last one");
  const game = open(last);
  idle(game, 1500);
  tell(last, "opens the next day");
  const profile = game.run()?.profile;
  if (profile == null) throw new Error("the game has no profile");
  return { log, started, lost, legsLost, excused, twice, overwritten, numbers, profile };
}

const slotOf = (name: string): string => name.split(".")[0] ?? "";

const pick = <T>(rng: Rng, list: readonly T[]): T =>
  list[Math.floor(rng.next() * list.length)] as T;

function idle(game: DailyGame, ms: number): void {
  for (let t = 0; t < ms; t += FIXED_STEP_MS) game.idle?.(FIXED_STEP_MS);
}

/** Plays for `ms`, with darts all over the board, so no two runs go the same way. */
function pass(game: DailyGame, ms: number, rng: Rng): void {
  for (let t = 0; t < ms; t += FIXED_STEP_MS) {
    if (game.waiting) game.idle?.(FIXED_STEP_MS);
    else {
      const aim = { x: rng.next() * 300 - 150, y: rng.next() * 300 - 150 };
      game.step({ aim, breathe: false, throw: true }, FIXED_STEP_MS);
    }
  }
}

/** The run in `text`, from the file `name` of either kind, or null for none that can be read. */
function runIn(name: string, text: string | undefined): RunState | null {
  try {
    const decode = slotOf(name) === DAILY_SLOT ? decodeDailySave : decodeRunSave;
    return decode(text ?? "", PLACEHOLDER_LADDER).run;
  } catch {
    // Missing or damaged: it holds no run.
    return null;
  }
}

/** The IDs of the runs in the runs' files and backups, or only in those of `slot`, and of those with a lost leg. */
function savedIn(
  files: ReadonlyMap<string, string>,
  slot?: string,
): { readonly started: ReadonlySet<string>; readonly lost: ReadonlySet<string> } {
  const runs: RunState[] = [];
  for (const name of [RUN_SLOT, DAILY_SLOT]) {
    if (slot !== undefined && slot !== name) continue;
    const { save, backup } = slotFiles(name);
    for (const file of [save, backup]) {
      const run = runIn(file, files.get(file));
      if (run !== null) runs.push(run);
    }
  }
  const lost = runs.filter((run) => run.results.some((leg) => !leg.won));
  return { started: new Set(runs.map((r) => r.id)), lost: new Set(lost.map((r) => r.id)) };
}

/** The runs of either kind that the profile's file `text` has counted. */
function countedIn(text: string | undefined): readonly CountedRun[] {
  try {
    const { counted, daily } = decodeProfile(text ?? "");
    return [...counted.runs, ...daily.counted.runs];
  } catch {
    return [];
  }
}

function runsIn(text: string): string {
  try {
    const { totals, counted, daily } = decodeProfile(text);
    const list = (runs: typeof counted.runs): string => runs.map((r) => r.run).join();
    return `${totals.runs} [${list(counted.runs)}] daily [${list(daily.counted.runs)}]`;
  } catch {
    return "damaged";
  }
}
