import type { Venue, VenueId, VenueOptions } from "../venue";
import { createBackRoom } from "./back-room";
import { createHarbourBar } from "./harbour-bar";
import { createLeagueFinal } from "./league-final";
import { createSkiLodge } from "./ski-lodge";

/** Every venue's scene, by the ID a ladder names it with. */
const VENUES: Readonly<Record<VenueId, (options: VenueOptions) => Venue>> = {
  "back-room": createBackRoom,
  "harbour-bar": createHarbourBar,
  "ski-lodge": createSkiLodge,
  "league-final": createLeagueFinal,
};

export const VENUE_IDS = Object.keys(VENUES) as readonly VenueId[];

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
export function createVenue(id: VenueId, options: VenueOptions): Venue {
  return VENUES[id](options);
}
