import type { MatchStats } from "../../core/career/match/tally";
import type { EventId } from "../../core/career/tour/types";
import type { PersonId } from "../../core/career/world/types";
import { listName } from "./cuts";
import {
  average,
  fullName,
  lengthText,
  type Move,
  money,
  moveOf,
  ordinal,
  percent,
  shortName,
  signedMoney,
} from "./format";
import type { CareerSource, MatchReport } from "./source";

/** The pages after a match and after an event. */
export interface MatchResultView {
  readonly won: boolean;
  readonly title: string;
  readonly where: string;
  readonly length: string;
  readonly score: readonly [number, number];
  readonly names: readonly [string, string];
  readonly opponent: PersonId;
  readonly event: EventId;
  readonly rows: readonly Compared[];
  /** Short lines about what it means. */
  readonly notes: readonly string[];
}

/** One figure of the match: yours, theirs, and yours over the season. */
export interface Compared {
  readonly label: string;
  readonly you: string;
  readonly them: string;
  readonly season: string;
  /** Who was better at it. */
  readonly better: "you" | "them" | null;
}

export function matchResultOf(source: CareerSource): MatchResultView | null {
  const { you } = source;
  const match = you?.lastMatch;
  if (!you || !match) return null;
  const plan = source.plan(match.event);
  const round = plan?.rounds[match.round];
  const them = source.person(match.opponent);
  const won = match.score[0] > match.score[1];
  return {
    won,
    title: won ? "Game shot, and the match" : "Beaten",
    where: `${plan?.name ?? "Your match"}${round === undefined ? "" : `, ${round.name.toLowerCase()}`}`,
    length: lengthText(match.length),
    score: match.score,
    names: [shortName(source.person(you.id)), shortName(them)],
    opponent: match.opponent,
    event: match.event,
    rows: compared(match, you.figures),
    notes: notesOf(source, match, won),
  };
}

function compared({ you, them }: MatchReport, season: MatchStats): readonly Compared[] {
  const row = (
    label: string,
    value: (s: MatchStats) => number | null,
    text: (n: number | null) => string,
    ofSeason = true,
  ): Compared => {
    const [mine, theirs] = [value(you) ?? 0, value(them) ?? 0];
    return {
      label,
      you: text(value(you)),
      them: text(value(them)),
      season: ofSeason ? text(value(season)) : "",
      better: mine === theirs ? null : mine > theirs ? "you" : "them",
    };
  };
  const points = (n: number | null): string => (n === null ? "–" : average(n));
  const whole = (n: number | null): string => (n === null ? "–" : String(n));
  return [
    row("Average", (s) => s.average, points),
    row("First nine darts", (s) => s.firstNine, points),
    // A season's count says nothing beside one match.
    row("180s", (s) => s.s180, whole, false),
    {
      ...row("Doubles", (s) => s.finishing, percent),
      you: hits(you),
      them: hits(them),
    },
    row("Highest finish", (s) => s.highestFinish, whole),
  ];
}

/** `4 of 11`, which says more than a share of so few. */
function hits({ doubles, doublesHit }: MatchStats): string {
  return doubles === 0 ? "–" : `${doublesHit} of ${doubles}`;
}

function notesOf(source: CareerSource, match: MatchReport, won: boolean): readonly string[] {
  const them = source.person(match.opponent);
  const [wins, losses] = match.record;
  const notes = [
    won
      ? match.money === 0
        ? "Through to the next one."
        : `${money(match.money)} is safe, whatever comes next.`
      : match.money === 0
        ? "Nothing for the trouble but a drink."
        : `${money(match.money)} for the trouble.`,
  ];
  notes.push(
    wins + losses <= 1
      ? `The first time you met ${fullName(them)}.`
      : `Against ${fullName(them)} it is ${wins}–${losses} now.`,
  );
  return notes;
}

export interface EventResultView {
  readonly event: EventId;
  readonly name: string;
  /** How far the player got: "Quarter-final". */
  readonly title: string;
  readonly money: string;
  /** What is left of it. */
  readonly kept: string;
  readonly path: readonly {
    readonly round: string;
    readonly opponent: PersonId;
    readonly name: string;
    readonly score: string;
    readonly average: string;
    readonly won: boolean;
  }[];
  readonly figures: readonly { readonly label: string; readonly value: string }[];
  readonly ranking: {
    readonly name: string;
    readonly before: string;
    readonly after: string;
    readonly move: Move | null;
    readonly text: string;
  };
}

export function eventResultOf(source: CareerSource): EventResultView | null {
  const event = source.you?.lastEvent;
  if (!event) return null;
  const plan = source.plan(event.event);
  const { figures } = event;
  return {
    event: event.event,
    name: plan?.name ?? "The event",
    title: event.result,
    money: money(event.money),
    kept:
      event.costs === 0
        ? "All of it yours."
        : `${money(event.costs)} went on getting there: ${signedMoney(event.money - event.costs)} in the end.`,
    path: event.matches.map((m) => ({
      round: plan?.rounds[m.round]?.name ?? "",
      opponent: m.opponent,
      name: shortName(source.person(m.opponent)),
      score: `${m.score[0]}–${m.score[1]}`,
      average: average(m.average),
      won: m.score[0] > m.score[1],
    })),
    figures: [
      { label: "Average", value: average(figures.average) },
      { label: "First nine darts", value: average(figures.firstNine) },
      { label: "180s", value: String(figures.s180) },
      { label: "Doubles", value: percent(figures.finishing) },
      {
        label: "Highest finish",
        value: figures.highestFinish === null ? "–" : String(figures.highestFinish),
      },
    ],
    ranking: {
      name: listName(event.list),
      before: event.before === null ? "–" : ordinal(event.before),
      after: event.after === null ? "–" : ordinal(event.after),
      move: moveOf(event.before, event.after),
      text: rankingText(event.counts, event.before, event.after),
    },
  };
}

function rankingText(counts: boolean, before: number | null, after: number | null): string {
  if (!counts) return "Money for the pocket. It doesn't count for the ranking.";
  if (after === null) return "Not enough for a place yet.";
  if (before === null) return "Your first place in the list.";
  if (after < before) return "Going the right way.";
  return after > before
    ? "Others won more, or an old result dropped out."
    : "It keeps you where you were.";
}
