import type { RankingLine, RankingName } from "../../core/career/ranking/types";
import { calendar } from "../../core/career/tour/calendar";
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

/** What the calendar calls an event, or a series without the number of the night: "The Thursday Eight". */
export function eventName(kind: EventKind): string {
  const name = calendar(1).find((p) => p.kind === kind)?.name ?? "";
  return name.replace(/(:.*| \d+)$/, "");
}

/** The same without the article, as it stands in a line or after "the". */
function short(kind: EventKind): string {
  return eventName(kind).replace(/^The /, "");
}

export function cutsOf(
  list: RankingName,
  ranking: (name: RankingName) => readonly RankingLine[],
): readonly Cut[] {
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
          name: "School, final stage",
          text: "Places 3 to 16 skip the first stage of the Card School.",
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

/** The first word of a series, for its tab. */
function word(kind: EventKind): string {
  return eventName(kind).replace(/ .*/, "");
}

export const LISTS: readonly {
  readonly id: RankingName;
  readonly name: string;
  readonly about: string;
}[] = [
  {
    id: "world",
    name: "World",
    about: "Prize money of the last two years. It decides nearly everything.",
  },
  {
    id: "tour",
    name: "Tour",
    about: `Floor Events and the ${eventName("continental")} of the last twelve months.`,
  },
  { id: "floor", name: "Floor", about: "The Floor Events of the last twelve months." },
  {
    id: "continental",
    name: word("continental"),
    about: `The ${eventName("continental")} of the last twelve months.`,
  },
  {
    id: "challenge",
    name: word("challenge"),
    about: `The ${eventName("challenge")}, for everybody without a Circuit Card.`,
  },
  { id: "next", name: word("next"), about: `The ${eventName("next")}, up to age 24.` },
];

export function listName(list: RankingName): string {
  if (list === "challenge" || list === "next") return eventName(list);
  return `${LISTS.find(({ id }) => id === list)?.name ?? ""} Ranking`;
}

/** What a list counts, in a sentence. */
export function listAbout(list: RankingName): string {
  return LISTS.find(({ id }) => id === list)?.about ?? "";
}
