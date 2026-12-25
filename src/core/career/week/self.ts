import type { Attributes } from "../player/attributes";
import { type PlayerStrength, strengthIn, strengthOf } from "../player/form";
import { MAX_FORM, type Shape } from "../player/hand";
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

/** How the player throws fresh, in no special form and without pressure, as `simulateLegs` takes it. */
export function freshStrength(career: Career): PlayerStrength {
  return strengthOf(playingAttributes(career), career.playedLegs, career.options.difficulty);
}

/** How they throw in the shape they are in. The tour knows them by this. */
export function strengthNow(career: Career): PlayerStrength {
  return strengthIn(freshStrength(career), playingAttributes(career), shapeOf(career));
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
