import { calledBy, NAMED_EVENTS, namedEvent, seriesOf } from "../../core/career/names/events";
import { MOST_BYTES, readNamesFile } from "../../core/career/names/file";
import {
  byStanding,
  type Count,
  countOf,
  inventedName,
  isNone,
  KEPT_OTHERS,
  type Names,
  NO_NAMES,
  nameEvent,
  othersIn,
  type PersonName,
  peopleIn,
  type Taking,
  takeIn,
  waitingIn,
} from "../../core/career/names/names";
import {
  briefly,
  LONGEST,
  type NameFault,
  nameFault,
  tidyName,
} from "../../core/career/names/text";
import type { EventKind } from "../../core/career/tour/types";
import type { World } from "../../core/career/world/types";
import { NewerSaveError } from "../../core/save-file";
import type { OpenedFile } from "../../platform/text-file";
import { countryName } from "./countries";
import { fullName, plural } from "./format";

/** The page of the names: who and what there is, what they are called, and what a name may be. */
export type NamesTab = "people" | "events" | "changed";

export const NAMES_TABS: readonly { readonly id: NamesTab; readonly name: string }[] = [
  { id: "people", name: "People" },
  { id: "events", name: "Events" },
  { id: "changed", name: "Renamed" },
];

/** A person as "p57", and an event or a series as "e:seaside". */
export type NamedId = `p${number}` | `e:${string}`;

export interface NameRow {
  readonly id: NamedId;
  readonly name: string;
  /** Where somebody is from. Nothing for an event. */
  readonly about: string;
  /** What the game calls them, where that is something else. */
  readonly was: string;
  /** A heading over the row, or null. */
  readonly head: string | null;
  /** Whether they have stopped playing. */
  readonly quiet: boolean;
}

export interface NamesView {
  readonly rows: readonly NameRow[];
  /** What it says instead of a list. */
  readonly empty: string | null;
}

/** What stands over the events of a kind that has many of them. */
const GROUPS: Readonly<Partial<Record<EventKind, string>>> = {
  continental: "On the road",
  thursday: "One night a week",
  "thursday-final": "One night a week",
  floor: "In the halls",
  challenge: "Without a card",
  next: "Up to age 24",
  open: "Weekend opens",
};
const BIG = "The big ones";
const SERIES = "Whole series";
const ORDER = [BIG, SERIES, ...new Set(Object.values(GROUPS))];

const EVENTS = NAMED_EVENTS.map((event) => ({
  event,
  group: event.series ? SERIES : (GROUPS[event.kind] ?? BIG),
})).sort((a, b) => ORDER.indexOf(a.group) - ORDER.indexOf(b.group));

/** Without capitals and the marks on letters, so that nobody has to know how a name is written. */
function plain(text: string): string {
  return text
    .normalize("NFD")
    .replace(/\p{M}/gu, "")
    .toLowerCase()
    .replace(/ł/g, "l")
    .replace(/ø/g, "o")
    .replace(/ß/g, "ss");
}

/** Everybody or everything on a tab whom the words of `query` fit. */
export function namesOf(names: Names, world: World, tab: NamesTab, query: string): NamesView {
  const words = plain(query).split(/\s+/).filter(Boolean);
  const fits = (...texts: readonly string[]): boolean => {
    const all = plain(texts.join(" "));
    return words.every((word) => all.includes(word));
  };
  const changed = tab === "changed";
  const events = tab === "people" ? [] : eventRows(names, changed, fits);
  const people = tab === "events" ? [] : peopleRows(names, world, changed, fits);
  const rows = changed
    ? [...headed(events, "Events"), ...headed(people, "People")]
    : [...events, ...people];
  if (rows.length > 0) return { rows, empty: null };
  return {
    rows,
    empty:
      changed && words.length === 0
        ? "Everybody has the name the game gave them."
        : "Nobody and nothing of that name here.",
  };
}

type Fits = (...texts: readonly string[]) => boolean;

function peopleRows(names: Names, world: World, changed: boolean, fits: Fits): readonly NameRow[] {
  const given = peopleIn(names, world);
  return byStanding(world).flatMap((person): readonly NameRow[] => {
    const name = given.get(person.id);
    if (changed && name === undefined) return [];
    const shown = name ?? person;
    const [now, was] = [fullName(shown), inventedName(person)];
    const about = countryName(person.country);
    if (!fits(now, shown.nickname, was, person.nickname, about)) return [];
    const quiet = person.retired !== null;
    return [
      { id: `p${person.id}`, name: now, about, was: now === was ? "" : was, head: null, quiet },
    ];
  });
}

