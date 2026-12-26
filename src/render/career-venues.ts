import type { EventKind, EventPlan } from "../core/career/tour/types";
import type { VenueId } from "./venue";

/**
 * Where a career's events are played, by their kind. One with several places goes round them, so every open
 * has its own. The days of the tour without a stage are in the plainest room there is.
 */
const PLACES: Readonly<Record<EventKind, readonly [VenueId, ...VenueId[]]>> = {
  pub: ["back-room"],
  open: ["harbour-bar", "ski-lodge", "back-room"],
  challenge: ["back-room"],
  next: ["back-room"],
  "school-first": ["back-room"],
  "school-final": ["back-room"],
  qualifier: ["back-room"],
  floor: ["back-room"],
  continental: ["league-final"],
  "winter-masters": ["league-final"],
  "open-draw": ["league-final"],
  seaside: ["league-final"],
  "double-in": ["league-final"],
  "continental-finals": ["league-final"],
  groups: ["league-final"],
  "floor-finals": ["league-final"],
  world: ["league-final"],
  thursday: ["league-final"],
  "thursday-final": ["league-final"],
};

export function venueFor({ id, kind }: Pick<EventPlan, "id" | "kind">): VenueId {
  const [first, ...others] = PLACES[kind];
  const places = [first, ...others];
  const number = Number(id.match(/\d+$/)?.[0] ?? 0);
  return places[number % places.length] ?? first;
}
