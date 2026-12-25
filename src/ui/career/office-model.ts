import type { EventPlan } from "../../core/career/tour/types";
import {
  average,
  dates,
  dayName,
  money,
  moveOf,
  percent,
  plural,
  shortName,
  weekDates,
} from "./format";
import { type RaceView, raceOf } from "./race-model";
import type { Attribute, CareerSource, Drill, Message, Slot } from "./source";

/** The office: the week, the race, the messages and the season so far, as plain data. */
export interface OfficeView {
  readonly dates: string;
  readonly week: string;
  readonly rows: readonly WeekRow[];
  readonly freshness: FreshnessView;
  readonly race: RaceView | null;
  readonly messages: readonly Message[];
  readonly unread: number;
  readonly figures: readonly Figure[];
  readonly best: string;
  readonly goOn: { readonly label: string; readonly detail: string };
  /** The next tournament the player is entered for, past this week, or null. */
  readonly skip: string | null;
}

/** One line of the week's page. A tournament over several slots is one line as high as they are. */
export interface WeekRow {
  /** The index of its first slot. */
  readonly slot: number;
  readonly span: number;
  readonly kind: Slot["use"]["kind"];
  readonly what: string;
  readonly detail: string;
  readonly done: boolean;
  /** Whether the player can put something else there. */
  readonly free: boolean;
  readonly event: string | null;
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

export const DRILL_NAMES: Readonly<Record<Drill, string>> = {
  clock: "Round the Clock",
  hundred: "A Hundred at Twenty",
  ladder: "The Doubles Ladder",
  "one-two-one": "121",
  pressure: "Pressure Practice",
  "long-breath": "Long Breath",
  practice: "Practice match",
};

export const ATTRIBUTE_NAMES: Readonly<Record<Attribute, string>> = {
  steadiness: "Steadiness",
  rhythm: "Rhythm",
  grouping: "Grouping",
  breath: "Breath",
  finishing: "Finishing",
  nerve: "Nerve",
};

/** What each drill trains. */
export const DRILL_TRAINS: Readonly<Record<Drill, string>> = {
  clock: "Steadiness",
  hundred: "Grouping, rhythm",
  ladder: "Finishing",
  "one-two-one": "Finishing",
  pressure: "Nerve",
  "long-breath": "Breath",
  practice: "A bit of everything, and form",
};

export function officeOf(source: CareerSource): OfficeView | null {
  const { you, week, due } = source;
  if (you === null) return null;
  const rows = weekRows(source, you.slots);
  const { figures } = you;
  const unread = you.messages.filter((m) => !m.read);
  return {
    dates: weekDates(week),
    week: `Season ${source.season}, week ${week}`,
    rows,
    freshness: freshnessOf(you.freshness),
    race: raceOf(source),
    messages: [...unread, ...you.messages.filter((m) => m.read)],
    unread: unread.length,
    figures: [
      { label: "Average", value: figures.won + figures.lost === 0 ? "–" : average(figures.average) },
      { label: "Doubles", value: percent(figures.doubles.hit, figures.doubles.thrown) },
      { label: "180s", value: String(figures.maximums) },
      { label: "Won, lost", value: `${figures.won}–${figures.lost}` },
      {
        label: "Highest finish",
        value: figures.highestFinish === 0 ? "–" : String(figures.highestFinish),
      },
      { label: "Prize money", value: money(figures.earned) },
    ],
    best:
      figures.best === null
        ? "Nothing to write home about yet."
        : `Best: ${figures.best.result}, ${figures.best.event}`,
    goOn: goOnOf(source, rows, due),
    skip: nextEntered(source),
  };
}

function weekRows(source: CareerSource, slots: readonly Slot[]): readonly WeekRow[] {
  const rows: WeekRow[] = [];
  slots.forEach((slot, i) => {
    const { use, done } = slot;
    const last = rows.at(-1);
    if (use.kind === "event" && last?.event === use.event) {
      rows[rows.length - 1] = { ...last, span: last.span + 1, done: last.done && done };
      return;
    }
    const plan = use.kind === "event" ? source.plan(use.event) : null;
    rows.push({ slot: i, span: 1, kind: use.kind, done, ...said(slot, plan) });
  });
  return rows;
}

function said(
  { use, done }: Slot,
  plan: EventPlan | null,
): Pick<WeekRow, "what" | "detail" | "free" | "event"> {
  switch (use.kind) {
    case "event":
      return {
        what: plan?.name ?? "Tournament",
        detail: plan === null ? "" : daysOf(plan),
        free: false,
        event: use.event,
      };
    case "train":
      return { what: DRILL_NAMES[use.drill], detail: "Training", free: !done, event: null };
    case "work":
      return { what: "A day at work", detail: "Work", free: !done, event: null };
    case "rest":
      return { what: "Feet up", detail: "Rest", free: !done, event: null };
  }
}

/** `Friday`, or `Friday to Sunday`. */
export function daysOf({ rounds, week }: EventPlan): string {
  const first = rounds[0];
  const last = rounds.at(-1);
  if (first === undefined || last === undefined) return "";
  if (last.week !== first.week) return dates(week, first.day, week + last.week, last.day);
  return first.day === last.day
    ? dayName(first.day)
    : `${dayName(first.day)} to ${dayName(last.day)}`;
}

/** What the freshness does to the hand (section 2 of the design: under 50 a little, under 25 clearly). */
export function freshnessOf(value: number): FreshnessView {
  if (value < 25) return { value, text: "Worn out. Your hand shows it.", tone: "bad" };
  if (value < 50) return { value, text: "Tired. The hand sways a little more.", tone: "low" };
  return { value, text: value < 75 ? "Fit enough." : "Fresh as paint.", tone: "good" };
}

function goOnOf(
  source: CareerSource,
  rows: readonly WeekRow[],
  due: CareerSource["due"],
): OfficeView["goOn"] {
  if (due !== null) {
    const plan = source.plan(due.event);
    const round = plan?.rounds[due.round]?.name ?? "";
    return {
      label: "To the oche",
      detail: `${plan?.name ?? "Your match"}, ${round.toLowerCase()}: ${shortName(source.person(due.opponent))}`,
    };
  }
  const next = rows.find((row) => !row.done);
  if (next === undefined) return { label: "On to next week", detail: weekDates(source.week + 1) };
  if (next.event === null) return { label: "Start the week", detail: next.what };
  const day = source.plan(next.event)?.rounds[0]?.day;
  return { label: day === undefined ? "Go and play" : `On to ${dayName(day)}`, detail: next.what };
}

/** The next event after this week that the player is entered for. */
function nextEntered(source: CareerSource): string | null {
  const next = source.calendar().find((plan) => {
    if (plan.week <= source.week) return false;
    const check = source.check(plan.id);
    return check.ok && check.entered;
  });
  if (next === undefined) return null;
  const weeks = next.week - source.week;
  return `${next.name}, in ${plural(weeks, "week")}`;
}

/** The strip over every screen: who the player is and where they stand. */
export interface StripView {
  readonly name: string;
  readonly nickname: string;
  readonly about: string;
  readonly place: string;
  readonly placeLabel: string;
  readonly move: { readonly text: string; readonly tone: "up" | "down" | "same" } | null;
  readonly balance: string;
}

export function stripOf(source: CareerSource): StripView | null {
  const { you } = source;
  if (you === null) return null;
  const person = source.person(you.id);
  const list = person.card !== null ? "world" : "challenge";
  const place = source.ranking(list).find((l) => l.person === you.id)?.place ?? null;
  return {
    name: `${person.first} ${person.last}`,
    nickname: person.nickname,
    about: `${person.country}, ${person.age}`,
    place: place === null ? "–" : String(place),
    placeLabel: list === "world" ? "World Ranking" : "Challenge Series",
    move: moveOf(you.placeBefore, place),
    balance: money(you.balance),
  };
}
