import type { CareerApi } from "../../core/career/api";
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

/** The draws there are to look at: those being played, then the finished ones, the newest first. */
export function drawsIn({ career: { world } }: CareerSource): readonly EventId[] {
  return [...world.running, ...[...world.draws].reverse()].map(({ id }) => id);
}
