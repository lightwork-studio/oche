import { type BoardModifiers, SEGMENT_COUNT, scaleRing, setSegmentOrder } from "../board/geometry";
import { defineEffect, type EffectState, type EventContext, PRIORITY } from "../effects/effect";
import type { Visit } from "../match/match";
import type { OcheConditions } from "../play/conditions";
import type { Rng } from "../rng";
import { type ContentDef, defineFactory, type EffectFactory, type NumberSpec } from "./schema";

/**
 * The hazards: effects that work against the player and build up over a leg.
 *
 * **Building up.** Every hazard has a level, kept in its state slot as `level`. It starts each
 * leg at 0, where it does nothing yet, and goes up by one after every `visitsPerLevel` of the
 * player's visits, up to its `cap`. Each level adds the same step of the hazard's effect, so a
 * hazard grows from absent to its full strength over the leg. When the leg ends the hazard starts
 * again from 0, so the next leg builds up afresh.
 *
 * **The cap.** The content gives a cap for play outside a run. In a run, the venue sets it
 * (`VenueHazards.maxLevel` in `ladder.ts`), so later venues let hazards grow further.
 *
 * Each factory's numbers are per level: "7 degrees a second per level" turns the board at 21
 * degrees a second at level 3.
 */

/** A hazard's state: the player's visits counted this leg, and the level they built up to. */
export type HazardState = {
  readonly visits: number;
  readonly level: number;
};

const START: HazardState = Object.freeze({ visits: 0, level: 0 });

/** The numbers every hazard takes, on top of its own. */
const BUILD_UP = {
  /** The highest level it reaches. */
  cap: { min: 0, max: 6, integer: true },
  /** The player's visits per level. */
  visitsPerLevel: { min: 1, max: 20, integer: true },
} as const satisfies Record<string, NumberSpec>;

type BuildUpNumbers = Readonly<Record<keyof typeof BUILD_UP, number>>;

/**
 * The state after a visit: one more of the player's visits counted, and the level they make, up
 * to the cap. Another player's visit changes nothing. With no player of the run (`owner` null),
 * every visit counts.
 */
export function builtUp<S extends HazardState>(
  state: S,
  visit: Visit,
  owner: number | null,
  numbers: BuildUpNumbers,
): S {
  if (owner !== null && visit.player !== owner) return state;
  const visits = state.visits + 1;
  return {
    ...state,
    visits,
    level: Math.min(numbers.cap, Math.floor(visits / numbers.visitsPerLevel)),
  };
}

/** More of the player's visits than a leg can hold: a save holds at most 20,000 darts. */
export const MAX_VISITS = 20_000;

/**
 * Checks a hazard's state slot from a save: an object with exactly `visits`, `level` and `more`,
 * a whole number of visits from 0 to `MAX_VISITS`, and the level those visits build up to under
 * `numbers`, so it is never past the cap. Throws a `RangeError` saying what is wrong.
 */
function assertBuiltUp(
  state: EffectState,
  numbers: BuildUpNumbers,
  more: readonly string[] = [],
): asserts state is HazardState {
  if (typeof state !== "object" || state === null || Array.isArray(state)) {
    throw new RangeError("a hazard's state must be an object");
  }
  const fields = ["visits", "level", ...more];
  const extra = Object.keys(state).find((k) => !fields.includes(k));
  if (extra !== undefined) throw new RangeError(`${extra} isn't a field of a hazard's state`);
  const { visits, level } = state as Record<string, EffectState>;
  if (
    typeof visits !== "number" ||
    !Number.isInteger(visits) ||
    visits < 0 ||
    visits > MAX_VISITS
  ) {
    throw new RangeError(`visits must be a whole number from 0 to ${MAX_VISITS}: ${visits}`);
  }
  const expected = Math.min(numbers.cap, Math.floor(visits / numbers.visitsPerLevel));
  if (level !== expected) {
    throw new RangeError(`level must be ${expected} after ${visits} visits: ${level}`);
  }
}

/** A hazard whose effect is its level times a step, through one value hook. */
function steppedHazard<const N extends string>(spec: {
  readonly type: string;
  readonly priority: number;
  readonly numbers: Readonly<Record<N, NumberSpec>>;
  readonly modifyBoard?: (
    m: BoardModifiers,
    level: number,
    numbers: Readonly<Record<N, number>>,
  ) => BoardModifiers;
  readonly modifyConditions?: (
    c: OcheConditions,
    level: number,
    numbers: Readonly<Record<N, number>>,
  ) => OcheConditions;
}): EffectFactory {
  return defineFactory({
    type: spec.type,
    priority: spec.priority,
    scope: "everyone",
    numbers: { ...BUILD_UP, ...spec.numbers },
    create: ({ id, priority, scope, numbers }) => {
      const own = numbers as Readonly<Record<N, number>>;
      const { modifyBoard, modifyConditions } = spec;
      return defineEffect<HazardState>({
        id,
        priority,
        scope,
        initialState: START,
        ...(modifyBoard === undefined
          ? {}
          : {
              modifyBoard: (m, { state }) =>
                state.level > 0 ? modifyBoard(m, state.level, own) : m,
            }),
        ...(modifyConditions === undefined
          ? {}
          : {
              modifyConditions: (c, { state }) =>
                state.level > 0 ? modifyConditions(c, state.level, own) : c,
            }),
        assertState: (state) => assertBuiltUp(state, numbers),
        onVisitEnd: (visit, { state, owner }) => builtUp(state, visit, owner, numbers),
        onLegEnd: () => START,
      });
    },
  });
}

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
 * now. It shuffles whatever order the board has, so it works with any other order effect.
 */
export const shuffledNumbers = defineFactory({
  type: "shuffled-numbers",
  priority: PRIORITY.set,
  scope: "everyone",
  numbers: { ...BUILD_UP, swapsPerLevel: { min: 1, max: 10, integer: true } },
  create: ({ id, priority, scope, numbers }) => {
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
        const swaps = (next.level - ctx.state.level) * numbers.swapsPerLevel;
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
]);

/** The first six hazards. Names and copy are our own. */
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
    effect: { type: "shrinking-bull", numbers: { cap: 3, visitsPerLevel: 2, factor: 0.8 } },
  },
  {
    id: "power-cut",
    kind: "hazard",
    name: "Power Cut",
    description: "The wiring is on its last legs. The lamp dips more often as the leg goes on.",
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
      numbers: { cap: 3, visitsPerLevel: 2, lagMsPerLevel: 70 },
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
]);
