import { DIFFICULTY_TEXTS } from "../../core/career/options";
import type { EventId, EventPlan } from "../../core/career/tour/types";
import type { PersonId, Style } from "../../core/career/world/types";
import { countryName } from "./countries";
import { LISTS, listName } from "./cuts";
import { average, fullName, money, ordinal, percent, plural } from "./format";
import { averageText, seasonAverage } from "./office-model";
import { formText } from "./rankings-model";
import { type CareerSource, personIn, placeIn, planIn, rankingIn } from "./source";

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
  /** The last events that paid them something, the newest first. */
  readonly events: readonly {
    readonly name: string;
    readonly round: string;
    readonly money: string;
  }[];
  /** What they have won, the newest first, and how many more there are than are shown. */
  readonly titles: readonly string[];
  readonly moreTitles: string | null;
  /** The player's matches against them, or null for nobody they have met. */
  readonly against: {
    readonly tally: string;
    readonly matches: readonly {
      readonly event: string;
      readonly round: string;
      readonly score: string;
      readonly won: boolean;
    }[];
  } | null;
}

/** How many of their last events and titles a page shows. */
const SHOWN = 6;

const STYLES: Readonly<Record<Style, string>> = {
  steady: "Plays the same game every day.",
  streaky: "Brilliant one day, nowhere to be seen the next.",
  scorer: "Lives from the trebles.",
  finisher: "Lives from the doubles.",
  stage: "Gets better when people are watching.",
  floor: "Plays best when nobody is watching.",
};

