import {
  CareerError,
  type EmptyBreak,
  type EventPreview,
  type LeavePreview,
  type OpenTip,
} from "../api";
import { DIFFICULTY_TABLE } from "../player/hand";
import type { TourApi } from "../tour/api";
import { calendar, groupOf, planOf, weekIndex } from "../tour/calendar";
import type { EntryRoute, EventId, EventPlan, NoLeave } from "../tour/types";
import type { Booking, Career, Message } from "../types";
import type { World } from "../world/types";
import {
  comingEvents,
  costOf,
  eventDays,
  eventOf,
  hasSlotsFor,
  INVITED,
  playedWith,
  sameTrip,
  schoolCost,
  totalOf,
  wayTo,
} from "./events";
import { tell } from "./messages";
import { canPay, pay, receive } from "./money";
import { playerOf, strengthNow } from "./self";
import { FRESHNESS } from "./training";

/** Entering events and leaving them again, by hand, by invitation and by the standing plan. */

/** How far ahead the standing plan enters events, in weeks. */
export const PLAN_AHEAD = 4;
/** Weeks between two messages that say the money is short. */
const SHORT_EVERY = 13;
/** Nobody has saved anything yet in the first weeks, and nobody has to be told. */
const FIRST_WEEKS = 6;
/** From this week on the standing plan leaves the money for the School alone. */
export const SAVE_FROM = 26;

const nowOf = ({ world }: Career): number => weekIndex(world.season, world.week);
const firstDay = (plan: EventPlan): number => plan.rounds[0]?.day ?? 0;
const startOf = (plan: EventPlan): number => weekIndex(plan.season, plan.week);
const byStart = (a: EventPlan, b: EventPlan): number =>
  startOf(a) - startOf(b) || firstDay(a) - firstDay(b);

export function previewEvent(tour: TourApi, career: Career, event: EventId): EventPreview {
  const plan = eventOf(event);
  const { world, week } = career;
  const entry = tour.checkEntry(world, plan.id);
  const route: EntryRoute = entry.ok ? entry.route : "field";
  const entered = entry.ok && entry.entered;
  const { alone: _, ...cost } = costOf(career, plan, route);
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
      FRESHNESS.travel[wayTo(career, plan)] + Math.ceil(plan.rounds.length / 2) * FRESHNESS.match,
    ok: why === null && !entered,
    why,
  };
}

/** Enters an event that can be entered, and pays for it. It is booked under its own ID. */
export function enter(tour: TourApi, career: Career, event: EventId): Career {
  const { ok, why, total, plan, entry } = previewEvent(tour, career, event);
  if (!ok || !entry.ok) {
    throw new CareerError(`${event} can't be entered: ${why ?? "it is already"}`);
  }
  const paid = total === 0 ? career : pay(career, "event", total, plan.id);
  const world = tour.enterEvent(career.world, plan.id);
  const [first = plan] = world.entries
    .filter((id) => !career.world.entries.includes(id))
    .map(planOf)
    .sort(byStart);
  const booking: Booking = {
    event: first.id,
    paid: total,
    travel: costOf(career, plan, entry.route).alone,
    way: wayTo(career, plan),
    shares: sameTrip(career.week.booked, plan).length > 0,
  };
  return {
    ...paid,
    world,
    declined: career.declined.filter((id) => !together(id, plan.id)),
    week: { ...paid.week, booked: [...paid.week.booked, booking] },
  };
}

/** Why an event can't be left, or null when it can. */
function stuckIn(tour: TourApi, career: Career, plan: EventPlan): NoLeave | null {
  const check = tour.checkLeave(career.world, plan.id);
  if (!check.ok) return check.why;
  // In the week itself they are on the way to it, and its slots are gone.
  return setOut(career, plan) ? "started" : null;
}

/** Whether the player has set out for an event: its week has come and isn't only planned any more. */
function setOut({ world, week }: Career, plan: EventPlan): boolean {
  const ahead = startOf(plan) - weekIndex(world.season, world.week);
  return ahead < 0 || (ahead === 0 && week.stage === "playing");
}

