import { livingById } from "../world/find";
import { NEXT_SERIES_AGE } from "../world/people";
import type { Person, World } from "../world/types";
import { calendar, daysOf, groupOf, planOf } from "./calendar";
import { fieldOf, qualifierOf, schoolExempt } from "./fields";
import type { EntryCheck, EntryRoute, EventId, EventPlan, NoEntry } from "./types";

/**
 * What the player enters. An entry is kept by the event's own ID. Its qualifier, if they need it,
 * comes with it. The days of the School are entered together, and so are the nights of the
 * invitational.
 */

const no = (why: NoEntry): EntryCheck => ({ ok: false, why });

/** The event itself for its qualifier: entering one means the other. */
function targetOf(event: EventId): EventPlan {
  const plan = planOf(event);
  return plan.feeds === undefined ? plan : planOf(plan.feeds);
}

function qualifierPlan(plan: EventPlan): EventPlan | null {
  const id = qualifierOf(plan);
  return calendar(plan.season).find((p) => p.id === id) ?? null;
}

/** Whether an event has begun, or is over. */
function hasBegun(world: World, plan: EventPlan): boolean {
  if (plan.season !== world.season) return plan.season < world.season;
  if (plan.week !== world.week) return plan.week < world.week;
  const isIt = ({ id }: { readonly id: EventId }): boolean => id === plan.id;
  return world.running.some(isIt) || world.results.some(isIt);
}

/** The events that are entered with this one and haven't begun, itself included. */
function together(world: World, plan: EventPlan): readonly EventPlan[] {
  const group = groupOf(plan);
  if (group === null) return [plan];
  return calendar(plan.season).filter((p) => groupOf(p) === group && !hasBegun(world, p));
}

/** The days an entry takes, with those of its qualifier. */
function daysTaken(plan: EventPlan): readonly number[] {
  const qualifier = qualifierPlan(plan);
  return qualifier === null ? daysOf(plan) : [...daysOf(qualifier), ...daysOf(plan)];
}

/** Whether something the player has entered, or is still in, is on the same days. */
function clashes(world: World, plan: EventPlan): boolean {
  const days = new Set(daysTaken(plan));
  const group = groupOf(plan);
  return world.entries.some((id) => {
    const other = planOf(id);
    if (id === plan.id || other.season !== plan.season) return false;
    if (group !== null && groupOf(other) === group) return false;
    return daysTaken(other).some((day) => days.has(day));
  });
}

/** The rules of an event about who may enter at all, before any ranking. */
function barred(world: World, plan: EventPlan, player: Person): NoEntry | null {
  switch (plan.kind) {
    case "next":
      if (player.age > NEXT_SERIES_AGE) return "too-old";
      return player.card === null ? null : "has-card";
    case "school-first":
      if (player.card !== null) return "has-card";
      return schoolExempt(world, plan.season).has(player.id) ? "skips-this" : null;
    case "pub":
    case "open":
    case "challenge":
    case "school-final":
      return player.card === null ? null : "has-card";
    default:
      return null;
  }
}

/** How the player would come into an event if it began now, or null if not at all. */
function routeInto(world: World, plan: EventPlan, player: Person): EntryRoute | null {
  if (plan.kind === "school-first") return "field";
  const entered = { ...world, entries: [...world.entries.filter((id) => id !== plan.id), plan.id] };
  if (plan.kind === "school-final") return schoolRoute(entered, plan, player);
  if (fieldOf(entered, plan).players.includes(player.id)) {
    const qualifier = qualifierPlan(plan);
    // Before the qualifier, a place in the field may only be there because nobody has won it yet.
    if (qualifier === null || hasBegun(world, qualifier)) return "field";
    return fieldOf(entered, qualifier).players.includes(player.id) ? "qualifier" : "field";
  }
  const qualifier = qualifierPlan(plan);
  if (qualifier === null || hasBegun(world, qualifier)) return null;
  return fieldOf(entered, qualifier).players.includes(player.id) ? "qualifier" : null;
}

/** The School's final stage: for some at once, for the others through its first stage. */
function schoolRoute(world: World, plan: EventPlan, player: Person): EntryRoute | null {
  if (schoolExempt(world, plan.season).has(player.id)) return "field";
  const first = calendar(plan.season).find((p) => p.kind === "school-first");
  if (first !== undefined && !hasBegun(world, first)) return "qualifier";
  return fieldOf(world, plan).players.includes(player.id) ? "field" : null;
}

/** Whether the player can enter an event, as things stand now. */
export function checkEntry(world: World, event: EventId): EntryCheck {
  const plan = targetOf(event);
  const player = world.playerId === null ? undefined : livingById(world.people).get(world.playerId);
  if (player === undefined) return no("no-player");
  if (hasBegun(world, plan)) return no("started");
  // Nobody can say yet who plays in two years.
  if (plan.season > world.season + 1) return no("not-qualified");
  const why = barred(world, plan, player);
  if (why !== null) return no(why);
  if (clashes(world, plan)) return no("same-days");
  const route = routeInto(world, plan, player);
  if (route !== null) return { ok: true, route, entered: world.entries.includes(plan.id) };
  if (groupOf(plan) === "thursday") return no("not-invited");
  return no(player.card === null ? "needs-card" : "not-qualified");
}

/**
 * Enters the player into an event, and with it into its qualifier, or into the whole School or
 * invitational. Throws if they can't enter (`checkEntry`).
 */
export function enterEvent(world: World, event: EventId): World {
  const check = checkEntry(world, event);
  if (!check.ok) throw new Error(`the player can't enter ${event}: ${check.why}`);
  if (check.entered) return world;
  const plan = targetOf(event);
  const skips = plan.kind === "school-final" && check.route === "field";
  const added = together(world, plan)
    .filter((p) => !(skips && p.kind === "school-first"))
    .map((p) => p.id);
  return { ...world, entries: [...new Set([...world.entries, ...added])] };
}

/** Takes the player out of an event that hasn't begun, and out of all that was entered with it. */
export function leaveEvent(world: World, event: EventId): World {
  const plan = targetOf(event);
  const qualifier = qualifierPlan(plan);
  if (hasBegun(world, plan) || (qualifier !== null && hasBegun(world, qualifier))) {
    throw new Error(`${event} has begun`);
  }
  const gone = new Set(together(world, plan).map((p) => p.id));
  return { ...world, entries: world.entries.filter((id) => !gone.has(id)) };
}

/** Everything the player could enter in the coming weeks of this season, as things stand now. */
export function openEntries(world: World, weeks: number): readonly EventPlan[] {
  return calendar(world.season).filter(
    (plan) =>
      plan.feeds === undefined &&
      plan.week >= world.week &&
      plan.week < world.week + weeks &&
      checkEntry(world, plan.id).ok,
  );
}
