import * as THREE from "three";
import type { Venue, VenueOptions } from "../venue";
import { CROWD_AT_REST, createCrowdView } from "./crowd-view";

/**
 * A venue with its crowd in it. The crowd is part of the room from then on: it is made ready, shown,
 * dimmed and freed with it.
 */
export function withCrowd(venue: Venue, { boardRadius }: VenueOptions): Venue {
  const crowd = createCrowdView(venue.id, boardRadius);
  const object = new THREE.Group();
  object.name = `${venue.id}-full`;
  object.add(venue.object, crowd.object);
  return {
    ...venue,
    object,
    show(at) {
      venue.show(at);
      crowd.show(at.crowd ?? CROWD_AT_REST, at);
    },
    dispose() {
      venue.dispose();
      crowd.dispose();
      object.clear();
    },
  };
}
