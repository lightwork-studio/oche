import {
  DataError,
  readBoolean,
  readChoice,
  readList,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../../plain";
import { LENGTH_SIZES } from "../match/format";
import { readMatchSnapshot, restoreMatch } from "../match/save";
import { readShape } from "../match/setup";
import { readTally } from "../match/tally";
import { ATTRIBUTES, type Attribute, readAttributes } from "../player/attributes";
import { MOST_PLAYED_LEGS, type PlayedLeg } from "../player/form";
import { DIFFICULTIES, MAX_FORM } from "../player/hand";
import { calendar, planOf, weekIndex } from "../tour/calendar";
import type { EventId, EventKind } from "../tour/types";
import {
  type Activity,
  type Belongings,
  type Bests,
  type Booking,
  CAREER_VERSION,
  type Career,
  type CareerOptions,
  type Coach,
  type Contract,
  DRILLS,
  type DrillBest,
  type DrillInPlay,
  type DrillResult,
  type EventMoney,
  type EventReport,
  type Gains,
  GEAR_PARTS,
  type GearId,
  type GearPart,
  type GoalKind,
  type MatchInPlay,
  type MatchLine,
  type MatchNumbers,
  type Meeting,
  type Message,
  type MessageCause,
  type Money,
  type MoneyKind,
  type MoneyLine,
  type PastEvent,
  type Plan,
  type PlayerLook,
  ROOMS,
  type SeasonRecord,
  type SeasonResult,
  type SeasonSoFar,
  type SeasonStats,
  SLOTS,
  type SlotDone,
  type Staff,
  TRAINING_SPEEDS,
  TRAVEL,
  type WeekInPlay,
  type WeekReport,
} from "../types";
import { KEPT_EVENTS, KEPT_SEASONS } from "../week/matches";
import { matchSeed } from "../week/oche";
import { gearOf } from "../week/shop";
import { readWorld } from "../world/save";
import type { World } from "../world/types";

/**
 * A career from data of unknown shape: every field is checked for what it may be, and then what ties
 * the parts together, such as the match at the board to the match the tour waits for. The world checks
 * itself (`world/save.ts`).
 */

type Read<T> = (value: unknown, path: string) => T;

/** Every season has the same events. */
const EVENTS = calendar(1).length;
/** What can be entered, and left again: this season's events and the next one's. */
const ENTERED = 2 * EVENTS;

const EVENT_KINDS: readonly EventKind[] = [
  "pub",
  "open",
  "challenge",
  "next",
  "school-first",
  "school-final",
  "floor",
  "continental",
  "winter-masters",
  "open-draw",
  "seaside",
  "double-in",
  "continental-finals",
  "groups",
  "floor-finals",
  "world",
  "thursday",
  "thursday-final",
  "qualifier",
];
const MONEY_KINDS: readonly MoneyKind[] = [
  "prize",
  "tax",
  "work",
  "sponsor",
  "bonus",
  "living",
  "event",
  "refund",
  "gear",
  "coach",
  "room",
  "physio",
  "debt",
];
const GOALS: readonly GoalKind[] = ["matches-won", "quarter-finals", "ranking-place"];

const whole =
  (min: number, max = Number.MAX_SAFE_INTEGER): Read<number> =>
  (v, p) =>
    readNumber(v, p, { min, max, integer: true });
const between =
  (min: number, max: number): Read<number> =>
  (v, p) =>
    readNumber(v, p, { min, max });
const count = whole(0);
const pounds = whole(-1e12, 1e12);
const season = whole(1, 1000);
const week = whole(1, 52);
const average = between(0, 180);
const text =
  (maxLength = 200): Read<string> =>
  (v, p) =>
    readString(v, p, { maxLength });
const maybe =
  <T>(read: Read<T>): Read<T | null> =>
  (v, p) =>
    readNullable(v, p, read);
const list =
  <T>(read: Read<T>, max?: number): Read<readonly T[]> =>
  (v, p) =>
    readList(v, p, read, max);
const pair =
  <T>(read: Read<T>): Read<readonly [T, T]> =>
  (v, p) => {
    const [a, b, ...more] = readList(v, p, read, 2);
    if (a === undefined || b === undefined || more.length > 0)
      throw new DataError(`${p} must be two`);
    return [a, b];
  };
const choice =
  <T extends string>(options: readonly T[]): Read<T> =>
  (v, p) =>
    readChoice(v, p, options);

/** An object whose every field is read by its own reader. */
function fields<T extends object>(readers: { readonly [K in keyof T]-?: Read<T[K]> }): Read<T> {
  const names = Object.keys(readers) as (keyof T & string)[];
  return (value, path) => {
    const o = readObject(value, path, names);
    const entries = names.map((k) => [k, readers[k](o[k], `${path}.${k}`)]);
    return Object.fromEntries(entries) as T;
  };
}

/** The ID of an event some season has. */
const event: Read<EventId> = (value, path) => {
  const id = readString(value, path, { maxLength: 60 });
  try {
    return planOf(id).id;
  } catch {
    throw new DataError(`${path} isn't an event: ${id}`);
  }
};

/** Numbers by names, any of which may be missing. */
function some<K extends string>(names: readonly K[], read: Read<number>) {
  return (value: unknown, path: string): Partial<Record<K, number>> => {
    const o = readObject(value, path, [], names);
    const sums: Partial<Record<K, number>> = {};
    for (const k of names) if (o[k] !== undefined) sums[k] = read(o[k], `${path}.${k}`);
    return sums;
  };
}

const gains: Read<Gains> = some<Attribute>(ATTRIBUTES, between(-99, 99));

const activity: Read<Activity> = (value, path) => {
  const { do: what } = readObject(value, path, ["do"], ["drill"]);
  const kind = readChoice(what, `${path}.do`, ["train", "work", "rest"]);
  if (kind !== "train") {
    readObject(value, path, ["do"]);
    return { do: kind };
  }
  const o = readObject(value, path, ["do", "drill"]);
  return { do: "train", drill: readChoice(o.drill, `${path}.drill`, DRILLS) };
};

const slots: Read<readonly Activity[]> = (value, path) => {
  const all = readList(value, path, activity, SLOTS);
  if (all.length !== SLOTS) throw new DataError(`${path} must have ${SLOTS} slots`);
  return all;
};

const kinds: Read<readonly EventKind[]> = (value, path) => {
  const all = readList(value, path, choice(EVENT_KINDS), EVENT_KINDS.length);
  if (new Set(all).size !== all.length) throw new DataError(`${path} has a kind twice`);
  return all;
};

export const readPlan = fields<Plan>({
  standing: slots,
  thisWeek: maybe(slots),
  enter: kinds,
});

const slotDone = fields<SlotDone>({
  slot: whole(0, SLOTS - 1),
  activity,
  factor: between(0.8, 1.5),
  gains,
});

const form = between(-MAX_FORM, MAX_FORM);
const freshness = between(0, 100);

const weekInPlay = fields<WeekInPlay>({
  stage: choice(["plan", "playing"]),
  done: list(slotDone, SLOTS),
  booked: list(
    fields<Booking>({
      event,
      paid: count,
      travel: count,
      way: choice(TRAVEL),
      shares: readBoolean,
    }),
    ENTERED,
  ),
  opened: fields({ attributes: readAttributes, freshness, form }),
});

/** Also for what somebody fills in, so no career begins that couldn't be loaded again. */
export const readLook = fields<PlayerLook>({
  face: text(500),
  shirt: text(40),
  walkOn: text(40),
  hand: choice(["right", "left"]),
});

export const readOptions = fields<CareerOptions>({
  difficulty: choice(DIFFICULTIES),
  size: choice(LENGTH_SIZES),
  training: choice(TRAINING_SPEEDS),
});

const moneyLine: Read<MoneyLine> = (value, path) => {
  const o = readObject(value, path, ["season", "week", "kind", "amount"], ["event"]);
  return {
    season: season(o.season, `${path}.season`),
    week: week(o.week, `${path}.week`),
    kind: readChoice(o.kind, `${path}.kind`, MONEY_KINDS),
    amount: pounds(o.amount, `${path}.amount`),
    ...(o.event === undefined ? {} : { event: event(o.event, `${path}.event`) }),
  };
};

const money = fields<Money>({
  account: count,
  debt: count,
  lines: list(moneyLine, 1000),
  season: some(MONEY_KINDS, pounds),
});

const gear: Read<GearId> = (value, path) => {
  const id = readString(value, path, { maxLength: 60 });
  if (gearOf(id) === undefined) throw new DataError(`${path} isn't gear: ${id}`);
  return id;
};

const worn: Read<Belongings["gear"]> = (value, path) => {
  const o = readObject(value, path, GEAR_PARTS);
  const of = (part: GearPart): GearId => {
    const id = gear(o[part], `${path}.${part}`);
    if (gearOf(id)?.part !== part) throw new DataError(`${path}.${part} can't be ${id}`);
    return id;
  };
  return { weight: of("weight"), grip: of("grip"), length: of("length"), flight: of("flight") };
};

const staff = {
  room: choice(ROOMS),
  coach: maybe(
    fields<Coach>({
      level: (v, p) => whole(1, 3)(v, p) as Coach["level"],
      attribute: choice(ATTRIBUTES),
    }),
  ),
  physio: readBoolean,
};

const belongings = fields<Belongings>({
  job: readBoolean,
  gear: worn,
  owned: list(text(60), 200),
  travel: choice(TRAVEL),
  ...staff,
  next: maybe(fields<Staff>(staff)),
});

const contract = fields<Contract>({
  id: count,
  sponsor: text(),
  monthly: count,
  goal: fields<Contract["goal"]>({ kind: choice(GOALS), target: whole(1) }),
  bonus: count,
  progress: count,
  reached: readBoolean,
  paid: readBoolean,
  weeks: count,
  runs: whole(1, 1000),
});

const pressure = between(0, 1);
const playedLeg = fields<PlayedLeg>({
  tally: readTally,
  leftAt: maybe(whole(2, 1001)),
  attributes: readAttributes,
  shape: readShape,
  pressure: fields<PlayedLeg["pressure"]>({ scoring: pressure, finishing: pressure }),
});

const match = fields<MatchInPlay>({
  event,
  round: count,
  opponent: count,
  snapshot: readMatchSnapshot,
});

export const readNotes = list(readNumber as Read<number>, 2000);

/** What a drill hands in. A quality outside 0 to 1 counts as the nearest there is. */
export const readDrillResult = fields<DrillResult>({
  score: readNumber as Read<number>,
  quality: readNumber as Read<number>,
});

const drill = fields<DrillInPlay>({
  slot: whole(0, SLOTS - 1),
  drill: choice(DRILLS),
  seed: text(500),
  notes: readNotes,
});

const matchLine = fields<Omit<MatchLine, "numbers">>({
  season,
  week,
  event,
  kind: choice(EVENT_KINDS),
  round: text(60),
  opponent: count,
  won: readBoolean,
  score: pair(count),
  average,
  theirAverage: average,
  s180: count,
  highestFinish: maybe(whole(2, 170)),
  simulated: readBoolean,
});

const numbers = pair(
  fields<MatchNumbers>({
    average,
    firstNine: between(0, 180),
    doubles: count,
    doublesHit: count,
    s180: count,
    highestFinish: maybe(whole(2, 170)),
  }),
);

/** A match with both players' numbers. */
const detailedLine: Read<MatchLine> = (value, path) => {
  if (typeof value !== "object" || value === null || !("numbers" in value)) {
    return matchLine(value, path);
  }
  const { numbers: thrown, ...line } = value;
  return { ...matchLine(line, path), numbers: numbers(thrown, `${path}.numbers`) };
};

const place = maybe(whole(1, 10_000));

const eventMoney = fields<EventMoney>({ paid: count, prize: count, tax: count });

const eventReport: Read<EventReport> = (value, path) => {
  const o = readObject(value, path, ["event", "matches", "place", "over"], ["money"]);
  return {
    event: event(o.event, `${path}.event`),
    matches: list(detailedLine, 100)(o.matches, `${path}.matches`),
    place: pair(place)(o.place, `${path}.place`),
    over: readBoolean(o.over, `${path}.over`),
    ...(o.money === undefined ? {} : { money: eventMoney(o.money, `${path}.money`) }),
  };
};

const pastEvent: Read<PastEvent> = (value, path) => {
  const o = readObject(value, path, ["event", "over", "round", "won"], ["place", "money"]);
  return {
    event: event(o.event, `${path}.event`),
    over: readBoolean(o.over, `${path}.over`),
    round: text(60)(o.round, `${path}.round`),
    won: readBoolean(o.won, `${path}.won`),
    ...(o.place === undefined ? {} : { place: pair(place)(o.place, `${path}.place`) }),
    ...(o.money === undefined ? {} : { money: eventMoney(o.money, `${path}.money`) }),
  };
};

const weekReport = fields<WeekReport>({
  season,
  week,
  done: list(slotDone, SLOTS),
  gains,
  freshness: pair(freshness),
  form: pair(form),
  money: list(moneyLine, 1000),
  matches: list(matchLine, 100),
  place: pair(place),
});

const bests = fields<Bests>({
  highestFinish: maybe(whole(2, 170)),
  bestLeg: maybe(whole(1)),
  bestAverage: maybe(average),
  most180s: maybe(count),
  place,
  drills: list(
    fields<DrillBest>({ drill: choice(DRILLS), score: readNumber as Read<number>, season, week }),
    DRILLS.length,
  ),
});

const seasonResult = fields<SeasonResult>({
  event,
  kind: choice(EVENT_KINDS),
  round: text(60),
  left: whole(0, 20),
});

const seasonSoFar = fields<SeasonSoFar>({
  won: count,
  lost: count,
  stats: fields<SeasonStats>({
    legs: count,
    darts: count,
    points: count,
    doubles: count,
    doublesHit: count,
    s180: count,
    s140: count,
    s100: count,
  }),
  prize: count,
  titles: list(event, EVENTS),
  results: list(seasonResult, 100),
});

const seasonRecord = fields<SeasonRecord>({
  season,
  age: between(0, 150),
  difficulty: choice(DIFFICULTIES),
  won: count,
  lost: count,
  average,
  finishing: maybe(between(0, 1)),
  s180: count,
  overall: between(0, 99),
  place,
  card: readBoolean,
  prize: count,
  account: count,
  titles: list(event, EVENTS),
  best: maybe(seasonResult),
});

/** The fields of each cause but its type. */
const CAUSES: {
  readonly [T in MessageCause["type"]]: {
    readonly [K in Exclude<keyof Extract<MessageCause, { type: T }>, "type">]-?: Read<
      Extract<MessageCause, { type: T }>[K]
    >;
  };
} = {
  welcome: {},
  draw: { event, round: text(60), opponent: count },
  invitation: { event },
  "school-ahead": { cost: count },
  school: { event },
  "opens-ready": { event },
  "short-of-money": { event, cost: count, account: count },
  "in-debt": { debt: whole(1) },
  "card-won": { until: season },
  "card-kept": { until: season, place },
  "card-lost": { place },
  "ranking-mark": { mark: whole(1), place: whole(1) },
  title: { event },
  "sponsor-offer": { offer: contract },
  "sponsor-goal": { sponsor: text(), bonus: count },
  "sponsor-over": { sponsor: text(), reached: readBoolean },
  job: { why: choice(["card", "money"]) },
  "gave-up": { what: choice(["coach", "room", "physio"]) },
  lapsed: { events: list(event, ENTERED), refund: count },
  "first-180": { event },
  "season-over": { season },
};
const CAUSE_TYPES = Object.keys(CAUSES) as MessageCause["type"][];

const cause: Read<MessageCause> = (value, path) => {
  const { type } = Object(value) as { type?: unknown };
  const known = readChoice(type, `${path}.type`, CAUSE_TYPES);
  const rest: Readonly<Record<string, Read<unknown>>> = CAUSES[known];
  return fields<Record<string, unknown>>({ type: text(), ...rest })(
    value,
    path,
  ) as unknown as MessageCause;
};

const message = fields<Message>({
  id: whole(1),
  season,
  week,
  cause,
  read: readBoolean,
  answer: maybe(text(60)),
});

const world: Read<World> = (value, path) => {
  const found = readWorld(value);
  if (found === null) throw new DataError(`${path} is damaged`);
  return found;
};

const always = fields<Omit<Career, "noOpensUntil">>({
  version: (v, p) => {
    if (v !== CAREER_VERSION) throw new DataError(`${p} must be ${CAREER_VERSION}`);
    return CAREER_VERSION;
  },
  step: count,
  world,
  look: readLook,
  attributes: readAttributes,
  freshness,
  form,
  options: readOptions,
  money,
  plan: readPlan,
  declined: list(event, ENTERED),
  week: weekInPlay,
  lastWeek: maybe(weekReport),
  belongings,
  contracts: list(contract, 20),
  playedLegs: list(playedLeg, MOST_PLAYED_LEGS),
  match: maybe(match),
  drill: maybe(drill),
  messages: list(message, 1000),
  nextMessage: whole(1),
  matches: list(matchLine, 2000),
  events: list(eventReport, KEPT_EVENTS),
  past: list(pastEvent, (KEPT_SEASONS + 1) * EVENTS),
  meetings: list(fields<Meeting>({ person: count, won: count, lost: count }), 100_000),
  bests,
  season: seasonSoFar,
  history: list(seasonRecord, 1000),
});

const career: Read<Career> = (value, path) => {
  if (typeof value !== "object" || value === null || !("noOpensUntil" in value)) {
    return always(value, path);
  }
  const { noOpensUntil, ...rest } = value;
  return { ...always(rest, path), noOpensUntil: count(noOpensUntil, `${path}.noOpensUntil`) };
};

/** Reads a career, and checks that its parts belong together. Throws a `RangeError` where they don't. */
export function readCareer(value: unknown): Career {
  const read = career(value, "career");
  assertWhole(read);
  return read;
}

/** Throws for a career whose parts are fine one by one and can't be the same career's. */
export function assertWhole(c: Career): void {
  const { world: w } = c;
  const must = (fits: boolean, what: string): void => {
    if (!fits) throw new DataError(`the career doesn't fit together: ${what}`);
  };
  must(w.playerId !== null, "it has no player");
  const people = new Map(w.people.map((p) => [p.id, p]));
  must(people.get(w.playerId ?? -1)?.retired === null, "its player has stopped");
  must(
    [
      ...c.meetings.map((m) => m.person),
      ...[...c.matches, ...(c.lastWeek?.matches ?? []), ...c.events.flatMap((e) => e.matches)].map(
        (m) => m.opponent,
      ),
      ...c.messages.flatMap(({ cause: of }) => (of.type === "draw" ? [of.opponent] : [])),
    ].every((id) => people.has(id)),
    "it names somebody who isn't in its world",
  );
  must(c.money.debt === 0 || c.money.account === 0, "something is owed while there is money");
  const now = weekIndex(w.season, w.week);

  must(new Set(c.week.done.map((d) => d.slot)).size === c.week.done.length, "a slot is done twice");
  must(w.due === null || c.week.stage === "playing", "a match is due before the week began");
  for (const { event: id } of c.week.booked) {
    must(planOf(id).season <= w.season + 1, "an event is booked too far ahead");
  }
  if (c.lastWeek !== null) {
    const { season: s, week: at } = c.lastWeek;
    must(weekIndex(s, at) === now - 1, "the last week isn't the one before this");
  }
  if (c.drill !== null) {
    const { slot } = c.drill;
    must(c.week.stage === "plan" && c.week.done.every((d) => d.slot !== slot), "the drill is over");
  }
  must(
    c.matches.every((m) => m.season === w.season && m.week <= w.week),
    "a match isn't of this season",
  );
  must(
    c.season.won + c.season.lost === c.matches.length,
    "the season has more matches than were played",
  );
  must(
    c.events.every((e) => e.matches.length > 0 && e.matches.every((m) => m.event === e.event)),
    "a match is in another event's report",
  );
  const reported = [...c.events, ...c.past].map((e) => e.event);
  must(new Set(reported).size === reported.length, "an event is reported twice");
  must(
    c.past.every(({ event: id }) => {
      const ago = w.season - planOf(id).season;
      return ago >= 0 && ago <= KEPT_SEASONS;
    }),
    "an event is from a season that isn't kept",
  );
  must(
    c.history.every((h, i) => h.season === i + 1) && c.history.length === w.season - 1,
    "a season is missing",
  );
  must(
    c.messages.every((m, i) => m.id < c.nextMessage && m.id > (c.messages[i - 1]?.id ?? 0)),
    "the messages are out of order",
  );
  if (c.match !== null) {
    const { event: id, round, opponent, snapshot } = c.match;
    const { due } = w;
    must(
      due !== null && due.event === id && due.round === round && due.opponent === opponent,
      "the match at the board isn't the one that is due",
    );
    must(snapshot.rng.seed === matchSeed(c), "the match at the board is another one's");
    must(restoreMatch(snapshot).match.score.winner === null, "the match at the board is over");
  }
}
