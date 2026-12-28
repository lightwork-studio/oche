import { groupOf } from "../../core/career/tour/calendar";
import type { EventId, EventPlan } from "../../core/career/tour/types";
import type { EventMoney } from "../../core/career/types";
import { KEPT_SEASONS } from "../../core/career/week/matches";
import type { PersonId } from "../../core/career/world/types";
import { average, fullName, money, moveOf, ordinal, plural, signedMoney } from "./format";
import type { Figure } from "./office-model";
import { lastWon, moneyIn, type Way, wayOf } from "./results-model";
import { type CareerSource, personIn, qualifierIn } from "./source";

/** What the calendar says of an event that is over. */
export interface PastView {
  /** How far the player got, or null where they weren't in it: "Out in the last 32". */
  readonly title: string | null;
  /** Who won it. */
  readonly winner: string;
  /** The player's matches, the oldest first. */
  readonly matches: readonly PastMatch[];
  /** What it brought and what it cost. */
  readonly figures: readonly Figure[];
  /** What isn't written down any more, or never was. */
  readonly notes: readonly string[];
}

export interface PastMatch {
  readonly round: string;
  readonly name: string;
  readonly won: boolean;
  /** `Won 6–3`. */
  readonly score: string;
  readonly average: string;
  readonly theirs: string;
  readonly s180: string;
  readonly finish: string;
}

/** The result on an event's bar, and all of it for whoever only hears it. */
export interface ShortResult {
  readonly yours: boolean;
  /** "Won", "Last 16", "Quarters", or who won: "Vermeer". */
  readonly text: string;
  /** Where there is hardly any room: "L16". Null for somebody's name, which can't be any shorter. */
  readonly brief: string | null;
  /** "you were out in the last 16", "won by Eva Vermeer". */
  readonly says: string;
}

/** The player's way in an event, or in its qualifier where they never got any further. */
function wayTo(
  source: CareerSource,
  plan: EventPlan,
): { readonly way: Way; readonly at: EventPlan } | null {
  for (const at of [plan, qualifierIn(source, plan)]) {
    const way = at === null ? null : (wayOf(source, at.id) ?? traceOf(source, at));
    if (at !== null && way !== null) return { way, at };
  }
  return null;
}

/**
 * What the world and the seasons' records still say of an event the career has no report of, as with those from
 * before it kept any. The round is empty where only the prize money shows that the player was there.
 */
function traceOf(source: CareerSource, plan: EventPlan): Way | null {
  const { world, history } = source.career;
  const { id } = plan;
  const you = world.playerId;
  if (you === null) return null;
  const last = plan.rounds.at(-1)?.name ?? "";
  const way = (round: string, won: boolean): Way => ({
    event: id,
    over: true,
    round,
    won,
    matches: [],
  });
  const { winner, finalist } = lastTwo(source, id);
  const result = world.results.find((r) => r.id === id);
  if (winner === you || result?.through.includes(you)) return way(last, true);
  if (finalist === you) return way(last, false);
  const record = history.find(({ season }) => season === plan.season);
  if (record?.titles.includes(id)) return way(last, true);
  const best = record?.best;
  // A day of the School that is won isn't a title.
  if (best?.event === id) return best.left === 0 ? way(last, true) : way(best.round, false);
  const paid = paidFor(source, plan);
  if (plan.kind === "thursday-final") {
    // It also pays those whom the table left out of it, and less than anybody who played.
    const [first] = plan.rounds;
    return first !== undefined && paid >= first.loser ? way(first.name, false) : null;
  }
  return paid > 0 ? way("", false) : null;
}

function paidFor({ career: { world } }: CareerSource, { id }: EventPlan): number {
  const payments = world.results.find((r) => r.id === id)?.payments ?? [];
  return payments.reduce((sum, [who, n]) => (who === world.playerId ? sum + n : sum), 0);
}