/** What is booked for an event the player is in, or null: a qualifier goes with the event it leads to. */
export function bookingOf({ week }: Career, event: EventId): Booking | null {
  const { id } = eventOf(event);
  return week.booked.find((b) => together(b.event, id)) ?? null;
}

/** The bookings without `plan`'s, and what that gives back: what all of them together cost less. */
function unbooked(career: Career, plan: EventPlan): readonly [readonly Booking[], number] {
  const { booked } = career.week;
  const booking = booked.find((b) => together(b.event, plan.id));
  if (booking === undefined) return [booked, 0];
  const rest = booked.filter((b) => b !== booking);
  if (booking.shares) return [rest, booking.paid];
  // Somebody has to pay the way of those who go all the same.
  const heir = sameTrip(rest, planOf(booking.event))[0];
  const way = heir === undefined ? 0 : Math.min(booking.paid, heir.travel);
  return [
    rest.map((b) => (b === heir ? { ...b, paid: b.paid + way, shares: false } : b)),
    booking.paid - way,
  ];
}

/** `unbooked` for an event the player leaves. What was booked for a School that has begun is gone. */
function given(career: Career, plan: EventPlan): readonly [readonly Booking[], number] {
  const [rest, refund] = unbooked(career, plan);
  const booking = career.week.booked.find((b) => together(b.event, plan.id));
  return [rest, booking !== undefined && setOut(career, planOf(booking.event)) ? 0 : refund];
}

export function previewLeave(tour: TourApi, career: Career, event: EventId): LeavePreview {
  const plan = eventOf(event);
  const why = stuckIn(tour, career, plan);
  return { ok: why === null, refund: why === null ? given(career, plan)[1] : 0, why };
}

/** Leaves an event, with the money back that the others don't need. */
export function leave(tour: TourApi, career: Career, event: EventId): Career {
  const plan = eventOf(event);
  const why = stuckIn(tour, career, plan);
  if (why !== null) throw new CareerError(`${event} can't be left: ${why}`);
  const [booked, refund] = given(career, plan);
  const left = {
    ...career,
    world: tour.leaveEvent(career.world, plan.id),
    declined: [...career.declined, plan.id],
    week: { ...career.week, booked },
  };
  return refund === 0 ? left : receive(left, "refund", refund, plan.id);
}

/**
 * The bookings once the tour has gone on to `world`. Who skips the School's first stage after all has it
 * booked under the first day of the final stage from then on: it is what the fee is for, and it hasn't
 * begun.
 */
export function rebooked(career: Career, { entries }: World): readonly Booking[] {
  return career.week.booked.map((booking) => {
    const { event } = booking;
    // What isn't entered any more and has begun was played.
    if (entries.includes(event) || startOf(planOf(event)) <= nowOf(career)) return booking;
    const [next] = entries
      .filter((id) => together(id, event))
      .map(planOf)
      .sort(byStart);
    return next === undefined ? booking : { ...booking, event: next.id };
  });
}

/**
 * Pays back what was booked for the entries that have lapsed (`World.lapsed`), and says so. That can be
 * in the very week of the event, when it begins without the player. Nothing comes back for the School's
 * last days when its first ones gave the card.
 */
export function lapsed(career: Career, entries: readonly EventId[]): Career {
  const gone = career.week.booked.map((b) => b.event).filter((id) => entries.includes(id));
  if (gone.length === 0) return career;
  let next = career;
  let refund = 0;
  for (const event of gone) {
    const [booked, back] = unbooked(next, planOf(event));
    next = { ...next, week: { ...next.week, booked } };
    next = receive(next, "refund", back, event);
    refund += back;
  }
  return tell(next, { type: "lapsed", events: gone, refund });
}