function eventRows(names: Names, changed: boolean, fits: Fits): readonly NameRow[] {
  const rows = EVENTS.flatMap(({ event, group }): readonly NameRow[] => {
    if (changed && !names.events.has(event.key)) return [];
    const name = calledBy(event, names.events);
    if (!fits(name, event.invented)) return [];
    const was = name === event.invented ? "" : event.invented;
    return [{ id: `e:${event.key}`, name, about: "", was, head: group, quiet: false }];
  });
  return rows.map((r, i) => (r.head === rows[i - 1]?.head ? { ...r, head: null } : r));
}

const headed = (rows: readonly NameRow[], head: string): readonly NameRow[] =>
  rows.map((r, i) => ({ ...r, head: i === 0 ? head : null }));

export type NameField = "first" | "last" | "nickname" | "event";
export type Written = Readonly<Partial<Record<NameField, string>>>;

/** One person or event, with what can be written over it. */
export interface NamedView {
  readonly id: NamedId;
  /** What the game calls it. */
  readonly invented: string;
  readonly about: string;
  readonly fields: readonly {
    readonly id: NameField;
    readonly label: string;
    readonly value: string;
  }[];
  readonly renamed: boolean;
  /** What stands in the fields without a name of its own. An event of a series that has one goes by that. */
  readonly without: Written;
  /** For one event of a series: the whole of it, which can have a name, too. */
  readonly series: NamedId | null;
}

export function namedOf(names: Names, world: World, id: NamedId): NamedView | null {
  return id.startsWith("e:")
    ? namedEventOf(names, id, id.slice(2))
    : namedPersonOf(names, world, id, Number(id.slice(1)));
}

function namedEventOf(names: Names, id: NamedId, key: string): NamedView | null {
  const event = namedEvent(key);
  if (event === null) return null;
  const series = seriesOf(event.kind);
  return {
    id,
    invented: event.invented,
    about: event.series
      ? "The whole series. What tells one event from the next stays behind the name."
      : "It is called that every season, and in every career.",
    fields: [{ id: "event", label: "Name", value: calledBy(event, names.events) }],
    renamed: names.events.has(key),
    without: { event: calledBy(event, nameEvent(names, key, null).events) },
    series: event.series || series === null ? null : `e:${series}`,
  };
}

function namedPersonOf(
  names: Names,
  world: World,
  id: NamedId,
  personId: number,
): NamedView | null {
  const person = world.people.find((p) => p.id === personId);
  if (person === undefined || personId === world.playerId) return null;
  const given = peopleIn(names, world).get(personId);
  const { first, last, nickname } = given ?? person;
  const nick = person.nickname === "" ? "" : `, “${person.nickname}”`;
  return {
    id,
    invented: `${inventedName(person)}${nick}`,
    about: `${countryName(person.country)}, ${person.age}`,
    fields: [
      { id: "first", label: "First name", value: first },
      { id: "last", label: "Last name", value: last },
      { id: "nickname", label: "Nickname", value: nickname },
    ],
    renamed: given !== undefined,
    without: { first: person.first, last: person.last, nickname: person.nickname },
    series: null,
  };
}

/** Whether what is written is no name of the player's, but what it is without one. */
export function isWithout({ without }: NamedView, written: Written): boolean {
  return Object.entries(without).every(
    ([id, name]) => tidyName(written[id as NameField] ?? "") === name,
  );
}

/** What is wrong with what is written, by field. Empty when it can be kept. */
export function problemsIn(written: Written): Written {
  const problems: Partial<Record<NameField, string>> = {};
  for (const [id, text] of Object.entries(written) as [NameField, string][]) {
    const fault = nameFault(tidyName(text), LONGEST[id]);
    if (fault === null || (fault === "empty" && id === "nickname")) continue;
    problems[id] = fault === "empty" ? EMPTY[id] : faultText(fault, id);
  }
  return problems;
}

const EMPTY: Readonly<Record<NameField, string>> = {
  first: "The caller has to shout something.",
  last: "It goes on the scoreboard.",
  nickname: "",
  event: "The calendar needs something to say.",
};

function faultText(fault: Exclude<NameFault, "empty">, id: NameField): string {
  switch (fault) {
    case "long":
      return `${LONGEST[id]} letters at the most.`;
    case "unseen":
      return "There is something in it that nobody can see.";
    case "leftward":
      return "The scoreboard only writes from left to right.";
    case "piled":
      return "Too many marks on one letter.";
    case "mark-first":
      return "It can't begin with a mark that belongs on a letter.";
    case "no-letter":
      return "There has to be a letter in it.";
  }
}

