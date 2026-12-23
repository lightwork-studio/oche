import { GAME_CONTENT } from "../../src/core/content/game";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { SHOP } from "../../src/core/content/shop";
import {
  areStrangers,
  continuesProfile,
  descendsFrom,
  mergeProfiles,
} from "../../src/core/meta/merge";
import { NEW_PROFILE, type Profile } from "../../src/core/meta/profile";
import { decodeProfile, encodeProfile } from "../../src/core/meta/profile-save";
import { decodeRunSave, encodeRunSave, NewerSaveError } from "../../src/core/run/save";
import type { RunSave } from "../../src/core/run/session";
import { assertShopContent } from "../../src/core/run/shop";
import { PROFILE_SLOT } from "../../src/platform/profile-save";
import { RUN_SLOT } from "../../src/platform/run-save";
import { createSaveSlot, type SaveSlot, slotFiles } from "../../src/platform/save-slot";
import type { TextStorage } from "../../src/platform/storage";
import type { SteamCloud } from "./client";
import {
  type CloudSaves,
  decodeCloudSaves,
  decodeSyncState,
  encodeCloudSaves,
  encodeSyncState,
  MAX_POINTS,
  type SaveTexts,
  type SyncPoint,
  type SyncState,
} from "./cloud-files";
import { CLOUD_FILE } from "./config";
import { includes, isWhereTheyParted, type Upload, union } from "./history";

/**
 * Keeps the run and the profile the same on every PC the player uses, through one file in Steam
 * Cloud.
 *
 * **At the start**, before the page reads its saves, the copy from the cloud and the one on this PC
 * are brought together (`start`). **While the game runs**, what the page has saved is sent
 * (`send`). Nothing is taken from the cloud then, so nothing changes under the page.
 *
 * **Which copy is newer** is never a question of time. Each copy names the uploads it goes on from
 * (`History`), so:
 * - when only one side has changed since the two were the same, that side counts;
 * - a copy from the cloud that this PC knows already, such as an older one Steam brought back, never
 *   replaces anything;
 * - when both have changed, it is a conflict. The profiles are joined (`mergeProfiles`): what each PC
 *   counted since then adds up. There can be only one run, and that is the one still being played, or
 *   else the one that came further. A copy of everything a conflict replaces is kept beside the
 *   saves (`run.conflict.1` and so on).
 *
 * **Files that can't be used.** One that is damaged never replaces a good one, on either side: the
 * other side's is used, and the last profile synced (`SyncState.points`) helps one that lost
 * something. One from a newer game, on either side, is left alone, and nothing is synced until the
 * game is updated. So is a file another program holds. The saves on this PC go through their slots
 * (`save-slot.ts`), so every one that is replaced is still the backup.
 *
 * **Stopping in the middle** loses nothing and counts nothing twice: the state says what is about to
 * be replaced before it is (`SyncState.pending`), and names an upload before it is made.
 */
export interface CloudSync {
  /**
   * Brings both sides together. Throws when they can't be, with everything on both sides as it was
   * or as it should be, and then `send` does nothing for as long as the game runs. `late` says
   * whether the player has waited long enough: then the saves on this PC are left as they are.
   */
  start(late: () => boolean): void;
  /** Sends what is saved now, unless it was sent already. Throws when it can't. */
  send(): void;
}

export interface CloudSyncOptions {
  readonly cloud: Pick<SteamCloud, "read" | "write">;
  /** The folder of the player's saves. */
  readonly saves: TextStorage;
  /** The folder of the state (`SYNC_FILE`). */
  readonly states: TextStorage;
  /** The signed-in account. */
  readonly account: string;
  /** A name for this start of the game that no other has. */
  readonly session: string;
  readonly log: (message: string) => void;
}

export const SYNC_FILE = "sync";

/** How many copies of each file conflicts keep. The oldest makes room for a new one. */
export const MAX_CONFLICT_COPIES = 8;

/**
 * How many uploads of each session the state remembers. The last may not have arrived, if the game
 * stopped just then, and another PC goes on from the one before it.
 */
const SESSION_POINTS = 2;

/** The state on this PC, or null while there is none, or none that can be read. */
export function readSyncState(states: TextStorage): SyncState | null {
  const text = states.read(SYNC_FILE);
  if (text === null) return null;
  try {
    return decodeSyncState(text);
  } catch (error) {
    if (error instanceof NewerSaveError) throw error;
    return null;
  }
}

