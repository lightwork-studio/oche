import type { EventPreview, LeavePreview } from "../../core/career/api";
import { groupOf, sameDays, WEEKS, WITHOUT_CARD, weekIndex } from "../../core/career/tour/calendar";
import type {
  EntryCheck,
  EventId,
  EventKind,
  EventPlan,
  NoEntry,
  RoundPlan,
} from "../../core/career/tour/types";
import type { Career } from "../../core/career/types";
import { PLAN_AHEAD, SAVE_FROM, schoolPlanned, together } from "../../core/career/week/entries";
import { schoolCost } from "../../core/career/week/events";
import { canPay } from "../../core/career/week/money";
import { eventName } from "./cuts";
import {
  DAYS,
  dateOf,
  dates,
  dayName,
  lengthText,
  MONTH_NAMES,
  money,
  plural,
  weekDates,
} from "./format";
import {
  drawAt,
  type PastView,
  pastOf,
  type ShortResult,
  shortResultOf,
  tookPart,
} from "./past-event";
import {
  type CareerSource,
  calendarIn,
  drawIn,
  lostQualifier,
  planIn,
  playerIn,
  qualifierIn,
} from "./source";

/** The season's calendar, a month to a sheet: what there is, what the player is in, and why not where they aren't. */
export interface MonthSheet {
  /** Over the sheet where it isn't this season's: "Season 2, January". */
  readonly title: string | null;
  readonly weeks: readonly SheetWeek[];
  /** The events on it, in the order they start. */
  readonly events: readonly CalendarEvent[];
  /** The one to look at first, or -1 where there is none. */
  readonly now: number;
  readonly empty: string | null;
}

export interface SheetWeek {
  readonly week: number;
  /** For whoever only hears it: "Week 10, 5–11 March, this week". */
  readonly label: string;
  readonly isNow: boolean;
  readonly days: readonly {
    readonly day: number;
    /** A day of the month before or after. */
    readonly isOther: boolean;
    readonly isToday: boolean;
  }[];
  readonly bars: readonly SheetBar[];
}

/** An event's days in one week. Those that go over several weeks have one of these in each. */
export interface SheetBar {
  /** Its place in the sheet's `events`. */
  readonly at: number;
  /** The weekdays, from 0. */
  readonly from: number;
  readonly to: number;
  /** The line under the date, from 0. Events on the same day are never in the same one. */
  readonly lane: number;
  /** Whether it begins and ends here, or goes on from the week before and into the next. */
  readonly begins: boolean;
  readonly ends: boolean;
}

export type EventState = "over" | "now" | "entered" | "open" | "closed";

/**
 * How an event is drawn. `blocked` is one the player may play, but not as things stand: it is too dear, or its
 * days are taken. A major that isn't for them still stands out.
 */
export type EventLook = "entered" | "open" | "blocked" | "major" | "closed" | "over";

export interface CalendarEvent {
  readonly event: EventId;
  readonly name: string;
  /** Its name in one day of the sheet, and in one that has hardly any room. */
  readonly short: string;
  readonly tiny: string;
  readonly major: boolean;
  readonly state: EventState;
  readonly look: EventLook;
  /** The state in a word or two: "Entered", "Card only". */
  readonly says: string;
  /** How it went, once it is over, or null where nobody won it alone. */
  readonly result: ShortResult | null;
  /** All of it for whoever only hears it: "Foundry Open, 24–25 March, Open to you". */
  readonly label: string;
}

