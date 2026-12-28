import { overallOf } from "../player/attributes";
import type { TourApi } from "../tour/api";
import { groupOf, planOf, weekIndex } from "../tour/calendar";
import type { EventId, EventKind, EventPlan } from "../tour/types";
import {
  type Activity,
  type Career,
  type Contract,
  type SeasonRecord,
  type SeasonSoFar,
  SLOTS,
  type SlotDone,
  type WeekSlot,
} from "../types";
import { personOf } from "../world/find";
import { round2, round3 } from "../world/people";
import type { Card, World } from "../world/types";
import {
  askAboutOpens,
  bookingOf,
  enterPlanned,
  lapsed,
  previewEvent,
  rebooked,
  saidShort,
  schoolPlanned,
  together,
  wasLeft,
} from "./entries";
import { comingEvents, eventDays, INVITED, playedWith, schoolCost, TOUR_KINDS } from "./events";
import { averageOf, closed, finishingOf, NO_STATS, rewarded } from "./matches";
import { askForJob, tell } from "./messages";
import { canPay, charge, DAY_WAGE, earn, LIVING, receive } from "./money";
import { formOf, idOf, known, learnerOf, placeOf, playerOf, rankOf } from "./self";
import { giveUp, nextStaff, stays, weeklyCosts } from "./shop";
import { MONTH, offerFor, progressed } from "./sponsors";
import {
  addGains,
  clampFreshness,
  DRILL_TRAINS,
  FRESHNESS,
  freshnessOf,
  gainsBetween,
  gainsFrom,
} from "./training";

/**
 * What a week does. In the stage `plan` its slots wait. `beginWeek` does them, the tour plays, and
 * `endWeek` pays, counts and opens the next one.
 */

export const EMPTY_SEASON: SeasonSoFar = Object.freeze({
  won: 0,
  lost: 0,
  stats: NO_STATS,
  prize: 0,
  titles: [],
  results: [],
});

/** Marks in the World Ranking worth a message. */
const MARKS = [1, 4, 8, 16, 32, 64] as const;
/** How far ahead invitations come, in weeks. */
const INVITED_AHEAD = 5;
/** The week the School writes what it will cost. */
const SCHOOL_WRITES = 40;
/** The week it asks whether the player comes. It begins in week 1. */
const SCHOOL_ASKS = 50;
/** With this much in the account the boss asks whether the job is still needed. */
const ENOUGH = 6_000;

// --- Slots ------------------------------------------------------------------------------------------

/** The week's five slots. What is done stays where it was done, and events come last. */
export function weekSlots(tour: TourApi, career: Career): readonly WeekSlot[] {
  const { world, plan, week, belongings } = career;
  const days = eventDays(tour, world, world.season, world.week).slice(0, SLOTS);
  const free = SLOTS - days.length;
  const planned = plan.thisWeek ?? plan.standing;
  return Array.from({ length: SLOTS }, (_, slot): WeekSlot => {
    const done = week.done.find((d) => d.slot === slot) ?? null;
    const day = days[slot - free];
    if (done === null && day !== undefined) return { kind: "event", slot, event: day.event };
    const wanted = done?.activity ?? planned[slot] ?? { do: "rest" };
    // Without a job a day at work is a day off.
    const activity: Activity =
      done === null && wanted.do === "work" && !belongings.job ? { do: "rest" } : wanted;
    return { kind: "activity", slot, activity, done };
  });
}

/**
 * How fresh the player is on the morning of `slot`, one of the week's `slots`: after what is done or planned
 * on the days before it. A drill can be played before those days have come, and is trained as on its own day.
 */
export function freshnessOn(
  { week, freshness }: Pick<Career, "week" | "freshness">,
  slots: readonly WeekSlot[],
  slot: number,
): number {
  let fresh = week.done.length === 0 ? freshness : week.opened.freshness;
  for (const s of slots) {
    if (s.kind === "activity" && s.slot < slot) {
      fresh = clampFreshness(fresh + freshnessOf(s.activity));
    }
  }
  return fresh;
}

