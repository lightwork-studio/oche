import type { ContentRegistry } from "../core/content/registry";
import {
  countedLike,
  countedOf,
  MAX_ENTRIES,
  NEW_PROFILE,
  nextRunNumber,
  numberTaken,
  ownNumber,
  type Profile,
  resetProfile,
  stillCounts,
} from "../core/meta/profile";
import { decodeProfile, encodeProfile } from "../core/meta/profile-save";
import { type EarnedNow, track } from "../core/meta/track";
import { openUpgrades, withMetUnlocks } from "../core/meta/unlocks";
import type { NewRun, RunState } from "../core/run/run";
import { NewerSaveError } from "../core/run/save";
import type { LegRecord } from "../core/run/tally";
import type { Patience } from "./patience";
import { createSaveSlot, type LoadResult, type SaveResult, type SaveStorage } from "./save-slot";
import { type Haste, sharedHaste } from "./storage";

/** The name of the profile's save slot: the files `profile`, `profile.backup` and so on. */
export const PROFILE_SLOT = "profile";

/** How long after a failed save, or a load that found the file held, it is tried again. */
export const PROFILE_RETRY_MS = 1000;

/** Why nothing earned now is kept, as for the run: see `HudUnsaved`. */
export type ProfileUnsaved = "newer" | "locked" | "storage";

/** What the player should be told about their profile's file. */
export type ProfileNotice = "newer" | "unreadable" | "unreadable-lost" | "backup" | "locked";

/**
 * The player's profile while the game runs: loaded from its own save slot (`save-slot.ts`, so with a
 * backup, copies of what can't be read, and a newer game's file left alone), brought up to date with
 * the run, and saved after it.
 *
 * It never stands in the way of playing, and never throws:
 * - **Unreadable**, both the file and its backup: a new profile starts, the slot keeps copies while
 *   it has room, and the player is told. The run in play counts again from its first leg, which it
 *   holds.
 * - **From a newer game**: the file is left as it is, and what is earned here is only kept until the
 *   page closes.
 * - **Held by another program**: nothing is written over it. A new profile counts meanwhile, and once
 *   the file can be read, the runs played meanwhile are counted again on top of what is in it
 *   (`read`).
 * - **Written by another window**: what this one hasn't saved yet is counted on top of what is in the
 *   file, in the same way.
 * - **Can't be written**: it is tried again every `PROFILE_RETRY_MS`, and with every change.
 * Whatever it has to read and write at a time, it waits for held files once, as one save does.
 *
 * **Never ahead of the run.** While the run itself can't be saved, neither is what the profile counted
 * of it: a game that stops then goes on from the older run and the older profile, which agree.
 *
 * **Unlocks already met** when the file is read (`withMetUnlocks`) are the player's at once. They
 * alone are no reason to write the file: they are in it with the next change, and until then every
 * read finds them again.
 *
 * **Numbers.** A run started while the file is held, or a newer game's, can't know which number is
 * next. It gets a stand-in (`RunState.provisional`), and its own once the file was read (`numberOf`).
 * A run whose number another one was counted under gets a new one in the same way: the saved run may
 * have been held, and new to the profile, as the other one started. The number of any other run never
 * changes. The game may be open in two windows that hold the same run, and either can give it its number.
 * So before a run gets one, the profile and the run's own file are asked whether it has one already
 * (`numberIn`), and no run counts twice. Where they can't tell two runs apart, the two count as one.
 *
 * **Two saved runs.** The daily run has a slot of its own (`run-save.ts`), and the profile counts both it
 * and the other run. Whoever plays them gives both their numbers before the profile is saved. Beyond that,
 * a run that can't be saved holds the profile back only while it is the one played: the other one's
 * progress is saved all the same. Should the game stop then, the run that wasn't saved is behind its
 * profile, and what is played of it again counts only once it goes beyond that.
 */
