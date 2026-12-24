import type { Ladder } from "../content/ladder";
import type { ContentRegistry } from "../content/registry";
import { readObject, readString } from "../plain";
import { decodeSaveFile, encodeSaveFile, type SaveFormat } from "../save-file";
import { readRunDaily } from "./daily";
import { decodeRunSave, encodeRunSave } from "./save";
import type { RunSave } from "./session";

/**
 * The daily run's file. It has a format of its own, so it can never be read as the other run, or the other
 * way round. Its data is what makes the run a daily one (`RunDaily`), and the run as a run save file writes
 * it (`save.ts`), whole:
 *
 * ```json
 * { "daily": { "day": "2026-12-24", "content": "1a2b3c4d", "eased": false }, "run": "{\"format\":\"oche-run\", …}" }
 * ```
 *
 * So a new version of the run save needs none here: the run in it is brought up to date by its own
 * migrations, and one from a newer game is told as such. The version here goes up only when what is around the
 * run changes. `fixtures/daily/` holds a file from each version, and every one of them keeps loading.
 */
export const DAILY_FORMAT = "oche-daily";
export const DAILY_VERSION = 1;

const FORMAT: SaveFormat = Object.freeze({
  format: DAILY_FORMAT,
  version: DAILY_VERSION,
  migrations: Object.freeze({}),
});

/** Writes a daily run as the text of its file. Throws a `RangeError` for any other run. */
export function encodeDailySave({ run, leg }: RunSave): string {
  const { daily, ...rest } = run;
  if (daily === undefined) throw new RangeError("the run is no daily run");
  return encodeSaveFile(FORMAT, { daily, run: encodeRunSave({ run: rest, leg }) });
}

/**
 * Reads the text of a daily run's file, for a run on `ladder`. Throws a `SaveError` that says what is wrong
 * with it, a `NewerSaveError` for one from a newer game.
 */
export function decodeDailySave(
  text: string,
  ladder: Ladder,
  options: { readonly content?: ContentRegistry } = {},
): RunSave {
  return decodeSaveFile(text, FORMAT, (data) => {
    const d = readObject(data, "save.data", ["daily", "run"]);
    const { run, leg } = decodeRunSave(readString(d.run, "save.data.run"), ladder, options);
    return { run: { ...run, daily: readRunDaily(d.daily, "save.data.daily", run.seed) }, leg };
  });
}