/** Does the activity of a slot, `factor` times for a drill that was played, and as `fresh` as on that day. */
export function doSlot(
  career: Career,
  slot: number,
  activity: Activity,
  factor = 1,
  fresh = career.freshness,
): Career {
  let next = career;
  let gains: SlotDone["gains"] = {};
  if (activity.do === "train") {
    const learner = { ...learnerOf(career), freshness: fresh };
    gains = gainsFrom(learner, DRILL_TRAINS[activity.drill], factor);
    next = { ...next, attributes: addGains(career.attributes, gains) };
    if (activity.drill === "practice-match") next = { ...next, form: formOf(next.form + 0.3) };
  }
  if (activity.do === "work") next = receive(next, "work", DAY_WAGE);
  return {
    ...next,
    freshness: clampFreshness(next.freshness + freshnessOf(activity)),
    week: { ...next.week, done: [...next.week.done, { slot, activity, factor, gains }] },
  };
}

/**
 * The week's own work, and the way to its events.
 *
 * The days are done in their order, from how the player was as the week opened. Drills that were played
 * before their day had come are done again with them, by the factor they were played to. So all a week
 * brings hangs on its days as they are now, and on how well its drills went. When a drill was played, and
 * what the other days or the job were at that moment, changes nothing.
 */
export function beginWeek(tour: TourApi, career: Career): Career {
  const { week } = career;
  let next: Career =
    week.done.length === 0 ? career : { ...career, ...week.opened, week: { ...week, done: [] } };
  for (const s of weekSlots(tour, career)) {
    if (s.kind === "activity") next = doSlot(next, s.slot, s.activity, s.done?.factor);
  }
  const { world, belongings } = next;
  // One trip for each kind of event, the way it was booked.
  const trips = new Map(
    eventDays(tour, world, world.season, world.week).map(({ event }) => {
      return [planOf(event).kind, bookingOf(next, event)?.way ?? belongings.travel] as const;
    }),
  );
  trips.delete("pub");
  const tired = [...trips.values()].reduce((sum, way) => sum + FRESHNESS.travel[way], 0);
  return known(tour, {
    ...next,
    freshness: clampFreshness(next.freshness + tired),
    week: { ...next.week, stage: "playing" },
  });
}

// --- What the world did -----------------------------------------------------------------------------

/** Events that are only news the first time somebody wins one. */
const SMALL: ReadonlySet<EventKind> = new Set<EventKind>([
  "open",
  "challenge",
  "next",
  "school-first",
  "thursday",
]);

function hasWon({ season, history }: Career, kind: EventKind): boolean {
  const titles = [...season.titles, ...history.flatMap((h) => h.titles)];
  return titles.some((id) => planOf(id).kind === kind);
}

/**
 * The career with `world` in place of its own: the player's prize money, titles and card with it. Every
 * world the tour has played on goes through here, so that what lapsed is paid back and cleared at once.
 */
export function settled(tour: TourApi, career: Career, world: World): Career {
  const id = idOf(world);
  const before = new Set(career.world.results.map((r) => r.id));
  // What it brings belongs to the week that was played, also when the world is in the next already.
  const { season, week } = career.world;
  let next: Career = { ...career, world: { ...world, season, week } };
  for (const result of world.results) {
    if (before.has(result.id)) continue;
    const prize = result.payments.reduce((sum, [who, n]) => (who === id ? sum + n : sum), 0);
    if (prize > 0) {
      const { tax: before = 0 } = next.money.season;
      next = earn(next, "prize", prize, result.id);
      const tax = before - (next.money.season.tax ?? 0);
      next = {
        ...next,
        season: { ...next.season, prize: next.season.prize + prize },
        events: rewarded(next.events, result.id, { prize, tax }),
      };
    }
    if (result.winner === id) {
      const small = SMALL.has(result.kind) && hasWon(next, result.kind);
      next = { ...next, season: { ...next.season, titles: [...next.season.titles, result.id] } };
      if (!small) next = tell(next, { type: "title", event: result.id });
    }
  }
  const ended = new Set(world.results.map((r) => r.id));
  next = { ...next, events: closed(next.events, ended, placeOf(tour, world)) };
  const [had, has] = [personOf(career.world, id).card, personOf(world, id).card];
  const last = placeOf(tour, career.world) ?? career.lastWeek?.place[1] ?? null;
  next = { ...next, week: { ...next.week, booked: rebooked(career, world) } };
  return {
    ...lapsed(cardNews(next, had, has, last), world.lapsed),
    world: tour.clearLapsed(world),
  };
}

