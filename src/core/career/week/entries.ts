import { CareerError, type EventPreview } from "../api";
import type { TourApi } from "../tour/api";
import { groupOf, planOf, weekIndex } from "../tour/calendar";
import type { EntryRoute, EventId, EventPlan } from "../tour/types";
import type { Career } from "../types";
import {
  comingEvents,
  costOf,
  eventDays,
  hasSlotsFor,
  INVITED,
  playedWith,
  schoolCost,
  totalOf,
} from "./events";
import { tell } from "./messages";
import { canPay, pay, receive } from "./money";
import { playerOf } from "./self";
import { FRESHNESS } from "./training";

/** Entering events and leaving them again, by hand, by invitation and by the standing plan. */

/** How far ahead the standing plan enters events, in weeks. */
const PLAN_AHEAD = 4;
/** Weeks between two messages that say the money is short. */
const SHORT_EVERY = 13;
/** Nobody has saved anything yet in the first weeks, and nobody has to be told. */
const FIRST_WEEKS = 6;
/** From this week on the standing plan leaves the money for the School alone. */
const SAVE_FROM = 26;

const nowOf = ({ world }: Career): number => weekIndex(world.season, world.week);
const startOf = (plan: EventPlan): number => weekIndex(plan.season, plan.week);

export function previewEvent(tour: TourApi, career: Career, event: EventId): EventPreview {
  const plan = planOf(event);
  const { world, week, belongings } = career;
  const entry = tour.checkEntry(world, event);
  const route: EntryRoute = entry.ok ? entry.route : "field";
  const entered = entry.ok && entry.entered;
  const cost = costOf(career, plan, route);
  const total = totalOf(cost);
  const together = playedWith(plan, route);
  const alone = { ...world, entries: [] };
  const late = startOf(plan) - nowOf(career);
  const why = ((): EventPreview["why"] => {
    if (!entry.ok || late < 0 || (late === 0 && week.stage === "playing")) return "entry";
    if (entered) return null;
    if (!hasSlotsFor(tour, career, together)) return "slots";
    return canPay(career, total) ? null : "money";
  })();
  return {
    plan,
    entry,
    cost,
    total,
    slots: eventDays(tour, alone, plan.season, plan.week, together).length,
    freshness:
      FRESHNESS.travel[belongings.travel] + Math.ceil(plan.rounds.length / 2) * FRESHNESS.match,
    ok: why === null && !entered,
    why,
  };
}

/** Enters an event that can be entered, and pays for it. */
export function enter(tour: TourApi, career: Career, event: EventId): Career {
  const { ok, why, total } = previewEvent(tour, career, event);
  if (!ok) throw new CareerError(`${event} can't be entered: ${why ?? "it is already"}`);
  const paid = total === 0 ? career : pay(career, "event", total, event);
  return {
    ...paid,
    world: tour.enterEvent(career.world, event),
    week: { ...paid.week, booked: [...paid.week.booked, { event, paid: total }] },
  };
}

/** Whether an entered event can still be left: before anything of it was played or travelled to. */
function canLeave(career: Career, event: EventId): boolean {
  const { world, week } = career;
  const plans = playedWith(planOf(event)).filter((p) => world.entries.includes(p.id));
  const from = nowOf(career) + (week.stage === "plan" ? 0 : 1);
  return plans.length > 0 && plans.every((p) => startOf(p) >= from);
}

/** Leaves an event, with the money back. */
export function leave(tour: TourApi, career: Career, event: EventId): Career {
  if (!canLeave(career, event)) throw new CareerError(`${event} can't be left any more`);
  const { week } = career;
  const booking = week.booked.find((b) => together(b.event, event));
  const left = {
    ...career,
    world: tour.leaveEvent(career.world, event),
    week: { ...week, booked: week.booked.filter((b) => b !== booking) },
  };
  return booking === undefined ? left : receive(left, "refund", booking.paid, booking.event);
}

/** Whether two events are entered and left as one. */
export function together(a: EventId, b: EventId): boolean {
  if (a === b) return true;
  const [x, y] = [planOf(a), planOf(b)];
  return x.season === y.season && groupOf(x) !== null && groupOf(x) === groupOf(y);
}

/** Enters an event the player is invited to, and leaves smaller ones that are in its way. */
export function accept(tour: TourApi, career: Career, event: EventId): Career {
  const plan = planOf(event);
  const weeks = new Set(playedWith(plan).map((p) => p.week));
  const inTheWay = career.world.entries
    .map(planOf)
    .filter((p) => p.season === plan.season && weeks.has(p.week))
    .filter((p) => !INVITED.has(p.kind) && p.kind !== "qualifier")
    .sort((a, b) => a.winner - b.winner);
  let next = career;
  for (const other of inTheWay) {
    if (previewEvent(tour, next, event).ok) break;
    if (canLeave(next, other.id)) next = leave(tour, next, other.id);
  }
  // The place may be gone. Then nothing was worth leaving for it.
  return previewEvent(tour, next, event).ok ? enter(tour, next, event) : career;
}

/** Whether the standing plan goes to the Qualifying School. */
export function schoolPlanned({ plan }: Career): boolean {
  return plan.enter.includes("school-first");
}

/** Enters what the standing plan asks for, the soonest first, and says so when the money is short. */
export function enterPlanned(tour: TourApi, career: Career): Career {
  const { world, plan } = career;
  if (plan.enter.length === 0) return career;
  const school = schoolPlanned(career);
  const saving = school && world.week >= SAVE_FROM && playerOf(career).card === null;
  let next = career;
  for (const event of comingEvents(career, PLAN_AHEAD)) {
    if (!plan.enter.includes(event.kind) && !(school && groupOf(event) === "school")) continue;
    if (next.world.entries.includes(event.id)) continue;
    const { ok, why, total } = previewEvent(tour, next, event.id);
    // Money that is put aside for the School isn't there for anything else.
    const kept = saving && groupOf(event) !== "school" && total > 0 ? schoolCost(next) : 0;
    if (kept > 0 && !canPay(next, total + kept)) continue;
    if (ok) next = enter(tour, next, event.id);
    else if (why === "money" && !saidShort(next)) {
      next = tell(next, { type: "short-of-money", event: event.id, cost: total });
    }
  }
  return next;
}

/** Whether the inbox has said lately that the money is short. */
function saidShort(career: Career): boolean {
  if (career.world.season === 1 && career.world.week <= FIRST_WEEKS) return true;
  return career.messages.some(
    ({ cause, season, week }) =>
      cause.type === "short-of-money" && nowOf(career) - weekIndex(season, week) < SHORT_EVERY,
  );
}
