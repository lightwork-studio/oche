import type { ContentRegistry } from "../core/content/registry";
import { NEW_PROFILE, type Profile, resetProfile } from "../core/meta/profile";
import { decodeProfile, encodeProfile } from "../core/meta/profile-save";
import { type EarnedNow, track } from "../core/meta/track";
import { openUpgrades } from "../core/meta/unlocks";
import type { NewRun, RunState } from "../core/run/run";
import { NewerSaveError } from "../core/run/save";
import type { LegRecord } from "../core/run/tally";
import type { Patience } from "./patience";
import { createSaveSlot, type LoadResult, type SaveResult, type SaveStorage } from "./save-slot";
import type { Haste } from "./storage";

/** The name of the profile's save slot: the files `profile`, `profile.backup` and so on. */
export const PROFILE_SLOT = "profile";

/** How long after a failed save, or a load that found the file held, it is tried again. */
export const PROFILE_RETRY_MS = 1000;

/** Why nothing earned now is kept, as for the run: see `HudUnsaved`. */
export type ProfileUnsaved = "newer" | "locked" | "storage";

/** What the player should be told about their profile's file. */
export type ProfileNotice = "newer" | "unreadable" | "backup" | "locked";

/**
 * The player's profile while the game runs: loaded from its own save slot (`save-slot.ts`, so with a
 * backup, copies of what can't be read, and a newer game's file left alone), brought up to date with
 * the run, and saved after it.
 *
 * It never stands in the way of playing, and never throws:
 * - **Unreadable**, both the file and its backup: a new profile starts, the slot keeps copies, and
 *   the player is told. The run in play counts again from its first leg, which it holds.
 * - **From a newer game**: the file is left as it is, and what is earned here is only kept until the
 *   page closes.
 * - **Held by another program**: nothing is written over it. A new profile counts meanwhile, and once
 *   the file can be read, the runs played meanwhile are counted again on top of what is in it
 *   (`retry`). The runs started meanwhile couldn't know which number was next, so they get new ones,
 *   after the profile's: `retry` says by how much, for the run in play.
 * - **Can't be written**: it is tried again every `PROFILE_RETRY_MS`, and with every change.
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
  newRun(after: number): NewRun;
  /** Counts what is new of `run` and its leg in play, saves the profile if it changed, and says what was earned. */
  track(run: RunState, inPlay: LegRecord | null, haste?: Haste): readonly EarnedNow[];
  /** Saves the profile if it has changed since it was last saved. */
  save(haste?: Haste): void;
  /**
   * Moves on by `dtMs`, and once `PROFILE_RETRY_MS` are over tries again what failed. Gives how far
   * the numbers of the runs from `from` on moved, once a held file was read, or null.
   */
  retry(dtMs: number, haste: Haste | undefined): Renumbered | null;
  /** Reads a held file now. As `retry`. */
  read(haste?: Haste): Renumbered | null;
  /** Clears the profile, and says whether it did: not while its file is a newer game's, or held. */
  reset(): boolean;
}

export interface Renumbered {
  /** The number of the first run that moved. */
  readonly from: number;
  /** What to add to it, and to every one after it. */
  readonly by: number;
}

