import type { ContentRegistry } from "../content/registry";
import { FIRST_STYLE, STYLES } from "../content/styles";
import { FIRST_TIER, hasTier } from "../content/tiers";
import { EARNED_BEFORE, MAX_ENTRIES, type Profile } from "./profile";
import { type Condition, progressOf } from "./stats";

/**
 * What the player unlocks by playing. Everything the game has that isn't in this list is open from
 * the first run, and an unlock is only ever earned: nothing is for sale for real money.
 *
 * An unlock names what it opens, when, and how the player reads that. The conditions are on lifetime
 * stats, so a lost run moves them on too, and none is ever taken back. Most of them come in the
 * first hours: this is variety, not a wall. A run draws from what was open when it started
 * (`RunState.unlocked`).
 *
 * Starting styles are unlocked in the same way (`openStyles`), and are open for the next run started.
 * To lock something else, add its kind to `UnlockKind` and entries here, and ask `isOpen`. IDs are
 * stable: a profile keeps them.
 */
export type UnlockKind = "upgrade" | "style";

export interface UnlockDef {
  readonly kind: UnlockKind;
  /**
   * The ID of what it opens: an upgrade's in the content, or a style's. Unique among all unlocks,
   * whatever their kind, as a profile keeps it alone.
   */
  readonly id: string;
  readonly condition: Condition;
  /** What the player has to do, as they read it. */
  readonly how: string;
}

const upgrade = (id: string, how: string, condition: Condition): UnlockDef =>
  Object.freeze({ kind: "upgrade", id, how, condition: Object.freeze(condition) });

const style = (id: string, how: string, condition: Condition): UnlockDef =>
  Object.freeze({ kind: "style", id, how, condition: Object.freeze(condition) });

export const UNLOCKS: readonly UnlockDef[] = Object.freeze([
  // A set for whoever finds the doubles, one for whoever keeps throwing, one for whoever comes back.
  style("old-pair", "Win legs on 3 different doubles", { stat: "doubles-used", atLeast: 3 }),
  style("handful", "Throw 300 darts", { stat: "darts", atLeast: 300 }),
  style("all-weathers", "Finish 3 runs, won or lost", { stat: "runs-finished", atLeast: 3 }),
  upgrade("prize-cheque", "Win 2 legs", { stat: "legsWon", atLeast: 2 }),
  upgrade("gold-watch", "Throw 100 darts", { stat: "darts", atLeast: 100 }),
  upgrade("second-wind", "Lose 2 legs", { stat: "legsLost", atLeast: 2 }),
  upgrade("sea-legs", "Win 3 legs in one run", { stat: "best-run", atLeast: 3 }),
  upgrade("hot-hand", "Hit 40 trebles", { stat: "trebles", atLeast: 40 }),
  upgrade("brass-barrels", "Score 100 or more in a visit 8 times, upgrades not counted", {
    stat: "tons",
    atLeast: 8,
  }),
  upgrade("same-again", "Score 4,000 points", { stat: "scored", atLeast: 4000 }),
  upgrade("lucky-bounce", "Bust 3 times", { stat: "busts", atLeast: 3 }),
  upgrade("house-rules", "Win 8 legs", { stat: "legsWon", atLeast: 8 }),
  upgrade("crowd-pleaser", "Finish 5 runs, won or lost", { stat: "runs-finished", atLeast: 5 }),
  upgrade("encore", "Score 180 with three darts, upgrades not counted", {
    stat: "best-visit",
    atLeast: 180,
  }),
  upgrade("cannonballs", "Hit the bull or the outer bull 12 times", { stat: "bulls", atLeast: 12 }),
  upgrade("needle-point", "Hit 120 trebles", { stat: "trebles", atLeast: 120 }),
  upgrade("wild-double", "Win legs on 6 different doubles", { stat: "doubles-used", atLeast: 6 }),
  upgrade("golden-arrows", "Earn 2,000 gold", { stat: "gold", atLeast: 2000 }),
  upgrade("top-shelf-only", "Win 6 legs in one run", { stat: "best-run", atLeast: 6 }),
]);

/** Whether `id`, of `kind`, is open to a player with `profile`. */
export function isOpen(profile: Profile, kind: UnlockKind, id: string): boolean {
  return (
    !UNLOCKS.some((u) => u.kind === kind && u.id === id) || profile.unlocks.some((e) => e.id === id)
  );
}

/**
 * `profile` with every unlock whose condition holds already, as no run's (`EARNED_BEFORE`): the last
 * run may still be in play, and its summary lists what it earned. A player who did enough before the
 * game had the unlock has it from the start, and isn't told about it in a later run. The game's
 * profile gets this whenever it is read (`platform/profile-save.ts`).
 */
export function withMetUnlocks(profile: Profile): Profile {
  const met = UNLOCKS.filter(
    (u) => !profile.unlocks.some((e) => e.id === u.id) && progressOf(profile, u.condition).done,
  ).slice(0, Math.max(0, MAX_ENTRIES - profile.unlocks.length));
  if (met.length === 0) return profile;
  const unlocks = met.map(({ id }) => ({ id, run: EARNED_BEFORE }));
  return { ...profile, unlocks: [...profile.unlocks, ...unlocks] };
}

/** The starting styles that are open to a player with `profile`, by ID, in the game's order. */
export function openStyles(profile: Profile): string[] {
  return STYLES.map((s) => s.id).filter((id) => isOpen(profile, "style", id));
}

/**
 * The style a new run is offered with first: the one the player last started a run with, or the first
 * one when they haven't, or can't any more.
 */
export function lastStyle(profile: Profile): string {
  return openStyles(profile).includes(profile.style) ? profile.style : FIRST_STYLE;
}

/** The tier a new run is offered with first: the last run's, or the first one for a new player. */
export function lastTier(profile: Profile): string {
  return hasTier(profile.tier) ? profile.tier : FIRST_TIER;
}

/** The upgrades of `content` that are open to a player with `profile`, for a new run. */
export function openUpgrades(profile: Profile, content: ContentRegistry): string[] {
  return content
    .ofKind("upgrade")
    .map((d) => d.id)
    .filter((id) => isOpen(profile, "upgrade", id));
}
