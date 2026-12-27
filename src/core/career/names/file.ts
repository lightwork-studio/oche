import { DataError, readList, readNumber, readObject, readString } from "../../plain";
import { decodeSaveFile, encodeSaveFile, NewerSaveError, type SaveFormat } from "../../save-file";
import { countryOf } from "../world/names";
import { namedEvent } from "./events";
import {
  type CareerNames,
  changedTo,
  type Dated,
  type DatedCareer,
  type DatedNames,
  MOST_PEOPLE,
  MOST_TIME,
  type NamedPerson,
  type Names,
  NONE_DATED,
  shownOf,
} from "./names";
import { LONGEST, type NameFault, nameFault, tidyName } from "./text";

/**
 * The names as text, of which there are two. Beside the career they are kept like every save, with a checksum
 * (`save-file.ts`) and with when each was last changed (`plainDated`). What the player saves as a file is plain
 * JSON over many lines, so that it can be read, changed in any editor and handed on:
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
/** Beside the career there are as many: those with names, and those where all were put back. */
const MOST_CAREERS = 8;
const MOST_EVENTS = 1000;
/** The highest ID, which has to go into a `from`, too, once its name is handed out. */
const MOST_ID = 999_999_999;
/** How long a career's mark is, and one with somebody's ID there. */
const [MARK, FROM_MARK] = [8, 18];
const MARK_OF = { maxLength: MARK, pattern: /^[0-9a-f]{8}$/ };

const plainEvent = (event: string, name: string): object => ({
  event,
  was: namedEvent(event)?.invented ?? "",
  name,
});

const plainPerson = (person: NamedPerson): object => {
  const { id, was, country, first, last, nickname, from } = person;
  const all = { id, was, country, first, last, nickname };
  return from === undefined ? all : { ...all, from };
};

const plain = ({ events, careers }: Names): object => ({
  events: [...events].map(([event, name]) => plainEvent(event, name)),
  careers: careers.map(({ world, people }) => ({ world, people: people.map(plainPerson) })),
});

/** Each with its time, and those that were put back as nothing but that. The same names are the same text. */
function plainDated({ events, careers }: DatedNames): object {
  const sorted = <K extends string | number, V>(all: ReadonlyMap<K, V>): [K, V][] =>
    [...all].sort(([a], [b]) => (a < b ? -1 : 1));
  return {
    events: sorted(events).map(([event, { at, name }]) =>
      name === null ? { at, event } : { at, ...plainEvent(event, name) },
    ),
    careers: sorted(careers).map(([world, { at, order, people }]) => ({
      ...{ world, at, order },
      people: sorted(people).map(([id, { at, name }]) =>
        name === null ? { at, id } : { at, ...plainPerson(name) },
      ),
    })),
  };
}

export const encodeKept = (names: DatedNames): string => encodeSaveFile(FORMAT, plainDated(names));

/** Throws a `SaveError` for a damaged text, and a `NewerSaveError` for a newer game's. */
export function decodeKept(text: string): DatedNames {
  return decodeSaveFile(text, FORMAT, (data) => {
    const { events, careers } = readObject(data, "names", ["events", "careers"]);
    const named = readList(events, "names.events", readDatedEvent, MOST_EVENTS);
    const of = readList(careers, "names.careers", readDatedCareer, MOST_CAREERS);
    return {
      events: new Map(unique(named, "names.events", ([key]) => key)),
      careers: new Map(unique(of, "names.careers", ([world]) => world)),
    };
  });
}

/** What is kept once names have been given, all at the same time. */
export const encodeNames = (names: Names, at = 1): string =>
  encodeKept(changedTo(NONE_DATED, names, at));

export const decodeNames = (text: string): Names => shownOf(decodeKept(text));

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
  const named = readList(events, `${path}.events`, readEvent, MOST_EVENTS);
  const of = readList(careers, `${path}.careers`, readCareer, MOST_CAREERS);
  return {
    events: new Map(unique(named, `${path}.events`, ([key]) => key)),
    careers: unique(of, `${path}.careers`, ({ world }) => world),
  };
}

function readEvent(value: unknown, path: string): readonly [string, string] {
  const o = readObject(value, path, ["event", "name"], ["was"]);
  if (o.was !== undefined) readString(o.was, `${path}.was`, { maxLength: 200 });
  return [readKey(o.event, `${path}.event`), readName(o.name, `${path}.name`, LONGEST.event)];
}

function readKey(value: unknown, path: string): string {
  const key = readString(value, path, { maxLength: 40 });
  if (namedEvent(key) === null) throw new DataError(`${path} isn't one the game knows`);
  return key;
}

const readTime = (value: unknown, path: string): number =>
  readNumber(value, path, { min: 0, max: MOST_TIME, integer: true });

const readId = (value: unknown, path: string): number =>
  readNumber(value, path, { min: 1, max: MOST_ID, integer: true });

/** Something with its time: as `read` reads it, or, with nothing but its `key`, put back. */
function readDated<K, T>(
  value: unknown,
  path: string,
  [key, readKeyOf]: readonly [string, (value: unknown, path: string) => K],
  read: (value: unknown, path: string) => readonly [K, T],
): readonly [K, Dated<T>] {
  const isBack = typeof value === "object" && value !== null && Object.keys(value).length === 2;
  if (isBack) {
    const o = readObject(value, path, ["at", key]);
    return [readKeyOf(o[key], `${path}.${key}`), { at: readTime(o.at, `${path}.at`), name: null }];
  }
  const { at, ...rest } = (value ?? {}) as Record<string, unknown>;
  const [id, name] = read(rest, path);
  return [id, { at: readTime(at, `${path}.at`), name }];
}

const readDatedEvent = (value: unknown, path: string): readonly [string, Dated<string>] =>
  readDated(value, path, ["event", readKey], readEvent);

const readDatedPerson = (value: unknown, path: string): readonly [number, Dated<NamedPerson>] =>
  readDated(value, path, ["id", readId], (person, at) => {
    const name = readPerson(person, at);
    return [name.id, name];
  });

function readDatedCareer(value: unknown, path: string): readonly [string, DatedCareer] {
  const o = readObject(value, path, ["world", "at", "order", "people"]);
  const people = readList(o.people, `${path}.people`, readDatedPerson, MOST_PEOPLE);
  const order = readList(o.order, `${path}.order`, readId, MOST_PEOPLE);
  return [
    readString(o.world, `${path}.world`, MARK_OF),
    {
      at: readTime(o.at, `${path}.at`),
      order: unique(order, `${path}.order`, (id) => id),
      people: new Map(unique(people, `${path}.people`, ([id]) => id)),
    },
  ];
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
    id: readId(o.id, `${path}.id`),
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