export function createProfileKeeper(
  storage: SaveStorage | null,
  content: ContentRegistry,
  /** Shared with the run's saves: when one of them has waited in vain, neither waits for a while. */
  patience: Patience,
): ProfileKeeper {
  const slot = createSaveSlot(storage, PROFILE_SLOT, {
    decode: (text) => decodeProfile(text),
    isNewer: (error) => error instanceof NewerSaveError,
  });
  let loaded = slot.load();
  warnOf(loaded);
  let profile: Profile = loaded.status === "loaded" ? loaded.value : NEW_PROFILE;
  let notice = noticeFor(loaded);
  let saved: SaveResult | null = null;
  let dirty = false;
  let warned = false;
  let sinceMs = 0;
  /** The runs counted while the file was held, by number, as they were last seen. */
  const owed = new Map<number, RunState>();
  /** The number of the first run started while the file was held, or null. */
  let startedHeld: number | null = null;

  const save = (haste?: Haste): void => {
    // A held file is read before anything is saved over it (`read`).
    if (!dirty || slot.locked) return;
    const wasReadOnly = slot.readOnly;
    saved = slot.save(encodeProfile(profile), haste);
    if (saved.ok || saved.reason === "storage") patience.tried(haste, saved.ok);
    sinceMs = 0;
    dirty = !saved.ok;
    if (slot.readOnly && !wasReadOnly) notice = "newer";
    if (saved.ok) warned = false;
    else if (!warned && (saved.reason === "storage" || saved.reason === "invalid")) {
      warned = true;
      console.warn(`oche: the profile wasn't saved: ${saved.message}`);
    }
  };

  const read = (haste?: Haste): Renumbered | null => {
    if (!slot.locked) return null;
    sinceMs = 0;
    loaded = slot.load(haste);
    if (loaded.status === "locked") return null;
    warnOf(loaded);
    notice = noticeFor(loaded);
    const meanwhile = profile;
    // Nothing in the file to add to: what counted meanwhile is the profile.
    const base = loaded.status === "loaded" ? loaded.value : null;
    let moved: Renumbered | null = null;
    if (base !== null) {
      if (startedHeld !== null && startedHeld <= base.counted.run) {
        moved = { from: startedHeld, by: base.counted.run - startedHeld + 1 };
      }
      const numberOf = (run: number): number =>
        moved !== null && run >= moved.from ? run + moved.by : run;
      profile = base;
      for (const run of [...owed.values()].sort((a, b) => a.number - b.number)) {
        const again = track(profile, { ...run, number: numberOf(run.number) }, null, content);
        profile = again.profile;
      }
      // What was earned in the middle of a leg that was never finished.
      const missing = (kind: "unlocks" | "achievements") => {
        const have = new Set(profile[kind].map((e) => e.id));
        return meanwhile[kind]
          .filter((e) => !have.has(e.id))
          .map((e) => ({ id: e.id, run: numberOf(e.run) }));
      };
      profile = {
        ...profile,
        unlocks: [...profile.unlocks, ...missing("unlocks")],
        achievements: [...profile.achievements, ...missing("achievements")],
      };
    }
    dirty = owed.size > 0;
    owed.clear();
    startedHeld = null;
    save(haste);
    return moved;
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
      return storage === null || (saved !== null && !saved.ok) ? "storage" : null;
    },
    get notice() {
      return notice;
    },
    dismiss() {
      notice = null;
    },
    newRun(after) {
      const number = Math.max(after, profile.counted.run) + 1;
      if (slot.locked) {
        startedHeld ??= number;
        // The player may have dismissed it for the run before.
        notice = "locked";
      }
      return { number, unlocked: openUpgrades(profile, content) };
    },
    track(run, inPlay, haste) {
      if (slot.locked) owed.set(run.number, run);
      const next = track(profile, run, inPlay, content);
      if (JSON.stringify(next.profile) !== JSON.stringify(profile)) {
        profile = next.profile;
        dirty = true;
      }
      save(haste);
      return next.earned;
    },
    save,
    retry(dtMs, haste) {
      if (!dirty && !slot.locked) return null;
      sinceMs += dtMs;
      if (sinceMs < PROFILE_RETRY_MS) return null;
      if (slot.locked) return read(haste);
      if (!slot.readOnly) save(haste);
      return null;
    },
    read,
    reset() {
      if (slot.readOnly || slot.locked) return false;
      profile = resetProfile(profile);
      dirty = true;
      save();
      // A newer game's file came up as this was saved: it is as it was.
      return !slot.readOnly;
    },
  };
}

function warnOf(loaded: LoadResult<Profile>): void {
  if (loaded.problems.length > 0) {
    console.warn(`oche: the profile had problems: ${loaded.problems.join("; ")}`);
  }
}

function noticeFor(loaded: LoadResult<Profile>): ProfileNotice | null {
  switch (loaded.status) {
    case "newer":
    case "unreadable":
    case "locked":
      return loaded.status;
    case "loaded":
      return loaded.from === "backup" ? "backup" : null;
    case "empty":
      return null;
  }
}
