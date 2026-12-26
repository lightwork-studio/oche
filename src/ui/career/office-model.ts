import type { SlotFixed, SlotPreview } from "../../core/career/api";
import { ATTRIBUTE_TEXTS, ATTRIBUTES } from "../../core/career/player/attributes";
import { daysOf, groupOf, weekIndex } from "../../core/career/tour/calendar";
import type { EventId, EventPlan } from "../../core/career/tour/types";
import type {
  Activity,
  Career,
  DrillKind,
  Gains,
  Message,
  MessageCause,
  SeasonSoFar,
  WeekSlot,
} from "../../core/career/types";
import { DRILLS } from "../../core/career/types";
import { FRESHNESS } from "../../core/career/week/training";
import type { Person } from "../../core/career/world/types";
import { countryName } from "./countries";
import { eventName, listName } from "./cuts";
import {
  average,
  dates,
  dayName,
  fullName,
  inSeason,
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
import {
  type CareerSource,
  calendarIn,
  drawIn,
  isDoneWith,
  placeIn,
  planIn,
  playerIn,
} from "./source";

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
  /** Where the button that plays on would stop, or null when there is nothing to play on to. */
  readonly skip: string | null;
  /** The next open to enter, while nothing enters any for the player. */
  readonly tip: TipView | null;
  /** Why there is no open to enter while the pub league rests and there is nothing else to play. */
  readonly tooDear: string | null;
  /** The way to the tour, until the player has had a card. */
  readonly way: WayView | null;
  /** How to change the week, for whoever is new. */
  readonly hint: string | null;
}

/** An open the player could enter, and what they should know before. */
export interface TipView {
  readonly event: EventId;
  readonly name: string;
  readonly price: string;
  /** "In 3 weeks, on 17 March. £65 with the trip." */
  readonly text: string;
  /** How they would do there. */
  readonly chance: string;
  /** What to say over it when it is the next thing to do, or null while it only stands there. */
  readonly asks: string | null;
}

/** The way from the pub to the tour, and how to get on with it. */
export interface WayView {
  readonly steps: readonly { readonly name: string; readonly now: boolean }[];
  readonly text: string;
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
  /** Its drill: to be played at the board, waiting there since it began, or null for neither. */
  readonly drill: "play" | "waits" | null;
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
  "hundred-at-twenty": "Thirty at Twenty",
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
    freshness: weekFreshnessOf(career),
    race: raceOf(source),
    messages,
    unread: messages.filter((m) => !m.read || m.asks).length,
    figures: figuresOf(career.season),
    best: bestOf(source),
    goOn: goOnOf(source, rows),
    skip: skipOf(source),
    tip: tipOf(source),
    tooDear: tooDearOf(source),
    way: wayOf(source),
    hint:
      season === 1 && rows.some(({ free }) => free) ? "Press a line to do something else." : null,
  };
}

export function tipOf({ career, api }: CareerSource): TipView | null {
  const tip = api.openTip(career);
  if (tip === null) return null;
  const { plan, total } = tip.event;
  const weeks =
    weekIndex(plan.season, plan.week) - weekIndex(career.world.season, career.world.week);
  const when = weeks === 0 ? "This week" : weeks === 1 ? "Next week" : `In ${weeks} weeks`;
  const back = api.emptyBreak(career)?.back;
  return {
    event: plan.id,
    name: plan.name,
    price: money(total),
    text: `${when}, ${dayDates(plan)}. ${money(total)} with the trip.`,
    chance: tip.ready
      ? "You could win a match there."
      : "It will be hard: you'd lose your first match there more often than not.",
    asks: tip.asks && back !== undefined ? `The pub league rests until ${dayDates(back)}` : null,
  };
}

/** What the next open costs, in a break of the pub league with nothing to play and no money for one. */
function tooDearOf({ career, api }: CareerSource): string | null {
  const rests = api.emptyBreak(career);
  if (rests === null || rests.tooDear === null) return null;
  const { plan, total } = rests.tooDear;
  return `The pub league rests until ${dayDates(rests.back)}. The next open is the ${plan.name}, but it costs ${money(total)} with the trip. That is more than you have.`;
}

/** The days an event is played on: "17 March", "16–17 March". */
function dayDates({ rounds, week }: EventPlan): string {
  const [first, last] = [rounds[0], rounds.at(-1)];
  return dates(week, first?.day ?? 0, week + (last?.week ?? 0), last?.day ?? 6);
}

