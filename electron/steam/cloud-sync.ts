import { resetSince } from "../../src/core/meta/merge";
import { decodeProfile } from "../../src/core/meta/profile-save";
import { NewerSaveError } from "../../src/core/run/save";
import { PROFILE_SLOT } from "../../src/platform/profile-save";
import { RUN_SLOT } from "../../src/platform/run-save";
import { createSaveSlot, type SaveSlot, slotFiles } from "../../src/platform/save-slot";
import type { TextStorage } from "../../src/platform/storage";
import {
  type CloudSaves,
  decodeCloudSaves,
  decodeSyncState,
  encodeCloudSaves,
  encodeSyncState,
  type SaveTexts,
  type SyncState,
  sameTexts,
} from "./cloud-files";
import { includes, union } from "./history";
import {
  type Finished,
  finishedIn,
  goesOnFrom,
  holdsMore,
  joinPairs,
  leftBehind,
  type Pair,
  readPair,
  readRun,
} from "./pair";
import type { Replacement } from "./replacement";

/**
 * Keeps the run and the profile the same on every PC the player uses, through one file in Steam
 * Cloud.
 *
 * **At the start**, before the page reads its saves, the copy from the cloud and the one on this PC
 * are brought together (`start`). **While the game runs**, what the page has saved is sent
 * (`send`). Nothing is taken from the cloud then, so nothing changes under the page.
 *
 * **Which copy is newer** is never a question of time. Each copy names the uploads it goes on from
 * (`History`):
 * - A copy that goes on from the other replaces it, run and profile together.
 * - One from the cloud that this PC knows already, such as an older one Steam brought back, never
 *   replaces anything.
 * - When neither goes on from the other, both PCs were played on, or nobody knows. Then one pair of
 *   run and profile stays, and takes from the other only what can never count twice (`joinPairs`).
 * - After a reset on one of them, that one stays, and takes nothing.
 * The daily run isn't synced: each PC keeps its own, and what the profile says of it is made to hold for all
 * of them (`joinProfiles`, `replacement.ts`).
 * A pair that makes way and holds anything more is kept beside the saves (`run.conflict.1` and so on).
 *
 * **Files that can't be used.** One that is damaged never replaces a good one, on either side. When
 * the saves on this PC have lost something since the last sync, they are joined with what they were
 * then. One from a newer game, on either side, is left alone, and nothing is synced until the game is
 * updated. So is a file another program holds.
 */
export interface CloudSync {
  /**
   * Brings the saves on this PC together with `cloud`, the text of the cloud's file or null. Throws
   * when it can't, and then `send` does nothing for as long as the game runs. Everything is as it was
   * then, unless only the last write of the state failed: the new pair is in place by that time, and
   * the next start goes on from it.
   */
  start(cloud: string | null): void;
  /** Sends what is saved now, unless the cloud has it. Fails when it can't be sent. */
  send(): Promise<void>;
}

export interface CloudSyncOptions {
  readonly files: Replacement;
  /** The folder of the state (`SYNC_FILE`). */
  readonly states: TextStorage;
  /** The signed-in account. */
  readonly account: string;
  /** A name for this start of the game that no other has. */
  readonly session: string;
  /** Replaces the cloud's file. */
  readonly upload: (text: string) => Promise<void>;
  readonly log: (message: string) => void;
}

export const SYNC_FILE = "sync";

/** How many pairs conflicts keep. After that, each new one takes the place of the oldest. */
export const MAX_CONFLICT_COPIES = 8;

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
  const lineage = { history: [], resets: 0, finished: [] };
  return { account, ...lineage, saves: null, copies: 0, replacing: null };
}

/** Finishes what the last start of the game may have left half replaced. It needs no Steam. */
export function finishReplacing(files: Replacement, states: TextStorage): void {
  const state = readSyncState(states);
  if (state === null || state.replacing === null || state.saves === null) return;
  files.carryOut(state.replacing, state.saves);
  if (files.left() === null) {
    states.write(SYNC_FILE, encodeSyncState({ ...state, replacing: null }));
  }
}