function cardNews(career: Career, had: Card | null, has: Card | null, place: number | null) {
  const { plan } = career;
  if (has === null) {
    if (had === null) return career;
    const kept = plan.enter.filter((k) => !TOUR_KINDS.includes(k));
    const enter = [...new Set([...kept, "pub", "open"] as const)];
    return tell({ ...career, plan: { ...plan, enter } }, { type: "card-lost", place });
  }
  if (had === null || had.since !== has.since) {
    const won = tell(career, { type: "card-won", until: has.until });
    return askForJob(won, "card");
  }
  if (has.until === had.until) return career;
  const { seasons } = playerOf(career);
  const line = seasons.find((s) => s.season === career.world.season);
  return tell(career, { type: "card-kept", until: has.until, place: line?.place ?? place });
}

// --- The end of a week ------------------------------------------------------------------------------

/** Pays and counts the week that is over, and opens the next, which `career.world` is in already. */
export function endWeek(tour: TourApi, career: Career, finished: Pick<World, "season" | "week">) {
  const { world, lastWeek } = career;
  const { season, week } = finished;
  const place = placeOf(tour, world);
  let next: Career = { ...career, world: { ...world, season, week } };
  next = payContracts(next, place);
  next = charge(next, "living", LIVING);
  for (const { what, amount } of weeklyCosts(next.belongings)) {
    const { belongings } = next;
    const short = !canPay(next, amount);
    next = charge(next, what, amount);
    if (!short) continue;
    next = { ...next, belongings: giveUp(belongings, what) };
    if (stays(belongings, what)) next = tell(next, { type: "gave-up", what });
  }
  // The one who was paid for this week.
  const physio = career.belongings.physio ? FRESHNESS.physio : 0;
  next = { ...next, belongings: nextStaff(next.belongings) };
  next = rankingNews(next, rankOf(tour, world));
  next = {
    ...next,
    freshness: clampFreshness(next.freshness + FRESHNESS.week + physio),
    form: formOf(next.form * 0.93),
    plan: { ...next.plan, thisWeek: null },
  };
  const { opened, done } = next.week;
  next = {
    ...next,
    lastWeek: {
      season,
      week,
      done,
      gains: gainsBetween(opened.attributes, next.attributes),
      freshness: [opened.freshness, next.freshness],
      form: [opened.form, next.form],
      money: next.money.lines.filter((l) => l.season === season && l.week === week),
      matches: next.matches.filter((m) => m.week === week),
      place: [lastWeek?.place[1] ?? null, place],
    },
  };
  if (world.season !== season) next = endSeason({ ...next, world }, season);
  next = {
    ...next,
    world,
    declined: next.declined.filter((id) => begins(id) >= weekIndex(world.season, world.week)),
    week: {
      stage: "plan",
      done: [],
      booked: next.week.booked.filter((b) => world.entries.some((e) => together(e, b.event))),
      opened: { attributes: next.attributes, freshness: next.freshness, form: next.form },
    },
  };
  return openWeek(tour, known(tour, next));
}

function begins(event: EventId): number {
  const { season, week } = planOf(event);
  return weekIndex(season, week);
}

function payContracts(career: Career, place: number | null): Career {
  let next = career;
  const running: Contract[] = [];
  for (const contract of career.contracts) {
    const { paid, ...now } = progressed(contract, { place });
    const c: Contract = { ...now, weeks: now.weeks + 1, paid: now.reached };
    const { sponsor, bonus, reached } = c;
    if (c.weeks % MONTH === 0) next = earn(next, "sponsor", c.monthly);
    if (reached && !paid) {
      next = tell(earn(next, "bonus", bonus), { type: "sponsor-goal", sponsor, bonus });
    }
    if (c.weeks >= c.runs) next = tell(next, { type: "sponsor-over", sponsor, reached });
    else running.push(c);
  }
  return { ...next, contracts: running };
}

