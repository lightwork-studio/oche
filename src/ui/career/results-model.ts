import type { MatchStats } from "../../core/career/match/tally";
import type { EventId } from "../../core/career/tour/types";
import type { MatchLine } from "../../core/career/types";
import type { PersonId } from "../../core/career/world/types";
import {
  average,
  fullName,
  type Move,
  money,
  moveOf,
  ordinal,
  percent,
  shortName,
  signedMoney,
} from "./format";
import { seasonAverage } from "./office-model";
import { type CareerSource, personIn, planIn, playerIn } from "./source";

/** The page after a match. */
export interface MatchResultView {
  readonly won: boolean;
  readonly title: string;
  readonly where: string;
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

/**
 * The player's last match. Its line in the career has the averages and the best finish. Whoever just
 * played it at the board has all of both sides' figures (`statsOf`) and hands them in.
 */
export function matchResultOf(
  source: CareerSource,
  stats: readonly [you: MatchStats, them: MatchStats] | null = null,
): MatchResultView | null {
  const match = source.career.matches.at(-1);
  if (match === undefined) return null;
  const them = personIn(source, match.opponent);
  return {
    won: match.won,
    title: match.won ? "Game shot, and the match" : "Beaten",
    where: `${planIn(source, match.event)?.name ?? "Your match"}, ${match.round.toLowerCase()}`,
    score: match.score,
    names: [shortName(playerIn(source)), shortName(them)],
    opponent: match.opponent,
    event: match.event,
    rows: stats === null ? shortRows(source, match) : fullRows(source, stats),
    notes: notesOf(source, match),
  };
}

const points = (n: number | null): string => (n === null ? "–" : average(n));
const whole = (n: number | null): string => (n === null ? "–" : String(n));

function better(you: number | null, them: number | null): Compared["better"] {
  const [mine, theirs] = [you ?? 0, them ?? 0];
  return mine === theirs ? null : mine > theirs ? "you" : "them";
}

function shortRows({ career }: CareerSource, match: MatchLine): readonly Compared[] {
  return [
    {
      label: "Average",
      you: average(match.average),
      them: average(match.theirAverage),
      season: points(seasonAverage(career.season)),
      better: better(match.average, match.theirAverage),
    },
    { label: "180s", you: String(match.s180), them: "", season: "", better: null },
    {
      label: "Highest finish",
      you: whole(match.highestFinish),
      them: "",
      season: whole(career.bests.highestFinish),
      better: null,
    },
  ];
}

function fullRows(
  { career }: CareerSource,
  [you, them]: readonly [MatchStats, MatchStats],
): readonly Compared[] {
  const { stats } = career.season;
  const row = (
    label: string,
    value: (s: MatchStats) => number | null,
    text: (n: number | null) => string,
    season = "",
  ): Compared => ({
    label,
    you: text(value(you)),
    them: text(value(them)),
    season,
    better: better(value(you), value(them)),
  });
  return [
    row("Average", (s) => s.average, points, points(seasonAverage(career.season))),
    row("First nine darts", (s) => s.firstNine, points),
    row("180s", (s) => s.s180, whole),
    {
      ...row("Doubles", (s) => s.finishing, percent),
      you: hits(you),
      them: hits(them),
      season: percent(stats.doubles === 0 ? null : stats.doublesHit / stats.doubles),
    },
    row("Highest finish", (s) => s.highestFinish, whole, whole(career.bests.highestFinish)),
  ];
}

/** `4 of 11`, which says more than a share of so few. */
function hits({ doubles, doublesHit }: MatchStats): string {
  return doubles === 0 ? "–" : `${doublesHit} of ${doubles}`;
}

function notesOf(source: CareerSource, match: MatchLine): readonly string[] {
  const them = fullName(personIn(source, match.opponent));
  const rounds = planIn(source, match.event)?.rounds ?? [];
  const at = rounds.findIndex(({ name }) => name === match.round);
  // Who wins has at least what the losers of the next round get, and who loses what this one pays.
  const safe =
    match.won && at === rounds.length - 1
      ? (planIn(source, match.event)?.winner ?? 0)
      : (rounds[match.won ? at + 1 : at]?.loser ?? 0);
  const met = source.career.meetings.find((m) => m.person === match.opponent);
  return [
    match.won
      ? safe === 0
        ? "Through to the next one."
        : `${money(safe)} is safe, whatever comes next.`
      : safe === 0
        ? "Nothing for the trouble but a drink."
        : `${money(safe)} for the trouble.`,
    met === undefined || met.won + met.lost <= 1
      ? `The first time you met ${them}.`
      : `Against ${them} it is ${met.won}–${met.lost} now.`,
  ];
}

/** The page after an event. */
export interface EventResultView {
  readonly event: EventId;
  readonly name: string;
  /** How far the player got: "Last 16". */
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

/** The events the last week brought to an end for the player, the first first. */
export function lastEvents({ career }: CareerSource): readonly EventId[] {
  return [...new Set((career.lastWeek?.matches ?? []).map(({ event }) => event))];
}

export function eventResultOf(source: CareerSource, event: EventId): EventResultView | null {
  const { career } = source;
  const plan = planIn(source, event);
  const matches = career.matches.filter((m) => m.event === event);
  const last = matches.at(-1);
  if (plan === null || last === undefined) return null;
  const lines = career.money.lines.filter((l) => l.event === event);
  const sum = (sign: 1 | -1): number =>
    lines.filter((l) => l.amount * sign > 0).reduce((all, l) => all + l.amount * sign, 0);
  const [came, went] = [sum(1), sum(-1)];
  const [before, after] = career.lastWeek?.place ?? [null, null];
  const finishes = matches.map((m) => m.highestFinish ?? 0);
  const mean = matches.reduce((all, m) => all + m.average, 0) / matches.length;
  return {
    event,
    name: plan.name,
    title: last.won && last.round === plan.rounds.at(-1)?.name ? "Winner" : last.round,
    money: money(came),
    kept:
      went === 0
        ? "All of it yours."
        : `${money(went)} went on getting there and on tax: ${signedMoney(came - went)} in the end.`,
    path: matches.map((m) => ({
      round: m.round,
      opponent: m.opponent,
      name: shortName(personIn(source, m.opponent)),
      score: `${m.score[0]}–${m.score[1]}`,
      average: average(m.average),
      won: m.won,
    })),
    figures: [
      { label: "Average", value: average(mean) },
      { label: "Best match", value: average(Math.max(...matches.map((m) => m.average))) },
      { label: "180s", value: String(matches.reduce((all, m) => all + m.s180, 0)) },
      { label: "Highest finish", value: String(Math.max(...finishes) || "–") },
    ],
    ranking: {
      name: "World Ranking",
      before: before === null ? "–" : ordinal(before),
      after: after === null ? "–" : ordinal(after),
      move: moveOf(before, after),
      text: rankingText(plan.ranking, before, after),
    },
  };
}

function rankingText(counts: boolean, before: number | null, after: number | null): string {
  if (!counts) return "Money for the pocket. It doesn't count for the World Ranking.";
  if (after === null) return "The World Ranking is for holders of a Circuit Card.";
  if (before === null) return "Your first place in the list.";
  if (after < before) return "Going the right way.";
  return after > before
    ? "Others won more, or an old result dropped out."
    : "The week leaves you where you were.";
}
