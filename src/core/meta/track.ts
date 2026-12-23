import type { ContentRegistry } from "../content/registry";
import type { RunState } from "../run/run";
import type { LegRecord } from "../run/tally";
import { ACHIEVEMENTS } from "./achievements";
import {
  countLeft,
  countRun,
  type Earned,
  MAX_ENTRIES,
  type Profile,
  withLegInPlay,
} from "./profile";
import { type Condition, progressOf } from "./stats";
import { UNLOCKS } from "./unlocks";

/** Something just earned. */
export interface EarnedNow {
  readonly kind: "unlock" | "achievement";
  readonly id: string;
}

/**
 * Brings `profile` up to date with `run`: counts what it hasn't yet (`countRun`), and adds the unlocks
 * and achievements whose condition now holds. `inPlay` is the leg in play so far, whose visits count
 * towards those at once, so a 180 is an achievement when it is thrown. They stay earned if the leg is
 * never finished.
 *
 * `left` says that the player leaves the run for another one: the visits of its leg in play then
 * count for good (`countLeft`).
 */
export function track(
  profile: Profile,
  run: RunState,
  inPlay: LegRecord | null,
  content: ContentRegistry,
  left = false,
): { readonly profile: Profile; readonly earned: readonly EarnedNow[] } {
  const finished = countRun(profile, run, content);
  const counted = left && inPlay !== null ? countLeft(finished, run, inPlay) : finished;
  const seen = inPlay === null ? counted : withLegInPlay(counted, run, inPlay);
  const holds = (def: { readonly condition: Condition }): boolean =>
    progressOf(seen, def.condition).done;
  const fresh = (
    defs: readonly { readonly id: string; readonly condition: Condition }[],
    have: readonly Earned[],
  ): string[] =>
    defs
      .filter((d) => holds(d) && !have.some((e) => e.id === d.id))
      .map((d) => d.id)
      .slice(0, Math.max(0, MAX_ENTRIES - have.length));
  const unlocks = fresh(UNLOCKS, counted.unlocks);
  const achievements = fresh(ACHIEVEMENTS, counted.achievements);
  if (unlocks.length === 0 && achievements.length === 0) return { profile: counted, earned: [] };
  const inRun = (ids: readonly string[]): Earned[] => ids.map((id) => ({ id, run: run.number }));
  return {
    profile: {
      ...counted,
      unlocks: [...counted.unlocks, ...inRun(unlocks)],
      achievements: [...counted.achievements, ...inRun(achievements)],
    },
    earned: [
      ...achievements.map((id): EarnedNow => ({ kind: "achievement", id })),
      ...unlocks.map((id): EarnedNow => ({ kind: "unlock", id })),
    ],
  };
}
