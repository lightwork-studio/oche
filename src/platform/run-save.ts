import { decodeDailySave, encodeDailySave } from "../core/run/daily-save";
import { decodeRunSave, encodeRunSave, NewerSaveError } from "../core/run/save";
import {
  type RunSave,
  type RunSession,
  type RunSessionOptions,
  resumeRunSession,
} from "../core/run/session";
import { createSaveSlot, type SaveResult, type SaveSlot, type SaveStorage } from "./save-slot";
import type { Haste } from "./storage";

/** The name of the run's save slot: the files `run`, `run.backup` and so on. */
export const RUN_SLOT = "run";

/**
 * The name of the daily run's save slot: the files `daily`, `daily.backup` and so on. The two kinds of run
 * have a slot each, so neither is ever written over the other: a player can stop in the middle of one, play
 * the other and go back. The files' formats differ too (`daily-save.ts`), so neither slot takes a run of the
 * other kind.
 */
export const DAILY_SLOT = "daily";

/** Told of each run another window has saved in the slot (`SaveCodec.onForeign`). */
export type OnForeignRun = (save: RunSave) => void;

/**
 * The run's save slot. Loading gives the run resumed as a session, so a save only counts as read
 * once its leg has been replayed under the rules. Saving checks the file's format, checksum and
 * fields first. A save from a newer game makes the slot read-only, so it is kept for that game.
 */
export function runSaveSlot(
  storage: SaveStorage | null,
  options: RunSessionOptions,
  onForeign?: OnForeignRun,
): SaveSlot<RunSession> {
  return slotOf(storage, options, RUN_SLOT, decodeRunSave, onForeign);
}

/** The daily run's save slot. It works as the run's does. */
export function dailySaveSlot(
  storage: SaveStorage | null,
  options: RunSessionOptions,
  onForeign?: OnForeignRun,
): SaveSlot<RunSession> {
  return slotOf(storage, options, DAILY_SLOT, decodeDailySave, onForeign);
}

function slotOf(
  storage: SaveStorage | null,
  options: RunSessionOptions,
  name: string,
  decode: typeof decodeDailySave,
  onForeign: OnForeignRun = () => {},
): SaveSlot<RunSession> {
  const content = options.content === undefined ? {} : { content: options.content };
  const read = (text: string): RunSave => decode(text, options.ladder, content);
  return createSaveSlot(storage, name, {
    decode: (text) => resumeRunSession(read(text), options),
    check: (text) => {
      read(text);
    },
    isNewer: (error) => error instanceof NewerSaveError,
    onForeign: (session) => onForeign(session.save()),
  });
}

/**
 * Saves the session's run in `slot`, which must be the one for its kind. `number` is its own number, when
 * the session has only a stand-in for it yet.
 */
export function saveRun(
  slot: SaveSlot<RunSession>,
  session: RunSession,
  haste?: Haste,
  number: number | null = null,
): SaveResult {
  const encode = session.run.daily === undefined ? encodeRunSave : encodeDailySave;
  const save = session.save();
  const run = number === null ? save.run : { ...save.run, number, provisional: false };
  return slot.save(encode({ ...save, run }), haste);
}