/** A month of a season, from 0. */
export interface SheetMonth {
  readonly season: number;
  readonly month: number;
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

/** The same for whoever has no place in one that no ranking leads to. */
const NO_PLACE: Partial<Readonly<Record<EventKind, string>>> = {
  pub: "You're in none of the league's teams.",
  "school-final": "Only those who come through the first stage play here.",
};

/** The most events on one day, and so the lines a week needs. Qualifiers aren't on the sheet. */
export const LANES = 2;

/** A plan's first and last day, counted through its season from 0. */
function spanOf({ week, rounds }: EventPlan): readonly [first: number, last: number] {
  const [first, last] = [rounds[0], rounds.at(-1)];
  const monday = (week - 1) * 7;
  return [monday + (first?.day ?? 0), monday + (last?.week ?? 0) * 7 + (last?.day ?? 6)];
}

const dayOf = (day: number) => dateOf(Math.floor(day / 7) + 1, day % 7);

/** The first and the last day of a month, counted through the season from 0. */
function daysIn(month: number): readonly [first: number, last: number] {
  const all = Array.from({ length: WEEKS * 7 }, (_, day) => day).filter(
    (day) => dayOf(day).month === MONTH_NAMES[month],
  );
  return [all[0] ?? 0, all.at(-1) ?? 0];
}

/** Today, counted through the season from 0. The days of a week only go by with the player's matches in it. */
function todayOf(source: CareerSource): number {
  const { world, week, matches } = source.career;
  const monday = (world.week - 1) * 7;
  const dayOfRound = (event: EventId, isRound: (r: RoundPlan, i: number) => boolean): number => {
    const plan = planIn(source, event);
    const round = plan?.rounds.find(isRound);
    return plan === null || round === undefined
      ? monday
      : (plan.week + round.week - 1) * 7 + round.day;
  };
  if (world.due !== null) {
    const { event, round } = world.due;
    return dayOfRound(event, (_, i) => i === round);
  }
  const last = matches.at(-1);
  if (week.stage === "plan" || last?.season !== world.season || last.week !== world.week) {
    return monday;
  }
  return dayOfRound(last.event, ({ name }) => name === last.round);
}

/** The month it is now. */
export function monthNow(source: CareerSource): SheetMonth {
  return {
    season: source.career.world.season,
    month: monthOfDay(todayOf(source)),
  };
}

/** The month an event begins in. */
export function monthOf(plan: EventPlan): SheetMonth {
  return { season: plan.season, month: monthOfDay(spanOf(plan)[0]) };
}

function monthOfDay(day: number): number {
  return MONTH_NAMES.indexOf(dayOf(day).month);
}

/** The year's months for the tabs, and whether there is a major in them. */
export function monthsOf(source: CareerSource): readonly {
  readonly name: string;
  readonly major: boolean;
}[] {
  const majors = calendarIn(source).filter(({ kind }) => MAJORS.has(kind));
  return MONTH_NAMES.map((name, month) => {
    const [first, last] = daysIn(month);
    return {
      name,
      major: majors.some((plan) => {
        const [from, to] = spanOf(plan);
        return from <= last && to >= first;
      }),
    };
  });
}

/** A month's sheet, in whole weeks. `onlyYours` leaves out what the player has nothing to do with. */
export function sheetOf(
  source: CareerSource,
  { season, month }: SheetMonth,
  onlyYours = false,
): MonthSheet {
  const [first, last] = daysIn(month);
  const [from, to] = [Math.floor(first / 7), Math.floor(last / 7)];
  const plans = source.tour.calendar(season).filter((plan) => {
    const [begins, ends] = spanOf(plan);
    return begins < (to + 1) * 7 && ends >= from * 7;
  });
  const events = eventsOf(source, plans, onlyYours);
  const spans = events.map(({ event }) => {
    const plan = plans.find(({ id }) => id === event);
    return plan === undefined ? ([0, 0] as const) : spanOf(plan);
  });
  const isThisSeason = season === source.career.world.season;
  const today = isThisSeason ? todayOf(source) : -1;
  const weeks = Array.from({ length: to - from + 1 }, (_, i): SheetWeek => {
    const monday = (from + i) * 7;
    const week = from + i + 1;
    const isNow = isThisSeason && week === source.career.world.week;
    return {
      week,
      label: `Week ${week}, ${weekDates(week)}${isNow ? ", this week" : ""}`,
      isNow,
      days: DAYS.map((_, day) => ({
        day: dayOf(monday + day).day,
        isOther: monday + day < first || monday + day > last,
        isToday: monday + day === today,
      })),
      bars: barsOf(spans, monday),
    };
  });
  const isYours = ({ look }: CalendarEvent): boolean => look === "entered" || look === "open";
  const isBlocked = ({ look }: CalendarEvent): boolean => look === "blocked";
  const isAhead = ({ state }: CalendarEvent): boolean => state !== "over";
  const at = [isYours, isBlocked, isAhead].map((is) => events.findIndex(is)).find((i) => i >= 0);
  const name = MONTH_NAMES[month] ?? "";
  return {
    title: isThisSeason ? null : `Season ${season}, ${name}`,
    weeks,
    events,
    now: at ?? events.length - 1,
    empty:
      events.length > 0
        ? null
        : onlyYours
          ? `Nothing for you in ${name}.`
          : `Nothing is played in ${name}.`,
  };
}

/** The bars of the week that begins on `monday`, each on the first line that is free on its days. */
function barsOf(
  spans: readonly (readonly [first: number, last: number])[],
  monday: number,
): readonly SheetBar[] {
  const bars: SheetBar[] = [];
  const own = spans
    .map(([first, last], at) => ({ first, last, at }))
    .filter(({ first, last }) => first < monday + 7 && last >= monday)
    // What lasts longer stands over what is played on one of its days.
    .sort((a, b) => a.first - b.first || b.last - a.last);
  for (const { first, last, at } of own) {
    const [from, to] = [Math.max(0, first - monday), Math.min(6, last - monday)];
    const taken = bars.filter((b) => b.from <= to && b.to >= from).map(({ lane }) => lane);
    let lane = 0;
    while (taken.includes(lane)) lane++;
    bars.push({ at, from, to, lane, begins: first >= monday, ends: last < monday + 7 });
  }
  return bars;
}

/** What the calendar says of these events. A qualifier isn't one: it is entered with the event it is for. */
export function eventsOf(
  source: CareerSource,
  plans: readonly EventPlan[],
  onlyYours = false,
): readonly CalendarEvent[] {
  return plans.flatMap((plan): readonly CalendarEvent[] => {
    if (plan.kind === "qualifier") return [];
    const major = MAJORS.has(plan.kind);
    const event = (
      state: EventState,
      look: EventLook,
      says: string,
      result: ShortResult | null = null,
    ): CalendarEvent => ({
      event: plan.id,
      name: plan.name,
      ...shortNames(plan),
      major,
      state,
      look,
      says,
      result,
      label: [plan.name, datesOf(plan), ...(major ? ["a major"] : []), says].join(", "),
    });
    if (isOver(source, plan)) {
      if (onlyYours && !isIn(source, plan.id) && !tookPart(source, plan)) return [];
      const result = shortResultOf(source, plan);
      return [event("over", "over", result === null ? "Over" : `Over, ${result.says}`, result)];
    }
    const preview = previewOf(source, plan);
    const state = stateOf(source, preview);
    const isYours = state === "entered" || isIn(source, plan.id) || tookPart(source, plan);
    if (onlyYours && !isYours && !isForYou(state, preview.entry)) return [];
    return [event(state, lookOf(source, state, preview, isYours), saysOf(source, state, preview))];
  });
}

function lookOf(
  source: CareerSource,
  state: EventState,
  preview: EventPreview,
  isYours: boolean,
): EventLook {
  const { plan, entry: check, ok } = preview;
  if (state === "open") return ok ? "open" : "blocked";
  if (isYours && !isOut(source, preview)) return "entered";
  if (!check.ok && check.why === "same-days") return "blocked";
  return MAJORS.has(plan.kind) ? "major" : "closed";
}

/** What the player could play. An event that only clashes with one they are in still belongs to them. */
function isForYou(state: EventState, check: EntryCheck): boolean {
  return state !== "over" && (check.ok || check.why === "same-days");
}

/** Those that take a single day, with their number where they have one. The others have room for all of it. */
const SHORT_NAMES: Partial<Readonly<Record<EventKind, readonly [short: string, tiny: string]>>> = {
  pub: ["League", "Pub"],
  floor: ["Floor", "Fl."],
  challenge: ["Chalkboard", "Ch."],
  next: ["Fledgling", "Fle."],
  thursday: ["Thursday", "Thu"],
  "thursday-final": ["Last Night", "Last"],
  "school-first": ["School day", "Sch."],
  "school-final": ["Final day", "Fin."],
};

function shortNames({ kind, name }: EventPlan): Pick<CalendarEvent, "short" | "tiny"> {
  if (kind === "open") return { short: name.replace(/ Open$/, ""), tiny: "Open" };
  const names = SHORT_NAMES[kind];
  if (names === undefined) return { short: name, tiny: name };
  const n = / \d+$/.exec(name)?.[0] ?? "";
  return { short: `${names[0]}${n}`, tiny: `${names[1]}${n}` };
}

/**
 * What entering takes. An event is first of all said to be on the days of another the player is in. Where they
 * couldn't play it without that one either, the reason for that is said instead.
 *
 * Of whoever isn't in the field, the rules say that they need a card, also where nobody with one may play. There,
 * they are at another event on those days, or have no place: in no team, or not through the School's first stage.
 */
function previewOf(source: CareerSource, plan: EventPlan): EventPreview {
  const { api, career } = source;
  const preview = api.previewEvent(career, plan.id);
  if (preview.entry.ok) return preview;
  const refusal = (why: NoEntry): EventPreview => ({ ...preview, entry: { ok: false, why } });
  const noCard = WITHOUT_CARD.has(plan.kind);
  if (preview.entry.why === "needs-card" && noCard) {
    return refusal(isElsewhere(source, plan) ? "same-days" : "not-qualified");
  }
  if (preview.entry.why !== "same-days") return preview;
  const free = { ...career, world: { ...career.world, entries: [] } };
  const { entry } = api.previewEvent(free, plan.id);
  return entry.ok || (entry.why === "needs-card" && noCard) ? preview : refusal(entry.why);
}

/** Whether the player is in another event on the days of this one, also in one that has just ended. */
function isElsewhere(source: CareerSource, plan: EventPlan): boolean {
  return source.tour
    .calendar(plan.season)
    .some((other) => other.id !== plan.id && sameDays(other, plan) && isIn(source, other.id));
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

/** Whether the player has entered an event, but went out before it: in its qualifier, or in the School's first stage. */
function isOut(source: CareerSource, { plan, entry: check }: EventPreview): boolean {
  if (inQualifier(source, plan) === "out") return true;
  if (plan.kind !== "school-final" || check.ok || check.why !== "not-qualified") return false;
  // Who goes on is known once the first stage is over. Until the final one begins, only its first day says so.
  const [day] = calendarIn(source).filter(({ kind }) => kind === "school-final");
  if (day === undefined || weeksTo(source, day) > 0) return false;
  return !source.api.previewEvent(source.career, day.id).entry.ok;
}

/** Weeks until an event starts, also one of the next season. */
function weeksTo({ career: { world } }: CareerSource, { season, week }: EventPlan): number {
  return weekIndex(season, week) - weekIndex(world.season, world.week);
}

function isOver(source: CareerSource, plan: EventPlan): boolean {
  if (weeksTo(source, plan) + (plan.rounds.at(-1)?.week ?? 0) < 0) return true;
  // Monday's event is over on Tuesday, though the week isn't.
  return source.career.world.results.some(({ id }) => id === plan.id);
}

function stateOf(source: CareerSource, { plan, entry: check, why }: EventPreview): EventState {
  if (isOver(source, plan)) return "over";
  if (check.ok && check.entered) return "entered";
  if (check.ok && why !== "entry") return "open";
  // Entered, though the player may not play there any more.
  if (!check.ok && check.why !== "started" && source.career.world.entries.includes(plan.id))
    return "entered";
  return weeksTo(source, plan) <= 0 && drawIn(source, plan.id) !== null ? "now" : "closed";
}

function saysOf(source: CareerSource, state: EventState, preview: EventPreview): string {
  const { plan, entry: check, why } = preview;
  if (state === "now") return "Being played";
  if (state === "entered") {
    if (inQualifier(source, plan) === "playing") return "In the qualifier";
    if (isOut(source, preview)) return "Out";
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
const SERIES: readonly { readonly kinds: readonly EventKind[]; readonly name: string }[] = [
  { kinds: ["pub"], name: "Pub nights" },
  { kinds: ["open"], name: "Weekend opens" },
  { kinds: ["challenge"], name: eventName("challenge") },
  { kinds: ["next"], name: eventName("next") },
  { kinds: ["school-first"], name: "The Card School" },
  { kinds: ["floor"], name: "Floor Events" },
  { kinds: ["continental"], name: eventName("continental") },
  { kinds: ["thursday", "thursday-final"], name: eventName("thursday") },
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
  const known = new Set(SERIES.flatMap(({ kinds }) => kinds));
  const single = calendarIn(source)
    .filter(({ kind }) => MAJORS.has(kind) && !known.has(kind))
    .map(({ kind, name }) => ({ kinds: [kind], name }));
  const { enter } = career.plan;
  return [...SERIES, ...single].flatMap(({ kinds, name }): readonly AutomaticRow[] => {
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
  /** The same for whoever only hears it: "Withdraw: Floor Event 11, 9 April". */
  readonly label: string | null;
  /** Whether the button works now. */
  readonly can: boolean;
  /** What going there takes, or null when it is over. */
  readonly cost: string | null;
  /** The draw there is to look at, or null. */
  readonly draw: EventId | null;
  /** How it went, once it is over. */
  readonly past: PastView | null;
}

export function eventOf(source: CareerSource, event: EventId): EventView | null {
  const plan = planIn(source, event);
  if (plan === null) return null;
  const facts = [
    { label: "When", value: datesOf(plan) },
    { label: "Players", value: String(plan.size) },
    { label: "Prize money", value: plan.total === 0 ? "None" : money(plan.total) },
    { label: "World Ranking", value: plan.ranking ? "Counts" : "Doesn't count" },
  ];
  const about = {
    event,
    name: plan.name,
    rounds: plan.rounds.map((round) => ({
      name: round.name,
      when: whenOf(plan, round),
      length: lengthText(round.length),
      pays: round.loser === 0 ? "–" : money(round.loser),
    })),
    winner: plan.winner === 0 ? "–" : money(plan.winner),
    draw: drawAt(source, plan),
  };
  if (isOver(source, plan)) {
    const past = pastOf(source, plan);
    const text = past.title === null ? past.winner : `${past.title}.`;
    const none = { action: null, button: null, label: null, can: false, cost: null } as const;
    return { ...about, ...none, facts, state: "over", text, past };
  }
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
  const button = buttonOf(action, check);
  return {
    ...about,
    facts: [...facts, ...clashesOf(source, plan, state)],
    state,
    text: textOf(source, plan, state, preview, leave),
    action,
    button,
    label: button === null ? null : `${button}: ${plan.name}, ${datesOf(plan)}`,
    can: action === "leave" || preview.ok,
    cost:
      state === "entered"
        ? paidOf(source.career, preview, leave)
        : state === "open"
          ? costOf(preview)
          : null,
    past: null,
  };
}

/** What else the player is in, or could be, on the days of an event that is still ahead. */
function clashesOf(
  source: CareerSource,
  plan: EventPlan,
  state: EventState,
): readonly { readonly label: string; readonly value: string }[] {
  if (state === "over" || state === "now") return [];
  const others = source.tour
    .calendar(plan.season)
    .filter((other) => other.id !== plan.id && sameDays(other, plan));
  const names = eventsOf(source, others, true).map(({ name }) => name);
  return names.length === 0 ? [] : [{ label: "Same days", value: names.join(", ") }];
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
function paidOf({ week }: Career, preview: EventPreview, { ok, refund }: LeavePreview): string {
  const paid = week.booked.find((b) => together(b.event, preview.plan.id))?.paid ?? 0;
  const isSchool = groupOf(preview.plan) === "school";
  const back = !ok
    ? ""
    : refund >= paid
      ? ", and back if you withdraw"
      : refund === 0 && isSchool
        ? " for all its days. The School has begun, so nothing comes back if you withdraw"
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
  if (!check.ok) {
    // The rules only know who plays on the School's later final days once the first of them has begun.
    if (state === "entered" && plan.kind === "school-final" && !isOut(source, preview)) {
      return `You're in. It starts ${when}.`;
    }
    return (check.why === "not-qualified" && NO_PLACE[plan.kind]) || WHY[check.why];
  }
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
      return "As things stand you won't be entered by itself: the money is being kept for the School. You still can.";
    }
    const enough = isSaving(source, plan)
      ? "if there is money for it beside the School's fee"
      : "if the money is there";
    return `You'll be entered by itself when it comes closer, ${enough}.${all}`;
  }
  return check.route === "qualifier" && groupOf(plan) === null
    ? "There is a way in: win through the qualifier."
    : `You can enter. Nobody will stop you.${all}`;
}
