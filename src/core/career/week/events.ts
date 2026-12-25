import { CareerError } from "../api";
import type { TourApi } from "../tour/api";
import { calendar, daysOf, groupOf, planOf, WEEKS, weekIndex } from "../tour/calendar";
import type { EntryRoute, EventId, EventKind, EventPlan } from "../tour/types";
import { type Booking, type Career, SLOTS, type Travel } from "../types";
import type { World } from "../world/types";
import { travelCosts } from "./shop";

/** What an event takes from the player's week and account. */

/** The Circuit's own big events. It invites to them, and pays the trip. */
export const INVITED: ReadonlySet<EventKind> = new Set<EventKind>([
  "world",
  "groups",
  "seaside",
  "double-in",
  "continental-finals",
  "floor-finals",
  "open-draw",
  "winter-masters",
  "thursday",
  "thursday-final",
]);

/** What the standing plan enters once there is a card. */
export const TOUR_KINDS: readonly EventKind[] = [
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
];

/**
 * The event that is entered with this ID: for a qualifier, the one it leads to. Throws a `CareerError`
 * for an ID no event has.
 */
export function eventOf(event: EventId): EventPlan {
  let plan: EventPlan;
  try {
    plan = planOf(event);
  } catch {
    throw new CareerError(`there is no event ${event}`);
  }
  return plan.feeds === undefined ? plan : planOf(plan.feeds);
}

/** The most slots one event takes of a week, however many days it lasts. */
const MOST_SLOTS = 4;

/** The days of a week, from 0 for Monday, that an event takes as slots. */
function slotDays(plan: EventPlan, season: number, week: number): readonly number[] {
  if (plan.season !== season) return [];
  return daysOf(plan)
    .filter((day) => Math.floor(day / 7) === week)
    .map((day) => day % 7)
    .slice(0, MOST_SLOTS);
}

/** Everything somebody plays who enters `plan` this way, the days it is entered with included. */
export function playedWith(plan: EventPlan, route: EntryRoute = "field"): readonly EventPlan[] {
  const group = groupOf(plan);
  return calendar(plan.season).filter(
    (p) =>
      p.id === plan.id ||
      (group !== null && groupOf(p) === group) ||
      (route === "qualifier" && p.feeds === plan.id),
  );
}

/** Whether the player is still in an event that is being played. */
function stillIn(world: World, event: EventId): boolean {
  const draw = world.running.find((d) => d.id === event);
  if (draw === undefined) return true;
  const { playerId } = world;
  const round = draw.rounds.at(-1);
  // In a table or a team night nobody is out before it ends.
  if (round === undefined || round.kind === "group" || round.kind === "team") return true;
  return round.matches.some(
    ({ a, b, result }) =>
      (a === playerId && (result === null || result.score[0] > result.score[1])) ||
      (b === playerId && (result === null || result.score[1] > result.score[0])),
  );
}

export interface EventDay {
  readonly event: EventId;
  readonly day: number;
}

/** The days the player's events take of a week, one slot each, in their order. */
export function eventDays(
  tour: TourApi,
  world: World,
  season: number,
  week: number,
  more: readonly EventPlan[] = [],
): readonly EventDay[] {
  const entered = world.entries
    .filter((id) => planOf(id).season === season && stillIn(world, id))
    .flatMap((id) => {
      const plan = planOf(id);
      if (groupOf(plan) !== null) return [plan];
      // An entry doesn't say how the player gets in. Until it begins, the tour does.
      const entry = tour.checkEntry(world, id);
      return playedWith(plan, entry.ok ? entry.route : "field");
    });
  const plans = [...entered, ...more.filter((p) => entered.every((e) => e.id !== p.id))];
  const days = new Map<number, EventId>();
  for (const plan of plans) {
    for (const day of slotDays(plan, season, week)) if (!days.has(day)) days.set(day, plan.id);
  }
  return [...days].map(([day, event]) => ({ event, day })).sort((a, b) => a.day - b.day);
}

