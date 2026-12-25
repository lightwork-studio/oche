import { livingById } from "../world/find";
import { NEXT_SERIES_AGE } from "../world/people";
import type { Person, World } from "../world/types";
import { calendar, groupOf, planOf, sameDays, WITHOUT_CARD } from "./calendar";
import { fieldOf, qualifierOf, schoolExempt } from "./fields";
import type {
  EntryCheck,
  EntryRoute,
  EventId,
  EventPlan,
  LeaveCheck,
  NoEntry,
  NoLeave,
} from "./types";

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

/**
 * Whether something the player has entered, or is still in, is on the same days. Qualifiers don't
 * matter here: in the calendar, nothing else is ever on their days.
 */
function clashes(world: World, plan: EventPlan): boolean {
  const group = groupOf(plan);
  return world.entries.some((id) => {
    const other = planOf(id);
    if (id === plan.id) return false;
    if (group !== null && groupOf(other) === group) return false;
    return sameDays(other, plan);
  });
}

/** The rules of an event about who may enter at all, before any ranking. */
function barred(world: World, plan: EventPlan, player: Person): NoEntry | null {
  if (plan.kind === "next" && player.age > NEXT_SERIES_AGE) return "too-old";
  if (WITHOUT_CARD.has(plan.kind) && player.card !== null) return "has-card";
  if (plan.kind !== "school-first") return null;
  return schoolExempt(world, plan.season).has(player.id) ? "skips-this" : null;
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
  // For next season nobody knows yet whether they will still skip the School's first stage. Those
  // who do are taken out of it at the turn of the year.
  const isNow = plan.season === world.season;
  const skips = isNow && plan.kind === "school-final" && check.route === "field";
  const added = together(world, plan)
    .filter((p) => !(skips && p.kind === "school-first"))
    .map((p) => p.id);
  return { ...world, entries: [...new Set([...world.entries, ...added])] };
}

/**
 * The player's entries when they have won or lost a card, or a year has passed: what they may not
 * play any more has lapsed, so that no such event keeps its days.
 */
export function withoutLapsed(world: World): Pick<World, "entries" | "lapsed"> {
  const player = world.playerId === null ? undefined : livingById(world.people).get(world.playerId);
  if (player === undefined) return { entries: [], lapsed: [] };
  const skipped = world.entries.filter((id) => barred(world, planOf(id), player) === "skips-this");
  const entries = world.entries.filter((id) => !skipped.includes(id));
  const gone = entries.filter((id) => {
    const plan = planOf(id);
    if (barred(world, plan, player) !== null) return true;
    // Without a card, most of the tour is closed. With one, a place may still be won.
    return player.card === null && routeInto(world, plan, player) === null;
  });
  return lapse({ entries, lapsed: world.lapsed }, gone);
}

function lapse(
  { entries, lapsed }: Pick<World, "entries" | "lapsed">,
  gone: readonly EventId[],
): Pick<World, "entries" | "lapsed"> {
  return {
    entries: entries.filter((id) => !gone.includes(id)),
    lapsed: [...new Set([...lapsed, ...gone])],
  };
}

/**
 * The player's entries when an event begins without them. If they have had none of it, it lapses:
 * the invitational with all of its nights. The School's other days, and the invitational's last
 * night for those who aren't among its best four, are only over.
 */
export function withoutPlace(world: World, plan: EventPlan): Pick<World, "entries" | "lapsed"> {
  const group = groupOf(plan);
  if (group === null) return lapse(world, [plan.id]);
  if (group === "thursday" && !world.thursday.some((s) => s.person === world.playerId)) {
    return lapse(
      world,
      world.entries.filter(
        (id) => groupOf(planOf(id)) === group && planOf(id).season === plan.season,
      ),
    );
  }
  return { entries: world.entries.filter((id) => id !== plan.id), lapsed: world.lapsed };
}

/** The career has seen to the entries that lapsed, such as by paying them back. */
export function clearLapsed(world: World): World {
  return world.lapsed.length === 0 ? world : { ...world, lapsed: [] };
}

const stay = (why: NoLeave): LeaveCheck => ({ ok: false, why });

/** Whether the player can still leave an event. */
export function checkLeave(world: World, event: EventId): LeaveCheck {
  const plan = targetOf(event);
  if (!world.entries.includes(plan.id)) return stay("not-entered");
  const qualifier = qualifierPlan(plan);
  if (hasBegun(world, plan) || (qualifier !== null && hasBegun(world, qualifier))) {
    return stay("started");
  }
  const [firstNight] = calendar(plan.season).filter((p) => p.kind === "thursday");
  const isOn = firstNight !== undefined && hasBegun(world, firstNight);
  return groupOf(plan) === "thursday" && isOn ? stay("whole-season") : { ok: true };
}

/**
 * Takes the player out of an event that hasn't begun, and out of all that was entered with it.
 * Throws if they can't leave it any more (`checkLeave`). Nothing changes for one not entered.
 */
export function leaveEvent(world: World, event: EventId): World {
  const check = checkLeave(world, event);
  if (!check.ok && check.why !== "not-entered") {
    throw new Error(`the player can't leave ${event}: ${check.why}`);
  }
  const plan = targetOf(event);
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
