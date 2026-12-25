/**
 * The conditions at the oche: what a leg is like beyond the board and the player's hand. Effects
 * change them with `modifyConditions` (the hazards do: a board that turns, a shorter clock, a
 * sticky floor, failing lights), and play reads them every step, so a change takes hold at once.
 */
export interface OcheConditions {
  /**
   * The human's time to throw a visit, in milliseconds of aiming. A change shortens or lengthens
   * the visit in play from the next step. Effects never take it below `leastVisitMs`.
   */
  readonly visitTimeMs: number;
  /**
   * The least time effects may leave the player for a visit (`leastVisitMs`). It follows from the
   * player's darts a visit: effects read it and don't change it.
   */
  readonly leastVisitMs: number;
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
  /**
   * How far the board swings with the waves, in millimetres to either side (`swellShift`), 0 for a
   * board that hangs straight. The board swings as a whole, as it turns, and play hit-tests a dart
   * where it sticks on the board where it hangs by then.
   */
  readonly swellMm: number;
  /**
   * How thick the bank of smoke is that drifts over the board, from 0 (none) to 1. Play never reads
   * it. `cover.ts` says where the bank is, for the renderer, the simulator's bot and the tests.
   */
  readonly smoke: number;
  /**
   * How dark the room is outside the pool of light that sweeps the board, from 0 (as bright as in
   * it) to 1. Play never reads it. `cover.ts` says where the pool is.
   */
  readonly dark: number;
  /**
   * How much of the treble's and the double's width ice has taken on the player's board, from 0 to
   * below 1. It is only drawn: the rings themselves are the board's. `iceOn` in `play.ts` picks
   * between this and `rivalIce`.
   */
  readonly ice: number;
  /** The same on the board everyone else throws at, where a hazard has its full strength. */
  readonly rivalIce: number;
  /**
   * How much wider an AI opponent's darts scatter: 1 for as wide as their profile says. The AI has
   * no eyes for the smoke, no breath to lose and no hand that follows the jukebox, so this is how
   * those hazards reach it. It aims at the same beds. Below 1 they throw better than their profile
   * (a boss's house rule).
   */
  readonly rivalScatter: number;
  /**
   * The number an AI opponent throws at when it plays for score, whatever its best bed is: 1 to 20,
   * `BULL_AIM`, or `NO_AIM` to choose for itself.
   */
  readonly rivalAim: number;
  /**
   * The points the AI opponent starts the leg ahead by. It follows from the leg's rules: effects read it
   * and don't change it.
   */
  readonly headStart: number;
}

/** `OcheConditions.rivalAim` for an opponent who chooses for themselves. */
export const NO_AIM = 0;
/** `OcheConditions.rivalAim` for the bull. */
export const BULL_AIM = 25;
/** The least `OcheConditions.rivalScatter`: a fifth of the profile's scatter. */
const MIN_RIVAL_SCATTER = 0.2;

/** The conditions of a leg without any effect, with this long for a visit of `darts` darts. */
export function calmConditions(visitTimeMs: number, darts = 3): OcheConditions {
  return {
    visitTimeMs,
    leastVisitMs: leastVisitMs(darts),
    spinDegPerS: 0,
    aimLagMs: 0,
    flicker: 0,
    swellMm: 0,
    smoke: 0,
    dark: 0,
    ice: 0,
    rivalIce: 0,
    rivalScatter: 1,
    rivalAim: NO_AIM,
    headStart: 0,
  };
}

/**
 * The least time effects leave the player for a visit of `darts` darts, in milliseconds: enough to
 * throw them in a hurry, which is 5 seconds for three and as much a dart for any other number. A
 * dart an upgrade adds in the visit adds nothing. A stack of short clocks stops here, whatever their
 * numbers and levels (`EffectPipeline.conditions`). A boss's clock can go down to it, when the leg's
 * hazards leave the visit short, and then shares out what is above it among its trebles
 * (`content/quirks.ts`).
 */
export function leastVisitMs(darts: number): number {
  return (5000 * darts) / 3;
}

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
  for (const [what, value] of [
    ["flicker", c.flicker],
    ["smoke", c.smoke],
    ["dark", c.dark],
  ] as const) {
    if (!Number.isFinite(value) || value < 0 || value > 1) {
      throw new RangeError(`${what} must be from 0 to 1: ${value}`);
    }
  }
  if (!Number.isFinite(c.swellMm) || c.swellMm < 0) {
    throw new RangeError(`swell must be finite and at least 0: ${c.swellMm}`);
  }
  for (const ice of [c.ice, c.rivalIce]) {
    if (!Number.isFinite(ice) || ice < 0 || ice >= 1) {
      throw new RangeError(`ice must be from 0 to below 1: ${ice}`);
    }
  }
  if (!Number.isFinite(c.rivalScatter) || c.rivalScatter < MIN_RIVAL_SCATTER) {
    throw new RangeError(
      `the rival's scatter must be finite and at least ${MIN_RIVAL_SCATTER}: ${c.rivalScatter}`,
    );
  }
  if (!Number.isInteger(c.headStart)) {
    throw new RangeError(`the head start must be whole points: ${c.headStart}`);
  }
  const aims = c.rivalAim === BULL_AIM || (c.rivalAim >= NO_AIM && c.rivalAim <= 20);
  if (!Number.isInteger(c.rivalAim) || !aims) {
    throw new RangeError(`the rival's aim must be a number of the board: ${c.rivalAim}`);
  }
}