/** The state of a PC that has synced nothing yet with `account`. */
export function newSyncState(account: string): SyncState {
  return { account, history: [], points: [], pending: null };
}

/** One side's file, with what is in it. */
interface Side<T> {
  readonly text: string;
  readonly value: T;
}

export function createCloudSync(options: CloudSyncOptions): CloudSync {
  const { cloud, saves, states, account, session, log } = options;
  const isNewer = (error: unknown): boolean => error instanceof NewerSaveError;
  const runSlot = createSaveSlot(saves, RUN_SLOT, { decode: readRun, isNewer });
  const profileSlot = createSaveSlot(saves, PROFILE_SLOT, { decode: decodeProfile, isNewer });
  let state = newSyncState(account);
  let started = false;
  let uploads = 0;
  let sent: SaveTexts | null = null;

  const remember = (next: SyncState): void => {
    states.write(SYNC_FILE, encodeSyncState(next));
    state = next;
  };

  const localOf = <T, V>(slot: SaveSlot<V>, decode: (text: string) => T): Side<T> | null => {
    const loaded = slot.load();
    if (loaded.status === "newer" || loaded.status === "locked") {
      throw new Error(`the ${slot.name} on this PC can't be used: ${loaded.problems.join("; ")}`);
    }
    if (loaded.status !== "loaded") return null;
    const text = saves.read(slotFiles(slot.name)[loaded.from]);
    if (text === null) throw new Error(`the ${slot.name} on this PC is gone`);
    return { text, value: decode(text) };
  };

  /**
   * Finds out how far the last start came if it stopped while it replaced the saves, and gives the run
   * to go by.
   */
  const settle = (local: SaveTexts, run: Side<RunSave> | null): Side<RunSave> | null => {
    const { pending } = state;
    if (pending === null) return run;
    if (same(local, pending.after)) {
      const points = trimmed([...state.points, pending.point]);
      remember({ account, history: pending.history, points, pending: null });
    } else if (local.profile === pending.before.profile) {
      remember({ ...state, pending: null });
      // Only the run was replaced. It is all done again, from what there was.
      const { before, after } = pending;
      if (local.run === after.run && before.run !== null) {
        return { text: before.run, value: readRun(before.run) };
      }
    } else {
      // Nobody can say what is in it by now.
      remember(newSyncState(account));
    }
    return run;
  };

  const keep = (name: string, text: string): void => {
    const copy = (i: number): string => `${name}.conflict.${i}`;
    const kept = Array.from({ length: MAX_CONFLICT_COPIES }, (_, i) => saves.read(copy(i + 1)));
    if (kept.includes(text)) return;
    for (let i = MAX_CONFLICT_COPIES; i > 1; i--) {
      const newer = kept[i - 2] ?? null;
      if (newer !== null) saves.write(copy(i), newer);
    }
    saves.write(copy(1), text);
  };

  /** The copy in the cloud, or null when there is none that can be read. */
  const download = (late: () => boolean): CloudSaves | null => {
    const text = cloud.read(CLOUD_FILE);
    if (late()) throw new Error("it took too long");
    if (text === null) return null;
    try {
      return decodeCloudSaves(text);
    } catch (error) {
      if (error instanceof NewerSaveError) throw error;
      log(`the copy in the cloud is damaged: ${messageOf(error)}`);
      if (text !== "") keep("cloud", text);
      return null;
    }
  };

  const upload = (texts: SaveTexts): void => {
    if (sent !== null && same(sent, texts)) return;
    uploads++;
    const history = union(state.history, [], { session, n: uploads });
    const point: SyncPoint = { history, run: texts.run, profile: texts.profile };
    // Named before it is made: should the game stop now, a copy nobody knew would pass for one from
    // another PC.
    remember({ ...state, history, points: trimmed([...state.points, point]) });
    cloud.write(CLOUD_FILE, encodeCloudSaves(point));
    sent = texts;
  };

  /**
   * The run on this PC, unless its file is damaged or gone and the last sync still has it further than
   * the backup does.
   */
  const healed = (run: Side<RunSave> | null): Side<RunSave> | null => {
    if (run !== null && saves.read(RUN_SLOT) === run.text) return run;
    const text = state.points.at(-1)?.run ?? null;
    if (text === null) return run;
    try {
      const last = side(text, readRun);
      if (run === null) return last;
      const [a, b] = [last.value.run.number, run.value.run.number];
      return a > b || (a === b && isFurther(last.value, run.value)) ? last : run;
    } catch {
      return run;
    }
  };

  /** The profile this PC last had in common with the cloud. */
  const lastProfile = (): Profile | null => {
    const text = state.points.at(-1)?.profile ?? null;
    return text === null ? null : decodeProfile(text);
  };

  return {
    start(late) {
      state = readSyncState(states) ?? state;
      const savedRun = localOf(runSlot, readRun);
      const profile = localOf(profileSlot, decodeProfile);
      const local = textsOf(savedRun, profile);
      const settled = settle(local, savedRun);

      const theirs = download(late);
      // A run that was half replaced is as it was, not damaged.
      const run = settled === savedRun ? healed(savedRun) : settled;
      const last = lastProfile();
      let ours = profile;
      if (last !== null && (ours === null || !descendsFrom(last, ours.value))) {
        log("the profile on this PC has lost something, which the last sync still has");
        ours = encoded(ours === null ? last : mergeProfiles(null, ours.value, last).profile);
      }

      let result = textsOf(run, ours);
      if (theirs !== null && includes(state.history, theirs.history.at(-1))) {
        // Nothing this PC doesn't have.
        const theirRun = run === null && theirs.run !== null ? side(theirs.run, readRun) : null;
        result = {
          run: (run ?? theirRun)?.text ?? null,
          profile: result.profile ?? theirs.profile,
        };
        write(result, local);
      } else if (theirs !== null) {
        result = joined({ run, profile: ours }, theirs);
        const history = union(state.history, theirs.history);
        if (!same(result, local)) {
          const before = textsOf(settled, profile);
          const pending = { before, after: result, history, point: theirs };
          remember({ ...state, pending });
          write(result, local);
        }
        const points = trimmed([...state.points, theirs]);
        remember({ account, history, points, pending: null });
      } else {
        write(result, local);
      }
      started = true;
      if (theirs !== null && same(result, theirs)) sent = result;
      if (result.run === null && result.profile === null) return;
      try {
        upload(result);
      } catch (error) {
        log(`the saves weren't sent: ${messageOf(error)}`);
      }
    },

    send() {
      if (!started) return;
      const texts = {
        run: saves.read(RUN_SLOT, "quick"),
        profile: saves.read(PROFILE_SLOT, "quick"),
      };
      if (sent !== null && same(sent, texts)) return;
      // Nothing that can't be read, and nothing that has lost something, takes a good copy's place.
      if (texts.run !== null) readRun(texts.run);
      const last = lastProfile();
      const now = texts.profile === null ? null : decodeProfile(texts.profile);
      if (last !== null && (now === null || !descendsFrom(last, now))) {
        throw new Error("the profile on this PC has lost something since the last sync");
      }
      upload(texts);
    },
  };

  /** Replaces the saves on this PC, the run first, as the page does. */
  function write(result: SaveTexts, local: SaveTexts): void {
    replace(runSlot, result.run, local.run);
    replace(profileSlot, result.profile, local.profile);
  }

  /** Both sides' saves in one, when the cloud has something this PC doesn't. */
  function joined(
    ours: { readonly run: Side<RunSave> | null; readonly profile: Side<Profile> | null },
    theirs: CloudSaves,
  ): SaveTexts {
    const base = [...state.points]
      .reverse()
      .find((p) => isWhereTheyParted(p.history, state.history, theirs.history));
    const theirRun = theirs.run === null ? null : side(theirs.run, readRun);
    const theirProfile = theirs.profile === null ? null : side(theirs.profile, decodeProfile);
    const ourRun = ours.run;
    const ourProfile = ours.profile;
    let run = ourRun ?? theirRun;
    if (ourRun !== null && theirRun !== null && ourRun.text !== theirRun.text) {
      if (ourRun.text === base?.run) run = theirRun;
      else if (theirRun.text !== base?.run) {
        run = isFurther(theirRun.value, ourRun.value) ? theirRun : ourRun;
        keep(RUN_SLOT, (run === ourRun ? theirRun : ourRun).text);
        log("both this PC and another one went on with a run");
      }
    }
    if (ourProfile === null || theirProfile === null) {
      return textsOf(run, ourProfile ?? theirProfile);
    }
    const baseProfile = base?.profile ?? null;
    const from = run === ourRun ? "ours" : "theirs";
    const kept =
      run === null || run.value.run.provisional
        ? null
        : ({ number: run.value.run.number, seed: run.value.run.seed, from } as const);
    const strangers = areStrangers(ourProfile.value, theirProfile.value);
    if (baseProfile === null && !strangers) {
      log("what the profiles have in common isn't known, so the higher of each number counts");
    }
    const merged = mergeProfiles(
      baseProfile !== null ? decodeProfile(baseProfile) : strangers ? NEW_PROFILE : null,
      ourProfile.value,
      theirProfile.value,
      kept,
    );
    const profile =
      [theirProfile, ourProfile].find((p) => isSame(p.value, merged.profile)) ??
      encoded(merged.profile);
    const conflict =
      ourProfile.text !== theirProfile.text &&
      ourProfile.text !== baseProfile &&
      theirProfile.text !== baseProfile;
    if (conflict) {
      log("the profiles of this PC and another one were joined");
      if (profile !== theirProfile) keep(PROFILE_SLOT, theirProfile.text);
    }
    if (
      profile !== ourProfile &&
      (conflict || !continuesProfile(ourProfile.value, profile.value))
    ) {
      keep(PROFILE_SLOT, ourProfile.text);
    }
    if (run !== null && merged.number !== null && merged.number !== run.value.run.number) {
      const numbered = { ...run.value.run, number: merged.number };
      return textsOf({ text: encodeRunSave({ ...run.value, run: numbered }) }, profile);
    }
    return textsOf(run, profile);
  }
}

