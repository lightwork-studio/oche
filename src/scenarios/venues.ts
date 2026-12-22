import { type OpponentDef, PLACEHOLDER_LADDER } from "../core/content/ladder";
import { HUMAN_SEAT } from "../core/play/play";
import { createThrowScene } from "../render/throw-scene";
import type { VenueId } from "../render/venue";
import type { SceneFactory } from "../render/view";

/** The first opponent the ladder has at `venue`, or a stand-in while it has no legs there. */
function opponentAt(venue: VenueId): OpponentDef {
  const leg = PLACEHOLDER_LADDER.legs.find((l) => l.venue === venue);
  return leg?.opponent ?? { name: "Finalist", profile: { average: 85, checkoutRate: 0.4 } };
}

/** The start of a leg at `venue`, against an opponent from there. */
export function venueLeg(venue: VenueId): SceneFactory {
  return createThrowScene({
    venue,
    seats: [HUMAN_SEAT, { kind: "ai", ...opponentAt(venue) }],
  });
}
