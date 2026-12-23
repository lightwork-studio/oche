import { decodeSaveFile, encodeSaveFile, type Migration, type SaveFormat } from "../save-file";
import { type Profile, readProfile } from "./profile";

/**
 * The profile's file: a save envelope (`save-file.ts`) whose `data` is the `Profile`. It has a format
 * and versions of its own, so the run's and the profile's can change apart.
 *
 * Version 1 is the first (M4.T8). `fixtures/` holds a profile from each version, and every one of
 * them keeps loading.
 */
export const PROFILE_FORMAT = "oche-profile";
export const PROFILE_VERSION = 1;

/** `PROFILE_MIGRATIONS[v]` brings data of version `v` to version `v + 1`. */
export const PROFILE_MIGRATIONS: Readonly<Record<number, Migration>> = Object.freeze({});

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
