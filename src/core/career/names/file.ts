import { DataError, readList, readNumber, readObject, readString } from "../../plain";
import { decodeSaveFile, encodeSaveFile, NewerSaveError, type SaveFormat } from "../../save-file";
import { countryOf } from "../world/names";
import { namedEvent } from "./events";
import { type CareerNames, MOST_PEOPLE, type NamedPerson, type Names } from "./names";
import { LONGEST, type NameFault, nameFault, tidyName } from "./text";

/**
 * The names as text, in two wrappings round the same data. Beside the career they are kept like every save,
 * with a checksum (`save-file.ts`). What the player saves as a file is plain JSON over many lines, so that it
 * can be read, changed in any editor and handed on:
 *
 * ```json
 * {
 *   "format": "oche-names",
 *   "version": 1,
 *   "events": [
 *     { "event": "seaside", "was": "The Seaside Classic", "name": "…" }
 *   ],
 *   "careers": [
 *     { "world": "1a2b3c4d", "people": [
 *       { "id": 57, "was": "…", "country": "NED", "first": "…", "last": "…", "nickname": "" }
 *     ] }
 *   ]
 * }
 * ```
 *
 * `was` says who is meant, for whoever reads it. For a person it has to fit, too. One whose name was handed out
 * from another career also has a `from` (`names.ts`).
 *
 * Whoever wrote it, everything in it is checked before any of it is used, and one thing wrong refuses it all.
 * That goes for a field the game doesn't know as well: a typing mistake is better said than passed over, and
 * what a newer game adds comes with a new version. Nobody and nothing may be in it twice.
 */
const FORMAT: SaveFormat = { format: "oche-names", version: 1, migrations: {} };

/** More than the names of everybody take, and less than a page has trouble with. */
export const MOST_BYTES = 1_000_000;
/** More careers than the game keeps names of may come from a newer one. */
const MOST_CAREERS = 8;
/** The highest ID, which has to go into a `from`, too, once its name is handed out. */
const MOST_ID = 999_999_999;
/** How long a career's mark is, and one with somebody's ID there. */
const [MARK, FROM_MARK] = [8, 18];
const MARK_OF = { maxLength: MARK, pattern: /^[0-9a-f]{8}$/ };

function plain({ events, careers }: Names): object {
  return {
    events: [...events].map(([event, name]) => ({
      event,
      was: namedEvent(event)?.invented ?? "",
      name,
    })),
    careers: careers.map(({ world, people }) => ({
      world,
      people: people.map(({ id, was, country, first, last, nickname, from }) => ({
        ...{ id, was, country, first, last, nickname },
        ...(from === undefined ? {} : { from }),
      })),
    })),
  };
}

/** What lies beside the career. */
export interface KeptNames {
  readonly names: Names;
  /**
   * A mark that is there since the file was begun anew over a damaged one, and is another one each time. So a
   * window that still has names from before can tell that they weren't put back (`name-book.ts`).
   */
  readonly anew: string | null;
}

export function encodeNames(names: Names, anew: string | null = null): string {
  return encodeSaveFile(FORMAT, { ...plain(names), ...(anew === null ? {} : { anew }) });
}

/** Throws a `SaveError` for a damaged text, and a `NewerSaveError` for a newer game's. */
export function decodeKept(text: string): KeptNames {
  return decodeSaveFile(text, FORMAT, (data) => {
    const { events, careers, anew } = readObject(data, "names", ["events", "careers"], ["anew"]);
    return {
      names: readNames({ events, careers }, "names"),
      anew: anew === undefined ? null : readString(anew, "names.anew", MARK_OF),
    };
  });
}

export const decodeNames = (text: string): Names => decodeKept(text).names;

export function writeNamesFile(names: Names): string {
  const { format, version } = FORMAT;
  return `${JSON.stringify({ format, version, ...plain(names) }, null, 2)}\n`;
}

