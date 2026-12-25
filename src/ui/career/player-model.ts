import type { PersonId, Style } from "../../core/career/world/types";
import { countryName } from "./countries";
import { LISTS, listName } from "./cuts";
import { average, fullName, money, ordinal, percent, plural } from "./format";
import { formText } from "./rankings-model";
import type { CareerSource, SeasonRecord } from "./source";

/** Anybody's page: who they are, where they stand and what they have done. */
export interface PlayerView {
  readonly person: PersonId;
  readonly name: string;
  readonly nickname: string;
  readonly country: string;
  readonly you: boolean;
  readonly about: string;
  readonly figures: readonly { readonly label: string; readonly value: string }[];
  readonly places: readonly { readonly list: string; readonly place: string }[];
  /** How they play, in sentences. */
  readonly style: readonly string[];
  readonly card: string;
  readonly seasons: readonly {
    readonly season: string;
    readonly place: string;
    readonly average: string;
    readonly earned: string;
    readonly titles: string;
  }[];
}

const STYLES: Readonly<Record<Style, string>> = {
  steady: "Plays the same game every day.",
  streaky: "Brilliant one day, nowhere to be seen the next.",
  scorer: "Lives from the trebles.",
  finisher: "Lives from the doubles.",
  stage: "Gets better when people are watching.",
  floor: "Plays best when nobody is watching.",
};

export function playerOf(source: CareerSource, id: PersonId): PlayerView {
  const person = source.person(id);
  const you = source.you?.id === id;
  const places = LISTS.flatMap(({ id: list }) => {
    const place = source.ranking(list).find((l) => l.person === id)?.place;
    return place === undefined ? [] : [{ list: listName(list), place: ordinal(place) }];
  });
  return {
    person: id,
    name: fullName(person),
    nickname: person.nickname,
    country: countryName(person.country),
    you,
    about: `${countryName(person.country)}, ${person.age} years old${person.retired === null ? "" : ". Has stopped playing"}`,
    figures: [
      { label: "Average", value: average(person.average) },
      { label: "Doubles", value: percent(person.finishing) },
      { label: "Form", value: formText(person.form) },
      { label: "Favourite double", value: `D${person.double}` },
      { label: "Won so far", value: money(person.earned) },
    ],
    places,
    style: [STYLES[person.style], nerveText(person.nerve)],
    card:
      person.card === null
        ? "No Circuit Card."
        : `Circuit Card since ${seasonName(person.card.since)}, good until the end of ${seasonName(person.card.until)}.`,
    seasons: [...person.seasons].reverse().map((s) => ({
      season: sentence(seasonName(s.season)),
      place: s.place === null ? "–" : ordinal(s.place),
      average: average(s.average),
      earned: money(s.earned),
      titles: s.titles === 0 ? "–" : String(s.titles),
    })),
  };
}

function nerveText(nerve: number): string {
  if (nerve >= 70) return "Doesn't seem to have a pulse.";
  if (nerve >= 40) return "Holds together when it matters.";
  return "The last leg is not their friend.";
}

/** The career begins with season 1. The ones before it were played without the player. */
export function seasonName(season: number): string {
  if (season >= 1) return `season ${season}`;
  return season === 0 ? "the season before" : `${1 - season} seasons before`;
}

export function sentence(text: string): string {
  return text.slice(0, 1).toUpperCase() + text.slice(1);
}

/** The player's own history. */
export interface HistoryView {
  /** The newest first. The season being played is the first. */
  readonly seasons: readonly SeasonRow[];
  readonly place: Curve;
  readonly average: Curve;
  readonly totals: readonly { readonly label: string; readonly value: string }[];
}

export interface SeasonRow {
  readonly season: string;
  readonly now: boolean;
  readonly place: string;
  readonly average: string;
  readonly matches: string;
  readonly earned: string;
  readonly best: string;
  readonly titles: readonly string[];
}

/** One line over the weeks. */
export interface Curve {
  readonly title: string;
  /** Whether a smaller number is a better one, which is then drawn higher. */
  readonly lowIsGood: boolean;
  readonly points: readonly CurvePoint[];
  /** Said when there are too few points for a line. */
  readonly empty: string;
}

export interface CurvePoint {
  /** Weeks since the first. */
  readonly at: number;
  readonly value: number;
  readonly text: string;
  /** "Season 3, week 11". */
  readonly when: string;
  /** Whether a season begins with it. */
  readonly season: number | null;
}

export function historyOf(source: CareerSource): HistoryView | null {
  const { you } = source;
  if (you === null) return null;
  const person = source.person(you.id);
  const place = source.ranking("world").find((l) => l.person === you.id)?.place ?? null;
  const now: SeasonRecord = {
    ...you.figures,
    season: source.season,
    place,
    titles: [],
    difficulty: you.difficulty,
  };
  const all = [...you.seasons, now];
  const played = all.reduce((sum, s) => sum + s.won + s.lost, 0);
  const won = all.reduce((sum, s) => sum + s.won, 0);
  const titles = all.reduce((sum, s) => sum + s.titles.length, 0);
  const finishes = all.map((s) => s.highestFinish ?? 0);
  return {
    seasons: [...all].reverse().map((s) => ({
      season: `Season ${s.season}`,
      now: s === now,
      place: s.place === null ? "–" : ordinal(s.place),
      average: s.won + s.lost === 0 ? "–" : average(s.average),
      matches: `${s.won}–${s.lost}`,
      earned: money(s.earned),
      best: s.best === null ? "–" : `${s.best.result}, ${s.best.event}`,
      titles: s.titles,
    })),
    place: curveOf(source, "World Ranking", true, (w) => w.place, ordinal),
    average: curveOf(source, "Average", false, (w) => w.average, average),
    totals: [
      { label: "Matches", value: plural(played, "match", "matches") },
      { label: "Won", value: played === 0 ? "–" : percent(won / played) },
      { label: "Titles", value: String(titles) },
      { label: "180s", value: String(all.reduce((sum, s) => sum + s.s180, 0)) },
      { label: "Highest finish", value: String(Math.max(...finishes) || "–") },
      { label: "Prize money", value: money(person.earned) },
    ],
  };
}

function curveOf(
  source: CareerSource,
  title: string,
  lowIsGood: boolean,
  value: (week: NonNullable<CareerSource["you"]>["weeks"][number]) => number | null,
  text: (n: number) => string,
): Curve {
  const weeks = source.you?.weeks ?? [];
  const first = weeks[0];
  let season = 0;
  const points = weeks.flatMap((week): CurvePoint[] => {
    const n = value(week);
    if (n === null || first === undefined) return [];
    const begins = week.season !== season;
    season = week.season;
    return [
      {
        at: (week.season - first.season) * 52 + week.week - first.week,
        value: n,
        text: text(n),
        when: `Season ${week.season}, week ${week.week}`,
        season: begins ? week.season : null,
      },
    ];
  });
  return {
    title,
    lowIsGood,
    points,
    empty: lowIsGood ? "No place yet. That takes a card." : "Nothing thrown yet.",
  };
}
