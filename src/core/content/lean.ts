import type { OpponentProfile } from "../ai/opponent";

/**
 * How somebody throws, whatever leg they are on: a **scorer** scores more than the leg says and
 * finishes worse, a **finisher** the other way round. The leg still sets how strong they are, and the
 * lean only shifts it from one stat to the other, about as many legs won either way
 * (measured with `sim/quirk-answers.ts`). The card shows both stats, so the player sees whom they pick.
 */
export type Lean = "scorer" | "finisher";

/** What a lean makes of each stat of the leg's strength. */
export const LEANS: Readonly<Record<Lean, OpponentProfile>> = Object.freeze({
  scorer: Object.freeze({ average: 1.025, checkoutRate: 0.87 }),
  finisher: Object.freeze({ average: 0.975, checkoutRate: 1.15 }),
});

/** The leg's strength as somebody with `lean` plays it, or as it is for somebody without one. */
export function leaning(profile: OpponentProfile, lean: Lean | undefined): OpponentProfile {
  if (lean === undefined) return profile;
  const by = LEANS[lean];
  return {
    average: round(profile.average * by.average, 10),
    checkoutRate: round(profile.checkoutRate * by.checkoutRate, 1000),
  };
}

/** To a tenth of a point and of a percent, so a save holds short numbers. */
function round(value: number, steps: number): number {
  return Math.round(value * steps) / steps;
}
