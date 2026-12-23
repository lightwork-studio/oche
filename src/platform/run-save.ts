import { decodeRunSave, encodeRunSave, NewerSaveError } from "../core/run/save";
import { type RunSession, type RunSessionOptions, resumeRunSession } from "../core/run/session";
import { createSaveSlot, type SaveResult, type SaveSlot, type SaveStorage } from "./save-slot";
import type { Haste } from "./storage";

/** The name of the run's save slot: the files `run`, `run.backup` and so on. */
export const RUN_SLOT = "run";

/**
 * The run's save slot. Loading gives the run resumed as a session, so a save only counts as read
 * once its leg has been replayed under the rules. Saving checks the file's format, checksum and
 * fields first. A save from a newer game makes the slot read-only, so it is kept for that game.
 */
export function runSaveSlot(
  storage: SaveStorage | null,
  options: RunSessionOptions,
): SaveSlot<RunSession> {
  const content = options.content === undefined ? {} : { content: options.content };
  return createSaveSlot(storage, RUN_SLOT, {
    decode: (text) => resumeRunSession(decodeRunSave(text, options.ladder, content), options),
    check: (text) => {
      decodeRunSave(text, options.ladder, content);
    },
    isNewer: (error) => error instanceof NewerSaveError,
  });
}

/** Saves the session's run in `slot`. */
export function saveRun(
  slot: SaveSlot<RunSession>,
  session: RunSession,
  haste?: Haste,
): SaveResult {
  return slot.save(encodeRunSave(session.save()), haste);
}
