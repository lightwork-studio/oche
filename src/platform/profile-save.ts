import type { ContentRegistry } from "../core/content/registry";
import {
  MAX_ENTRIES,
  NEW_PROFILE,
  nextRunNumber,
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
import { newRunId } from "./run-id";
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
 * have been held, and new to the profile, as the other one started. And a run that the profile has
 * counted under another number than it has, because it is open in two windows, gets that one. Its ID says
 * so (`RunState.id`). The number of any other run never changes.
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
  /**
   * What a new run starts with: an ID of its own, the next number after `after` and every run counted, and
   * the unlocks.
   */
  newRun(after: number, haste?: Haste): NewRun;
  /**
   * The run's own number (`ownNumber`), for a run that has a stand-in or another number. Null for any other run, and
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
  /** Says that `run` is stored after all, as it was last counted. It doesn't save. */
  stored(run: RunState): void;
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
   * Goes on from the file if another window has written it, before a run that window played is counted, and says
   * whether the profile is what the file holds. It doesn't save either.
   */
  refresh(haste?: Haste): boolean;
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
  /**
   * The same run as it was counted before it came back from an older save, in another window. It says of legs
   * that `run` knows nothing of.
   */
  readonly earlier: readonly OwedRun[];
}

/** Something earned since the last save, in the run with the ID `of`. */
interface FreshlyEarned extends EarnedNow {
  readonly of: string;
}

export function createProfileKeeper(
  storage: SaveStorage | null,
  content: ContentRegistry,
  /** Shared with the run's saves: when one of them has waited in vain, neither waits for a while. */
  patience: Patience,
  /** Whether every saved run is stored under its own number. While one isn't, the profile isn't saved. */
  allNumbered: () => boolean = () => true,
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
  /** The ID of the run played last while it isn't stored as the profile counted it, or null. */
  let unstored: string | null = null;

  // What isn't in the file yet, by the runs' IDs, to count it again on top of a file that says something
  // else.
  const owed = new Map<string, OwedRun>();
  let fresh: readonly FreshlyEarned[] = [];
  /** The floor of a reset, or null for none. */
  let resetAt: number | null = null;

  /** Makes `read` the profile, with everything owed on top. */
  const rebase = (read: Profile): void => {
    const file = withMetUnlocks(read);
    let next = resetAt === null ? file : resetProfile(file, resetAt);
    // The runs that have their number come first, so none of the others gets it.
    const runs = [...owed.values()].sort(
      (a, b) =>
        Number(a.run.provisional) - Number(b.run.provisional) || a.run.number - b.run.number,
    );
    const recount = ({ run, left, earlier }: OwedRun): OwedRun => {
      const before = earlier.map(recount);
      const own: RunState = { ...run, number: ownNumber(next, run), provisional: false };
      next = track(next, own, left, content, true).profile;
      return { run: own, left, earlier: before };
    };
    for (const entry of runs) owed.set(entry.run.id, recount(entry));
    // What was earned in the middle of a leg that isn't over. What the file lacks beyond that, another
    // window has reset.
    for (const { kind, id, of: runId } of fresh) {
      const of = owed.get(runId)?.run;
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
    else dirty = true;
    based = true;
    return true;
  };

  const write = (haste?: Haste): void => {
    const wasReadOnly = slot.readOnly;
    // One wait for all of it. A file that can't be read isn't written over, since it may be a newer one.
    const left = sharedHaste(haste);
    const found = wasReadOnly ? "same" : slot.look(left());
    if (found === "changed") reload(left());
    if (slot.locked) return;
    if (found === "held") saved = { ok: false, reason: "storage", message: "it can't be read" };
    else saved = dirty ? slot.save(encodeProfile(profile), left()) : { ok: true };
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
    if (dirty && !slot.locked && unstored === null && allNumbered()) write(haste);
  };
  const read = (haste?: Haste): boolean => slot.locked && reload(haste);
  /**
   * Goes on from the file if another window has written it, before the profile is used for something
   * else than counting. Says whether it goes on from what the file holds.
   */
  const refresh = (haste = patience.haste()): boolean => {
    if (slot.locked || slot.readOnly) return false;
    const left = sharedHaste(haste);
    const found = slot.look(left());
    if (found === "changed") {
      // Of a damaged file it reads the backup, which doesn't say what the file had.
      return reload(left()) && loaded.status === "loaded" && loaded.from === "save";
    }
    if (found === "held") patience.tried(haste, false, PROFILE_SLOT);
    return found === "same";
  };

  const count = (seen: RunState, inPlay: LegRecord | null, left: boolean): readonly EarnedNow[] => {
    // It counts under its own number, also before whoever holds it has given it that.
    const number = numberOf(seen);
    const run = number === null ? seen : { ...seen, number, provisional: false };
    const before = owed.get(run.id);
    const leftBefore =
      before?.run.results.length === run.results.length ? (before?.left ?? null) : null;
    const earlier =
      before === undefined
        ? []
        : [...before.earlier, { ...before, earlier: [] }].filter((b) => !goesOnFrom(run, b.run));
    owed.set(run.id, { run, left: left ? inPlay : leftBefore, earlier });
    const next = track(profile, run, inPlay, content, left);
    if (!same(next.profile, profile)) {
      profile = next.profile;
      dirty = true;
    }
    fresh = [...fresh, ...next.earned.map((e) => ({ ...e, of: run.id }))];
    return next.earned;
  };

  const numberOf = (run: RunState): number | null => {
    if (slot.locked || slot.readOnly) return null;
    const number = ownNumber(profile, run);
    return run.provisional || number !== run.number ? number : null;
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
      const failed =
        (saved !== null && !saved.ok) || (dirty && !(unstored === null && allNumbered()));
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
        id: newRunId(),
        number: nextRunNumber(profile, after),
        provisional: slot.locked || slot.readOnly,
        unlocked: openUpgrades(profile, content),
      };
    },
    numberOf,
    counts: (run) => run.provisional || stillCounts(profile, run),
    track(run, inPlay, haste, runSaved = true) {
      const before = profile;
      const now = count(run, inPlay, false);
      // A run that isn't played adds nothing, and holds nothing up when its save fails again.
      if (runSaved) unstored = null;
      else if (profile !== before) unstored = run.id;
      save(haste);
      return now;
    },
    stored(run) {
      if (unstored === run.id) unstored = null;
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
    refresh,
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

/** Whether `run` has every leg that `before`, a state of the same run, has, and so says all of it. */
function goesOnFrom(run: RunState, before: RunState): boolean {
  const legs = run.results.slice(0, before.results.length);
  return JSON.stringify(legs) === JSON.stringify(before.results);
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
