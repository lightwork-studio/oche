import { type Attributes, attributesOf } from "../player/attributes";
import { type PlayerStrength, strengthOf } from "../player/form";
import { inShape, MAX_FORM, type Shape, tiredness } from "../player/hand";
import type { TourApi } from "../tour/api";
import type { Career } from "../types";
import { personOf } from "../world/find";
import type { Person, PersonId, World } from "../world/types";
import { withGear } from "./shop";
import type { Learner } from "./training";

/** The player in their career: who they are, where they stand and how they throw this week. */

export function idOf({ playerId }: Pick<World, "playerId">): PersonId {
  if (playerId === null) throw new RangeError("the world has no player");
  return playerId;
}

export function playerOf({ world }: Pick<Career, "world">): Person {
  return personOf(world, idOf(world));
}

/** The player's line in the World Ranking, or null without a card. */
export function rankOf(
  tour: TourApi,
  world: World,
): { readonly place: number; readonly money: number } | null {
  if (personOf(world, idOf(world)).card === null) return null;
  return tour.ranking(world, "world").find((l) => l.person === world.playerId) ?? null;
}

export function placeOf(tour: TourApi, world: World): number | null {
  return rankOf(tour, world)?.place ?? null;
}

export function shapeOf(career: Career): Shape {
  return {
    form: career.form,
    freshness: career.freshness,
    age: playerOf(career).age,
    difficulty: career.options.difficulty,
  };
}

/** The attributes at the board: as trained, with the darts in hand. */
export function playingAttributes({ attributes, belongings }: Career): Attributes {
  return withGear(attributes, belongings);
}

/** Attributes as they counted in `shape`, for the legs thrown with them. */
export function thrownWith(attributes: Attributes, shape: Shape): Attributes {
  const now = inShape(attributes, shape);
  return attributesOf((a) => Math.round(now[a] * 10) / 10);
}

/** How the player throws in simulated matches. */
export function strengthNow(career: Career): PlayerStrength {
  const now = strengthOf(inShape(playingAttributes(career), shapeOf(career)), career.playedLegs);
  // The attributes don't know how tired the player is. The hand does, and so does this.
  const tired = tiredness(career.freshness) ** -0.35;
  return { ...now, average: now.average * tired, finishing: now.finishing * tired };
}

export function learnerOf(career: Career): Learner {
  return {
    attributes: career.attributes,
    age: playerOf(career).age,
    freshness: career.freshness,
    speed: career.options.training,
    belongings: career.belongings,
  };
}

/** The career with what the world knows of the player brought up to date. */
export function known(tour: TourApi, career: Career): Career {
  const { average, finishing, nerve } = strengthNow(career);
  const change = {
    average: round(average, 100),
    finishing: round(finishing, 1000),
    nerve: round(nerve, 100),
    form: career.form,
  };
  return { ...career, world: tour.changePlayer(career.world, change) };
}

export function formOf(value: number): number {
  return round(Math.min(MAX_FORM, Math.max(-MAX_FORM, value)), 100);
}

function round(value: number, by: number): number {
  return Math.round(value * by) / by;
}