export interface ProfileKeeper {
  readonly profile: Profile;
  /** How the last load went. */
  readonly loaded: LoadResult<Profile>;
  /** How the last save went, or null before the first. */
  readonly saved: SaveResult | null;
  readonly unsaved: ProfileUnsaved | null;
  /** What to tell the player, until `dismiss`. */
  readonly notice: ProfileNotice | null;
  dismiss(): void;
  /** What a new run starts with: the next number after `after` and every run counted, and the unlocks. */
  newRun(after: number, haste?: Haste): NewRun;
  /**
   * Says that `run` comes from the backup of the run's file. If it has a stand-in, it may be a run that
   * had its number by the save after it, which is damaged: then it is the last one counted with its
   * seed.
   */
  fromBackup(run: RunState): void;
  /**
   * The run's own number, for a run that has a stand-in or another run's. Null for any other run, and
   * while the file can't say it. Whoever holds the run gives it the number, and saves it before the
   * profile.
   */
  numberOf(run: RunState): number | null;
  /** Whether anything `run` does from now on still counts (`stillCounts`). */
  counts(run: RunState): boolean;
  /**
   * Counts what is new of `run` and its leg in play, saves the profile if it changed, and says what
   * was earned. `runSaved` says whether the run could be stored as it is.
   */
  track(
    run: RunState,
    inPlay: LegRecord | null,
    haste?: Haste,
    runSaved?: boolean,
  ): readonly EarnedNow[];
  /**
   * Counts the run and the visits of its leg in play for good, as another run takes its place. It
   * doesn't save.
   */
  leave(run: RunState, inPlay: LegRecord | null): void;
  /** Saves the profile if it has changed since it was last saved. */
  save(haste?: Haste): void;
  /**
   * Moves on by `dtMs`, and once `PROFILE_RETRY_MS` are over tries again what failed. Says whether it
   * read a held file, as `read` does.
   */
  retry(dtMs: number, haste: Haste | undefined): boolean;
  /**
   * Reads a held file now, and says whether it could. It doesn't save, since the run at the oche may
   * get its number first (`numberOf`).
   */
  read(haste?: Haste): boolean;
  /**
   * Clears the profile, and says whether it did: not while its file is a newer game's, or held.
   * `run` is the number of the run the player is in, or 0: nothing of it counts any more.
   */
  reset(run: number): boolean;
}

/** A run counted since the last save, as it was last seen. */
interface OwedRun {
  readonly run: RunState;
  /** The leg the player left it in, or null. */
  readonly left: LegRecord | null;
}

/**
 * What the page knows of a run that needs a number from the run's own file. `keys` are all the keys it has
 * known the run by (`runKey`). It is the number another window has saved the run with. Or it is which
 * numbers aren't the run's, when another window may have counted it under one the page hasn't seen. Null
 * when no other window can have it.
 */
export type Elsewhere = (
  keys: readonly string[],
) => number | { readonly not: readonly number[] } | null;

/** What a run of this page went by. */
interface Names {
  /** Its keys, those with a stand-in too. */
  readonly keys: readonly string[];
  /** Its numbers, without a stand-in. The last one is its own. */
  readonly numbers: readonly number[];
}

/** Something earned since the last save, in the run with the key `of`. */
interface FreshlyEarned extends EarnedNow {
  readonly of: string;
}

/**
 * Tells the runs of a page apart, also those whose number is only a stand-in. All runs of a page have
 * numbers of their own, so two tries at one day's daily run differ in it.
 */
export function runKey({ number, provisional, seed }: RunState): string {
  return `${provisional ? "stand-in" : "run"} ${number} ${seed}`;
}

