import { existsSync, readdirSync, readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { checksumOf, SAVE_FORMAT } from "../../core/run/save";
import type { OldSave } from "./record";

/** Reads the sets of old saves that `write.ts` made (docs/plan.md, "Old saves in the tests"). */

const FOLDER = new URL("./sets/", import.meta.url);

/** The first version with a set. The ones before have a fixture each (`core/run/fixtures`). */
export const FIRST_SET = 6;

/** What `ends.json` says of a version's set. */
export interface SetNotes {
  /** The commit whose code wrote the set, or null for the code of the change that added it. */
  readonly commit: string | null;
  /** Git's hash of that code's `src/core`, which a squash or a rebase doesn't change. */
  readonly core: string;
  /** How each save's leg ends, by the save's name. */
  readonly ends: Readonly<Record<string, End>>;
}

/**
 * How a leg ends (`endOf`): as with the code that wrote the save, or, where the game has changed on
 * purpose since, how it ended then, how it ends now, and why. `then` is never written again.
 */
export type End = string | { readonly then: string; readonly now: string; readonly why: string };

export const endToday = (end: End): string => (typeof end === "string" ? end : end.now);

/** The versions that have a set, in order. */
export function setVersions(): number[] {
  return readdirSync(FOLDER)
    .flatMap((file) => /^run-v(\d+)\.br$/.exec(file)?.[1] ?? [])
    .map(Number)
    .sort((a, b) => a - b);
}

/** The saves of `version`'s set, or none when it has no set. */
export function readSet(version: number): OldSave[] {
  const file = new URL(`run-v${version}.br`, FOLDER);
  if (!existsSync(file)) return [];
  const lines = brotliDecompressSync(readFileSync(file)).toString("utf8").split("\n");
  return lines.map((line) => JSON.parse(line) as OldSave);
}

export function readNotes(version: number): SetNotes | undefined {
  return JSON.parse(readFileSync(new URL("ends.json", FOLDER), "utf8"))[version];
}

/** `data` as a save file of `version`, with a checksum that fits. */
export function sealed(version: number, data: unknown, format = SAVE_FORMAT): string {
  const checksum = checksumOf(format, version, JSON.stringify(data));
  return JSON.stringify({ format, version, checksum, data });
}
