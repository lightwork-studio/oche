import type { BoardModifiers } from "../board/geometry";
import { defineEffect, type EffectState } from "../effects/effect";
import type { Visit } from "../match/match";
import type { OcheConditions } from "../play/conditions";
import type { ThrowParams } from "../throw/thrower";
import { defineFactory, type EffectFactory, type NumberSpec } from "./schema";

/**
 * What every hazard shares: how it builds up over a leg, and whom it hits how hard. The hazards
 * themselves are in `hazards.ts` and `venue-hazards.ts`.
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
 *
 * **Strength.** `EffectDef.strength` is the share of a hazard's level the player feels, 1 unless the
 * content or whoever builds the effect says less: at half strength, level 2 does to the player what
 * level 1 does at full strength. The level itself, its pips and its state don't change, so a saved
 * leg goes on whatever the strength is. The rival always feels the whole level, on the board they
 * throw at, in the ice drawn on it and in how wide they scatter (`onRival`). What both sides share
 * follows the player's strength, because there is one of it: how the board moves, and the numbers
 * printed on it.
 */

/** A hazard's state: the player's visits counted this leg, and the level they built up to. */
export type HazardState = {
  readonly visits: number;
  readonly level: number;
};

export const START: HazardState = Object.freeze({ visits: 0, level: 0 });

/** The numbers every hazard takes, on top of its own. */
export const BUILD_UP = {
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
export function assertBuiltUp(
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

/**
 * A hazard whose effect is its level times a step, through value hooks. Each hook gets the level the
 * player feels, a fraction below full strength. It isn't called at level 0, or when the player
 * feels nothing of it and the rival nothing more.
 */
export function steppedHazard<const N extends string>(spec: {
  readonly type: string;
  readonly priority: number;
  readonly numbers: Readonly<Record<N, NumberSpec>>;
  /** Changes a board: `level` is what the one who throws at it feels. */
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
  /** Changes the player's hand. `visits` are the player's finished visits this leg. */
  readonly modifySway?: (
    p: ThrowParams,
    level: number,
    numbers: Readonly<Record<N, number>>,
    visits: number,
  ) => ThrowParams;
  /** Changes what the rival feels, by the whole level, whatever the player's strength. */
  readonly onRival?: (
    c: OcheConditions,
    level: number,
    numbers: Readonly<Record<NoInfer<N>, number>>,
  ) => OcheConditions;
}): EffectFactory {
  return defineFactory({
    type: spec.type,
    priority: spec.priority,
    scope: "everyone",
    numbers: { ...BUILD_UP, ...spec.numbers },
    create: ({ id, priority, scope, numbers, strength = 1 }) => {
      const own = numbers as Readonly<Record<N, number>>;
      const { modifyBoard, modifyConditions, modifySway, onRival } = spec;
      return defineEffect<HazardState>({
        id,
        priority,
        scope,
        initialState: START,
        ...(modifyBoard === undefined
          ? {}
          : {
              modifyBoard: (m, { state, own: mine }) => {
                const level = mine ? state.level * strength : state.level;
                return level > 0 ? modifyBoard(m, level, own) : m;
              },
            }),
        ...(modifyConditions === undefined && onRival === undefined
          ? {}
          : {
              modifyConditions: (c, { state }) => {
                const level = state.level * strength;
                const felt = level > 0 && modifyConditions ? modifyConditions(c, level, own) : c;
                return state.level > 0 && onRival ? onRival(felt, state.level, own) : felt;
              },
            }),
        ...(modifySway === undefined
          ? {}
          : {
              // As the board does, the hand changes when the darts are pulled out, not when the
              // last one lands: the reticle is still on show then, and would jump.
              modifySway: (p, { inForce }) => {
                const level = inForce.level * strength;
                return level > 0 ? modifySway(p, level, own, inForce.visits) : p;
              },
            }),
        assertState: (state) => assertBuiltUp(state, numbers),
        onVisitEnd: (visit, { state, owner }) => builtUp(state, visit, owner, numbers),
        onLegEnd: () => START,
      });
    },
  });
}
