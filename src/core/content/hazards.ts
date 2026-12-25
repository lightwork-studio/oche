import { SEGMENT_COUNT, scaleRing, setSegmentOrder } from "../board/geometry";
import { defineEffect, type EventContext, PRIORITY } from "../effects/effect";
import type { Rng } from "../rng";
import {
  assertBuiltUp,
  BUILD_UP,
  builtUp,
  type HazardState,
  START,
  steppedHazard,
} from "./hazard-build-up";
import { ONE_NAIL, oneNail } from "./one-nail";
import { type ContentDef, defineFactory, type EffectFactory } from "./schema";
import { VENUE_HAZARD_CONTENT, VENUE_HAZARD_FACTORIES } from "./venue-hazards";

export { type HazardState, MAX_VISITS } from "./hazard-build-up";

/**
 * The hazards: effects that work against the player and build up over a leg, as
 * `hazard-build-up.ts` describes. These are the ones any venue may have, the board on one nail (`one-nail.ts`)
 * among them. The ten that belong to one venue are in `venue-hazards.ts`.
 */

/** Spinning board: the board turns, clockwise, `degPerSecond` faster at each level. */
export const spinningBoard = steppedHazard({
  type: "spinning-board",
  priority: PRIORITY.add,
  numbers: { degPerSecond: { min: 0, max: 90 } },
  modifyConditions: (c, level, n) => ({
    ...c,
    spinDegPerS: c.spinDegPerS + level * n.degPerSecond,
  }),
});

/**
 * Shrinking bull: the bull and the outer bull narrow by `factor` at each level, so at level 3 with
 * 0.8 they are about half their width. A factor scale never reaches 0, so they never vanish.
 */
export const shrinkingBull = steppedHazard({
  type: "shrinking-bull",
  priority: PRIORITY.scale,
  numbers: { factor: { min: 0.3, max: 1 } },
  modifyBoard: (m, level, n) => {
    const scale = n.factor ** level;
    return scaleRing(scaleRing(m, "bull", scale), "outerBull", scale);
  },
});

/** Power cut: the lights flicker, `flickerPerLevel` harder at each level, up to 1. */
export const powerCut = steppedHazard({
  type: "power-cut",
  priority: PRIORITY.add,
  numbers: { flickerPerLevel: { min: 0, max: 1 } },
  modifyConditions: (c, level, n) => ({
    ...c,
    flicker: Math.min(1, c.flicker + level * n.flickerPerLevel),
  }),
});

/** Sticky floor: the aim trails the mouse, its lag `lagMsPerLevel` longer at each level. */
export const stickyFloor = steppedHazard({
  type: "sticky-floor",
  priority: PRIORITY.add,
  numbers: { lagMsPerLevel: { min: 0, max: 500 } },
  modifyConditions: (c, level, n) => ({ ...c, aimLagMs: c.aimLagMs + level * n.lagMsPerLevel }),
});

/** Last call: the visit timer runs `factor` as long at each level. */
export const lastCall = steppedHazard({
  type: "last-call",
  priority: PRIORITY.scale,
  numbers: { factor: { min: 0.3, max: 1 } },
  modifyConditions: (c, level, n) => ({ ...c, visitTimeMs: c.visitTimeMs * n.factor ** level }),
});

/** Shuffled numbers' state: the build-up, and where each place of the board takes its number from. */
export type ShuffleState = HazardState & {
  /**
   * For each place of the board, clockwise from the top, the place whose number it shows: a
   * permutation of 0 to 19, the identity before any swap.
   */
  readonly places: readonly number[];
};

const UNSHUFFLED: readonly number[] = Object.freeze(
  Array.from({ length: SEGMENT_COUNT }, (_, i) => i),
);

/**
 * Shuffled numbers: at each level, `swapsPerLevel` pairs of numbers swap places on the board,
 * drawn from the run's `Rng` when the level goes up. The swaps add up over the leg, and their
 * values go with the numbers, so the checkout hint and the AI aim at the numbers where they are
 * now. It shuffles whatever order the board has, so it works with any other order effect. A
 * player it hits less hard sees fewer swaps, and so does the rival: both read the one board.
 */