/** The letters in the game's own fonts, which bring the Latin ones along. */
const OWN_LETTERS =
  /[\u0020-\u007E\u00A0-\u00FF\u0131\u0152\u0153\u02BB\u02BC\u02C6\u02DA\u02DC\u2010-\u2026\u20AC\u2122\u2212]/u;

/** Says which letters of a name the game's own fonts lack, or null when they have all of them. */
export function borrowedLetters(written: Written): string | null {
  const all = [...tidyName(Object.values(written).join(" "))];
  const others = [...new Set(all.filter((c) => !OWN_LETTERS.test(c)))];
  if (others.length === 0) return null;
  const shown = others.slice(0, 3).map((c) => `“${c}”`);
  const which = others.length > 3 ? `${shown.join(", ")} and more` : shown.join(" and ");
  return `The game's own writing has no ${which}. Your computer's stands in for it.`;
}

/** A person's name as it is kept. */
export function personNameOf({ first = "", last = "", nickname = "" }: Written): PersonName {
  return { first: tidyName(first), last: tidyName(last), nickname: tidyName(nickname) };
}

/** Whether somebody else goes by the same name. That is allowed, but the player may not know. */
export function namesake(names: Names, world: World, id: NamedId, written: Written): boolean {
  if (id.startsWith("e:")) return false;
  const name = plain(fullName(personNameOf(written)));
  const given = peopleIn(names, world);
  return world.people.some(
    (p) => p.id !== Number(id.slice(1)) && plain(fullName(given.get(p.id) ?? p)) === name,
  );
}

/** "12 events and 57 people", or null for nothing. */
export function amountText(events: number, people: number): string | null {
  const parts = [
    ...(events === 0 ? [] : [plural(events, "event")]),
    ...(people === 0 ? [] : [plural(people, "person", "people")]),
  ];
  return parts.length === 0 ? null : parts.join(" and ");
}

/** How many names are the player's. */
export function countText(names: Names, world: World): string {
  const { events, people } = countOf(names, world);
  const amount = amountText(events, people);
  return amount === null ? "Every name is the game's own." : `${amount} renamed.`;
}

/** The question before all original names are back. */
export interface ResetView {
  readonly title: string;
  readonly text: string;
  /** Whether names would go that a file can keep. */
  readonly loses: boolean;
  readonly answers: readonly {
    readonly id: string;
    readonly name: string;
    readonly text?: string;
    /** The names there are after it. */
    readonly names: Names;
    /** What the page says then. */
    readonly done: string;
  }[];
}

/**
 * What all original names back would do. A file only has this career's names (`toShare`), so those that wait
 * from another one stay, unless the player picks the answer that says how many go with it. Null when there is
 * nothing to put back.
 */
export function resetOf(names: Names, world: World): ResetView | null {
  const { events, people } = countOf(names, world);
  const others: Names = { events: new Map(), careers: othersIn(names, world) };
  const waiting = waitingIn(names, world);
  const from = others.careers.length > 1 ? "other careers" : "another career";
  const all = waiting === 1 ? "the one" : `the ${waiting}`;
  const gone = `${waiting === 1 ? "It isn't" : "They aren't"} in the file you can save here, so ${waiting === 1 ? "it is" : "they are"} gone for good.`;
  if (events + people === 0) {
    if (waiting === 0) return null;
    return {
      title: `Delete the names from ${from}?`,
      text: `${plural(waiting, "name")} from ${from} ${waiting === 1 ? "is" : "are"} kept. Nothing else is renamed.`,
      loses: false,
      answers: [
        {
          id: "reset-others",
          name: `Yes, delete ${all} from ${from}`,
          text: gone,
          names: NO_NAMES,
          done: `The names from ${from} are deleted.`,
        },
      ],
    };
  }
  const view = {
    title: "All original names back?",
    text: `${countText(names, world)} Those names are gone then.`,
    loses: true,
  };
  const done = "All original names are back.";
  if (waiting === 0) {
    return { ...view, answers: [{ id: "reset", name: "Yes, all of them", names: NO_NAMES, done }] };
  }
  const stay = `${plural(waiting, "name")} from ${from} ${waiting === 1 ? "stays" : "stay"}.`;
  return {
    ...view,
    answers: [
      { id: "reset", name: "Yes, all of them", text: stay, names: others, done: `${done} ${stay}` },
      {
        id: "reset-others",
        name: `Yes, and delete ${all} from ${from}, too`,
        text: gone,
        names: NO_NAMES,
        done: `${done} The names from ${from} are deleted.`,
      },
    ],
  };
}