function wayOf(source: CareerSource): WayView | null {
  const { career, api, tour } = source;
  if (playerIn(source).card !== null || career.history.some(({ card }) => card)) return null;
  const { season, week } = career.world;
  const isSchool = (plan: EventPlan): boolean => groupOf(plan) === "school";
  // It is in the first two weeks of the year.
  const there =
    week <= 2 &&
    career.world.entries.some((id) => {
      const plan = planIn(source, id);
      return plan !== null && plan.season === season && isSchool(plan);
    });
  const next = tour.calendar(season + 1).find(isSchool);
  const cost = next === undefined ? 0 : api.previewEvent(career, next.id).total;
  return {
    steps: ["Pub", "Card School", "Circuit Card", "The tour"].map((name, i) => ({
      name,
      now: i === (there ? 1 : 0),
    })),
    text: there
      ? "The first stage leads to the final one. There, both finalists of a day win a card, and the points over all its days give out the rest."
      : `The School is in January and costs ${money(cost)}. The best two of the ${eventName("challenge")}, the tour without a card, don't need it.`,
  };
}

/** The average over everything thrown in a season, or null before the first dart. */
export function seasonAverage({ stats }: Pick<SeasonSoFar, "stats">): number | null {
  return stats.darts === 0 ? null : (stats.points / stats.darts) * 3;
}

/**
 * How somebody throws, as the tour knows them. Of a player who hasn't played a match yet that is a guess
 * from their hand, and is said like one.
 */
export function averageText({ career }: CareerSource, person: Person): string {
  const { world, matches, history } = career;
  const isGuess = person.id === world.playerId && matches.length === 0 && history.length === 0;
  return isGuess ? `about ${Math.round(person.average)}` : average(person.average);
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

/**
 * The slots as the week was played. Once somebody is out of an event the career lets go of its days, but
 * the page keeps them: nothing else is done on them any more.
 */
function playedSlots(source: CareerSource, slots: readonly WeekSlot[]): readonly WeekSlot[] {
  if (source.career.week.stage === "plan") return slots;
  const days = eventDays(source);
  let i = 0;
  return slots.map((s): WeekSlot => {
    if (s.kind === "activity" && s.done !== null) return s;
    const event = days[i++] ?? days.at(-1);
    return event === undefined ? s : { kind: "event", slot: s.slot, event };
  });
}

/** The most slots one event takes of a week. */
const MOST_SLOTS = 4;

/** The player's events of this week, one for each day of theirs. */
function eventDays(source: CareerSource): readonly EventId[] {
  const { world, matches } = source.career;
  const you = world.playerId;
  const days = new Map<number, EventId>();
  for (const plan of calendarIn(source)) {
    const yours =
      world.entries.includes(plan.id) ||
      (you !== null && drawIn(source, plan.id)?.field.includes(you) === true) ||
      matches.some((m) => m.event === plan.id);
    if (!yours) continue;
    const mine = daysOf(plan).filter((day) => Math.floor(day / 7) === world.week);
    for (const day of mine.slice(0, MOST_SLOTS)) if (!days.has(day)) days.set(day, plan.id);
  }
  return [...days].sort(([a], [b]) => a - b).map(([, event]) => event);
}

function weekRows(source: CareerSource, planned: readonly WeekSlot[]): readonly WeekRow[] {
  const rows: WeekRow[] = [];
  for (const slot of playedSlots(source, planned)) {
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
        done: plan !== null && isDoneWith(source, plan),
        free: false,
        drill: null,
        event: slot.event,
      });
      continue;
    }
    const { activity, done } = slot;
    const { drill, week } = source.career;
    const waits = drill?.slot === slot.slot;
    const free = done === null && week.stage === "plan" && !waits;
    rows.push({
      slot: slot.slot,
      span: 1,
      kind: activity.do,
      ...activityText(activity),
      ...(waits ? { detail: "Waits at the board" } : {}),
      done: done !== null,
      free,
      // One at a time: the next one can be played when this one is over.
      drill: waits ? "waits" : free && drill === null && activity.do === "train" ? "play" : null,
      event: null,
    });
  }
  return rows;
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

/** With what a week gives back. */
function weekFreshnessOf({ freshness, belongings }: Career): FreshnessView {
  const view = freshnessOf(freshness);
  const back = FRESHNESS.week + (belongings.physio ? FRESHNESS.physio : 0);
  return { ...view, text: `${view.text} Every week gives ${back} back.` };
}