/** Whether `more` fit into the weeks they are played in, beside what is entered and done already. */
export function hasSlotsFor(
  tour: TourApi,
  { world, week, drill }: Career,
  more: readonly EventPlan[],
): boolean {
  // Events come last, so a slot that is taken takes those before it too. A drill has its own already.
  const taken = [...week.done, ...(drill === null ? [] : [drill])];
  const used = Math.max(0, ...taken.map((d) => d.slot + 1));
  const weeks = new Map(
    more.flatMap((p) =>
      p.rounds.map((r) => [`${p.season}:${p.week + r.week}`, [p.season, p.week + r.week] as const]),
    ),
  );
  return [...weeks.values()].every(([s, w]) => {
    const now = s === world.season && w === world.week;
    return eventDays(tour, world, s, w, more).length <= SLOTS - (now ? used : 0);
  });
}

export interface EventCost {
  readonly entry: number;
  readonly travel: number;
  readonly hotel: number;
}

const FREE: EventCost = { entry: 0, travel: 0, hotel: 0 };

/** What going to an event costs before the way of travelling: the fee, the way, and the nights. */
function baseCost(plan: EventPlan): EventCost {
  if (INVITED.has(plan.kind)) return FREE;
  switch (plan.kind) {
    case "open":
      return {
        entry: plan.size === 128 ? 25 : 15,
        travel: 30 + ((plan.week * 37) % 7) * 10,
        hotel: plan.size === 128 ? 35 : 0,
      };
    case "challenge":
      return { entry: 25, travel: 60, hotel: 40 };
    case "next":
      return { entry: 20, travel: 50, hotel: 40 };
    case "school-first":
    case "school-final":
      return { entry: 475, travel: 100, hotel: 245 };
    case "floor":
      return { entry: 0, travel: 110, hotel: 75 };
    case "continental":
      return { entry: 0, travel: 260, hotel: 240 };
    default:
      return FREE;
  }
}

/** Playing for a place: the Circuit pays the rest for whoever gets through. */
const QUALIFIER_COST: EventCost = { entry: 0, travel: 90, hotel: 70 };

/** Another booking of the same trip: the same kind of event in the same week. */
export function sameTrip(booked: readonly Booking[], plan: EventPlan): readonly Booking[] {
  return booked.filter(({ event }) => {
    const other = planOf(event);
    return (
      other.id !== plan.id &&
      other.kind === plan.kind &&
      other.season === plan.season &&
      other.week === plan.week
    );
  });
}

/** How the player would get to an event: as the trip is booked, or as they travel now. */
export function wayTo({ week, belongings }: Career, plan: EventPlan): Travel {
  return sameTrip(week.booked, plan)[0]?.way ?? belongings.travel;
}

/**
 * What entering `plan` costs the player now, and what its way costs on its own. A second event of the
 * same trip only costs its nights, and events that are entered together are paid once.
 */
export function costOf(
  career: Career,
  plan: EventPlan,
  route: EntryRoute,
): EventCost & { readonly alone: number } {
  const factor = travelCosts({ travel: wayTo(career, plan) });
  const base = route === "qualifier" && groupOf(plan) === null ? QUALIFIER_COST : baseCost(plan);
  const alone = Math.round(base.travel * factor);
  return {
    entry: base.entry,
    travel: sameTrip(career.week.booked, plan).length > 0 ? 0 : alone,
    hotel: Math.round(base.hotel * factor),
    alone,
  };
}

export function totalOf({ entry, travel, hotel }: EventCost): number {
  return entry + travel + hotel;
}

/** What the next Qualifying School will cost. */
export function schoolCost(career: Career): number {
  const day = calendar(career.world.season).find((p) => p.kind === "school-first");
  return day === undefined ? 0 : totalOf(costOf(career, day, "field"));
}

/** Events that start within the next `weeks`, this one included, and only while they can be entered. */
export function comingEvents({ world, week }: Career, weeks: number): readonly EventPlan[] {
  const now = weekIndex(world.season, world.week);
  const seasons = world.week + weeks > WEEKS ? [world.season, world.season + 1] : [world.season];
  return seasons.flatMap(calendar).filter((p) => {
    const ahead = weekIndex(p.season, p.week) - now;
    return ahead >= (week.stage === "plan" ? 0 : 1) && ahead < weeks;
  });
}
