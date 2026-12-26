import { STANDARD_ORDER } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import type { EffectState, LegSoFar } from "../effects/effect";
import { BULL_AIM, NO_AIM } from "../play/conditions";

/**
 * What the quirks are built from (`quirks.ts`, `habits.ts` and `strengths.ts`): their place in the order
 * of effects, and how they read a leg and check a saved state.
 */

/** Quirks run after everything else. */
export const QUIRK_PRIORITY = 500;

/**
 * What adds darts to a visit runs after the rules, the bonuses and the Shanghai: by then a dart scores what it
 * is counted for, and a rule that shuts a number can take no dart that was owed before it landed there.
 */
export const EXTRA_DARTS_PRIORITY = QUIRK_PRIORITY + 60;

/** A number of the board, 1 to 20, as factories take it. */
export const SEGMENT = { min: 1, max: STANDARD_ORDER.length, integer: true } as const;

/** The number `hit` is in as a rival who watches sees it: 1 to 20, `BULL_AIM` for either bull, or `NO_AIM`. */
export function aimOf(hit: Hit): number {
  if (hit.segment !== null) return hit.segment;
  return hit.ring === "miss" ? NO_AIM : BULL_AIM;
}

/** The player's darts of the leg, in order. */
export function dartsOf(leg: LegSoFar): readonly { readonly hit: Hit }[] {
  return [...leg.visits.flatMap((v) => v.darts), ...leg.darts];
}

/** Whether the player has done to the rival what a habit answers to, for the rival's next visit. */
export type FlagState = { readonly on: boolean };

export const OFF: FlagState = Object.freeze({ on: false });

/** `state` as an object with exactly `fields`. */
export function fieldsOf<const F extends string>(
  state: EffectState,
  fields: readonly F[],
  what: string,
): Readonly<Record<F, EffectState>> {
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    throw new RangeError(`the state of ${what} must be an object`);
  }
  const extra = Object.keys(state).find((k) => !(fields as readonly string[]).includes(k));
  if (extra !== undefined) throw new RangeError(`${extra} isn't a field of the state of ${what}`);
  const missing = fields.find((k) => !Object.hasOwn(state, k));
  if (missing !== undefined) throw new RangeError(`the state of ${what} has no ${missing}`);
  return state as Readonly<Record<F, EffectState>>;
}
