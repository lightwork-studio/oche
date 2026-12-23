import type { Bests, Profile, Totals } from "./profile";

/**
 * The stats a condition can ask for: every total and best of the profile, and a few numbers worked
 * out from them. Unlocks and achievements are data that name one of these and a goal, so a new one
 * mostly needs no code.
 */
export type Stat =
  | keyof Totals
  | `best-${Exclude<keyof Bests, "leg">}`
  /** Runs played to their end, won or lost. */
  | "runs-finished"
  /** Different doubles a leg was won on, the bull included: 21 there are. */
  | "doubles-used"
  /** The legs won on the double that won the most. */
  | "favourite-double"
  /** Different opponents beaten. */
  | "opponents-beaten";

/**
 * When something is earned: once a stat has come up to a goal, or once a leg of 501 or more was won
 * in few enough darts.
 */
export type Condition =
  | { readonly stat: Stat; readonly atLeast: number }
  | { readonly stat: "best-leg"; readonly atMost: number };

/** How far the player is with a condition. */
export interface Progress {
  readonly done: boolean;
  /** The stat now, or null for a best leg before the first. */
  readonly value: number | null;
  readonly goal: number;
  /** From 0 to 1, for a bar. For a best leg it is 0 until it is done: fewer darts isn't a way to go. */
  readonly fraction: number;
}

export function progressOf(profile: Profile, condition: Condition): Progress {
  if (condition.stat === "best-leg") {
    const value = profile.bests.leg;
    const done = value !== null && value <= condition.atMost;
    return { done, value, goal: condition.atMost, fraction: done ? 1 : 0 };
  }
  const value = statOf(profile, condition.stat);
  const goal = condition.atLeast;
  return { done: value >= goal, value, goal, fraction: Math.min(1, value / goal) };
}

export function statOf(profile: Profile, stat: Stat): number {
  const { totals, bests } = profile;
  switch (stat) {
    case "runs-finished":
      return totals.runsWon + totals.runsLost;
    case "doubles-used":
      return doublesOf(profile).length;
    case "favourite-double":
      return favouriteDouble(profile)?.legs ?? 0;
    case "opponents-beaten":
      return Object.values(profile.opponents).filter((o) => o.won > 0).length;
    case "best-visit":
      return bests.visit;
    case "best-checkout":
      return bests.checkout;
    case "best-run":
      return bests.run;
    case "best-score":
      return bests.score;
    case "best-purse":
      return bests.purse;
    case "best-level":
      return bests.level;
    case "best-set":
      return bests.set;
    default:
      return totals[stat];
  }
}

/** The doubles legs were won on, the bull included, with how many legs each won. */
function doublesOf(profile: Profile): { bed: string; legs: number }[] {
  return Object.entries(profile.finishes)
    .filter(([bed, legs]) => legs > 0 && (bed.startsWith("D") || bed === "BULL"))
    .map(([bed, legs]) => ({ bed, legs }));
}

/** The double that won the most legs, or null before the first. Of two alike, the first in order. */
export function favouriteDouble(
  profile: Profile,
): { readonly bed: string; readonly legs: number } | null {
  return (
    doublesOf(profile).sort((a, b) => b.legs - a.legs || order(a.bed) - order(b.bed))[0] ?? null
  );
}

/** Doubles from the highest down, the bull first. */
function order(bed: string): number {
  return bed === "BULL" ? -25 : -Number(bed.slice(1));
}

/** Points per visit of three darts over a lifetime, 0 before the first dart. */
export function lifetimeAverage({ totals }: Profile): number {
  return totals.darts === 0 ? 0 : (totals.scored / totals.darts) * 3;
}