export function playerOf(source: CareerSource, id: PersonId): PlayerView {
  const person = personIn(source, id);
  const you = source.career.world.playerId === id;
  const places = LISTS.flatMap(({ id: list }) => {
    const place = rankingIn(source, list).find((l) => l.person === id)?.place;
    return place === undefined ? [] : [{ list: listName(list), place: ordinal(place) }];
  });
  const titles = [...source.career.world.titles]
    .reverse()
    .filter((t) => t.winner === id)
    .map((t) => eventText(source, t.id));
  return {
    person: id,
    name: fullName(person),
    nickname: person.nickname,
    country: countryName(person.country),
    you,
    about: `${countryName(person.country)}, ${person.age} years old${person.retired === null ? "" : ". Has stopped playing"}`,
    figures: [
      { label: "Average lately", value: averageText(source, person) },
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
        : `Circuit Card since ${person.card.since < 1 ? "before your time" : seasonName(person.card.since)}, good until the end of ${seasonName(person.card.until)}.`,
    seasons: [...person.seasons].reverse().map((s) => ({
      season: sentence(seasonName(s.season)),
      place: s.place === null ? "–" : ordinal(s.place),
      average: average(s.average),
      earned: money(s.earned),
      titles: s.titles === 0 ? "–" : String(s.titles),
    })),
    events: eventsOf(source, id),
    titles: titles.slice(0, SHOWN),
    moreTitles: titles.length > SHOWN ? `and ${titles.length - SHOWN} more` : null,
    against: againstOf(source, id),
  };
}

/** `Floor Event 6`, or `Floor Event 6, season 2` for one of another season. */
function eventText(source: CareerSource, id: EventId): string {
  const plan = planIn(source, id);
  if (plan === null) return "An event";
  return plan.season === source.career.world.season
    ? plan.name
    : `${plan.name}, ${seasonName(plan.season)}`;
}

function eventsOf(source: CareerSource, id: PersonId): PlayerView["events"] {
  const events: PlayerView["events"][number][] = [];
  for (const result of [...source.career.world.results].reverse()) {
    if (events.length === SHOWN) break;
    const paid = result.payments.filter(([who]) => who === id).reduce((n, [, by]) => n + by, 0);
    if (paid === 0) continue;
    events.push({
      name: eventText(source, result.id),
      round: result.winner === id ? "Winner" : roundText(planIn(source, result.id), paid),
      money: money(paid),
    });
  }
  return events;
}

/** The round whose losers are paid this much. A sum of several payments is none. */
function roundText(plan: EventPlan | null, paid: number): string {
  return plan?.rounds.find((r) => r.loser === paid)?.name ?? "–";
}

function againstOf(source: CareerSource, id: PersonId): PlayerView["against"] {
  const { meetings, matches } = source.career;
  const met = meetings.find((m) => m.person === id);
  if (met === undefined) return null;
  return {
    tally: `${met.won}–${met.lost}`,
    matches: matches
      .filter((m) => m.opponent === id)
      .slice(-SHOWN)
      .reverse()
      .map((m) => ({
        event: planIn(source, m.event)?.name ?? "An event",
        round: m.round,
        score: `${m.score[0]}–${m.score[1]}`,
        won: m.won,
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
  /** How far they got at their best, and how many events they won if it was more than one. */
  readonly best: string;
  readonly titles: readonly string[];
  /** The difficulty it was played on. */
  readonly level: string;
}

/** One line over the seasons, the one being played last. */
export interface Curve {
  readonly title: string;
  /** Whether a smaller number is a better one, which is then drawn higher. */
  readonly lowIsGood: boolean;
  readonly points: readonly CurvePoint[];
  /** Said when there are too few points for a line. */
  readonly empty: string;
}

export interface CurvePoint {
  readonly season: number;
  readonly value: number;
  readonly text: string;
  readonly when: string;
}

export function historyOf(source: CareerSource): HistoryView {
  const { career } = source;
  const { season, history, bests } = career;
  const now = {
    season: career.world.season,
    won: season.won,
    lost: season.lost,
    average: seasonAverage(season),
    place: placeIn(source, "world"),
    prize: season.prize,
    titles: season.titles,
    best: season.results[0] ?? null,
    s180: season.stats.s180,
    difficulty: career.options.difficulty,
  };
  const all = [...history, now];
  const sum = (of: (s: (typeof all)[number]) => number): number =>
    all.reduce((total, s) => total + of(s), 0);
  const [won, lost] = [sum((s) => s.won), sum((s) => s.lost)];
  const nameOf = (event: string): string => planIn(source, event)?.name ?? "An event";
  return {
    seasons: [...all].reverse().map((s) => ({
      season: `Season ${s.season}`,
      now: s === now,
      place: s.place === null ? "–" : ordinal(s.place),
      average: s.average === null || s.won + s.lost === 0 ? "–" : average(s.average),
      matches: `${s.won}–${s.lost}`,
      earned: money(s.prize),
      best:
        s.best === null ? "–" : `${s.best.round}, ${nameOf(s.best.event)}${more(s.titles.length)}`,
      titles: s.titles.map(nameOf),
      level: DIFFICULTY_TEXTS[s.difficulty].name,
    })),
    place: curveOf(all, "World Ranking", true, (s) => s.place, ordinal),
    average: curveOf(
      all,
      "Average",
      false,
      (s) => (s.won + s.lost === 0 ? null : s.average),
      average,
    ),
    totals: [
      { label: "Matches", value: `${won}–${lost}` },
      { label: "Won", value: percent(won + lost === 0 ? null : won / (won + lost)) },
      { label: "Titles", value: String(sum((s) => s.titles.length)) },
      { label: "180s", value: String(sum((s) => s.s180)) },
      { label: "Best place", value: bests.place === null ? "–" : ordinal(bests.place) },
      { label: "Highest finish you threw", value: String(bests.highestFinish ?? "–") },
      {
        label: "Best leg you threw",
        value: bests.bestLeg === null ? "–" : plural(bests.bestLeg, "dart"),
      },
      { label: "Prize money", value: money(sum((s) => s.prize)) },
    ],
  };
}

/** " and 3 more", for everything won besides the best. */
function more(titles: number): string {
  return titles > 1 ? ` and ${titles - 1} more` : "";
}

function curveOf<S extends { readonly season: number }>(
  seasons: readonly S[],
  title: string,
  lowIsGood: boolean,
  value: (season: S) => number | null,
  text: (n: number) => string,
): Curve {
  return {
    title,
    lowIsGood,
    points: seasons.flatMap((s) => {
      const n = value(s);
      return n === null
        ? []
        : [{ season: s.season, value: n, text: text(n), when: `Season ${s.season}` }];
    }),
    empty: lowIsGood ? "A place takes a card first." : "Two seasons make a line.",
  };
}