export function createCloudSync(options: CloudSyncOptions): CloudSync {
  const { files, states, account, session, upload, log } = options;
  const { saves } = files;
  const isNewer = (error: unknown): boolean => error instanceof NewerSaveError;
  let state = newSyncState(account);
  let started = false;
  let uploads = 0;
  /** What the cloud has, as far as this start of the game knows. */
  let sent: SaveTexts | null = null;

  const remember = (next: SyncState): void => {
    states.write(SYNC_FILE, encodeSyncState(next));
    state = next;
  };
  const nextUpload = () => ({ session, n: ++uploads });

  const textOf = <T>(slot: SaveSlot<T>): string | null => {
    const loaded = slot.load();
    if (loaded.status === "newer" || loaded.status === "locked") {
      throw new Error(`the ${slot.name} on this PC can't be used: ${loaded.problems.join("; ")}`);
    }
    if (loaded.status !== "loaded") return null;
    const text = saves.read(slotFiles(slot.name)[loaded.from]);
    if (text === null) throw new Error(`the ${slot.name} on this PC is gone`);
    return text;
  };
  /** The saves on this PC, from their backups where the page would take those. */
  const localPair = (): Pair =>
    readPair({
      run: textOf(createSaveSlot(saves, RUN_SLOT, { decode: readRun, isNewer })),
      profile: textOf(createSaveSlot(saves, PROFILE_SLOT, { decode: decodeProfile, isNewer })),
    });

  /** What the cloud's file holds, or null when there is none that can be read. */
  const readCloud = (text: string | null): { copy: CloudSaves; pair: Pair } | null => {
    if (text === null) return null;
    let copy: CloudSaves;
    try {
      copy = decodeCloudSaves(text);
    } catch (error) {
      if (isNewer(error)) throw error;
      log(`the copy in the cloud is damaged: ${messageOf(error)}`);
      if (text !== "") saves.write("cloud.corrupt", text);
      return null;
    }
    try {
      return { copy, pair: readPair({ run: copy.run, profile: copy.profile }) };
    } catch (error) {
      throw new Error(`the cloud has a save this version can't use: ${messageOf(error)}`);
    }
  };

  /** Keeps `pair` under the next number, and gives that. */
  const keep = ({ texts }: Pair, last: number): number => {
    const numbers = Array.from({ length: MAX_CONFLICT_COPIES }, (_, i) => i + 1);
    const copy = (slot: string, n: number): string => `${slot}.conflict.${n}`;
    const kept = (n: number): SaveTexts => ({
      run: saves.read(copy(RUN_SLOT, n)),
      profile: saves.read(copy(PROFILE_SLOT, n)),
    });
    if (numbers.some((n) => sameTexts(kept(n), texts))) return last;
    // The state may have been lost, and with it the last number.
    // One that holds half of this pair is from a try that failed.
    const fits = (was: string | null, text: string | null): boolean => was === null || was === text;
    const free = numbers.find(
      (n) => fits(kept(n).run, texts.run) && fits(kept(n).profile, texts.profile),
    );
    const n = free ?? (last % MAX_CONFLICT_COPIES) + 1;
    if (texts.run !== null) saves.write(copy(RUN_SLOT, n), texts.run);
    if (texts.profile !== null) saves.write(copy(PROFILE_SLOT, n), texts.profile);
    return n;
  };

  return {
    start(cloud) {
      state = readSyncState(states) ?? state;
      const known = state.saves;
      const here = localPair();
      const theirs = readCloud(cloud);
      const makingWay: Pair[] = [];
      let now = here;
      let { resets } = state;
      /** Whether the pair comes from after a reset on another PC, which this one hadn't heard of. */
      let afterReset = false;
      let finished = finishedIn(
        [state.finished, theirs?.copy.finished ?? []],
        theirs === null ? [here] : [here, theirs.pair],
      );
      const join = (other: Pair): void => {
        const { pair, replaced } = joinPairs(now, other, finished);
        now = pair;
        if (replaced !== null) makingWay.push(replaced);
      };
      const giveWayTo = (other: Pair, passed?: Finished): void => {
        if (holdsMore(now, other, passed)) makingWay.push(now);
        now = other;
      };

      // First, what happened to the saves on this PC since they were last synced.
      if (known !== null && !sameTexts(here.texts, known)) {
        const synced = readPair(known);
        if (resetSince(synced.profile, here.profile)) resets++;
        else if (resetSince(here.profile, synced.profile)) giveWayTo(synced);
        else if (!goesOnFrom(here, synced)) {
          log("the saves on this PC have lost something, which the last sync still has");
          join(synced);
        } else finished = finishedIn([finished, leftBehind(synced, here)], []);
      }

      // Then, what other PCs have sent meanwhile.
      const isNews = theirs !== null && !includes(state.history, theirs.copy.history.at(-1));
      if (theirs !== null && isNews) {
        const { copy, pair } = theirs;
        const isEmpty = now.save === null && now.texts.profile === null;
        const goesOn =
          known !== null &&
          sameTexts(now.texts, known) &&
          includes(copy.history, state.history.at(-1));
        if (isEmpty || sameTexts(now.texts, copy)) now = pair;
        // Another PC may have set this PC's run aside, or been reset, so there can be something to keep.
        else if (goesOn) giveWayTo(pair, finished);
        else if (known !== null && copy.resets > resets) giveWayTo(pair);
        else if (known !== null && copy.resets < resets) {
          if (holdsMore(pair, now)) makingWay.push(pair);
        } else {
          log("both this PC and another one were played on");
          join(pair);
        }
        afterReset = known !== null && copy.resets > resets;
        resets = Math.max(resets, copy.resets);
      }

      sent = theirs === null ? null : { run: theirs.copy.run, profile: theirs.copy.profile };
      const { texts } = now;
      const isNew = isNews || now !== here || resets !== state.resets || !sameTexts(texts, known);
      if (isNew && (texts.run !== null || texts.profile !== null)) {
        let { copies } = state;
        for (const pair of makingWay) copies = keep(pair, copies);
        const both = union(state.history, isNews ? (theirs?.copy.history ?? []) : []);
        // The upload is named before it is made. Should the game stop in between, a copy nobody knew
        // would pass for one from another PC.
        const history = isNews && sameTexts(texts, sent) ? both : union(both, [], nextUpload());
        const replacing = now === here ? files.left() : files.plan(texts, afterReset);
        const next = { account, history, resets, finished, saves: texts, copies };
        // This is the step that counts: from here on the new pair is the one there is.
        remember({ ...next, replacing });
        if (now !== here && replacing !== null) {
          files.carryOut(replacing, texts);
          if (files.left() === null) remember({ ...next, replacing: null });
        }
      }
      started = true;
    },

    async send() {
      if (!started) return;
      files.goOn("quick");
      if (state.replacing !== null && files.left() === null)
        remember({ ...state, replacing: null });
      const texts = {
        run: saves.read(RUN_SLOT, "quick"),
        profile: saves.read(PROFILE_SLOT, "quick"),
      };
      if (texts.run === null && texts.profile === null) return;
      if (sameTexts(texts, sent)) return;
      if (!sameTexts(texts, state.saves)) {
        const now = readPair(texts);
        let { resets, finished } = state;
        if (state.saves !== null) {
          const last = readPair(state.saves);
          if (resetSince(last.profile, now.profile)) resets++;
          // Nothing that has lost something takes a good copy's place.
          else if (!goesOnFrom(now, last)) {
            throw new Error("the saves on this PC have lost something since the last sync");
          } else finished = finishedIn([finished, leftBehind(last, now)], []);
        }
        remember({
          ...state,
          history: union(state.history, [], nextUpload()),
          resets,
          finished: finishedIn([finished], [now]),
          saves: texts,
          replacing: files.left(),
        });
      }
      const { history, resets, finished } = state;
      await upload(encodeCloudSaves({ history, resets, finished, ...texts }));
      sent = texts;
    },
  };
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);
