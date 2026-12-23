import { DataError } from "../plain";
import { decodeSaveFile, encodeSaveFile, type Migration, type SaveFormat } from "../save-file";
import { type Profile, readProfile } from "./profile";

/**
 * The profile's file: a save envelope (`save-file.ts`) whose `data` is the `Profile`. It has a format
 * and versions of its own, so the run's and the profile's can change apart.
 *
 * Version 1 is the first (M4.T8), and version 2 added the starting styles (`v1ToV2`). `fixtures/` holds a profile from each version, and every one of
 * them keeps loading.
 */
export const PROFILE_FORMAT = "oche-profile";
export const PROFILE_VERSION = 2;

/** The style every run was played with in version 1. Written out, so the migration stays as it is. */
const V2_STYLE = "house-darts";

/**
 * Version 1 to 2, the starting styles (M4.T4): the profile gains the runs won and lost with each style
 * (`Profile.styles`), and the style of the last run (`Profile.style`). There was one style before, so
 * every run that ended counts for it. Either field, which version 1 never wrote, is rejected with a
 * `DataError`, and data that isn't shaped like version 1 is passed on as it is, for the reader to reject.
 */
export function v1ToV2(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.totals)) return data;
  for (const field of ["styles", "style"]) {
    if (Object.hasOwn(data, field)) {
      throw new DataError(`save.data.${field}: version 1 has no such field`);
    }
  }
  const { runsWon: won, runsLost: lost } = data.totals;
  const styles = won === 0 && lost === 0 ? {} : { [V2_STYLE]: { won, lost } };
  return { ...data, styles, style: V2_STYLE };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** `PROFILE_MIGRATIONS[v]` brings data of version `v` to version `v + 1`. */
export const PROFILE_MIGRATIONS: Readonly<Record<number, Migration>> = Object.freeze({
  1: v1ToV2,
});

const FORMAT: SaveFormat = Object.freeze({
  format: PROFILE_FORMAT,
  version: PROFILE_VERSION,
  migrations: PROFILE_MIGRATIONS,
});

/** Writes a profile as the text of its file. */
export function encodeProfile(profile: Profile): string {
  return encodeSaveFile(FORMAT, profile);
}

/**
 * Reads the text of a profile's file. Throws a `SaveError` that says what is wrong with it, a
 * `NewerSaveError` for one from a newer game. `format` is for tests of the migration path.
 */
export function decodeProfile(text: string, format: Partial<SaveFormat> = {}): Profile {
  return decodeSaveFile(text, { ...FORMAT, ...format }, (data) => readProfile(data, "save.data"));
}