function goOnOf(source: CareerSource, rows: readonly WeekRow[]): GoOn {
  const { career, api } = source;
  const waiting = api.waiting(career);
  switch (waiting.kind) {
    case "match": {
      const due = api.due(career);
      return {
        to: "match",
        label: waiting.atBoard ? "Back to the board" : "To the oche",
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

/** How many weeks the office looks ahead for the next tournament. */
const LOOK_AHEAD = 13;
const skips = new WeakMap<Career, string | null>();

/**
 * Where "Play on" would stop. What a player gets into depends on what the others do until then, so the
 * weeks are played to find out. Null when it is this week, which the way on leads to as well.
 */
function skipOf({ career, api, tour }: CareerSource): string | null {
  if (api.waiting(career).kind !== "week") return null;
  const known = skips.get(career);
  if (known !== undefined) return known;
  const now = weekIndex(career.world.season, career.world.week);
  let next = career;
  let waiting = api.waiting(next);
  // It stops for an open to ask about in the pub league's break, too (`goToNextEvent`).
  const asked = api.openTip(career)?.asks === true;
  let open: string | null = null;
  for (let i = 0; i < LOOK_AHEAD && waiting.kind === "week" && open === null; i++) {
    const before = next;
    next = api.goOn(next);
    waiting = api.waiting(next);
    if (asked || waiting.kind !== "week" || api.openTip(next)?.asks !== true) continue;
    // Where the break had begun already, there was no money for one until now.
    open =
      api.emptyBreak(before) === null ? "The pub league's break" : "The next open you can pay for";
  }
  const { season, week, due } = next.world;
  const weeks = weekIndex(season, week) - now;
  const what =
    due !== null
      ? (tour.calendar(season).find(({ id }) => id === due.event)?.name ?? "Your match")
      : waiting.kind === "message"
        ? "Somebody wants an answer first"
        : open;
  const says =
    weeks === 0
      ? null
      : what === null
        ? `Nothing in the next ${plural(LOOK_AHEAD, "week")}`
        : `${what}, in ${plural(weeks, "week")}`;
  skips.set(career, says);
  return says;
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
    when: inSeason(dates(message.week, 0, message.week, 0), message.season, career.world.season),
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

/** Why a slot can't be used for something, in words. */
const FIXED: Readonly<Record<SlotFixed, string>> = {
  drill: "Its drill waits at the board.",
  tired: "You practised for a later day. The days before it can't get harder now.",
};

/** What a slot can be used for: `slot` of this week, or one of every week. */
export function usesOf({ career, api }: CareerSource, slot?: number): readonly UseRow[] {
  const activities: readonly Activity[] = [
    ...DRILLS.map((drill) => ({ do: "train", drill }) as const),
    { do: "work" },
    { do: "rest" },
  ];
  return activities.map((activity) => {
    const preview = api.previewSlot(career, activity, slot);
    const { ok, fixed } = preview;
    return {
      id: activity.do === "train" ? activity.drill : activity.do,
      activity,
      name: activityText(activity).what,
      text: !ok
        ? "You gave up the job."
        : fixed !== null
          ? FIXED[fixed]
          : gainsText(preview.gains) || moneyText(preview),
      also: freshText(preview.freshness),
      ok: ok && fixed === null,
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

/**
 * `Grouping +2.0, Nerve −4.0`, the most first. What is taken is said like what is given, with as many
 * `places` after the point as asked for, and what is less than those can say is left out.
 */
export function gainsText(gains: Gains, places = 1): string {
  return ATTRIBUTES.map((id) => ({ id, by: gains[id] ?? 0 }))
    .filter(({ by }) => Math.abs(by) >= 0.5 / 10 ** places)
    .sort((a, b) => b.by - a.by)
    .map(
      ({ id, by }) =>
        `${ATTRIBUTE_TEXTS[id].name} ${by < 0 ? "−" : "+"}${Math.abs(by).toFixed(places)}`,
    )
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
  /** What is in the bank, or owed to it. */
  readonly balance: string;
  readonly balanceLabel: string;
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
    place: place === null ? "No place yet" : ordinal(place),
    placeLabel: listName(hasCard ? "world" : "challenge"),
    move: hasCard ? moveOf(before, after) : null,
    balance: money(career.money.debt > 0 ? career.money.debt : career.money.account),
    balanceLabel: career.money.debt > 0 ? "You owe" : "In the bank",
  };
}