/** Throws a `DataError` that says what is wrong, and a `NewerSaveError` for a newer game's. */
export function readNamesFile(text: string): Names {
  if (text.length > MOST_BYTES) throw new DataError("the file is too long");
  let parsed: unknown;
  try {
    // Some editors put a mark in front of the text.
    parsed = JSON.parse(text.replace(/^\uFEFF/, ""));
  } catch {
    throw new DataError("the file isn't valid JSON");
  }
  const { format, version } = (parsed ?? {}) as { format?: unknown; version?: unknown };
  if (format !== FORMAT.format) throw new DataError("the file has no names in it");
  const from = readNumber(version, "version", { min: 1, integer: true });
  // A newer game may have changed everything else.
  if (from > FORMAT.version) throw new NewerSaveError(from, FORMAT.version);
  const file = readObject(parsed, "file", ["format", "version", "events", "careers"]);
  return readNames({ events: file.events, careers: file.careers }, "file");
}

function readNames(value: unknown, path: string): Names {
  const { events, careers } = readObject(value, path, ["events", "careers"]);
  const named = readList(events, `${path}.events`, readEvent, 1000);
  const of = readList(careers, `${path}.careers`, readCareer, MOST_CAREERS);
  return {
    events: new Map(unique(named, `${path}.events`, ([key]) => key)),
    careers: unique(of, `${path}.careers`, ({ world }) => world),
  };
}

function readEvent(value: unknown, path: string): readonly [string, string] {
  const o = readObject(value, path, ["event", "name"], ["was"]);
  const key = readString(o.event, `${path}.event`, { maxLength: 40 });
  if (o.was !== undefined) readString(o.was, `${path}.was`, { maxLength: 200 });
  if (namedEvent(key) === null) throw new DataError(`${path}.event isn't one the game knows`);
  return [key, readName(o.name, `${path}.name`, LONGEST.event)];
}

function readCareer(value: unknown, path: string): CareerNames {
  const o = readObject(value, path, ["world", "people"]);
  const world = readString(o.world, `${path}.world`, MARK_OF);
  const people = readList(o.people, `${path}.people`, readPerson, MOST_PEOPLE);
  return { world, people: unique(people, `${path}.people`, ({ id }) => id) };
}

const FROM = { maxLength: FROM_MARK, pattern: /^[0-9a-f]{8}:[1-9]\d{0,8}$/ };

function readPerson(value: unknown, path: string): NamedPerson {
  const fields = ["id", "was", "country", "first", "last", "nickname"];
  const o = readObject(value, path, fields, ["from"]);
  const country = readString(o.country, `${path}.country`, { maxLength: 3 });
  countryOf(country);
  return {
    id: readNumber(o.id, `${path}.id`, { min: 1, max: MOST_ID, integer: true }),
    was: readString(o.was, `${path}.was`, { maxLength: 200 }),
    country,
    first: readName(o.first, `${path}.first`, LONGEST.first),
    last: readName(o.last, `${path}.last`, LONGEST.last),
    nickname: o.nickname === "" ? "" : readName(o.nickname, `${path}.nickname`, LONGEST.nickname),
    ...(o.from === undefined ? {} : { from: readString(o.from, `${path}.from`, FROM) }),
  };
}

const FAULTS: Readonly<Record<NameFault, string>> = {
  empty: "is empty",
  long: "is too long",
  unseen: "has something in it that nobody can see",
  leftward: "is written from right to left",
  piled: "has too many marks on one letter",
  "mark-first": "begins with a mark that belongs on a letter",
  "no-letter": "has no letter in it",
};

function readName(value: unknown, path: string, longest: number): string {
  // Before anything is done with it: what a letter takes can be more than one of these.
  const name = tidyName(readString(value, path, { maxLength: 200 }));
  const fault = nameFault(name, longest);
  if (fault !== null) throw new DataError(`${path} ${FAULTS[fault]}`);
  return name;
}

function unique<T>(items: readonly T[], path: string, key: (item: T) => unknown): readonly T[] {
  if (new Set(items.map(key)).size < items.length) {
    throw new DataError(`${path} has something twice`);
  }
  return items;
}
