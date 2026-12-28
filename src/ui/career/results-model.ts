import { groupOf, weekIndex } from "../../core/career/tour/calendar";
import type { EventId, EventPlan } from "../../core/career/tour/types";
import type {
  Career,
  EventMoney,
  MatchLine,
  MatchNumbers,
  MoneyKind,
  MoneyLine,
  PastEvent,
} from "../../core/career/types";
import { together } from "../../core/career/week/entries";
import { inShort } from "../../core/career/week/matches";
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
import { type CareerSource, drawIn, personIn, planIn, playerIn } from "./source";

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
  const last = plan === null ? null : lastWon(source, plan, match);
  return {
    won: match.won,
    title: last?.title ?? (match.won ? "Game shot, and the match" : "Beaten"),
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

/**
 * What it means to win the last match there is in an event. Only one with a single winner has a champion:
 * a league night, a qualifier or a day of the School ends for many in a last round.
 */
export function lastWon(
  source: CareerSource,
  plan: EventPlan,
  { won, round }: Pick<MatchLine, "won" | "round">,
): { readonly title: string; readonly text: string } | null {
  if (!won || round !== plan.rounds.at(-1)?.name) return null;
  switch (plan.kind) {
    case "pub":
      return { title: "Your match is won", text: "The rest of the night is up to the team." };
    case "qualifier": {
      const name = plan.feeds === undefined ? null : planIn(source, plan.feeds)?.name;
      return { title: "You're through", text: `On to ${within(name ?? "the event itself")}.` };
    }
    case "school-first":
      return { title: "You're through", text: "On to the School's final stage." };
    case "school-final":
      return { title: "The day is yours", text: "That is worth a Circuit Card." };
    case "thursday":
      return { title: "The night is yours", text: `${money(plan.winner)} for it.` };
    default:
      return { title: "Champion", text: `${money(plan.winner)} for the winner. That's you.` };
  }
}

/** "The Open Draw" in the middle of a sentence. */
function within(name: string): string {
  return name.replace(/^The /, "the ");
}

function pathOf(source: CareerSource, { matches }: Pick<Way, "matches">): readonly PathRow[] {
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
  const plan = planIn(source, match.event);
  const met = source.career.meetings.find((m) => m.person === match.opponent);
  return [
    plan === null ? "" : moneyNote(source, plan, match),
    met === undefined || met.won + met.lost <= 1
      ? `The first time you met ${them}.`
      : `Against ${them} it is ${met.won}–${met.lost} now.`,
  ].filter((words) => words !== "");
}

/** What the match has brought so far. */
function moneyNote(source: CareerSource, plan: EventPlan, match: MatchLine): string {
  const last = lastWon(source, plan, match);
  if (last !== null) return last.text;
  const at = plan.rounds.findIndex(({ name }) => name === match.round);
  const round = drawIn(source, plan.id)?.rounds[at];
  if (round?.kind === "group") return "The table says what it was worth.";
  // Who wins has at least what the losers of the next round get, and who loses what this one pays.
  const safe = plan.rounds[match.won ? at + 1 : at]?.loser ?? 0;
  if (match.won) {
    return safe === 0 ? "Through to the next one." : `${money(safe)} is safe, whatever comes next.`;
  }
  return safe === 0 ? "Nothing for the trouble but a drink." : `${money(safe)} for the trouble.`;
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
  /** Whether the player won the last match there was. */
  readonly won: boolean;
  readonly path: readonly PathRow[];
  readonly figures: readonly Figure[];
  /** What it did to the player's place, or null when nobody has written that down. */
  readonly ranking: {
    readonly name: string;
    readonly before: string;
    readonly after: string;
    readonly move: Move | null;
    readonly text: string;
  } | null;
}

/** The player's matches that are still written down, the oldest first. */
function matchesIn({ matches, lastWeek }: Career): readonly MatchLine[] {
  // The new season's list begins empty, while the last week of the old one is still news.
  return [...(lastWeek?.matches ?? []).filter((m) => m.season !== matches[0]?.season), ...matches];
}

/** The events the last week brought to an end for the player, the first first. */
export function lastEvents(source: CareerSource): readonly EventId[] {
  const { lastWeek } = source.career;
  return lastWeek === null ? [] : endedSince(source, lastWeek);
}

/**
 * The player's events that have ended from a week on, the first first. An event ends with its final, which
 * may be weeks after the player went out.
 */
export function endedSince(
  { career }: CareerSource,
  { season, week }: { readonly season: number; readonly week: number },
): readonly EventId[] {
  const from = weekIndex(season, week);
  const now = weekIndex(career.world.season, career.world.week);
  const played = new Set(
    [
      ...(career.lastWeek?.matches ?? []),
      ...career.matches,
      ...career.events.flatMap((e) => e.matches),
    ].map(({ event }) => event),
  );
  return career.world.results
    .filter(({ id, at }) => at >= from && at < now && played.has(id))
    .map(({ id }) => id);
}

/** All that is known of an event the player was in. */
export interface Way extends PastEvent {
  /** Empty for an event of an earlier season, once others have taken its place among the last few. */
  readonly matches: readonly MatchLine[];
}

export function wayOf({ career }: CareerSource, event: EventId): Way | null {
  const report = career.events.find((e) => e.event === event);
  if (report !== undefined) return { ...report, ...inShort(report) };
  const past = career.past.find((e) => e.event === event);
  if (past === undefined) return null;
  return { ...past, matches: matchesIn(career).filter((m) => m.event === event) };
}

/** What an event paid and took, each null where nobody knows any more. */
export function moneyIn(
  { career }: CareerSource,
  plan: EventPlan,
  way: Way,
): { readonly prize: number | null; readonly went: Went | null } {
  return {
    prize: way.money?.prize ?? prizeIn(career, plan.id),
    went: way.money ?? wentIn(career, plan),
  };
}

export function eventResultOf(source: CareerSource, event: EventId): EventResultView | null {
  const plan = planIn(source, event);
  const report = wayOf(source, event);
  if (plan === null || report === null || report.matches.length === 0) return null;
  const { matches } = report;
  const { prize, went } = moneyIn(source, plan, report);
  const [before, after] = report.place ?? [null, null];
  const end = lastWon(source, plan, report);
  const finishes = matches.map((m) => m.highestFinish ?? 0);
  const mean = matches.reduce((all, m) => all + m.average, 0) / matches.length;
  return {
    event,
    name: plan.name,
    title: end?.title ?? report.round,
    won: end !== null,
    money: money(prize ?? 0),
    kept:
      plan.kind === "qualifier" && end !== null
        ? `The way there is settled with ${within(planIn(source, plan.feeds ?? "")?.name ?? "the event")}.`
        : went !== null && went.paid > 0 && groupOf(plan) === "school"
          ? `${money(went.paid)} went on all its days.`
          : keptText(prize ?? 0, went),
    path: pathOf(source, report),
    figures: [
      { label: "Average", value: average(mean) },
      { label: "Best match", value: average(Math.max(...matches.map((m) => m.average))) },
      { label: "180s", value: String(matches.reduce((all, m) => all + m.s180, 0)) },
      { label: "Highest finish", value: String(Math.max(...finishes) || "–") },
    ],
    ranking:
      before === null && after === null && playerIn(source).card !== null
        ? null
        : {
            name: "World Ranking",
            before: before === null ? "–" : ordinal(before),
            after: after === null ? "–" : ordinal(after),
            move: moveOf(before, after),
            text: rankingText(plan.ranking, before, after),
          },
  };
}

/** What going to an event cost, and what the tax took of its prize. */
type Went = Pick<EventMoney, "paid" | "tax">;

/** What an event paid the player, as it was given out, or null once the world has forgotten it. */
function prizeIn({ world }: Career, event: EventId): number | null {
  const result = world.results.find(({ id }) => id === event);
  if (result === undefined) return null;
  return result.payments.reduce((sum, [who, n]) => (who === world.playerId ? sum + n : sum), 0);
}

/**
 * What an event without a report cost, from the account's lines. The account forgets the old ones, so it is
 * null where the one for the entry isn't there: nobody knows any more. That is so with a refund first, too:
 * the player left and came back, and what it paid back is forgotten.
 */
function wentIn({ money: { lines } }: Career, plan: EventPlan): Went | null {
  // One entry is for all days of the School, and a qualifier's is booked with the event it leads to.
  const trip = lines.filter(
    ({ event }) => event !== undefined && together(event, plan.feeds ?? plan.id),
  );
  const first = trip.find(({ kind }) => kind === "event" || kind === "refund");
  if (first?.kind !== "event") return null;
  const sum = (from: readonly MoneyLine[], kinds: readonly MoneyKind[]): number =>
    from.filter((l) => kinds.includes(l.kind)).reduce((n, l) => n - l.amount, 0);
  return {
    // What was paid back never went out.
    paid: Math.max(0, sum(trip, ["event", "refund"])),
    tax: sum(
      lines.filter(({ event }) => event === plan.id),
      ["tax"],
    ),
  };
}

function keptText(prize: number, went: Went | null): string {
  if (went === null)
    return prize === 0 ? "It paid nothing." : "Before tax, and before what it took to get there.";
  const { paid, tax } = went;
  const all = paid + tax;
  if (prize === 0)
    return all === 0 ? "It paid nothing and cost nothing." : `${money(all)} went on it.`;
  if (all === 0) return "All of it yours.";
  const on = paid === 0 ? "tax" : tax === 0 ? "getting there" : "getting there and on tax";
  return `${money(all)} went on ${on}: ${signedMoney(prize - all)} in the end.`;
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
