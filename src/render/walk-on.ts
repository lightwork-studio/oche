import type { Entrance } from "./venue";

/**
 * A player walking on to the big stage before a match: the lights go over to their colour, the house gets
 * up, and their name stands over the stage. A press ends it, and with reduced motion there is none.
 */
export const WALK_ON_MS = 5200;
/** When the house cheers: as the lights change, and once more for the name. */
export const WALK_ON_CHEER_MS: readonly number[] = [250, 2700];
const IN_MS = 700;
const OUT_MS = 900;

export function entranceAt(ms: number, colour: string): Entrance {
  const share = Math.min(1, ms / IN_MS, Math.max(0, WALK_ON_MS - ms) / OUT_MS);
  // Softly at both ends.
  return { colour, ms, share: share * share * (3 - 2 * share) };
}

/** How bright each lamp is in it, from 0 to 1: they come on after each other, from the stage up. */
export function chase(ms: number, lamp: number, lamps: number): number {
  return 0.62 + 0.38 * Math.sin((ms / 1300 + lamp / lamps) * Math.PI * 2);
}