export function createProfileKeeper(
  storage: SaveStorage | null,
  content: ContentRegistry,
  /** Shared with the run's saves: when one of them has waited in vain, neither waits for a while. */
  patience: Patience,
  /** Whether every saved run is stored under its own number. While one isn't, the profile isn't saved. */
  allNumbered: () => boolean = () => true,
  /** Without it, no other window has any of the runs. */
  elsewhere: Elsewhere = () => null,
): ProfileKeeper {
  const slot = createSaveSlot(storage, PROFILE_SLOT, {
    decode: (text) => decodeProfile(text),
    isNewer: (error) => error instanceof NewerSaveError,
  });
  let loaded = slot.load();
  warnOf(loaded);
  let profile: Profile = loaded.status === "loaded" ? withMetUnlocks(loaded.value) : NEW_PROFILE;
  let notice = noticeFor(loaded);
  let saved: SaveResult | null = null;
  let dirty = false;
  let warned = false;
  let sinceMs = 0;
  /** Whether `profile` goes on from the player's file, and not from a new one while that is held. */
  let based = !slot.locked;
  /** Whether the run played last was stored as the profile counted it. */
  let runStored = true;

  // What isn't in the file yet, to count it again on top of a file that says something else.
  const owed = new Map<string, OwedRun>();
  let fresh: readonly FreshlyEarned[] = [];
  /** The floor of a reset, or null for none. */
  let resetAt: number | null = null;
  /** What every run of this page went by, by each key it had. */
  const names = new Map<string, Names>();
  /** The runs with a stand-in that came from the backup, by their key. */
  const backups = new Set<string>();
  const namesOf = (run: RunState): Names =>
    names.get(runKey(run)) ?? { keys: [runKey(run)], numbers: run.provisional ? [] : [run.number] };
  /** Notes that `run` is number `number` from now on, and gives it as that. */
  const give = (run: RunState, number: number): RunState => {
    const own: RunState = { ...run, number, provisional: false };
    const { keys, numbers } = namesOf(run);
    const all: Names = {
      keys: [...new Set([...keys, runKey(own)])],
      numbers: [...numbers.filter((n) => n !== number), number],
    };
    for (const key of all.keys) names.set(key, all);
    return own;
  };
  /**
   * The number `run` counts under, going by `counted`. No run may count under two, so before it gets a new
   * one, everything is asked that can say it has one already:
   * - the profile, for any number this page knows the run by. Another window may have counted it under one
   *   that this page has given up;
   * - the run's own file, which another window saves with the number before it saves the profile;
   * - the profile once more, for a run with the same seed that isn't another one of this page, but only
   *   when another window or an older game may have counted it. A player can play a seed twice, and all
   *   tries at a daily run share theirs.
   */
  const numberIn = (run: RunState, counted: Profile): number => {
    if (!run.provisional && !stillCounts(counted, run)) return run.number;
    const { runs } = countedLike(counted, run);
    const under = (number: number): boolean =>
      runs.some((r) => r.run === number && r.seed === run.seed);
    const free = (number: number): boolean => !numberTaken(counted, { ...run, number });
    const { keys, numbers: known } = namesOf(run);
    const own = known.at(-1);
    if (own !== undefined && under(own)) return own;
    const before = known.filter(under).at(-1);
    if (before !== undefined) return before;
    if (own !== undefined && free(own)) return own;
    const said = elsewhere(keys);
    if (typeof said === "number" && free(said)) return said;
    if (said !== null || backups.has(runKey(run))) {
      const not = typeof said === "object" && said !== null ? said.not : [];
      const twin = runs
        .filter((r) => r.seed === run.seed && !not.includes(r.run))
        .filter((r) => !names.has(runKey({ ...run, number: r.run, provisional: false })))
        .at(-1);
      if (twin !== undefined) return twin.run;
    }
    return own === undefined ? nextRunNumber(counted) : ownNumber(counted, { ...run, number: own });
  };

  /** Owes `own` in place of `run`, which is the same run under the number it had before. */
  const owe = (run: RunState, own: RunState, left: LegRecord | null): void => {
    owed.delete(runKey(run));
    owed.set(runKey(own), { run: own, left });
    fresh = fresh.map((e) => (e.of === runKey(run) ? { ...e, of: runKey(own) } : e));
  };

  /** Makes `read` the profile, with everything owed on top. */
  const rebase = (read: Profile): void => {
    const file = withMetUnlocks(read);
    let next = resetAt === null ? file : resetProfile(file, resetAt);
    // The runs that have their number come first, so none of the others gets it.
    const runs = [...owed.values()].sort(
      (a, b) =>
        Number(a.run.provisional) - Number(b.run.provisional) || a.run.number - b.run.number,
    );
    owed.clear();
    for (const { run, left } of runs) {
      const own = give(run, numberIn(run, next));
      next = track(next, own, left, content, true).profile;
      owe(run, own, left);
    }
    // What was earned in the middle of a leg that isn't over. What the file lacks beyond that, another
    // window has reset.
    for (const { kind, id, of: key } of fresh) {
      const of = owed.get(key)?.run;
      const list = kind === "unlock" ? "unlocks" : "achievements";
      if (of === undefined || !stillCounts(next, of) || next[list].length >= MAX_ENTRIES) continue;
      if (next[list].some((e) => e.id === id)) continue;
      next = { ...next, [list]: [...next[list], { id, run: of.number }] };
    }
    profile = next;
    dirty = !same(next, file);
  };

  /** Reads the file, which is held or changed, and goes on from it. Says whether it could be read. */
  const reload = (haste?: Haste): boolean => {
    const wasLocked = slot.locked;
    sinceMs = 0;
    const result = slot.load(haste);
    if (result.status === "locked") {
      patience.tried(haste, false, PROFILE_SLOT);
      if (!wasLocked) notice = "locked";
      return false;
    }
    loaded = result;
    warnOf(loaded);
    if (wasLocked || loaded.status === "newer") notice = noticeFor(loaded);
    if (loaded.status === "newer") return true;
    // Once the profile goes on from the file, only a newer text of the file itself says more.
    if (loaded.status === "loaded" && (loaded.from === "save" || !based)) rebase(loaded.value);
    else if (!based) rebase(NEW_PROFILE);
    else {
      // The profile goes on as it is, and has counted the runs with a stand-in under that. It is their own
      // number now: under another one they would count again.
      for (const { run, left } of [...owed.values()]) {
        if (run.provisional && countedOf(profile, run) !== null) {
          owe(run, give(run, run.number), left);
        }
      }
      dirty = true;
    }
    based = true;
    return true;
  };

  const write = (haste?: Haste): void => {
    const wasReadOnly = slot.readOnly;
    // One wait for all of it. A file that can't even be read isn't waited for again to replace it.
    const left = sharedHaste(haste);
    const found = wasReadOnly ? "same" : slot.look(left());
    if (found === "changed") reload(left());
    if (slot.locked) return;
    saved = dirty
      ? slot.save(encodeProfile(profile), found === "held" ? "quick" : left())
      : { ok: true };
    if (saved.ok || saved.reason === "storage") patience.tried(haste, saved.ok, PROFILE_SLOT);
    sinceMs = 0;
    dirty = !saved.ok;
    if (slot.readOnly && !wasReadOnly) notice = "newer";
    if (saved.ok) {
      warned = false;
      owed.clear();
      fresh = [];
      resetAt = null;
    } else if (!warned && (saved.reason === "storage" || saved.reason === "invalid")) {
      warned = true;
      console.warn(`oche: the profile wasn't saved: ${saved.message}`);
    }
  };
  const save = (haste?: Haste): void => {
    // A held file is read before anything is saved over it (`read`).
    if (dirty && !slot.locked && runStored && allNumbered()) write(haste);
  };
  const read = (haste?: Haste): boolean => slot.locked && reload(haste);
  /**
   * Goes on from the file if another window has written it, before the profile is used for something
   * else than counting.
   */
  const refresh = (haste = patience.haste()): void => {
    if (slot.locked || slot.readOnly) return;
    const left = sharedHaste(haste);
    const found = slot.look(left());
    if (found === "changed") reload(left());
    else if (found === "held") patience.tried(haste, false, PROFILE_SLOT);
  };

  const count = (seen: RunState, inPlay: LegRecord | null, left: boolean): readonly EarnedNow[] => {
    // It counts under its own number, also before whoever holds it has given it that.
    const number = seen.provisional ? null : numberOf(seen);
    const run = number === null ? seen : { ...seen, number };
    // Known by its number, it isn't taken for another run with its seed.
    if (!run.provisional) give(run, run.number);
    const key = runKey(run);
    const before = owed.get(key);
    const leftBefore =
      before?.run.results.length === run.results.length ? (before?.left ?? null) : null;
    owed.set(key, { run, left: left ? inPlay : leftBefore });
    const next = track(profile, run, inPlay, content, left);
    if (!same(next.profile, profile)) {
      profile = next.profile;
      dirty = true;
    }
    fresh = [...fresh, ...next.earned.map((e) => ({ ...e, of: key }))];
    return next.earned;
  };

  const numberOf = (run: RunState): number | null => {
    if (slot.locked || slot.readOnly) return null;
    const number = numberIn(run, profile);
    if (number === run.number && !run.provisional) return null;
    give(run, number);
    return number;
  };

  return {
    get profile() {
      return profile;
    },
    get loaded() {
      return loaded;
    },
    get saved() {
      return saved;
    },
    get unsaved() {
      if (slot.readOnly) return "newer";
      if (slot.locked) return "locked";
      const failed = (saved !== null && !saved.ok) || (dirty && !(runStored && allNumbered()));
      return storage === null || failed ? "storage" : null;
    },
    get notice() {
      return notice;
    },
    dismiss() {
      notice = null;
    },
    newRun(after, haste) {
      refresh(haste);
      // The player may have dismissed it for the run before.
      if (slot.locked) notice = "locked";
      return {
        number: nextRunNumber(profile, after),
        provisional: slot.locked || slot.readOnly,
        unlocked: openUpgrades(profile, content),
      };
    },
    fromBackup(run) {
      if (run.provisional) backups.add(runKey(run));
    },
    numberOf,
    counts: (run) => run.provisional || stillCounts(profile, run),
    track(run, inPlay, haste, runSaved = true) {
      const before = profile;
      const now = count(run, inPlay, false);
      // A run that isn't played adds nothing, and holds nothing up when its save fails again.
      if (runSaved || profile !== before) runStored = runSaved;
      save(haste);
      return now;
    },
    leave(run, inPlay) {
      count(run, inPlay, true);
    },
    save,
    retry(dtMs, haste) {
      if (!dirty && !slot.locked) return false;
      sinceMs += dtMs;
      if (sinceMs < PROFILE_RETRY_MS) return false;
      if (slot.locked) return read(haste);
      if (!slot.readOnly) save(haste);
      return false;
    },
    read,
    reset(run) {
      refresh();
      if (slot.readOnly || slot.locked) return false;
      profile = resetProfile(profile, run);
      resetAt = profile.counted.floor;
      owed.clear();
      fresh = [];
      dirty = true;
      // Nothing of the run counts any more, so it doesn't matter whether that is stored.
      write(patience.haste());
      // A newer game's file came up as this was saved: it is as it was.
      return !slot.readOnly;
    },
  };
}

function same(a: Profile, b: Profile): boolean {
  return JSON.stringify(a) === JSON.stringify(b);
}

function warnOf(loaded: LoadResult<Profile>): void {
  if (loaded.problems.length > 0) {
    console.warn(`oche: the profile had problems: ${loaded.problems.join("; ")}`);
  }
}

function noticeFor(loaded: LoadResult<Profile>): ProfileNotice | null {
  switch (loaded.status) {
    case "newer":
    case "locked":
      return loaded.status;
    case "unreadable":
      return loaded.kept ? "unreadable" : "unreadable-lost";
    case "loaded":
      return loaded.from === "backup" ? "backup" : null;
    case "empty":
      return null;
  }
}