function rankingNews(career: Career, rank: ReturnType<typeof rankOf>): Career {
  // A new card stands among those on £0. That is no place anybody has reached.
  if (rank === null || rank.money === 0) return career;
  const { place } = rank;
  const best = career.bests.place ?? Number.POSITIVE_INFINITY;
  if (place >= best) return career;
  const next = { ...career, bests: { ...career.bests, place } };
  const mark = MARKS.find((m) => place <= m);
  return mark === undefined || best <= mark
    ? next
    : tell(next, { type: "ranking-mark", mark, place });
}

function endSeason(career: Career, season: number): Career {
  const { season: s, attributes, options, money, history } = career;
  const { seasons, age, card } = playerOf(career);
  const finishing = finishingOf(s.stats);
  const record: SeasonRecord = {
    season,
    // They have had their birthday by now.
    age: age - 1,
    difficulty: options.difficulty,
    won: s.won,
    lost: s.lost,
    average: round2(averageOf(s.stats)),
    finishing: finishing === null ? null : round3(finishing),
    s180: s.stats.s180,
    overall: round2(overallOf(attributes)),
    place: seasons.find((l) => l.season === season)?.place ?? null,
    card: card !== null,
    prize: s.prize,
    account: money.account,
    titles: s.titles,
    best: s.results[0] ?? null,
  };
  const next = tell(
    {
      ...withoutForgotten(career),
      history: [...history, record],
      season: EMPTY_SEASON,
      matches: [],
      money: { ...money, season: {} },
    },
    { type: "season-over", season },
  );
  return money.account >= ENOUGH ? askForJob(next, "money") : next;
}

/** Without what names people the world has forgotten: it lets go of them some time after they stop. */
function withoutForgotten(career: Career): Career {
  const known = new Set(career.world.people.map((p) => p.id));
  return {
    ...career,
    meetings: career.meetings.filter((m) => known.has(m.person)),
    lastWeek: career.lastWeek && {
      ...career.lastWeek,
      matches: career.lastWeek.matches.filter((m) => known.has(m.opponent)),
    },
    events: career.events.filter((e) => e.matches.every((m) => known.has(m.opponent))),
    messages: career.messages.filter(
      ({ cause }) => cause.type !== "draw" || known.has(cause.opponent),
    ),
  };
}

/** What a new week brings before anything is played: invitations, offers, the plan's entries. */
function openWeek(tour: TourApi, career: Career): Career {
  const { week } = career.world;
  const card = playerOf(career).card !== null;
  let next = career;
  for (const plan of comingEvents(next, INVITED_AHEAD)) {
    if (isInvited(tour, next, plan)) next = tell(next, { type: "invitation", event: plan.id });
  }
  if (!card && week === SCHOOL_WRITES) {
    next = tell(next, { type: "school-ahead", cost: schoolCost(next) });
  }
  if (!card && week === SCHOOL_ASKS && !schoolPlanned(next)) {
    const day = comingEvents(next, 5).find(
      (p) => groupOf(p) === "school" && !wasLeft(next, p.id) && previewEvent(tour, next, p.id).ok,
    );
    if (day !== undefined) next = tell(next, { type: "school", event: day.id });
  }
  const offer = offerFor(next, placeOf(tour, next.world), next.nextMessage);
  if (offer !== null) next = tell(next, { type: "sponsor-offer", offer });
  next = askAboutOpens(tour, enterPlanned(tour, next));
  const { debt } = next.money;
  return debt > 0 && !saidShort(next) ? tell(next, { type: "in-debt", debt }) : next;
}

/** Whether to ask the player to an event: they have a place, never took it and weren't asked. */
function isInvited(tour: TourApi, career: Career, plan: EventPlan): boolean {
  const { messages, world } = career;
  if (!INVITED.has(plan.kind) || career.plan.enter.includes(plan.kind)) return false;
  // The nights of a series are one invitation.
  const ids = new Set<EventId>(playedWith(plan).map((p) => p.id));
  if (messages.some(({ cause }) => cause.type === "invitation" && ids.has(cause.event))) {
    return false;
  }
  if (world.entries.includes(plan.id) || wasLeft(career, plan.id)) return false;
  // Smaller events on the same days can be left for it (`accept`).
  const entry = tour.checkEntry({ ...world, entries: [] }, plan.id);
  return entry.ok && entry.route === "field";
}
