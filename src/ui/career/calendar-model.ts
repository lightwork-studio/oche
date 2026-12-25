import type { EventPreview } from "../../core/career/api";
import type {
  EntryCheck,
  EventId,
  EventKind,
  EventPlan,
  NoEntry,
  RoundPlan,
} from "../../core/career/tour/types";
import { dateOf, dates, dayName, lengthText, money, plural } from "./format";
import { type CareerSource, calendarIn, drawIn, planIn } from "./source";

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
  "skips-this": "You skip it",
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
  "skips-this": "You go straight to the final stage.",
  "same-days": "You are entered somewhere else on the same days.",
};

export function calendarOf(source: CareerSource, filter: CalendarFilter): CalendarView {
  const rows: EventRow[] = [];
  let month = "";
  for (const plan of calendarIn(source)) {
    // A qualifier is entered with the event it is for.
    if (plan.kind === "qualifier") continue;
    const preview = source.api.previewEvent(source.career, plan.id);
    const check = preview.entry;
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
      says: saysOf(state, preview),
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
  if (last < source.career.world.week) return "over";
  if (check.ok) return check.entered ? "entered" : "open";
  return plan.week <= source.career.world.week && drawIn(source, plan.id) !== null
    ? "now"
    : "closed";
}

function saysOf(state: EventState, { entry: check, why }: EventPreview): string {
  if (state === "over") return "Played";
  if (state === "now") return "Being played";
  if (!check.ok) return SHORT[check.why];
  if (check.entered) return check.route === "qualifier" ? "In the qualifier" : "Entered";
  if (why === "money") return "Too dear";
  if (why === "slots") return "Week is full";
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
  /** Whether the button works now. */
  readonly can: boolean;
  /** What going there takes, or null when it is over. */
  readonly cost: string | null;
  readonly hasDraw: boolean;
}

export function eventOf(source: CareerSource, event: EventId): EventView | null {
  const plan = planIn(source, event);
  if (plan === null) return null;
  const preview = source.api.previewEvent(source.career, event);
  const check = preview.entry;
  const state = plan.season < source.career.world.season ? "over" : stateOf(source, plan, check);
  const action =
    !check.ok || plan.week <= source.career.world.week - (check.entered ? 0 : 1)
      ? null
      : check.entered
        ? "leave"
        : "enter";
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
      when: whenOf(plan, round),
      length: lengthText(round.length),
      pays: round.loser === 0 ? "–" : money(round.loser),
    })),
    winner: plan.winner === 0 ? "–" : money(plan.winner),
    state,
    text: textOf(source, plan, state, preview),
    action,
    button: buttonOf(action, check),
    can: action === "leave" || preview.ok,
    cost: state === "over" || !check.ok ? null : costOf(preview),
    hasDraw: drawIn(source, event) !== null,
  };
}

/** The weekday, or the date for an event that goes over several weeks. */
function whenOf({ week, rounds }: EventPlan, round: RoundPlan): string {
  if ((rounds.at(-1)?.week ?? 0) === 0) return dayName(round.day).slice(0, 3);
  const { month, day } = dateOf(week + round.week, round.day);
  return `${day} ${month.slice(0, 3)}`;
}

/** `£240 with travel and hotel, 1 day, about 12 freshness`. */
function costOf({ cost, total, slots, freshness }: EventPreview): string {
  const parts = [cost.travel > 0 ? "travel" : "", cost.hotel > 0 ? "hotel" : ""].filter(Boolean);
  const pounds =
    total === 0
      ? "Costs nothing"
      : `${money(total)}${parts.length > 0 ? ` with ${parts.join(" and ")}` : ""}`;
  return [
    pounds,
    plural(slots, "day"),
    ...(freshness > 0 ? [`about ${Math.round(freshness)} freshness`] : []),
  ].join(", ");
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
  { entry: check, why, total, slots }: EventPreview,
): string {
  if (state === "over") return "Over and done with.";
  if (state === "now") return "It is being played right now.";
  if (!check.ok) return WHY[check.why];
  const weeks = plan.week - source.career.world.week;
  const when = weeks <= 0 ? "this week" : `in ${plural(weeks, "week")}`;
  if (check.entered) {
    return check.route === "qualifier"
      ? `You play the qualifier ${when}.`
      : `You're in. It starts ${when}.`;
  }
  if (why === "money") return `Getting there costs ${money(total)}. You haven't got that.`;
  if (why === "slots") return `It takes ${plural(slots, "day")}, and that week hasn't got them.`;
  return check.route === "qualifier"
    ? "There is a way in: win through the qualifier."
    : "You can enter. Nobody will stop you.";
}
