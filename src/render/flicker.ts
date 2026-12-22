/**
 * The power cut's failing lights: how bright the room's lights are at a moment of the leg, for a
 * flicker strength from the conditions (`OcheConditions.flicker`).
 *
 * The lights don't strobe. They dip: now and then the lamp sags to a dimmer level and comes back,
 * along a smooth raised-cosine curve, as old wiring does. It is designed to stay far below the
 * limits for photosensitive players (WCAG 2.3.1 and the general flash threshold: no more than
 * three flashes, three pairs of opposing changes in brightness, in any second):
 * - **Rare.** Time is cut into slots of `DIP_SLOT_MS`, and each slot has at most one dip. A dip
 *   keeps `DIP_MARGIN_MS` clear of its slot's edges, so two dips are always at least twice that
 *   apart. No second ever sees more than two dips, and there are about 0.6 a second on average at
 *   full strength.
 * - **Slow.** A dip lasts `MIN_DIP_MS` to `MAX_DIP_MS`, so the light never changes faster than
 *   a gentle fade, never in a single frame.
 * - **Never black.** The deepest dip, at full strength, leaves `1 - MAX_DEPTH` of the lamps'
 *   light. The stage also lowers its exposure with the light (`Stage.setLight`), so on screen the
 *   deepest dip shows about 11 % of full brightness, before tone mapping: a dark room, not a
 *   black screen.
 * - **Softer with reduced motion.** The dips are `REDUCED_DEPTH_SHARE` as deep and last
 *   `REDUCED_DIP_MS`, a slow dimming rather than a flicker.
 *
 * It is a pure function of the leg's clock, which runs in the game's fixed steps, so the same leg
 * at the same step always has the same light, and screenshots replay exactly. It draws nothing
 * from the game's random streams: when the dips come is hashed from the slot's number.
 */

export const DIP_SLOT_MS = 1600;
export const DIP_MARGIN_MS = 200;
export const MIN_DIP_MS = 360;
export const MAX_DIP_MS = 700;
export const REDUCED_DIP_MS = 1100;
/** How much of the light the deepest dip takes away, at full strength. */
export const MAX_DEPTH = 0.8;
/** How deep a dip is with reduced motion, as a share of the full dip. */
export const REDUCED_DEPTH_SHARE = 0.35;

/**
 * The share of the lights' full brightness at `timeMs` of the leg, from `1 - MAX_DEPTH` to 1, for
 * a flicker strength from 0 (steady, always 1) to 1.
 */
export function lightLevel(timeMs: number, flicker: number, reducedMotion: boolean): number {
  if (!(flicker > 0) || !Number.isFinite(timeMs)) return 1;
  const strength = Math.min(1, flicker);
  const slot = Math.floor(timeMs / DIP_SLOT_MS);
  // A weak flicker dips in about half the slots, a full one in nine slots of ten.
  if (unit(slot, 1) >= 0.4 + 0.5 * strength) return 1;
  const length = reducedMotion
    ? REDUCED_DIP_MS
    : MIN_DIP_MS + (MAX_DIP_MS - MIN_DIP_MS) * unit(slot, 2);
  const start = DIP_MARGIN_MS + (DIP_SLOT_MS - 2 * DIP_MARGIN_MS - length) * unit(slot, 3);
  const u = (timeMs - slot * DIP_SLOT_MS - start) / length;
  if (u <= 0 || u >= 1) return 1;
  const depth = strength * MAX_DEPTH * (reducedMotion ? REDUCED_DEPTH_SHARE : 1);
  return 1 - (depth * (1 - Math.cos(2 * Math.PI * u))) / 2;
}

/** A number in [0, 1) hashed from a slot and a salt, the same every time. */
export function unit(slot: number, salt: number): number {
  let h = Math.imul(slot | 0, 0x9e3779b1) ^ Math.imul(salt, 0x85ebca77);
  h = Math.imul(h ^ (h >>> 16), 0x7feb352d);
  h = Math.imul(h ^ (h >>> 15), 0x846ca68b);
  h ^= h >>> 16;
  return (h >>> 0) / 2 ** 32;
}
