import { type OpponentDef, opponentAt as playing } from "../core/content/ladder";
import { HUMAN_SEAT } from "../core/play/play";
import { createThrowScene } from "../render/throw-scene";
import type { RoomId } from "../render/venue";
import type { SceneFactory } from "../render/view";

/** Somebody who plays at each venue, and how strong, so its scenes stay the same as the ladder grows. */
const LOCALS: Readonly<Record<RoomId, OpponentDef>> = {
  "back-room": playing("regular", { average: 40, checkoutRate: 0.15 }),
  "harbour-bar": playing("deckhand", { average: 56, checkoutRate: 0.24 }),
  "ski-lodge": playing("lift-attendant", { average: 70, checkoutRate: 0.32 }),
  "league-final": playing("avalanche-warden", { average: 86, checkoutRate: 0.41 }),
  "sports-hall": playing("regular", { average: 80, checkoutRate: 0.33 }),
  "stage-tour": playing("regular", { average: 90, checkoutRate: 0.37 }),
  "stage-thursday": playing("regular", { average: 95, checkoutRate: 0.4 }),
  "stage-seaside": playing("regular", { average: 95, checkoutRate: 0.4 }),
  "stage-world": playing("regular", { average: 98, checkoutRate: 0.42 }),
};

/** The opponent of the scenes at `venue`. */
export function opponentAt(venue: RoomId): OpponentDef {
  return LOCALS[venue];
}

/** The start of a leg at `venue`, against an opponent from there. */
export function venueLeg(venue: RoomId): SceneFactory {
  return createThrowScene({
    venue,
    seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
  });
}
