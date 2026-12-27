import type { Called } from "../../core/career/names/show";
import type { RankingLine, RankingName } from "../../core/career/ranking/types";
import type { EventKind } from "../../core/career/tour/types";
import type { PersonId } from "../../core/career/world/types";

/**
 * The lines across the rankings: down to which place a list gives something. Where a second list fills up
 * what the first left open ("16 by the Tour Ranking"), its line depends on who is already in, so it is
 * counted out on the list as it stands.
 */
export interface Cut {
  /** The last place that is still in. */
  readonly after: number;
  /** What it gives, short enough for a line in the table: "Winter Masters". */
  readonly name: string;
  /** What it means, in a sentence. */
  readonly text: string;
  /** The events it is for, the next of which decides it. None for a card, which the season's end decides. */
  readonly events: readonly EventKind[];
}

const SUMMER: readonly EventKind[] = ["seaside", "double-in"];

/** An event's or a series' name without the article, as it stands in a line or after "the". */
const shortWith =
  (called: Called) =>
  (kind: EventKind): string =>
    called.series(kind).replace(/^The /, "");

/** The league the player begins in, at the start of a sentence. */
export function pubLeague(called: Called): string {
  const name = called.series("pub");
  return name === "Pub League" ? "The pub league" : name;
}

/** Its nights. A name of the player's is left as it is. */
export function pubNights(called: Called): string {
  const name = called.series("pub");
  return name === "Pub League" ? "Pub nights" : name;
}

/** The league in the middle of a sentence that has said which one is meant, or needn't. */
export function theLeague(called: Called): string {
  const name = called.series("pub");
  return name === "Pub League" ? "the league" : name.replace(/^The /, "the ");
}

/** All the floor events together. A name of the player's is left as it is. */
export function floorEvents(called: Called): string {
  const name = called.series("floor");
  return name === "Floor Event" ? "Floor Events" : name;
}

export function cutsOf(
  list: RankingName,
  ranking: (name: RankingName) => readonly RankingLine[],
  called: Called,
): readonly Cut[] {
  const short = shortWith(called);
  const summer = SUMMER.map(short);
  switch (list) {
    case "world":
      return [
        {
          after: 4,
          name: short("thursday"),
          text: `The top 4 are invited to the ${short("thursday")}.`,
          events: ["thursday"],
        },
        {
          after: 16,
          name: summer.join(", "),
          text: `The top 16 are in the ${summer.join(" and the ")}.`,
          events: SUMMER,
        },
        {
          after: 24,
          name: short("winter-masters"),
          text: `The top 24 skip the qualifying of the ${short("winter-masters")}.`,
          events: ["winter-masters"],
        },
        {
          after: 40,
          name: short("world"),
          text: `The top 40 are in the ${short("world")}.`,
          events: ["world"],
        },
        {
          after: 64,
          name: "Circuit Card",
          text: `The top 64 after the ${short("world")} keep their Circuit Card.`,
          events: [],
        },
      ];
    case "tour": {
      const world = ranking("world");
      const lines = ranking("tour");
      return [
        {
          after: placeOfNth(lines, topOf(world, 16), 16),
          name: summer.join(", "),
          text: "The best 16 here who aren't in the World Ranking's top 16 are in both.",
          events: SUMMER,
        },
        {
          after: placeOfNth(lines, topOf(world, 40), 40),
          name: short("world"),
          text: "The best 40 here who aren't in the World Ranking's top 40 are in.",
          events: ["world"],
        },
      ];
    }
    case "floor":
      return [
        {
          after: 64,
          name: short("floor-finals"),
          text: `The top 64 play the ${short("floor-finals")}.`,
          events: ["floor-finals"],
        },
      ];
    case "continental":
      return [
        {
          after: 32,
          name: short("continental-finals"),
          text: `The top 32 play the ${short("continental-finals")}.`,
          events: ["continental-finals"],
        },
      ];
    case "challenge":
    case "next":
      return [
        { after: 2, name: "Circuit Card", text: "The best two win a Circuit Card.", events: [] },
        {
          after: 16,
          name: `${called.theSchool.replace(/^the /, "")}, final stage`,
          text: `Places 3 to 16 skip the first stage of ${called.school.replace(/^The /, "the ")}.`,
          events: [],
        },
      ];
  }
}

