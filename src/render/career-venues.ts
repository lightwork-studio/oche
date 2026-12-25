import type { EventKind, EventPlan } from "../core/career/tour/types";
import type { RoomId } from "./venue";

/**
 * Where a career's events are played, by their kind. One with several places goes round them, so every open
 * has its own. The days of the tour without cameras are in a sports hall, and everything on television is on
 * the big stage, dressed for the event.
 */
const PLACES: Readonly<Record<EventKind, readonly [RoomId, ...RoomId[]]>> = {
  pub: ["back-room"],
  open: ["harbour-bar", "ski-lodge", "back-room"],
  challenge: ["sports-hall"],
  next: ["sports-hall"],
  "school-first": ["sports-hall"],
  "school-final": ["sports-hall"],
  qualifier: ["sports-hall"],
  floor: ["sports-hall"],
  continental: ["league-final"],
  "winter-masters": ["stage-tour"],
  "open-draw": ["stage-tour"],
  seaside: ["stage-seaside"],
  "double-in": ["stage-tour"],
  "continental-finals": ["stage-tour"],
  groups: ["stage-tour"],
  "floor-finals": ["stage-tour"],
  world: ["stage-world"],
  thursday: ["stage-thursday"],
  "thursday-final": ["stage-thursday"],
};

/** Whether a room is the big stage, which players walk on to. */
export const isStage = (room: RoomId): boolean => room.startsWith("stage-");

export function venueFor({ id, kind }: Pick<EventPlan, "id" | "kind">): RoomId {
  const [first, ...others] = PLACES[kind];
  const places = [first, ...others];
  const number = Number(id.match(/\d+$/)?.[0] ?? 0);
  return places[number % places.length] ?? first;
}
