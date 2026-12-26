import type { MissSurface } from "../../audio/cues";
import type { HallId, RoomId, Venue, VenueId, VenueOptions } from "../venue";
import { cabinetMaterial, createBackRoom } from "./back-room";
import { createBigStage, stageMaterial } from "./big-stage";
import { createHarbourBar } from "./harbour-bar";
import { createLeagueFinal, hallMaterial } from "./league-final";
import { createSkiLodge } from "./ski-lodge";
import { createSportsHall, matMaterial } from "./sports-hall";

/** Every venue's scene, by the ID a ladder names it with. */
const VENUES: Readonly<Record<VenueId, (options: VenueOptions) => Venue>> = {
  "back-room": createBackRoom,
  "harbour-bar": createHarbourBar,
  "ski-lodge": createSkiLodge,
  "league-final": createLeagueFinal,
};

/** The halls of a career's tour. */
const HALLS: Readonly<Record<HallId, (options: VenueOptions) => Venue>> = {
  "sports-hall": createSportsHall,
  "stage-tour": (options) => createBigStage("stage-tour", options),
  "stage-thursday": (options) => createBigStage("stage-thursday", options),
  "stage-seaside": (options) => createBigStage("stage-seaside", options),
  "stage-world": (options) => createBigStage("stage-world", options),
};

const ROOMS: Readonly<Record<RoomId, (options: VenueOptions) => Venue>> = { ...VENUES, ...HALLS };

/** What a dart that misses the board hits at (x, y), in metres from the board's centre. */
export type Surround = (x: number, y: number, boardRadius: number) => MissSurface;

const SURROUNDS: Readonly<Record<RoomId, Surround>> = {
  "back-room": cabinetMaterial,
  // The lifebuoy, and the boards behind it.
  "harbour-bar": () => "wood",
  // The slice of pine, and the logs.
  "ski-lodge": () => "wood",
  "league-final": hallMaterial,
  "sports-hall": matMaterial,
  "stage-tour": stageMaterial,
  "stage-thursday": stageMaterial,
  "stage-seaside": stageMaterial,
  "stage-world": stageMaterial,
};

/** What stands round the board at a venue, for the sound of a dart that misses. */
export function surroundOf(id: RoomId): Surround {
  return SURROUNDS[id];
}

/** The venues of the ladder. */
export const VENUE_IDS = Object.keys(VENUES) as readonly VenueId[];
export const HALL_IDS = Object.keys(HALLS) as readonly HallId[];

/**
 * Whose music and crowd a room has. The halls borrow theirs: the leisure centre sounds like the Back Room,
 * and every big stage like the League Final.
 */
export function soundsLike(id: RoomId): VenueId {
  if (id === "sports-hall") return "back-room";
  return VENUE_IDS.find((venue) => venue === id) ?? "league-final";
}

/** Where a leg outside a run is played. */
export const DEFAULT_VENUE: VenueId = "back-room";

/**
 * A venue ID from a ladder as a scene's. Throws a `RangeError` for a venue without a scene. A test
 * checks that every venue of the game's ladder has one.
 */
export function venueIdOf(id: string): VenueId {
  const known = VENUE_IDS.find((v) => v === id);
  if (known === undefined) throw new RangeError(`the venue ${id} has no scene`);
  return known;
}

/** Builds a venue's room around the board. */
export function createVenue(id: RoomId, options: VenueOptions): Venue {
  return ROOMS[id](options);
}