function replace<T>(slot: SaveSlot<T>, text: string | null, old: string | null): void {
  if (text === null || text === old) return;
  const saved = slot.save(text);
  if (!saved.ok) throw new Error(`the ${slot.name} couldn't be saved: ${saved.message}`);
}

/**
 * Reads a run, and checks it as far as that is quick: the file, every field, and that this version of
 * the game has everything in it. Playing its leg back takes up to seconds, and the page does that.
 */
function readRun(text: string): RunSave {
  const save = decodeRunSave(text, PLACEHOLDER_LADDER);
  assertShopContent(save.run, GAME_CONTENT, SHOP);
  return save;
}

/**
 * Whether the player would rather go on with `a` than with `b`: a run still being played before one
 * that is over, then the one with more legs behind it, then the one with more darts in its leg.
 */
function isFurther(a: RunSave, b: RunSave): boolean {
  const steps = ({ run, leg }: RunSave): readonly number[] => [
    run.status === "playing" ? 1 : 0,
    run.results.length,
    leg?.play.actions.length ?? 0,
  ];
  const mine = steps(a);
  const other = steps(b);
  const i = mine.findIndex((step, at) => step !== other[at]);
  return i >= 0 && (mine[i] ?? 0) > (other[i] ?? 0);
}

/** The last points of each session, `MAX_POINTS` at most. */
function trimmed(points: readonly SyncPoint[]): readonly SyncPoint[] {
  const from = (point: SyncPoint | undefined): Upload["session"] | undefined =>
    point?.history.at(-1)?.session;
  return points
    .filter(
      (point, i) =>
        points.slice(i + 1).filter((other) => from(other) === from(point)).length < SESSION_POINTS,
    )
    .slice(-MAX_POINTS);
}

function side<T>(text: string, decode: (text: string) => T): Side<T> {
  try {
    return { text, value: decode(text) };
  } catch (error) {
    throw new Error(`the cloud has a save this version can't use: ${messageOf(error)}`);
  }
}

const encoded = (value: Profile): Side<Profile> => ({ text: encodeProfile(value), value });

const textsOf = (
  run: { readonly text: string } | null,
  profile: { readonly text: string } | null,
): SaveTexts => ({ run: run?.text ?? null, profile: profile?.text ?? null });

const same = (a: SaveTexts, b: SaveTexts): boolean => a.run === b.run && a.profile === b.profile;

const isSame = (a: Profile, b: Profile): boolean => JSON.stringify(a) === JSON.stringify(b);

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