/** Whether the player had more matches in a season than its reports can account for. */
function isIncomplete(source: CareerSource, season: number): boolean {
  const record = source.career.history.find((h) => h.season === season);
  if (record === undefined) return false;
  // At most one in every round up to their last.
  const most = source.tour.calendar(season).reduce((sum, { id, rounds }) => {
    const last = wayOf(source, id)?.round;
    return sum + rounds.findIndex(({ name }) => name === last) + 1;
  }, 0);
  return record.won + record.lost > most;
}

/** Whether the player had a match in an event or in its qualifier. */
export function tookPart(source: CareerSource, plan: EventPlan): boolean {
  return wayTo(source, plan) !== null;
}

export function shortResultOf(source: CareerSource, plan: EventPlan): ShortResult | null {
  const found = wayTo(source, plan);
  if (found === null) {
    const { winner } = lastTwo(source, plan.id);
    if (winner === null) return null;
    const person = personIn(source, winner);
    return { yours: false, text: person.last, brief: null, says: `won by ${fullName(person)}` };
  }
  const { way, at } = found;
  const [text, brief] = inFew(at, way, hasWon(source, at, way));
  const title = titleOf(source, at, way);
  return { yours: true, text, brief, says: `${title.slice(0, 1).toLowerCase()}${title.slice(1)}` };
}

function hasWon(source: CareerSource, at: EventPlan, way: Way): boolean {
  return lastWon(source, at, way) !== null;
}

function inFew(
  { kind }: EventPlan,
  { round }: Way,
  won: boolean,
): readonly [text: string, brief: string] {
  if (kind === "qualifier") return won ? ["Qualified", "Q"] : ["Qualifier", "Q"];
  if (won) return kind === "school-first" ? ["Through", "In"] : ["Won", "Won"];
  if (round === "") return ["Played", "In"];
  if (kind === "pub") return ["Lost", "Lost"];
  if (round === "Semi-finals") return ["Semis", "SF"];
  if (round === "Quarter-finals") return ["Quarters", "QF"];
  if (round.startsWith("Group")) return ["Groups", "GS"];
  return [round, round.replace(/^Last /, "L")];
}

function titleOf(source: CareerSource, at: EventPlan, way: Way): string {
  const won = lastWon(source, at, way);
  if (way.round === "")
    return at.kind === "qualifier" ? "You were in the qualifier" : "You were in it";
  if (at.kind === "qualifier") {
    // Its rounds say that they are: "Qualifying round 3".
    return won === null ? `Out in ${way.round.toLowerCase()}` : "Through the qualifier";
  }
  if (won !== null) return won.title;
  if (at.kind === "pub") return "Your match is lost";
  if (way.round === "Final") return "Beaten in the final";
  // Out of a group is whoever its table leaves out, whatever became of their last match.
  return `Out in the ${way.round.startsWith("Group") ? "group stage" : way.round.toLowerCase()}`;
}

/** Who won an event and who lost its final. A title is known for longer than the event's result. */
function lastTwo({ career: { world } }: CareerSource, event: EventId): FinalPair {
  const is = ({ id }: { readonly id: EventId }): boolean => id === event;
  return world.results.find(is) ?? world.titles.find(is) ?? { winner: null, finalist: null };
}

interface FinalPair {
  readonly winner: PersonId | null;
  readonly finalist: PersonId | null;
}

function winnerText(source: CareerSource, plan: EventPlan): string {
  const { world } = source.career;
  const { winner, finalist } = lastTwo(source, plan.id);
  const nameOf = (id: PersonId): string => fullName(personIn(source, id));
  if (winner !== null) {
    if (winner === world.playerId) {
      return finalist === null ? "You won it." : `You beat ${nameOf(finalist)} in the final.`;
    }
    const over =
      finalist === null
        ? ""
        : `, who beat ${finalist === world.playerId ? "you" : nameOf(finalist)} in the final`;
    return `Won by ${nameOf(winner)}${over}.`;
  }
  if (plan.kind === "pub") return "A league night is for the teams. Nobody wins it alone.";
  const through = world.results.find(({ id }) => id === plan.id)?.through.length ?? 0;
  if (through > 0) return `${plural(through, "player")} got through to the final stage.`;
  return plan.kind === "school-first"
    ? "Many get through on a day like this. Nobody wins it alone."
    : "Nobody has written down who won.";
}

