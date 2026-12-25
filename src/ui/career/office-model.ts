import type { SlotPreview } from "../../core/career/api";
import { ATTRIBUTE_TEXTS, ATTRIBUTES } from "../../core/career/player/attributes";
import type { EventId, EventPlan } from "../../core/career/tour/types";
import type {
  Activity,
  DrillKind,
  Gains,
  Message,
  MessageCause,
  SeasonSoFar,
  WeekSlot,
} from "../../core/career/types";
import { DRILLS } from "../../core/career/types";
import { countryName } from "./countries";
import {
  average,
  dates,
  dayName,
  fullName,
  type Move,
  money,
  moveOf,
  ordinal,
  percent,
  plural,
  shortName,
  signed,
  signedMoney,
  weekDates,
} from "./format";
import { type RaceView, raceOf } from "./race-model";
import { type CareerSource, calendarIn, placeIn, planIn, playerIn } from "./source";

/** The office: the week, the race, the messages and the season so far, as plain data. */
export interface OfficeView {
  readonly dates: string;
  readonly week: string;
  readonly rows: readonly WeekRow[];
  readonly freshness: FreshnessView;
  readonly race: RaceView | null;
  /** Those not read yet first, then the newest. */
  readonly messages: readonly MessageRow[];
  readonly unread: number;
  readonly figures: readonly Figure[];
  readonly best: string;
  readonly goOn: GoOn;
  /** What the button that plays on to the next tournament says, or null when there is none ahead. */
  readonly skip: string | null;
}

/** The one way on, and what it is: a match, a drill or a question that waits, or the week. */
export interface GoOn {
  readonly to: "match" | "drill" | "message" | "week";
  readonly label: string;
  readonly detail: string;
}

/** One line of the week's page. A tournament over several slots is one line as high as they are. */
export interface WeekRow {
  /** The index of its first slot. */
  readonly slot: number;
  readonly span: number;
  readonly kind: "train" | "work" | "rest" | "event";
  readonly what: string;
  readonly detail: string;
  readonly done: boolean;
  /** Whether the player can put something else there. */
  readonly free: boolean;
  readonly event: EventId | null;
}

export interface FreshnessView {
  readonly value: number;
  /** What it does to the hand. */
  readonly text: string;
  readonly tone: "good" | "low" | "bad";
}

export interface Figure {
  readonly label: string;
  readonly value: string;
}

export interface MessageRow {
  readonly id: number;
  readonly from: string;
  readonly title: string;
  readonly text: string;
  readonly when: string;
  readonly read: boolean;
  /** It wants an answer and hasn't got one. */
  readonly asks: boolean;
  readonly choices: readonly { readonly id: string; readonly label: string }[];
  /** The choice that was taken, or null. */
  readonly answer: string | null;
  /** The event it is about, to look at its draw or its entry. */
  readonly event: EventId | null;
}

export const DRILL_NAMES: Readonly<Record<DrillKind, string>> = {
  clock: "Round the Clock",
  "hundred-at-twenty": "A Hundred at Twenty",
  "doubles-ladder": "The Doubles Ladder",
  "one-two-one": "121",
  pressure: "Pressure Practice",
  "long-breath": "Long Breath",
  "practice-match": "Practice Match",
};

export function officeOf(source: CareerSource): OfficeView {
  const { career, api } = source;
  const { week, season } = career.world;
  const rows = weekRows(source, api.weekSlots(career));
  const messages = messagesOf(source);
  return {
    dates: weekDates(week),
    week: `Season ${season}, week ${week}`,
    rows,
    freshness: freshnessOf(career.freshness),
    race: raceOf(source),
    messages,
    unread: messages.filter((m) => !m.read || m.asks).length,
    figures: figuresOf(career.season),
    best: bestOf(source),
    goOn: goOnOf(source, rows),
    skip: nextEntered(source),
  };
}

/** The average over everything thrown in a season, or null before the first dart. */
export function seasonAverage({ stats }: Pick<SeasonSoFar, "stats">): number | null {
  return stats.darts === 0 ? null : (stats.points / stats.darts) * 3;
}