/** Whoever is in the first `n` places. */
function topOf(lines: readonly RankingLine[], n: number): ReadonlySet<PersonId> {
  return new Set(lines.filter(({ place }) => place <= n).map(({ person }) => person));
}

/** The place of the `n`th in the list who isn't in `but`. */
function placeOfNth(lines: readonly RankingLine[], but: ReadonlySet<PersonId>, n: number): number {
  const rest = lines.filter(({ person }) => !but.has(person));
  return (rest[n - 1] ?? rest.at(-1))?.place ?? n;
}

/** The first word of a series, for its tab, or more of them where that is a very short one. */
function word(name: string): string {
  return /^(The )?(.{4}\S*|.*)/.exec(name)?.[2] ?? name;
}

/** The lists that go by the name of a series, and by what else they can be told apart. */
const SERIES_LISTS = [
  ["continental", "Road"],
  ["challenge", "No card"],
  ["next", "Up to 24"],
] as const;
const PLAIN_TABS = ["World", "Tour", "Floor"] as const;

/**
 * What the tabs of those lists say: as many words of the series' name as it takes to tell it from every other
 * tab. Whoever calls two of them the same gets what they are for instead.
 */
function tabNames(called: Called): ReadonlyMap<RankingName, string> {
  const names = SERIES_LISTS.map(([list, plain]) => {
    const name = shortWith(called)(list);
    return { list, plain, words: name.split(" "), shown: word(name).split(" ").length };
  });
  type Tab = (typeof names)[number];
  const text = ({ words, shown }: Tab): string => words.slice(0, shown).join(" ");
  const isTaken = (one: Tab): boolean => {
    const own = text(one).toLowerCase();
    const others = names.filter((other) => other !== one).map(text);
    return [...PLAIN_TABS, ...others].some((other) => other.toLowerCase() === own);
  };
  for (;;) {
    const longer = names.filter((one) => one.shown < one.words.length && isTaken(one));
    if (longer.length === 0) break;
    for (const one of longer) one.shown++;
  }
  return new Map(names.map((one) => [one.list, isTaken(one) ? one.plain : text(one)]));
}

export interface ListText {
  readonly id: RankingName;
  readonly name: string;
  readonly about: string;
}

/** The rankings, in the order of their tabs. */
export function listsOf(called: Called): readonly ListText[] {
  const eventName = shortWith(called);
  const tabs = tabNames(called);
  return [
    {
      id: "world",
      name: "World",
      about: "Prize money of the last two years. It decides nearly everything.",
    },
    {
      id: "tour",
      name: "Tour",
      about: `${floorEvents(called)} and the ${eventName("continental")} of the last twelve months.`,
    },
    {
      id: "floor",
      name: "Floor",
      about: `The ${floorEvents(called).replace(/^The /, "")} of the last twelve months.`,
    },
    {
      id: "continental",
      name: tabs.get("continental") ?? "",
      about: `The ${eventName("continental")} of the last twelve months.`,
    },
    {
      id: "challenge",
      name: tabs.get("challenge") ?? "",
      about: `The ${eventName("challenge")}, for everybody without a Circuit Card.`,
    },
    { id: "next", name: tabs.get("next") ?? "", about: `The ${eventName("next")}, up to age 24.` },
  ];
}

export function listName(list: RankingName, called: Called): string {
  if (list === "challenge" || list === "next") return called.series(list);
  return `${listsOf(called).find(({ id }) => id === list)?.name ?? ""} Ranking`;
}

/** What a list counts, in a sentence. */
export function listAbout(list: RankingName, called: Called): string {
  return listsOf(called).find(({ id }) => id === list)?.about ?? "";
}