export const shuffledNumbers = defineFactory({
  type: "shuffled-numbers",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: { ...BUILD_UP, swapsPerLevel: { min: 1, max: 10, integer: true } },
  create: ({ id, priority, scope, numbers, strength = 1 }) => {
    /** The swaps the board has at `level`, a whole number at any strength. */
    const swapsAt = (level: number): number => Math.round(level * numbers.swapsPerLevel * strength);
    const start: ShuffleState = { ...START, places: UNSHUFFLED };
    return defineEffect<ShuffleState>({
      id,
      priority,
      scope,
      initialState: start,
      modifyBoard: (m, { state }) =>
        state.level > 0
          ? setSegmentOrder(
              m,
              state.places.map((p) => m.order[p] ?? 0),
            )
          : m,
      assertState: (state) => {
        assertBuiltUp(state, numbers, ["places"]);
        const { places, level } = state as ShuffleState;
        const all = Array.isArray(places) ? [...places].sort((a, b) => a - b) : [];
        if (all.length !== SEGMENT_COUNT || all.some((p, i) => p !== i)) {
          throw new RangeError(`places must hold each place from 0 to ${SEGMENT_COUNT - 1} once`);
        }
        if (level === 0 && places.some((p, i) => p !== i)) {
          throw new RangeError("no numbers swap places before the first level");
        }
      },
      onVisitEnd: (visit, ctx: EventContext<ShuffleState>) => {
        const next = builtUp(ctx.state, visit, ctx.owner, numbers);
        const swaps = swapsAt(next.level) - swapsAt(ctx.state.level);
        return swaps > 0 ? { ...next, places: swapped(next.places, swaps, ctx.rng) } : next;
      },
      onLegEnd: () => start,
    });
  },
});

/** `places` with `count` random pairs swapped, each pair two different places. */
function swapped(places: readonly number[], count: number, rng: Rng): number[] {
  const next = [...places];
  for (let n = 0; n < count; n++) {
    const a = rng.int(0, next.length - 1);
    let b = rng.int(0, next.length - 2);
    if (b >= a) b++;
    const kept = next[a] ?? a;
    next[a] = next[b] ?? b;
    next[b] = kept;
  }
  return next;
}

export const HAZARD_FACTORIES: readonly EffectFactory[] = Object.freeze([
  spinningBoard,
  shrinkingBull,
  powerCut,
  stickyFloor,
  shuffledNumbers,
  lastCall,
  oneNail,
  ...VENUE_HAZARD_FACTORIES,
]);

/**
 * The hazards, those for any venue and then those at home in one. Names and copy are our own. The
 * description is what players read when they first meet a hazard, so it says what the hazard does
 * and, where it isn't both, whom it does it to.
 */
export const HAZARD_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "spinning-board",
    kind: "hazard",
    name: "Merry-Go-Round",
    description: "Someone has loosened the hanger. The board turns, faster as the leg goes on.",
    rarity: "uncommon",
    tags: ["board", "motion"],
    effect: {
      type: "spinning-board",
      numbers: { cap: 3, visitsPerLevel: 2, degPerSecond: 7 },
    },
  },
  {
    id: "shrinking-bull",
    kind: "hazard",
    name: "Worn-Down Bull",
    description: "The bull and the 25 wear smaller with every couple of visits.",
    rarity: "common",
    tags: ["board"],
    effect: { type: "shrinking-bull", numbers: { cap: 3, visitsPerLevel: 2, factor: 0.65 } },
  },
  {
    id: "power-cut",
    kind: "hazard",
    name: "Power Cut",
    description:
      "The wiring is on its last legs. The lamp dips deeper as the leg goes on. Your rival could throw blindfold.",
    rarity: "common",
    tags: ["lights"],
    effect: {
      type: "power-cut",
      numbers: { cap: 3, visitsPerLevel: 2, flickerPerLevel: 0.34 },
    },
  },
  {
    id: "sticky-floor",
    kind: "hazard",
    name: "Sticky Floor",
    description: "Spilt cider underfoot. Your aim drags behind your hand, and worse each time.",
    rarity: "common",
    tags: ["aim"],
    effect: {
      type: "sticky-floor",
      numbers: { cap: 3, visitsPerLevel: 2, lagMsPerLevel: 35 },
    },
  },
  {
    id: "shuffled-numbers",
    kind: "hazard",
    name: "Wrong Numbers",
    description: "A prankster swaps the numbers round. More of them move as the leg goes on.",
    rarity: "rare",
    tags: ["board"],
    effect: {
      type: "shuffled-numbers",
      numbers: { cap: 3, visitsPerLevel: 2, swapsPerLevel: 2 },
    },
  },
  {
    id: "last-call",
    kind: "hazard",
    name: "Last Call",
    description: "The bar is closing. Your visit timer runs shorter as the leg goes on.",
    rarity: "common",
    tags: ["timer"],
    effect: { type: "last-call", numbers: { cap: 3, visitsPerLevel: 2, factor: 0.8 } },
  },
  ONE_NAIL,
  ...VENUE_HAZARD_CONTENT,
]);