/** Whether two events are entered and left as one. */
export function together(a: EventId, b: EventId): boolean {
  if (a === b) return true;
  const [x, y] = [planOf(a), planOf(b)];
  return x.season === y.season && groupOf(x) !== null && groupOf(x) === groupOf(y);
}

/** Whether the player has left an event again, or what is entered with it. */
export function wasLeft({ declined }: Career, event: EventId): boolean {
  return declined.some((id) => together(id, event));
}

/** Enters an event the player is invited to, and leaves smaller ones that are in its way. */
export function accept(tour: TourApi, career: Career, event: EventId): Career {
  const plan = eventOf(event);
  const weeks = new Set(playedWith(plan).map((p) => p.week));
  const inTheWay = career.world.entries
    .map(planOf)
    .filter((p) => p.season === plan.season && weeks.has(p.week))
    .filter((p) => !INVITED.has(p.kind) && p.kind !== "qualifier")
    .sort((a, b) => a.winner - b.winner);
  let next = career;
  for (const other of inTheWay) {
    if (previewEvent(tour, next, event).ok) break;
    if (stuckIn(tour, next, other) === null) next = leave(tour, next, other.id);
  }
  // The place may be gone. Then nothing was worth leaving for it.
  return previewEvent(tour, next, event).ok ? enter(tour, next, event) : career;
}

/** Whether the standing plan goes to the Card School. */
export function schoolPlanned({ plan }: Career): boolean {
  return plan.enter.includes("school-first");
}

/** Whether the standing plan is for an event, and the player hasn't left it again. */
function isPlanned(career: Career, event: EventPlan): boolean {
  const school = groupOf(event) === "school" && schoolPlanned(career);
  return (school || career.plan.enter.includes(event.kind)) && !wasLeft(career, event.id);
}

/** What the standing plan leaves in the account when it enters an event: what the School costs, late in a year. */
function putAside(career: Career, event: EventPlan): number {
  const saving =
    schoolPlanned(career) && career.world.week >= SAVE_FROM && playerOf(career).card === null;
  return saving && groupOf(event) !== "school" ? schoolCost(career) : 0;
}

/** Enters what the standing plan asks for, the soonest first, and says so when the money is short. */
export function enterPlanned(tour: TourApi, career: Career): Career {
  if (career.plan.enter.length === 0) return career;
  let next = career;
  for (const event of comingEvents(career, PLAN_AHEAD)) {
    if (!isPlanned(career, event) || next.world.entries.includes(event.id)) continue;
    const { ok, why, total } = previewEvent(tour, next, event.id);
    // Money that is put aside for the School isn't there for anything else.
    const kept = total > 0 ? putAside(next, event) : 0;
    if (kept > 0 && !canPay(next, total + kept)) continue;
    if (ok) next = enter(tour, next, event.id);
    else if (why === "money" && !saidShort(next)) {
      const { account } = next.money;
      next = tell(next, { type: "short-of-money", event: event.id, cost: total, account });
    }
  }
  return next;
}

/**
 * The average that wins the first match of an open about one time in three, by the open's size, against
 * opponents as strong as they are. The difficulty changes them, and this with them (`DIFFICULTY_TABLE`).
 * `pnpm sim:careers opens` measures it. The bigger opens draw better people (`tour/fields.ts`).
 */
const OPEN_NEEDS: Readonly<Record<number, number>> = { 32: 48, 64: 54, 128: 61 };

/** The open to point the player to while nothing enters any for them, or null (`CareerApi.openTip`). */
export function openTip(tour: TourApi, career: Career): OpenTip | null {
  const { plan, world } = career;
  if (plan.enter.includes("open") || playerOf(career).card !== null) return null;
  if (world.entries.some((id) => planOf(id).kind === "open")) return null;
  const event = opensAhead(tour, career).find((preview) => preview.ok);
  if (event === undefined) return null;
  const { opponents } = DIFFICULTY_TABLE[career.options.difficulty];
  const needed = opponents * (OPEN_NEEDS[event.plan.size] ?? Number.POSITIVE_INFINITY);
  const justTold = career.messages.some(
    (m) => isAboutOpens(m) && weekIndex(m.season, m.week) === nowOf(career),
  );
  return {
    event,
    ready: strengthNow(career).average >= needed,
    pubRests: pubRests(career),
    justTold,
    asks: !justTold && !saidNo(career) && emptyBreak(tour, career) !== null,
  };
}

