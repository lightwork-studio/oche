import { checksum } from "./checksum";
import { DataError, readChoice, readNumber, readObject, readString } from "./plain";

/**
 * The envelope every file the game keeps for the player comes in: the run (`run/save.ts`) and the
 * profile (`meta/profile-save.ts`).
 *
 * ```json
 * { "format": "oche-run", "version": 1, "checksum": "1a2b3c4d", "data": … }
 * ```
 *
 * - `format` names what the file is, so a file of anything else is never read as this one.
 * - `version` is the version of `data`'s shape. It goes up by one with every change to the shape but
 *   one: a new optional field that can only appear beside content older builds refuse anyway. A file
 *   without that content is then the same as before, and one with it was never theirs to read. The
 *   format's migrations hold a step from each earlier version to the next, so an old file is brought
 *   up to date one version at a time before it is read. A file from a later version than the game
 *   knows throws a `NewerSaveError`, so the game can keep it as it is for the newer game.
 * - `checksum` is the FNV-1a hash of the format, the version and `data` written as compact JSON
 *   (`checksumOf`), so a file that was damaged but still parses (a changed digit, a lost field) is
 *   caught. It is checked before migrating, against the data as that version wrote it. Whitespace
 *   around the JSON doesn't matter.
 *
 * The four fields, and how the checksum is taken, are the contract every version keeps. So any
 * version can tell a newer file from a damaged one: a file only counts as newer once its checksum
 * matches, and a damaged version number fails the checksum and counts as damaged.
 */
export interface SaveFormat {
  readonly format: string;
  /** The version the game writes, and the newest it reads. */
  readonly version: number;
  /** `migrations[v]` brings data of version `v` to version `v + 1`. */
  readonly migrations: Readonly<Record<number, Migration>>;
}

/** A step that brings `data` from one version up to the next. */
export type Migration = (data: unknown) => unknown;

/** A save that can't be read, with why. */
export class SaveError extends Error {
  constructor(message: string, options?: { cause?: unknown }) {
    super(message, options);
    this.name = "SaveError";
  }
}

/**
 * A save from a newer game than this one: not damaged, only unreadable here. The game must not
 * write over it, so the newer game can still read it.
 */
export class NewerSaveError extends SaveError {
  constructor(
    /** The save's version. */
    readonly version: number,
    /** The newest version this game reads. */
    readonly readable: number,
  ) {
    super(`the save is version ${version}, from a newer game than this (${readable})`);
    this.name = "NewerSaveError";
  }
}

/** The checksum of a save file: of its format, its version and its data as compact JSON. */
export function checksumOf(format: string, version: number, data: string): string {
  return checksum(`${format}\n${version}\n${data}`);
}

/** Writes `value` as the text of a save file. */
export function encodeSaveFile(
  { format, version }: Pick<SaveFormat, "format" | "version">,
  value: unknown,
): string {
  const data = JSON.stringify(value);
  const sum = checksumOf(format, version, data);
  return `{"format":${JSON.stringify(format)},"version":${version},"checksum":"${sum}","data":${data}}`;
}

/**
 * Reads the text of a save file: checks the format, the version and the checksum, migrates older
 * versions, and has `read` check the data's shape. Throws a `SaveError` that says what is wrong, a
 * `NewerSaveError` for a file from a newer game.
 */
export function decodeSaveFile<T>(
  text: string,
  { format, version: target, migrations }: SaveFormat,
  read: (data: unknown) => T,
): T {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    throw new SaveError("the save isn't valid JSON", { cause: error });
  }
  try {
    // The envelope first, which every version keeps: a newer game may have changed the data's
    // shape, but not these fields or how the checksum is taken.
    const file = readObject(parsed, "save", ["format", "version", "checksum", "data"]);
    readChoice(file.format, "save.format", [format]);
    const version = readNumber(file.version, "save.version", { min: 0, integer: true });
    const sum = readString(file.checksum, "save.checksum");
    // Before the version counts: a damaged version number must not pass for a newer save.
    if (sum !== checksumOf(format, version, JSON.stringify(file.data))) {
      throw new DataError("the save's checksum doesn't match its data");
    }
    if (version > target) throw new NewerSaveError(version, target);
    return read(migrate(file.data, version, target, migrations));
  } catch (error) {
    if (error instanceof SaveError) throw error;
    const message = error instanceof Error ? error.message : String(error);
    throw new SaveError(message, { cause: error });
  }
}

/** Brings `data` from `version` up to `target`, one step at a time. */
export function migrate(
  data: unknown,
  version: number,
  target: number,
  migrations: Readonly<Record<number, Migration>>,
): unknown {
  if (version > target) throw new NewerSaveError(version, target);
  let current = data;
  for (let v = version; v < target; v++) {
    const step = Object.hasOwn(migrations, v) ? migrations[v] : undefined;
    if (step === undefined) throw new SaveError(`there is no way to read a version ${v} save`);
    current = step(current);
  }
  return current;
}
