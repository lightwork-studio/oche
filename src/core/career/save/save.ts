import { decodeSaveFile, encodeSaveFile, type SaveFormat } from "../../save-file";
import { CAREER_VERSION, type Career } from "../types";
import { packWorld } from "../world/save";
import { readCareer } from "./read";

/**
 * A career as the text of a save file, in the envelope every save has (`core/save-file.ts`). Its version
 * has nothing to do with the versions of the run's save.
 *
 * Until the career is released, version 1 may still change: a build from before a change can refuse a
 * newer career as damaged. From the release on, every change to the career's shape or to the packed
 * world's needs a new version, and `migrations[v]` brings the data of version `v` up to the next.
 */
export const CAREER_FORMAT: SaveFormat = {
  format: "oche-career",
  version: CAREER_VERSION,
  migrations: {},
};

export function encodeCareer(career: Career): string {
  return encodeSaveFile(CAREER_FORMAT, { ...career, world: packWorld(career.world) });
}

/** Throws a `SaveError` for a file that can't be read, a `NewerSaveError` for a newer game's. */
export function decodeCareer(text: string): Career {
  return decodeSaveFile(text, CAREER_FORMAT, readCareer);
}

/** Throws for text that isn't a whole save file. It doesn't look at what is in it. */
export function checkCareerFile(text: string): void {
  decodeSaveFile(text, CAREER_FORMAT, () => null);
}
