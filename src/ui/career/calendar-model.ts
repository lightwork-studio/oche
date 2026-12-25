import type {
  EntryCheck,
  EventId,
  EventKind,
  EventPlan,
  NoEntry,
} from "../../core/career/tour/types";
import { dateOf, dates, dayName, lengthText, money, plural } from "./format";
import type { CareerSource } from "./source";

/** The season's calendar: what there is, what the player is in, and why not where they aren't. */
export type CalendarFilter = "mine" | "entered" | "majors" | "all";

export const FILTERS: readonly { readonly id: CalendarFilter; readonly name: string }[] = [
  { id: "mine", name: "For you" },
  { id: "entered", name: "Entered" },
  { id: "majors", name: "Majors" },
  { id: "all", name: "Everything" },
];

export interface CalendarView {
  readonly rows: readonly EventRow[];
  /** The first row that isn't over, or the last one. */
  readonly now: number;
  readonly empty: string | null;
}

export type EventState = "over" | "now" | "entered" | "open" | "closed";

export interface EventRow {
  readonly event: EventId;
  readonly name: string;
  /** On the first row of a month. */
  readonly month: string | null;
  readonly dates: string;
  readonly winner: string;
  readonly major: boolean;
  readonly state: EventState;
  /** The state in a word or two: "Entered", "Card only". */
  readonly says: string;
}

const MAJORS: ReadonlySet<EventKind> = new Set([
  "winter-masters",
  "open-draw",
  "seaside",
  "double-in",
  "continental-finals",
  "groups",
  "floor-finals",
  "world",
]);

/** Why not, for the table. */
const SHORT: Readonly<Record<NoEntry, string>> = {
  "no-player": "–",
  started: "Closed",
  "needs-card": "Card only",
  "has-card": "No card holders",
  "too-old": "Up to 24",
  "not-invited": "By invitation",
  "not-qualified": "Not qualified",
  "same-days": "Same days",
};

/** And in a sentence. */
const WHY: Readonly<Record<NoEntry, string>> = {
  "no-player": "Nobody is playing.",
  started: "Entries are closed.",
  "needs-card": "Only holders of a Circuit Card play here.",
  "has-card": "This one is for players without a Circuit Card.",
  "too-old": "Only players up to 24 play here.",
  "not-invited": "They ask you. You haven't been asked.",
  "not-qualified": "Your ranking doesn't get you in, and there is no other way.",
  "same-days": "You are entered somewhere else on the same days.",
};

export function calendarOf(source: CareerSource, filter: CalendarFilter): CalendarView {
  const rows: EventRow[] = [];
  let month = "";
  for (const plan of source.calendar()) {
    // A qualifier is entered with the event it is for.
    if (plan.kind === "qualifier") continue;
    const check = source.check(plan.id);
    const state = stateOf(source, plan, check);
    if (!shown(filter, plan, check, state)) continue;
    const starts = dateOf(plan.week, plan.rounds[0]?.day).month;
    rows.push({
      event: plan.id,
      name: plan.name,
      month: starts === month ? null : starts,
      dates: datesOf(plan),
      winner: plan.winner === 0 ? "" : money(plan.winner),
      major: MAJORS.has(plan.kind),
      state,
      says: saysOf(state, check),
    });
    month = starts;
  }
  const now = rows.findIndex(({ state }) => state !== "over");
  return {
    rows,
    now: now < 0 ? rows.length - 1 : now,
    empty:
      rows.length > 0
        ? null
        : filter === "entered"
          ? "You aren't entered for anything. The board won't come to you."
          : "Nothing here this season.",
  };
}

function shown(
  filter: CalendarFilter,
  plan: EventPlan,
  check: EntryCheck,
  state: EventState,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "majors":
      return MAJORS.has(plan.kind);
    case "entered":
      return state === "entered" || state === "now";
    case "mine":
      // What the player can't change today still belongs here when it only clashes.
      return state !== "over" && (check.ok || check.why === "same-days" || state === "now");
  }
}

function stateOf(source: CareerSource, plan: EventPlan, check: EntryCheck): EventState {
  const last = plan.week + (plan.rounds.at(-1)?.week ?? 0);
  if (last < source.week) return "over";
  if (check.ok) return check.entered ? "entered" : "open";
  return plan.week <= source.week && source.draw(plan.id) !== null ? "now" : "closed";
}

function saysOf(state: EventState, check: EntryCheck): string {
  if (state === "over") return "Played";
  if (state === "now") return "Being played";
  if (!check.ok) return SHORT[check.why];
  if (check.entered) return check.route === "qualifier" ? "In the qualifier" : "Entered";
  return check.route === "qualifier" ? "By qualifier" : "Open to you";
}

export function datesOf({ week, rounds }: EventPlan): string {
  const [first, last] = [rounds[0], rounds.at(-1)];
  return dates(week, first?.day ?? 0, week + (last?.week ?? 0), last?.day ?? 6);
}

/** One event, beside the calendar. */
export interface EventView {
  readonly event: EventId;
  readonly name: string;
  readonly facts: readonly { readonly label: string; readonly value: string }[];
  readonly rounds: readonly {
    readonly name: string;
    readonly when: string;
    readonly length: string;
    readonly pays: string;
  }[];
  readonly winner: string;
  readonly state: EventState;
  /** Where the player stands with it, in a sentence. */
  readonly text: string;
  readonly action: "enter" | "leave" | null;
  /** What the button says, or null without one. */
  readonly button: string | null;
  readonly hasDraw: boolean;
}

export function eventOf(source: CareerSource, event: EventId): EventView | null {
  const plan = source.plan(event);
  if (plan === null) return null;
  const check = source.check(event);
  const state = plan.season < source.season ? "over" : stateOf(source, plan, check);
  const early = state === "open" || state === "entered";
  const action = !early || !check.ok ? null : check.entered ? "leave" : "enter";
  return {
    event,
    name: plan.name,
    facts: [
      { label: "When", value: datesOf(plan) },
      { label: "Players", value: String(plan.size) },
      { label: "Prize money", value: plan.total === 0 ? "None" : money(plan.total) },
      { label: "World Ranking", value: plan.ranking ? "Counts" : "Doesn't count" },
    ],
    rounds: plan.rounds.map((round) => ({
      name: round.name,
      when: dayName(round.day).slice(0, 3),
      length: lengthText(round.length),
      pays: round.loser === 0 ? "–" : money(round.loser),
    })),
    winner: plan.winner === 0 ? "–" : money(plan.winner),
    state,
    text: textOf(source, plan, state, check),
    action,
    button: buttonOf(action, check),
    hasDraw: source.draw(event) !== null,
  };
}

function buttonOf(action: EventView["action"], check: EntryCheck): string | null {
  if (action === null || !check.ok) return null;
  if (action === "leave") return "Withdraw";
  return check.route === "qualifier" ? "Enter the qualifier" : "Enter";
}

function textOf(
  source: CareerSource,
  plan: EventPlan,
  state: EventState,
  check: EntryCheck,
): string {
  if (state === "over") return "Over and done with.";
  if (state === "now") return "It is being played right now.";
  if (!check.ok) return WHY[check.why];
  const weeks = plan.week - source.week;
  const when = weeks <= 0 ? "this week" : `in ${plural(weeks, "week")}`;
  if (check.entered) {
    return check.route === "qualifier"
      ? `You play the qualifier ${when}.`
      : `You're in. It starts ${when}.`;
  }
  return check.route === "qualifier"
    ? "There is a way in: win through the qualifier."
    : "You can enter. Nobody will stop you.";
}
