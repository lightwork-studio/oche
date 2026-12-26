import { decodeSaveFile, encodeSaveFile } from "../../save-file";
import type { Career } from "../types";
import { packWorld } from "../world/save";
import { CAREER_FORMAT } from "./format";
import { readCareer } from "./read";

export { CAREER_FORMAT };

/** A career as the text of a save file, in the envelope every save has (`core/save-file.ts`). */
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
