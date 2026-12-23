import { existsSync, readdirSync, readFileSync } from "node:fs";
import { brotliDecompressSync } from "node:zlib";
import { checksumOf, SAVE_FORMAT } from "../../core/run/save";
import type { OldSave } from "./record";

/** Reads the sets of old saves that `write.ts` made (docs/plan.md, "Old saves in the tests"). */

const FOLDER = new URL("./sets/", import.meta.url);

/** The first version with a set. The ones before have a fixture each (`core/run/fixtures`). */
export const FIRST_SET = 6;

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

/** How each save's leg is to end, by the save's name. */
export function readEnds(version: number): Readonly<Record<string, string>> {
  const ends = JSON.parse(readFileSync(new URL("ends.json", FOLDER), "utf8"));
  return ends[version] ?? {};
}

/** `data` as a save file of `version`, with a checksum that fits. */
export function sealed(version: number, data: unknown): string {
  const checksum = checksumOf(SAVE_FORMAT, version, JSON.stringify(data));
  return JSON.stringify({ format: SAVE_FORMAT, version, checksum, data });
}
