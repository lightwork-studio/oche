import type { EventId } from "../../core/career/tour/types";
import type { EventReport, MatchLine, MatchNumbers } from "../../core/career/types";
import type { PersonId } from "../../core/career/world/types";
import {
  average,
  fullName,
  type Move,
  money,
  moveOf,
  ordinal,
  shortName,
  signedMoney,
} from "./format";
import type { Figure } from "./office-model";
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
  /** Every round the player has played in this event, this match last. */
  readonly path: readonly PathRow[];
  /** Short lines about what it means. */
  readonly notes: readonly string[];
}

/** One figure of the match, yours and theirs. */
export interface Compared {
  readonly label: string;
  readonly you: string;
  readonly them: string;
  /** Who was better at it. */
  readonly better: "you" | "them" | null;
}

/** One match on the way through a draw. */
export interface PathRow {
  readonly round: string;
  readonly opponent: PersonId;
  readonly name: string;
  readonly score: string;
  readonly average: string;
  readonly won: boolean;
}

/** The player's last match, with the way there. */
export function matchResultOf(source: CareerSource): MatchResultView | null {
  const report = source.career.events.at(-1);
  const match = report?.matches.at(-1);
  if (report === undefined || match === undefined) return null;
  const them = personIn(source, match.opponent);
  const plan = planIn(source, match.event);
  const champion = match.won && match.round === plan?.rounds.at(-1)?.name;
  return {
    won: match.won,
    title: champion ? "Champion" : match.won ? "Game shot, and the match" : "Beaten",
    where: `${plan?.name ?? "Your match"}, ${match.round.toLowerCase()}`,
    score: match.score,
    names: [shortName(playerIn(source)), shortName(them)],
    opponent: match.opponent,
    event: match.event,
    rows: rowsOf(match),
    path: pathOf(source, report),
    notes: notesOf(source, match),
  };
}

function pathOf(source: CareerSource, { matches }: EventReport): readonly PathRow[] {
  return matches.map((m) => ({
    round: m.round,
    opponent: m.opponent,
    name: shortName(personIn(source, m.opponent)),
    score: `${m.score[0]}–${m.score[1]}`,
    average: average(m.average),
    won: m.won,
  }));
}

function rowsOf(match: MatchLine): readonly Compared[] {
  const row = (
    label: string,
    you: number | null,
    them: number | null,
    text: (n: number) => string = String,
  ): Compared => ({
    label,
    you: you === null ? "–" : text(you),
    them: them === null ? "–" : text(them),
    better: (you ?? 0) === (them ?? 0) ? null : (you ?? 0) > (them ?? 0) ? "you" : "them",
  });
  const averages = row("Average", match.average, match.theirAverage, average);
  if (match.numbers === undefined) return [averages];
  const [you, them] = match.numbers;
  return [
    averages,
    row("First nine darts", you.firstNine, them.firstNine, average),
    row("180s", you.s180, them.s180),
    { ...row("Doubles", share(you), share(them)), you: hits(you), them: hits(them) },
    row("Highest finish", you.highestFinish, them.highestFinish),
  ];
}

function share({ doubles, doublesHit }: MatchNumbers): number | null {
  return doubles === 0 ? null : doublesHit / doubles;
}

/** `4 of 11`, which says more than a share of so few. */
function hits({ doubles, doublesHit }: MatchNumbers): string {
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
  readonly champion: boolean;
  readonly path: readonly PathRow[];
  readonly figures: readonly Figure[];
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
  const played = new Set((career.lastWeek?.matches ?? []).map(({ event }) => event));
  return career.events.filter(({ event, over }) => over && played.has(event)).map((e) => e.event);
}

export function eventResultOf(source: CareerSource, event: EventId): EventResultView | null {
  const { career } = source;
  const plan = planIn(source, event);
  const report = career.events.find((e) => e.event === event);
  const last = report?.matches.at(-1);
  if (plan === null || report === undefined || last === undefined) return null;
  const { matches } = report;
  const lines = career.money.lines.filter((l) => l.event === event);
  const sum = (sign: 1 | -1): number =>
    lines.filter((l) => l.amount * sign > 0).reduce((all, l) => all + l.amount * sign, 0);
  const [came, went] = [sum(1), sum(-1)];
  const [before, after] = report.place;
  const champion = last.won && last.round === plan.rounds.at(-1)?.name;
  const finishes = matches.map((m) => m.highestFinish ?? 0);
  const mean = matches.reduce((all, m) => all + m.average, 0) / matches.length;
  return {
    event,
    name: plan.name,
    title: champion ? "Champion" : last.round,
    champion,
    money: money(came),
    kept:
      went === 0
        ? "All of it yours."
        : `${money(went)} went on getting there and on tax: ${signedMoney(came - went)} in the end.`,
    path: pathOf(source, report),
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
  if (before === null && after === null) return "A place takes a Circuit Card.";
  if (!counts) return "Money for the pocket. It doesn't count for the World Ranking.";
  if (after === null) return "The World Ranking is for holders of a Circuit Card.";
  if (before === null) return "Your first place in the list.";
  if (after < before) return "Going the right way.";
  return after > before
    ? "Others won more, or an old result dropped out."
    : "The week leaves you where you were.";
}
