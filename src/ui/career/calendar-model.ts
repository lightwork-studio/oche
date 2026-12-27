import type { EventPreview, LeavePreview } from "../../core/career/api";
import { nameKeyOf } from "../../core/career/names/events";
import type { Called } from "../../core/career/names/show";
import { groupOf, weekIndex } from "../../core/career/tour/calendar";
import type {
  EntryCheck,
  EventId,
  EventKind,
  EventPlan,
  NoEntry,
  RoundPlan,
} from "../../core/career/tour/types";
import { PLAN_AHEAD, SAVE_FROM, schoolPlanned, together } from "../../core/career/week/entries";
import { schoolCost } from "../../core/career/week/events";
import { canPay } from "../../core/career/week/money";
import { floorEvents, pubNights } from "./cuts";
import { dateOf, dates, dayName, lengthText, money, plural, sentence } from "./format";
import {
  type CareerSource,
  calendarIn,
  calledIn,
  drawIn,
  lostQualifier,
  planIn,
  playerIn,
  qualifierIn,
} from "./source";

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
    const preview = previewOf(source, plan);
    const check = preview.entry;
    const state = stateOf(source, preview);
    const yours = state === "entered" || isIn(source, plan.id);
    if (!shown(filter, plan, check, state, yours)) continue;
    const starts = dateOf(plan.week, plan.rounds[0]?.day).month;
    rows.push({
      event: plan.id,
      name: plan.name,
      month: starts === month ? null : starts,
      dates: datesOf(plan),
      winner: plan.winner === 0 ? "" : money(plan.winner),
      major: MAJORS.has(plan.kind),
      state,
      says: saysOf(source, state, preview),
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

/**
 * What entering takes. An event the player could never play is only said to be on the same days as another
 * where it is, so what keeps them out of the others of its kind is said there, too.
 */
function previewOf(source: CareerSource, plan: EventPlan): EventPreview {
  const { api, career } = source;
  const preview = api.previewEvent(career, plan.id);
  if (preview.entry.ok || preview.entry.why !== "same-days") return preview;
  for (const { id, kind } of calendarIn(source)) {
    if (kind !== plan.kind || id === plan.id) continue;
    const { entry } = api.previewEvent(career, id);
    if (!entry.ok && BARRED.includes(entry.why)) return { ...preview, entry };
  }
  return preview;
}

function shown(
  filter: CalendarFilter,
  plan: EventPlan,
  check: EntryCheck,
  state: EventState,
  yours: boolean,
): boolean {
  switch (filter) {
    case "all":
      return true;
    case "majors":
      return MAJORS.has(plan.kind);
    case "entered":
      return yours && state !== "over";
    case "mine":
      // What the player can't change today still belongs here when it only clashes.
      return state !== "over" && (yours || check.ok || check.why === "same-days");
  }
}

/** Whether the player has entered an event, or plays in it. */
function isIn(source: CareerSource, event: EventId): boolean {
  const { entries, playerId } = source.career.world;
  // Once it is drawn, whoever didn't get through its qualifier isn't in it.
  const draw = drawIn(source, event);
  if (draw === null) return entries.includes(event);
  return playerId !== null && draw.field.includes(playerId);
}

/** How the player stands in an event's qualifier, or null before it is drawn and without one. */
function inQualifier(source: CareerSource, plan: EventPlan): "playing" | "out" | "through" | null {
  const { world } = source.career;
  const qualifier = qualifierIn(source, plan);
  if (qualifier === null || !isIn(source, qualifier.id)) return null;
  if (lostQualifier(source, plan)) return "out";
  return world.results.some(({ id }) => id === qualifier.id) ? "through" : "playing";
}

/** Weeks until an event starts, also one of the next season. */
function weeksTo({ career: { world } }: CareerSource, { season, week }: EventPlan): number {
  return weekIndex(season, week) - weekIndex(world.season, world.week);
}

function stateOf(source: CareerSource, { plan, entry: check, why }: EventPreview): EventState {
  if (weeksTo(source, plan) + (plan.rounds.at(-1)?.week ?? 0) < 0) return "over";
  if (check.ok && check.entered) return "entered";
  if (check.ok && why !== "entry") return "open";
  // Entered, though the player may not play there any more.
  if (!check.ok && check.why !== "started" && source.career.world.entries.includes(plan.id))
    return "entered";
  return weeksTo(source, plan) <= 0 && drawIn(source, plan.id) !== null ? "now" : "closed";
}

function saysOf(source: CareerSource, state: EventState, preview: EventPreview): string {
  const { plan, entry: check, why } = preview;
  if (state === "over") return "Played";
  if (state === "now") return "Being played";
  if (state === "entered") {
    const stands = inQualifier(source, plan);
    if (stands === "playing") return "In the qualifier";
    if (stands === "out") return "Out";
  }
  if (!check.ok) return state === "entered" ? "Entered" : SHORT[check.why];
  if (check.entered) return check.route === "qualifier" ? "In the qualifier" : "Entered";
  if (why === "entry") return "Too late";
  if (why === "money") return "Too dear";
  if (why === "slots") return "Week is full";
  if (isAutomatic(source, plan)) return isKeptBack(source, preview) ? "Saving up" : "By itself";
  return check.route === "qualifier" ? "By qualifier" : "Open to you";
}

/** Whether the standing plan enters an event when its time comes. It leaves alone what the player has left. */
function isAutomatic({ career }: CareerSource, plan: EventPlan): boolean {
  const { enter } = career.plan;
  if (career.declined.some((id) => together(id, plan.id))) return false;
  return (
    enter.includes(plan.kind) || (groupOf(plan) === "school" && enter.includes("school-first"))
  );
}

/** Whether the standing plan leaves the School's fee alone when it comes to an event. */
function isSaving(source: CareerSource, plan: EventPlan): boolean {
  const { career } = source;
  const { season, week } = career.world;
  const then = plan.season === season ? Math.max(week, plan.week - PLAN_AHEAD + 1) : SAVE_FROM;
  return (
    then >= SAVE_FROM &&
    schoolPlanned(career) &&
    playerIn(source).card === null &&
    groupOf(plan) !== "school"
  );
}

/** Whether the plan leaves an event out as things stand, since its price would come out of that fee. */
function isKeptBack(source: CareerSource, { plan, total }: EventPreview): boolean {
  const { career } = source;
  return (
    total > 0 &&
    career.world.week >= SAVE_FROM &&
    isSaving(source, plan) &&
    !canPay(career, total + schoolCost(career))
  );
}

/** Kinds of events that the standing plan enters by itself, or doesn't. */
export interface AutomaticRow {
  readonly id: string;
  readonly name: string;
  readonly on: boolean;
  /** What the plan enters once this row has been switched. */
  readonly next: readonly EventKind[];
}

/** Kinds with more than one event a season. The others go by the name of theirs. */
const seriesWith = (
  called: Called,
): readonly { readonly kinds: readonly EventKind[]; readonly name: string }[] => [
  { kinds: ["pub"], name: pubNights(called) },
  { kinds: ["open"], name: "Weekend opens" },
  { kinds: ["challenge"], name: called.series("challenge") },
  { kinds: ["next"], name: called.series("next") },
  { kinds: ["school-first"], name: called.school },
  { kinds: ["floor"], name: floorEvents(called) },
  { kinds: ["continental"], name: called.series("continental") },
  { kinds: ["thursday", "thursday-final"], name: called.series("thursday") },
];

/** What somebody like the player never plays. */
const BARRED: readonly NoEntry[] = ["needs-card", "has-card", "too-old"];

/** Every kind the player could play now or next season, and whether it is entered by itself. */
export function automaticOf(source: CareerSource): readonly AutomaticRow[] {
  const { career, api, tour } = source;
  const { season } = career.world;
  const ahead = [...calendarIn(source), ...tour.calendar(season + 1)].filter(
    (p) => p.season > season || p.week >= career.world.week,
  );
  // Nobody is asked to the invitational without a card.
  const uninvited: readonly NoEntry[] = playerIn(source).card === null ? ["not-invited"] : [];
  const never: ReadonlySet<NoEntry> = new Set([...BARRED, ...uninvited]);
  const series = seriesWith(calledIn(source));
  const known = new Set(series.flatMap(({ kinds }) => kinds));
  const single = calendarIn(source)
    .filter(({ kind }) => MAJORS.has(kind) && !known.has(kind))
    .map(({ kind, name }) => ({ kinds: [kind], name }));
  const { enter } = career.plan;
  return [...series, ...single].flatMap(({ kinds, name }): readonly AutomaticRow[] => {
    const checks = ahead
      .filter((plan) => kinds.includes(plan.kind))
      .map((plan) => api.previewEvent(career, plan.id).entry);
    // One barred is enough: another may only be told that it is on the same days as something else.
    const barred = checks.some((check) => !check.ok && never.has(check.why));
    if (checks.length === 0 || (barred && !checks.some((check) => check.ok))) return [];
    const on = kinds.some((kind) => enter.includes(kind));
    const others = enter.filter((kind) => !kinds.includes(kind));
    return [{ id: kinds[0] ?? "", name, on, next: on ? others : [...others, ...kinds] }];
  });
}

export function datesOf({ week, rounds }: EventPlan): string {
  const [first, last] = [rounds[0], rounds.at(-1)];
  return dates(week, first?.day ?? 0, week + (last?.week ?? 0), last?.day ?? 6);
}

/** One event, beside the calendar. */
export interface EventView {
  readonly event: EventId;
  /** What its name is kept under. */
  readonly nameKey: string;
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
  const preview = previewOf(source, plan);
  const check = preview.entry;
  const state = stateOf(source, preview);
  const leave = source.api.previewLeave(source.career, event);
  const action =
    state === "entered"
      ? leave.ok
        ? "leave"
        : null
      : state === "open" && weeksTo(source, plan) >= 0
        ? "enter"
        : null;
  return {
    event,
    nameKey: nameKeyOf(plan),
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
    text: textOf(source, plan, state, preview, leave),
    action,
    button: buttonOf(action, check),
    can: action === "leave" || preview.ok,
    cost:
      state === "entered"
        ? paidOf(source, preview, leave)
        : state === "open"
          ? costOf(preview)
          : null,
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
function costOf(preview: EventPreview): string {
  const { cost, total } = preview;
  const parts = [cost.travel > 0 ? "travel" : "", cost.hotel > 0 ? "hotel" : ""].filter(Boolean);
  const pounds =
    total === 0
      ? "Costs nothing"
      : `${money(total)}${parts.length > 0 ? ` with ${parts.join(" and ")}` : ""}`;
  return `${pounds}, ${effortOf(preview)}`;
}

/** What was paid for an event as it was entered, and what a withdrawal gives back of it. */
function paidOf(source: CareerSource, preview: EventPreview, { ok, refund }: LeavePreview): string {
  const paid = source.career.week.booked.find((b) => together(b.event, preview.plan.id))?.paid ?? 0;
  const isSchool = groupOf(preview.plan) === "school";
  const back = !ok
    ? ""
    : refund >= paid
      ? ", and back if you withdraw"
      : refund === 0 && isSchool
        ? ` for all its days. ${sentence(calledIn(source).theSchool)} has begun, so nothing comes back if you withdraw`
        : `. If you withdraw, ${refund === 0 ? "nothing" : money(refund)} comes back: the trip is for something else, too`;
  const pounds = paid === 0 ? "Nothing to pay" : `${money(paid)} paid${back}`;
  return `${pounds}. It takes ${effortOf(preview)}.`;
}

/** `1 day, about 12 freshness`. */
function effortOf({ slots, freshness }: EventPreview): string {
  const tired = Math.round(-freshness);
  return [plural(slots, "day"), ...(tired > 0 ? [`about ${tired} freshness`] : [])].join(", ");
}

function buttonOf(action: EventView["action"], check: EntryCheck): string | null {
  if (action === null) return null;
  if (action === "leave") return "Withdraw";
  return check.ok && check.route === "qualifier" ? "Enter the qualifier" : "Enter";
}

function textOf(
  source: CareerSource,
  plan: EventPlan,
  state: EventState,
  preview: EventPreview,
  { why: stays }: LeavePreview,
): string {
  const { entry: check, why, total, slots } = preview;
  if (state === "over") return "Over and done with.";
  if (state === "now") {
    return isIn(source, plan.id)
      ? "It is being played right now, and you're in the draw."
      : "It is being played right now, without you.";
  }
  const weeks = weeksTo(source, plan);
  const when = weeks <= 0 ? "this week" : `in ${plural(weeks, "week")}`;
  const stands = state === "entered" ? inQualifier(source, plan) : null;
  if (stands === "playing") return "You're playing the qualifier. Win through it, and you're in.";
  if (stands === "out") return "You went out in the qualifier. It goes on without you.";
  if (stands === "through") return `You're through the qualifier, and in. It starts ${when}.`;
  if (!check.ok) return WHY[check.why];
  // One entry is for the whole School, and for every night of the invitational.
  const all = groupOf(plan) === null ? "" : " One entry is for all its days.";
  if (check.entered) {
    if (stays === "whole-season")
      return "You're in. It has begun, and you see it through to the end.";
    const qualifies = check.route === "qualifier" && groupOf(plan) === null;
    if (stays === "started") {
      return `${qualifies ? `You play the qualifier ${when}` : "You're in"}. It's too late to withdraw.`;
    }
    return qualifies ? `You play the qualifier ${when}.` : `You're in. It starts ${when}.${all}`;
  }
  if (why === "entry") return "It's too late to enter. The week is under way.";
  if (why === "money") return `Getting there costs ${money(total)}. You haven't got that.${all}`;
  if (why === "slots") return `It takes ${plural(slots, "day")}, and that week hasn't got them.`;
  if (isAutomatic(source, plan)) {
    if (isKeptBack(source, preview)) {
      return `As things stand you won't be entered by itself: the money is being kept for ${calledIn(source).theSchool}. You still can.`;
    }
    const enough = isSaving(source, plan)
      ? `if there is money for it beside ${calledIn(source).theSchool}'s fee`
      : "if the money is there";
    return `You'll be entered by itself when it comes closer, ${enough}.${all}`;
  }
  return check.route === "qualifier" && groupOf(plan) === null
    ? "There is a way in: win through the qualifier."
    : `You can enter. Nobody will stop you.${all}`;
}
