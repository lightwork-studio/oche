import type { Profile } from "../../core/meta/profile";
import { decodeProfile } from "../../core/meta/profile-save";
import { createRng, type Rng } from "../../core/rng";
import { PROFILE_SLOT } from "../../platform/profile-save";
import { DAILY_SLOT, RUN_SLOT } from "../../platform/run-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { createDailyGame, type DailyGame } from "../../render/daily-game";
import { FIXED_STEP_MS } from "../../render/loop";
import { type RunPage, SCREEN_GUARD_MS } from "../../render/run-scene";
import { pickStyle } from "../pick-style";

/**
 * Random histories of a player with two windows of the game on one storage, whose files other programs
 * hold and damage, and whose windows crash. They look for a run that counts twice: whatever happens, the
 * profile must not know of more runs than the player started, nor of more legs than they lost.
 */
export interface HistoryKind {
  /** How many windows there are: 1 or 2. */
  readonly windows: 1 | 2;
  /** Whether files get damaged. */
  readonly damage: boolean;
  /** Whether the player types in the same seed now and then. */
  readonly sameSeed: boolean;
  readonly daily: boolean;
}

export interface History {
  /** What the player did, a line each, to follow a failure. */
  readonly log: readonly string[];
  readonly started: number;
  readonly lost: number;
  readonly profile: Profile;
}

const NOW = new Date(2026, 11, 24, 20);
const SLOTS = [PROFILE_SLOT, RUN_SLOT, DAILY_SLOT] as const;

interface Window {
  readonly name: string;
  game: DailyGame | null;
  events: EventTarget;
}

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
  let started = 0;
  let lost = 0;
  let opened = 0;
  const windows = ["A", "B"]
    .slice(0, kind.windows)
    .map((name): Window => ({ name, game: null, events: new EventTarget() }));

  const open = (w: Window): DailyGame => {
    w.events = new EventTarget();
    const page: RunPage = { events: w.events, hidden: () => false };
    // Every page has a seed of its own (`main.ts`).
    w.game = createDailyGame(`page-${++opened}`, { storage, page, now: () => NOW });
    return w.game;
  };
  const start = (game: DailyGame, begin: () => void, daily: boolean): boolean => {
    const before = game.run();
    begin();
    // It asks once more when the other window's run turns up only then.
    for (let i = 0; i < 3 && game.run()?.screen === "confirm"; i++) {
      idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
      game.confirmNewRun?.();
      if (!daily && game.run()?.screen === "style") pickStyle(game);
    }
    if (!daily && game.run()?.screen === "style") pickStyle(game);
    const now = game.run();
    if (now?.screen !== null || now === before) return false;
    started++;
    return true;
  };
  const toTitle = (game: DailyGame): void => {
    if (game.run()?.screen === "title") return;
    if (game.run()?.screen !== "summary") game.pause?.();
    game.quitToMenu?.();
    idle(game, SCREEN_GUARD_MS + FIXED_STEP_MS);
  };
  const deeds: Record<string, (w: Window, game: DailyGame) => string | null> = {
    run(_w, game) {
      toTitle(game);
      const typed = kind.sameSeed && rng.next() < 0.4 ? "same" : undefined;
      return start(game, () => game.newRun?.(typed), false)
        ? `run ${game.run()?.seed} (${game.run()?.number})`
        : null;
    },
    daily(_w, game) {
      if (!kind.daily) return null;
      toTitle(game);
      return start(game, () => game.startDaily(), true) ? `daily (${game.run()?.number})` : null;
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
    lose(_w, game) {
      if (game.run()?.screen !== null) return null;
      for (let i = 0; i < 40_000 && game.state.phase !== "leg-over"; i++) {
        // Past the board, each time somewhere else.
        const aim = { x: 230 + Math.floor(rng.next() * 40), y: 0 };
        game.step({ aim, breathe: false, throw: true }, FIXED_STEP_MS);
      }
      if (game.state.phase !== "leg-over") throw new Error("the leg didn't end");
      lost++;
      game.resultAction();
      return "loses the leg";
    },
    play(_w, game) {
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
      w.game = null;
      return "crashes";
    },
    close(w, game) {
      w.events.dispatchEvent(new Event("pagehide"));
      game.dispose?.();
      w.game = null;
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
    ...["run", "run", "daily", "daily", "goOn", "goOn", "play", "play", "play", "lose"],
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
    const run = storage.files.get(PROFILE_SLOT);
    log.push(`${w.name} ${did} | profile ${run === undefined ? "-" : runsIn(run)}`);
  };
  for (let i = 0; i < steps; i++) {
    const w = pick(rng, windows);
    if (w.game === null) {
      open(w);
      tell(w, "opens");
      continue;
    }
    const did = deeds[pick(rng, often)]?.(w, w.game) ?? null;
    if (did !== null) tell(w, did);
  }
  // Everything is let go of, and each window stands at the title for a while.
  held.clear();
  for (let round = 0; round < 2; round++) {
    for (const w of windows) {
      const game = w.game ?? open(w);
      toTitle(game);
      idle(game, 2500);
      tell(w, "stands at the title at last");
    }
  }
  for (const { game } of windows) game?.dispose?.();
  // And once more, as the player finds it the next day.
  const last = { name: "C", game: null, events: new EventTarget() };
  const game = open(last);
  idle(game, 1500);
  tell(last, "opens the next day");
  const profile = game.run()?.profile;
  if (profile == null) throw new Error("the game has no profile");
  return { log, started, lost, profile };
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

function runsIn(text: string): string {
  try {
    const { totals, counted, daily } = decodeProfile(text);
    const list = (runs: typeof counted.runs): string => runs.map((r) => r.run).join();
    return `${totals.runs} [${list(counted.runs)}] daily [${list(daily.counted.runs)}]`;
  } catch {
    return "damaged";
  }
}