/** The opens of the coming weeks that the player hasn't left, the soonest first. */
function opensAhead(tour: TourApi, career: Career): readonly EventPreview[] {
  return comingEvents(career, PLAN_AHEAD)
    .filter((p) => p.kind === "open" && !wasLeft(career, p.id))
    .sort(byStart)
    .map((p) => previewEvent(tour, career, p.id));
}

function pubRests(career: Career): boolean {
  const pub = nextPubNight(career);
  return pub === null || startOf(pub) - nowOf(career) >= PLAN_AHEAD;
}

/** Whether the player has turned the opens down until the pub league is back. */
function saidNo(career: Career): boolean {
  return (career.noOpensUntil ?? 0) > nowOf(career);
}

/** The pub league's break when the player has nothing to play in it, or null (`CareerApi.emptyBreak`). */
export function emptyBreak(tour: TourApi, career: Career): EmptyBreak | null {
  const back = nextPubNight(career);
  if (back === null || !pubRests(career)) return null;
  if (career.world.entries.some((id) => startOf(planOf(id)) < startOf(back))) return null;
  // The standing plan enters an event a few weeks before it only, and leaves out what it can't pay for.
  const planned = comingEvents(career, startOf(back) - nowOf(career)).some((event) => {
    if (!isPlanned(career, event)) return false;
    const { ok, total } = previewEvent(tour, career, event.id);
    return ok && (total === 0 || canPay(career, total + putAside(career, event)));
  });
  if (planned) return null;
  const opens = opensAhead(tour, career);
  const tooDear = opens.some(({ ok }) => ok) ? undefined : opens.find(({ why }) => why === "money");
  return { back, tooDear: tooDear ?? null };
}

/** Remembers that the player plays no opens while the pub league rests. At any other time it changes nothing. */
export function turnDownOpens(career: Career): Career {
  const back = nextPubNight(career);
  return back === null || !pubRests(career) ? career : { ...career, noOpensUntil: startOf(back) };
}

/** The pub league's next night. This week's is one until the week is over. */
export function nextPubNight(career: Career): EventPlan | null {
  const { season } = career.world;
  return (
    [...calendar(season), ...calendar(season + 1)].find(
      (p) => p.kind === "pub" && startOf(p) >= nowOf(career),
    ) ?? null
  );
}

const isAboutOpens = ({ cause }: Message): boolean => cause.type === "opens-ready";

/** Asks once a season whether to enter the opens, when the player is ready for the next one. */
export function askAboutOpens(tour: TourApi, career: Career): Career {
  const { messages, world } = career;
  if (saidNo(career) || messages.some((m) => isAboutOpens(m) && m.season === world.season)) {
    return career;
  }
  const tip = openTip(tour, career);
  if (tip === null || !tip.ready) return career;
  return tell(career, { type: "opens-ready", event: tip.event.plan.id });
}

/** Puts the opens in the standing plan, whatever has become of the one the message was about. */
export function planOpens(tour: TourApi, career: Career): Career {
  const enter = [...new Set([...career.plan.enter, "open"] as const)];
  const next = { ...career, plan: { ...career.plan, enter } };
  return career.week.stage === "plan" ? enterPlanned(tour, next) : next;
}

/** Whether the inbox has said lately that the money is short. */
export function saidShort(career: Career): boolean {
  if (career.world.season === 1 && career.world.week <= FIRST_WEEKS) return true;
  return career.messages.some(
    ({ cause, season, week }) =>
      (cause.type === "short-of-money" || cause.type === "in-debt") &&
      nowOf(career) - weekIndex(season, week) < SHORT_EVERY,
  );
}
