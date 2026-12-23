import type { ContentRegistry } from "../content/registry";
import type { Trait } from "../content/schema";
import { bonusId, TRAIT_DEFS } from "../content/traits";
import type { Effect } from "../effects/effect";

/**
 * The set bonuses of the upgrades a run owns: how many of each trait it has, which bonuses that
 * gives, and their effects. The traits and their bonuses are data (`content/traits.ts`). An upgrade
 * counts once for each of its traits, and its level doesn't matter.
 */

/** One trait's progress, as the shop shows it. */
export interface SetProgress {
  readonly trait: Trait;
  readonly name: string;
  /** Upgrades of the trait owned. */
  readonly owned: number;
  /** The trait's bonuses, by count, lowest first, and whether each is in force. */
  readonly bonuses: readonly {
    readonly count: number;
    readonly description: string;
    readonly active: boolean;
  }[];
}

/** Every trait's progress with `upgrades` owned, in the traits' order. */
export function setProgress(upgrades: readonly string[], content: ContentRegistry): SetProgress[] {
  return TRAIT_DEFS.map((def) => {
    const owned = upgrades.filter((id) => content.get(id).traits?.includes(def.id)).length;
    return {
      trait: def.id,
      name: def.name,
      owned,
      bonuses: def.bonuses.map(({ count, description }) => ({
        count,
        description,
        active: owned >= count,
      })),
    };
  });
}

/**
 * The effects of the set bonuses in force with `upgrades` owned. They are slotless: they follow from
 * the upgrades, so they keep no state and no save names them.
 */
export function setEffects(upgrades: readonly string[], content: ContentRegistry): Effect[] {
  return setProgress(upgrades, content).flatMap((set) =>
    set.bonuses
      .filter((b) => b.active)
      .map((b) => ({
        ...content.createEffect(bonusId(set.trait, b.count)),
        slotless: true,
        owned: true,
      })),
  );
}