export function pastOf(source: CareerSource, plan: EventPlan): PastView {
  const winner = winnerText(source, plan);
  const found = wayTo(source, plan);
  if (found === null) {
    // What is left of them in `traceOf`: those whom the table left out of the last night.
    const paid = paidFor(source, plan);
    if (paid > 0) {
      const words = `You didn't reach the last night. Your place in the table paid ${money(paid)}.`;
      return { title: null, winner, matches: [], figures: [], notes: [words] };
    }
    const isOpen = isIncomplete(source, plan.season);
    const notes = isOpen ? ["Whether you were in it wasn't written down."] : [];
    return { title: null, winner, matches: [], figures: [], notes };
  }
  const { way, at } = found;
  const sums = moneyIn(source, at, way);
  const notes = [
    way.round === ""
      ? "How far you got wasn't written down."
      : way.matches.length === 0
        ? "The matches of earlier seasons aren't kept, only how far you got."
        : "",
    sums.prize === null || sums.went === null || (at.ranking && way.place === undefined)
      ? "Not all of this was written down."
      : "",
  ].filter((words) => words !== "");
  return {
    title: titleOf(source, at, way),
    winner,
    matches: way.matches.map((m) => ({
      round: m.round,
      name: fullName(personIn(source, m.opponent)),
      won: m.won,
      score: `${m.won ? "Won" : "Lost"} ${m.score[0]}–${m.score[1]}`,
      average: average(m.average),
      theirs: average(m.theirAverage),
      s180: String(m.s180),
      finish: m.highestFinish === null ? "–" : String(m.highestFinish),
    })),
    figures: [...moneyFigures(at, sums), placeFigure(at, way)],
    notes,
  };
}

const UNKNOWN = "Not known";

function moneyFigures(
  at: EventPlan,
  {
    prize,
    went,
  }: { readonly prize: number | null; readonly went: Omit<EventMoney, "prize"> | null },
): readonly Figure[] {
  const gone = (n: number | undefined): string =>
    n === undefined ? UNKNOWN : n === 0 ? money(0) : signedMoney(-n);
  // One fee is for all days of the School, so no day of it has a sum of its own.
  const isSchool = groupOf(at) === "school";
  return [
    { label: "Prize money", value: prize === null ? UNKNOWN : money(prize) },
    { label: "Tax", value: gone(went?.tax) },
    { label: isSchool ? "Entry and trip, all days" : "Entry and trip", value: gone(went?.paid) },
    ...(isSchool
      ? []
      : [
          {
            label: "What was left",
            value:
              prize === null || went === null ? UNKNOWN : signedMoney(prize - went.tax - went.paid),
          },
        ]),
  ];
}

function placeFigure(at: EventPlan, { place }: Way): Figure {
  const value = (): string => {
    if (!at.ranking) return "Doesn't count";
    if (place === undefined) return UNKNOWN;
    const [before, after] = place;
    if (before === null && after === null) return "No place";
    const [from, to] = [before, after].map((n) => (n === null ? "–" : ordinal(n)));
    const move = moveOf(before, after);
    return before === after ? `${to}` : `${from} → ${to}${move === null ? "" : ` ${move.text}`}`;
  };
  return { label: "World Ranking", value: value() };
}

/**
 * The seasons to look back at, the oldest first, with this one: as far as the career goes back, and to the one
 * on `shown` where a letter leads further.
 */
export function seasonsIn({ career }: CareerSource, shown: number): readonly number[] {
  const { season } = career.world;
  const first = Math.min(shown, Math.max(1, season - KEPT_SEASONS));
  return Array.from({ length: Math.max(shown, season) - first + 1 }, (_, i) => first + i);
}