export function figuresOf(season: SeasonSoFar): readonly Figure[] {
  const { stats, won, lost, prize } = season;
  const mean = seasonAverage(season);
  return [
    { label: "Average this season", value: mean === null ? "–" : average(mean) },
    {
      label: "Doubles",
      value: percent(stats.doubles === 0 ? null : stats.doublesHit / stats.doubles),
    },
    { label: "180s", value: String(stats.s180) },
    { label: "Won, lost", value: `${won}–${lost}` },
    { label: "Prize money", value: money(prize) },
  ];
}

function bestOf(source: CareerSource): string {
  const [best] = source.career.season.results;
  if (best === undefined) return "Nothing to write home about yet.";
  return `Best: ${best.round}, ${planIn(source, best.event)?.name ?? "an event"}`;
}

function weekRows(source: CareerSource, slots: readonly WeekSlot[]): readonly WeekRow[] {
  const rows: WeekRow[] = [];
  for (const slot of slots) {
    const last = rows.at(-1);
    if (slot.kind === "event") {
      if (last !== undefined && last.event === slot.event) {
        rows[rows.length - 1] = { ...last, span: last.span + 1 };
        continue;
      }
      const plan = planIn(source, slot.event);
      rows.push({
        slot: slot.slot,
        span: 1,
        kind: "event",
        what: plan?.name ?? "Tournament",
        detail: plan === null ? "" : dayText(plan),
        done: isOver(source, slot.event),
        free: false,
        event: slot.event,
      });
      continue;
    }
    const { activity, done } = slot;
    rows.push({
      slot: slot.slot,
      span: 1,
      kind: activity.do,
      ...activityText(activity),
      done: done !== null,
      free: done === null && source.career.week.stage === "plan",
      event: null,
    });
  }
  return rows;
}

/** Whether the player's matches in an event of this week are done. */
function isOver({ career }: CareerSource, event: EventId): boolean {
  return (
    career.world.due?.event !== event &&
    career.matches.some((m) => m.event === event && !m.won) &&
    !career.world.entries.includes(event)
  );
}

export function activityText(activity: Activity): Pick<WeekRow, "what" | "detail"> {
  switch (activity.do) {
    case "train":
      return { what: DRILL_NAMES[activity.drill], detail: "Training" };
    case "work":
      return { what: "A day at work", detail: "Work" };
    case "rest":
      return { what: "Feet up", detail: "Rest" };
  }
}

/** `Friday`, or `Friday to Sunday`. */
export function dayText({ rounds, week }: EventPlan): string {
  const first = rounds[0];
  const last = rounds.at(-1);
  if (first === undefined || last === undefined) return "";
  if (last.week !== first.week) return dates(week, first.day, week + last.week, last.day);
  return first.day === last.day
    ? dayName(first.day)
    : `${dayName(first.day)} to ${dayName(last.day)}`;
}

/** What the freshness does to the hand (`tiredness`): under 50 a little, under 25 clearly. */
export function freshnessOf(exact: number): FreshnessView {
  const value = Math.round(exact);
  if (value < 25) return { value, text: "Worn out. Your hand shows it.", tone: "bad" };
  if (value < 50) return { value, text: "Tired. The hand sways a little more.", tone: "low" };
  return { value, text: value < 75 ? "Fit enough." : "Fresh as paint.", tone: "good" };
}

function goOnOf(source: CareerSource, rows: readonly WeekRow[]): GoOn {
  const { career, api } = source;
  const waiting = api.waiting(career);
  switch (waiting.kind) {
    case "match": {
      const due = api.due(career);
      return {
        to: "match",
        label: waiting.atBoard ? "Back to the oche" : "To the oche",
        detail:
          due === null
            ? "Your match"
            : `${due.event.name}, ${due.round.name.toLowerCase()}: ${shortName(due.opponent)}`,
      };
    }
    case "drill":
      return { to: "drill", label: "Back to practice", detail: "The drill you began" };
    case "message":
      return {
        to: "message",
        label: "Somebody is waiting",
        detail: api.viewMessage(career, waiting.message).title,
      };
    case "week": {
      const next = rows.find((row) => !row.done && row.kind === "event");
      if (career.week.stage === "playing") {
        return next === undefined
          ? { to: "week", label: "On to next week", detail: weekDates(career.world.week + 1) }
          : { to: "week", label: "Go on", detail: next.what };
      }
      return {
        to: "week",
        label: "Play the week",
        detail: next === undefined ? "Training, and home for tea" : next.what,
      };
    }
  }
}