/** What a question that ends a career says of the names, which don't end with it. */
export function staying(names: Names): string {
  if (isNone(names)) return "";
  if (names.careers.length === 0) return " The names you have given stay.";
  // Everybody in the new one is somebody else.
  const people = "those for people can be handed out in the new one: You, Names on the tour.";
  const gone = names.careers.slice(KEPT_OTHERS).reduce((sum, c) => sum + c.people.length, 0);
  return [
    names.events.size === 0
      ? ` The names you have given are kept, and ${people}`
      : ` Your names for events stay, and ${people}`,
    ...(gone === 0
      ? []
      : [
          `Only those of the last ${KEPT_OTHERS} careers are kept, so ${plural(gone, "older one")} will be gone.`,
        ]),
  ].join(" ");
}

/** What the game calls the file it hands out. */
export const FILE_NAME = "career-names.json";
/** The game isn't told whether the file has been written. The player may have closed the window for it. */
export const FILE_SENT = `Your names go into “${FILE_NAME}”. Look whether the file is there.`;
/** The most bytes a file may have that it takes. */
export const FILE_BYTES = MOST_BYTES;

/** What is in a file that was opened, or why nothing can be done with it. */
export type FileView =
  | { readonly ok: false; readonly text: string }
  | {
      readonly ok: true;
      readonly file: Names;
      /** What taking it in would do, in numbers. */
      readonly text: string;
      /** Whether its people are another career's. */
      readonly foreign: boolean;
      /** Whether there are both events and people, so that one can do without the people. */
      readonly both: boolean;
      /** Whether names of the player's would be lost. */
      readonly loses: boolean;
    };

const UNCHANGED = "Nothing has changed.";
const NO_FILE: Readonly<Record<Exclude<OpenedFile["status"], "read">, string>> = {
  refused:
    "The window to pick a file only opens for the mouse and the keyboard. Press the button with one of them.",
  "too-long": `That file is far too long for a list of names. ${UNCHANGED}`,
  unreadable: `That file isn't text. ${UNCHANGED}`,
};

export function fileOf(opened: OpenedFile, names: Names, world: World): FileView {
  if (opened.status !== "read") return { ok: false, text: NO_FILE[opened.status] };
  let file: Names;
  try {
    file = readNamesFile(opened.text);
  } catch (error) {
    if (error instanceof NewerSaveError) {
      const text = `That file is from a newer version of the game, and this one can't read it. ${UNCHANGED}`;
      return { ok: false, text };
    }
    const why = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      text: `That isn't a file of names, or it is damaged: ${briefly(why)}. ${UNCHANGED}`,
    };
  }
  const taking = takeIn(names, world, file);
  const inIt = amountText(taking.events, taking.people + taking.left);
  if (inIt === null) return { ok: false, text: `There isn't a name in that file. ${UNCHANGED}` };
  const { foreign, replaced } = taking;
  return {
    ok: true,
    file,
    text: `Names for ${inIt}. ${takingText(taking, countOf(names, world))}`.trim(),
    foreign,
    both: taking.events > 0 && taking.people > 0,
    loses: replaced.events + replaced.people > 0,
  };
}

/** What happens to the people of a file, and to the names there are already. */
function takingText({ foreign, people, left, replaced }: Taking, now: Count): string {
  const gone = replaced.events + replaced.people;
  const yours = now.events + now.people;
  return [
    ...(foreign
      ? [
          "The people are from another career, and nobody here is who they were there.",
          `${plural(people, "name goes", "names go")} to somebody from the same country, the best to the best.`,
          ...(left === 0
            ? []
            : [`${plural(left, "is", "are")} left over: too few play for their country.`]),
        ]
      : left === 0
        ? []
        : [`${plural(left, "person isn't", "people aren't")} in this career any more.`]),
    ...(gone > 0
      ? [`${gone} of your ${plural(yours, "name")} will be replaced. All others stay.`]
      : yours > 0
        ? ["Your own names stay."]
        : []),
  ].join(" ");
}

/** What the names of the last career's people come to in this one, or null when nobody would get any. */
export function leftOverText({ people, left }: Taking): string {
  return [
    `Nobody here is who they were there, but ${plural(people, "name")} can go to somebody from the same country who has none of yours yet, the best to the best.`,
    ...(left === 0 ? [] : [`${plural(left, "is", "are")} left over.`]),
  ].join(" ");
}
