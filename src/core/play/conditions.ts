/**
 * The conditions at the oche: what a leg is like beyond the board and the player's hand. Effects
 * change them with `modifyConditions` (the hazards do: a board that turns, a shorter clock, a
 * sticky floor, failing lights), and play reads them every step, so a change takes hold at once.
 */
export interface OcheConditions {
  /**
   * The human's time to throw a visit, in milliseconds of aiming. A change shortens or lengthens
   * the visit in play from the next step. Effects never take it below `MIN_VISIT_TIME_MS`.
   */
  readonly visitTimeMs: number;
  /**
   * How fast the board turns, in degrees per second, clockwise as the player sees it (negative
   * turns it the other way). The board turns as a whole: its segments, numbers and darts go round
   * together, and play hit-tests a dart where it sticks on the turned board.
   */
  readonly spinDegPerS: number;
  /**
   * How far the aim trails the mouse: the time constant of its lag, in milliseconds. After this
   * long the aim has covered about two thirds of the way to where the mouse moved. 0 follows the
   * mouse at once.
   */
  readonly aimLagMs: number;
  /**
   * How hard the lights flicker, from 0 (steady) to 1. It is only drawn: play never reads it, and
   * the renderer turns it into a slow, smooth dimming that stays far below the photosensitivity
   * limits (`render/flicker.ts`).
   */
  readonly flicker: number;
}

/**
 * The least time effects leave the player for a visit, in milliseconds: enough to throw three darts
 * in a hurry. A stack of short clocks stops here, whatever their numbers and levels
 * (`EffectPipeline.conditions`). Nothing the game deals today gets down to it.
 */
export const MIN_VISIT_TIME_MS = 5000;

/** Throws a `RangeError` for conditions play can't use. */
export function assertConditions(c: OcheConditions): void {
  if (typeof c !== "object" || c === null) {
    throw new RangeError(`conditions must be an object: ${String(c)}`);
  }
  if (!Number.isFinite(c.visitTimeMs) || !(c.visitTimeMs > 0)) {
    throw new RangeError(`visit time must be finite and above 0: ${c.visitTimeMs}`);
  }
  if (!Number.isFinite(c.spinDegPerS)) {
    throw new RangeError(`spin must be a finite number: ${c.spinDegPerS}`);
  }
  if (!Number.isFinite(c.aimLagMs) || c.aimLagMs < 0) {
    throw new RangeError(`aim lag must be finite and at least 0: ${c.aimLagMs}`);
  }
  if (!Number.isFinite(c.flicker) || c.flicker < 0 || c.flicker > 1) {
    throw new RangeError(`flicker must be from 0 to 1: ${c.flicker}`);
  }
}