/** The next event after this week that the player is entered for. */
function nextEntered(source: CareerSource): string | null {
  const { week, entries } = source.career.world;
  const next = calendarIn(source).find((p) => p.week > week && entries.includes(p.id));
  return next === undefined ? null : `${next.name}, in ${plural(next.week - week, "week")}`;
}

export function messagesOf(source: CareerSource): readonly MessageRow[] {
  const all = [...source.career.messages].reverse().map((m) => messageRow(source, m));
  const waits = (m: MessageRow): boolean => m.asks || !m.read;
  return [
    ...all.filter((m) => m.asks),
    ...all.filter((m) => !m.asks && waits(m)),
    ...all.filter((m) => !waits(m)),
  ];
}

function messageRow(source: CareerSource, message: Message): MessageRow {
  const { career, api } = source;
  const { from, title, text, choices } = api.viewMessage(career, message);
  return {
    id: message.id,
    from,
    title,
    text,
    when: dates(message.week, 0, message.week, 0),
    read: message.read || isPast(source, message),
    asks: choices.length > 0 && message.answer === null,
    choices,
    answer: choices.find(({ id }) => id === message.answer)?.label ?? null,
    event: eventOf(message.cause),
  };
}

/** Whether it only told of a match that has long been played. */
function isPast(source: CareerSource, { cause }: Message): boolean {
  if (cause.type !== "draw") return false;
  const { season, week } = source.career.world;
  const plan = planIn(source, cause.event);
  if (plan === null) return true;
  const last = plan.week + (plan.rounds.at(-1)?.week ?? 0);
  return plan.season < season || last < week;
}

function eventOf(cause: MessageCause): EventId | null {
  return "event" in cause ? cause.event : null;
}

/** What a free slot can be used for, with what it would bring this week. */
export interface UseRow {
  readonly id: string;
  readonly activity: Activity;
  readonly name: string;
  readonly text: string;
  /** What it costs or brings beside the attributes: "Freshness −6". */
  readonly also: string;
  readonly ok: boolean;
}

export function usesOf({ career, api }: CareerSource): readonly UseRow[] {
  const activities: readonly Activity[] = [
    ...DRILLS.map((drill) => ({ do: "train", drill }) as const),
    { do: "work" },
    { do: "rest" },
  ];
  return activities.map((activity) => {
    const preview = api.previewSlot(career, activity);
    return {
      id: activity.do === "train" ? activity.drill : activity.do,
      activity,
      name: activityText(activity).what,
      text: preview.ok ? gainsText(preview.gains) || moneyText(preview) : "You gave up the job.",
      also: freshText(preview.freshness),
      ok: preview.ok,
    };
  });
}

function moneyText({ money: pay }: SlotPreview): string {
  return pay === 0 ? "Nothing but rest" : signedMoney(pay);
}

function freshText(freshness: number): string {
  const n = Math.round(freshness);
  return n === 0 ? "" : `Freshness ${signed(n)}`;
}

/** `Steadiness +0.6, Nerve +0.1`, the most first. */
export function gainsText(gains: Gains): string {
  return ATTRIBUTES.map((id) => ({ id, by: gains[id] ?? 0 }))
    .filter(({ by }) => by >= 0.05)
    .sort((a, b) => b.by - a.by)
    .map(({ id, by }) => `${ATTRIBUTE_TEXTS[id].name} +${by.toFixed(1)}`)
    .join(", ");
}

/** The strip over every screen: who the player is and where they stand. */
export interface StripView {
  readonly name: string;
  readonly nickname: string;
  readonly about: string;
  readonly place: string;
  readonly placeLabel: string;
  readonly move: Move | null;
  readonly balance: string;
}

export function stripOf(source: CareerSource): StripView {
  const { career } = source;
  const person = playerIn(source);
  const hasCard = person.card !== null;
  const place = placeIn(source, hasCard ? "world" : "challenge");
  const [before, after] = career.lastWeek?.place ?? [null, null];
  return {
    name: fullName(person),
    nickname: person.nickname,
    about: `${countryName(person.country)}, ${person.age}`,
    place: place === null ? "–" : ordinal(place),
    placeLabel: hasCard ? "World Ranking" : "Challenge Series",
    move: hasCard ? moveOf(before, after) : null,
    balance: money(career.money.account),
  };
}
