import type { CareerApi } from "../../core/career/api";
import { type Called, INVENTED, namedApi, namedTour } from "../../core/career/names/show";
import type { Defended, RankingLine, RankingName } from "../../core/career/ranking/types";
import type { TourApi } from "../../core/career/tour/api";
import type { EventDraw, EventId, EventPlan } from "../../core/career/tour/types";
import type { Career } from "../../core/career/types";
import type { Person, PersonId, World } from "../../core/career/world/types";

/**
 * What the career's screens read: the career as it stands, and the functions that say something about it.
 * The models (`*-model.ts`) turn a source into what each screen says, and the pages only draw that. A
 * test scenario puts a made-up career behind the same functions.
 */
export interface CareerSource {
  readonly career: Career;
  readonly api: CareerApi;
  readonly tour: TourView;
  /**
   * The names the player has given, which `api` and `tour` have over what they say already (`namedSource`).
   * Left out, all is as the game calls it.
   */
  readonly called?: Called;
}

/** What series are called, for texts that name one. */
export function calledIn({ called = INVENTED }: CareerSource): Called {
  return called;
}

/** A source whose people and events have the player's names. */
export function namedSource(source: CareerSource, called: Called): CareerSource {
  const { career, api, tour } = source;
  return { career, api: namedApi(api, called), tour: namedTour(tour, called), called };
}

/** What the screens ask the tour. All that changes something goes through the career's own functions. */
export type TourView = Pick<TourApi, "calendar" | "drawOf" | "personOf" | "ranking" | "defended">;

export function personIn({ career, tour }: CareerSource, id: PersonId): Person {
  return tour.personOf(career.world, id);
}

/** The player, as the world has them. */
export function playerIn({ career, api }: CareerSource): Person {
  return api.player(career);
}

const rankings = new WeakMap<World, Map<RankingName, readonly RankingLine[]>>();

/** A ranking as it stands. A world never changes, so each list is only added up once for it. */
export function rankingIn(
  { career: { world }, tour }: CareerSource,
  name: RankingName,
): readonly RankingLine[] {
  let known = rankings.get(world);
  if (known === undefined) {
    known = new Map();
    rankings.set(world, known);
  }
  let lines = known.get(name);
  if (lines === undefined) {
    lines = tour.ranking(world, name);
    known.set(name, lines);
  }
  return lines;
}

/** The player's place in a ranking, or null without one. */
export function placeIn(source: CareerSource, name: RankingName): number | null {
  const { playerId } = source.career.world;
  return rankingIn(source, name).find((l) => l.person === playerId)?.place ?? null;
}

export function defendedIn(
  { career, tour }: CareerSource,
  person: PersonId,
  name: RankingName,
  weeks: number,
): readonly Defended[] {
  return tour.defended(career.world, person, name, weeks);
}

/** This season's events, in the order they start. */
export function calendarIn({ career, tour }: CareerSource): readonly EventPlan[] {
  return tour.calendar(career.world.season);
}

/** Any event, also one of a season before. Its ID begins with the season. */
export function planIn({ tour }: CareerSource, event: EventId): EventPlan | null {
  const season = Number(event.split(":")[0]);
  return Number.isInteger(season)
    ? (tour.calendar(season).find(({ id }) => id === event) ?? null)
    : null;
}

export function drawIn({ career, tour }: CareerSource, event: EventId): EventDraw | null {
  return tour.drawOf(career.world, event);
}

/** The event that leads to another one, or null when there is none. */
export function qualifierIn({ tour }: CareerSource, event: EventPlan): EventPlan | null {
  return tour.calendar(event.season).find(({ feeds }) => feeds === event.id) ?? null;
}

/** Whether the player has lost in an event's qualifier. */
export function lostQualifier(source: CareerSource, event: EventPlan): boolean {
  const qualifier = qualifierIn(source, event);
  return source.career.matches.some((m) => m.event === qualifier?.id && !m.won);
}

/** Whether the player has nothing left to play in an event: it is over, or they are out of it. */
export function isDoneWith(source: CareerSource, event: EventPlan): boolean {
  const { world } = source.career;
  if (world.results.some(({ id }) => id === event.id) || lostQualifier(source, event)) return true;
  const draw = world.running.find(({ id }) => id === event.id);
  if (draw === undefined) return false;
  const you = world.playerId;
  let isIn = you !== null && draw.field.includes(you);
  let table = false;
  for (const round of draw.rounds) {
    // In a table or a team night nobody is out before it ends.
    if (round.kind === "group" || round.kind === "team") {
      table = true;
      continue;
    }
    const own = round.matches.find(({ a, b }) => a === you || b === you);
    // Whoever isn't in a round may only come in later, but not after a table.
    if (own === undefined) isIn = isIn && !table;
    else if (own.result !== null) {
      const [first, second] = own.result.score;
      isIn = own.a === you ? first > second : second > first;
    }
    table = false;
  }
  return !isIn;
}

/** The draws there are to look at: those being played, then the finished ones, the newest first. */
export function drawsIn({ career: { world } }: CareerSource): readonly EventId[] {
  return [...world.running, ...[...world.draws].reverse()].map(({ id }) => id);
}
