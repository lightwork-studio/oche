import { STANDARD_ORDER } from "../board/geometry";
import type { Hit } from "../board/hit-test";
import { defineEffect, type EffectState, PRIORITY, type VisitContext } from "../effects/effect";
import { assertBuiltUp, BUILD_UP, builtUp, type HazardState, START } from "./hazard-build-up";
import { type ContentDef, defineFactory } from "./schema";

/** One nail's state: the build-up, and how far the board hangs to the right, in degrees. */
export type OneNailState = HazardState & { readonly hang: number };

const LEVEL: OneNailState = Object.freeze({ ...START, hang: 0 });

/** Which side of the board a dart weighs down: 1 for the right, -1 for the left, 0 for neither. */
export function sideOf({ segment }: Pick<Hit, "segment">): -1 | 0 | 1 {
  const place = segment === null ? 0 : STANDARD_ORDER.indexOf(segment);
  if (place <= 0 || place === STANDARD_ORDER.length / 2) return 0;
  return place < STANDARD_ORDER.length / 2 ? 1 : -1;
}

/**
 * One nail: the board hangs crooked and rocks. Each level it slips `slipDeg` further, the way it hangs
 * already, or either way from level. Every dart on one side of the board, either player's, pulls that
 * side down by `pullDeg`, so darts on the high side level it again. A dart pulls where it stuck, whether or
 * not its bed counts for anything. It never hangs further than `slipDeg`
 * times its level, and it rocks by `rock` of how far it hangs: a level board hangs still.
 */
export const oneNail = defineFactory({
  type: "one-nail",
  priority: PRIORITY.add,
  scope: "everyone",
  numbers: {
    ...BUILD_UP,
    slipDeg: { min: 0, max: 12 },
    pullDeg: { min: 0, max: 6 },
    rock: { min: 0, max: 0.8 },
  },
  create: ({ id, priority, scope, numbers, strength = 1 }) =>
    defineEffect<OneNailState>({
      id,
      priority,
      scope,
      initialState: LEVEL,
      modifyConditions: (c, { state }) =>
        state.hang === 0
          ? c
          : {
              ...c,
              tiltDeg: c.tiltDeg + state.hang * strength,
              rockDeg: c.rockDeg + Math.abs(state.hang) * strength * numbers.rock,
            },
      assertState: (state: EffectState) => {
        assertBuiltUp(state, numbers, ["hang"]);
        const { hang, level } = state as OneNailState;
        const most = level * numbers.slipDeg;
        if (typeof hang !== "number" || !(Math.abs(hang) <= most)) {
          throw new RangeError(`hang must be a number from ${-most} to ${most}: ${String(hang)}`);
        }
      },
      onVisitEnd: (visit, { state, owner, rng, stuck }: VisitContext<OneNailState>) => {
        const next = builtUp(state, visit, owner, numbers);
        const beds = stuck ?? visit.darts.map((d) => d.hit);
        const pull = beds.reduce((sum, bed) => sum + sideOf(bed), 0) * numbers.pullDeg;
        const pulled = state.level === 0 ? 0 : state.hang + pull;
        const slips = (next.level - state.level) * numbers.slipDeg;
        const way = slips === 0 ? 0 : pulled !== 0 ? Math.sign(pulled) : rng.int(0, 1) * 2 - 1;
        const most = next.level * numbers.slipDeg;
        const hang = Math.min(most, Math.max(-most, pulled + way * slips));
        // No minus zero: a save keeps none.
        return { ...next, hang: hang === 0 ? 0 : hang };
      },
      onLegEnd: () => LEVEL,
    }),
});

export const ONE_NAIL: ContentDef = Object.freeze({
  id: "one-nail",
  kind: "hazard",
  name: "One Nail",
  description:
    "The board slips to one side and rocks, further as the leg goes on. Darts on the high side level it.",
  rarity: "uncommon",
  tags: ["board", "motion"],
  effect: {
    type: "one-nail",
    numbers: { cap: 3, visitsPerLevel: 2, slipDeg: 5, pullDeg: 2, rock: 0.4 },
  },
});
