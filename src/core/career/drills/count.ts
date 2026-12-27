import type { Hit } from "../../board/hit-test";
import { createRng } from "../../rng";

/**
 * What the darts of a drill count for. Everything here follows from the darts alone, so the save keeps
 * the darts and never a score that could say something else.
 */

/** The drills that count every dart, each visit at a board of its own. */
export type DartDrill = "clock" | "hundred-at-twenty" | "doubles-ladder" | "pressure";

/**
 * How long each drill is. All of them are over in one to three minutes. A drill that waits is checked against
 * it as the career loads: `save/format.ts` first.
 */
export const DRILL_LENGTH = Object.freeze({
  /** Round the Clock ends here if the 20 hasn't been reached. */
  clockDarts: 45,
  twentyDarts: 30,
  /** Three darts at each of the ten doubles from 2 to 20. */
  ladderDarts: 30,
  pressureDarts: 15,
  /** 121: this many goes of nine darts each. */
  goes: 4,
  visitsPerGo: 3,
  /** Long Breath. */
  breaths: 12,
  /** The practice match: one leg from here. */
  startScore: 301,
});

export const DARTS_PER_VISIT = 3;
export const FIRST_FINISH = 121;

/** The Doubles Ladder begins with a point for every dart, so it never falls below nothing. */
export const LADDER = Object.freeze({ start: DRILL_LENGTH.ladderDarts, hit: 10, miss: -1 });

/** The bed a drill asks for: a number in any ring, a treble, a double, or the bull. */
export interface Asked {
  readonly ring: "any" | "treble" | "double" | "bull";
  /** Null for the bull. */
  readonly segment: number | null;
}

/** How a drill stands. */
export interface DrillCount {
  /** The drill's own count, as `DrillResult.score` has it. */
  readonly score: number;
  /** How far it is: darts, goes or breaths, of how many. */
  readonly done: number;
  readonly of: number;
  readonly over: boolean;
  /** What the next dart is for, or null when there is none, or it is up to the player. */
  readonly asked: Asked | null;
}

// --- Darts as numbers -------------------------------------------------------------------------------

/** A miss is 0, singles 1 to 20, doubles 21 to 40, trebles 41 to 60, the outer bull 61, the bull 62. */
export const MAX_CODE = 62;

export function codeOf({ ring, segment }: Pick<Hit, "ring" | "segment">): number {
  if (ring === "outer-bull") return 61;
  if (ring === "bull") return 62;
  if (ring === "miss" || segment === null) return 0;
  return segment + (ring === "single" ? 0 : ring === "double" ? 20 : 40);
}

function segmentOf(code: number): number | null {
  return code === 0 || code > 60 ? null : ((code - 1) % 20) + 1;
}

/** Whether a dart is in the bed that was asked for. At the treble 20 the whole 20 counts. */
export function isIn(asked: Asked, code: number): boolean {
  if (asked.ring === "bull") return code >= 61;
  if (segmentOf(code) !== asked.segment) return false;
  return asked.ring !== "double" || (code > 20 && code <= 40);
}

// --- The counts -------------------------------------------------------------------------------------

/** The doubles of Pressure Practice, in order: a different one for every dart. */
export function pressureDoubles(seed: string): readonly number[] {
  const rng = createRng(`${seed}/doubles`);
  const left = Array.from({ length: 20 }, (_, i) => i + 1);
  return Array.from({ length: DRILL_LENGTH.pressureDarts }, () => {
    const [double] = left.splice(rng.int(0, left.length - 1), 1);
    return double ?? 20;
  });
}

/** How `darts`, as codes, stand in a drill that counts them. */
export function countDarts(kind: DartDrill, seed: string, darts: readonly number[]): DrillCount {
  const { clockDarts, twentyDarts, ladderDarts, pressureDarts } = DRILL_LENGTH;
  const done = darts.length;
  switch (kind) {
    case "clock": {
      let next = 1;
      let thrown = 0;
      for (const code of darts) {
        if (next > 20) break;
        thrown++;
        if (segmentOf(code) === next) next++;
      }
      const home = next > 20;
      const over = home || thrown >= clockDarts;
      // Every number still missing at the end counts as one dart more.
      const score = home ? thrown : over ? thrown + 21 - next : thrown;
      return { score, done: next - 1, of: 20, over, asked: over ? null : number(next) };
    }
    case "hundred-at-twenty": {
      const score = darts.reduce(
        (sum, code) =>
          segmentOf(code) === 20 ? sum + (code > 40 ? 60 : code > 20 ? 40 : 20) : sum,
        0,
      );
      const over = done >= twentyDarts;
      const asked = over ? null : ({ ring: "treble", segment: 20 } as const);
      return { score, done, of: twentyDarts, over, asked };
    }
    case "doubles-ladder": {
      const at = (i: number): Asked => double(2 * Math.floor(i / DARTS_PER_VISIT) + 2);
      const score = darts.reduce(
        (sum, code, i) => sum + (isIn(at(i), code) ? LADDER.hit : LADDER.miss),
        LADDER.start as number,
      );
      const over = done >= ladderDarts;
      return { score, done, of: ladderDarts, over, asked: over ? null : at(done) };
    }
    case "pressure": {
      const doubles = pressureDoubles(seed);
      const score = darts.reduce(
        (sum, code, i) => sum + (isIn(double(doubles[i] ?? 20), code) ? i + 1 : 0),
        0,
      );
      const over = done >= pressureDarts;
      const asked = over ? null : double(doubles[done] ?? 20);
      return { score, done, of: pressureDarts, over, asked };
    }
  }
}

/** 121: `goes` has the darts each finished go took to finish, or 0 for one that didn't. */
export function countGoes(goes: readonly number[]): DrillCount {
  const made = goes.filter((darts) => darts > 0).length;
  const over = goes.length >= DRILL_LENGTH.goes;
  return {
    score: FIRST_FINISH + made,
    done: goes.length,
    of: DRILL_LENGTH.goes,
    over,
    asked: null,
  };
}

/** What a millisecond of held breath counts with the reticle in the bull, and in the ring round it. */
export const HOLD = Object.freeze({ bull: 2, outerBull: 1, perPoint: 100 });

/** Long Breath: `held` has what each breath was held for, `HOLD` applied, in milliseconds. */
export function countBreaths(held: readonly number[], finished: number): DrillCount {
  const over = finished >= DRILL_LENGTH.breaths;
  return {
    score: Math.floor(held.reduce((sum, ms) => sum + ms, 0) / HOLD.perPoint),
    done: finished,
    of: DRILL_LENGTH.breaths,
    over,
    asked: over ? null : { ring: "bull", segment: null },
  };
}

function number(segment: number): Asked {
  return { ring: "any", segment };
}

function double(segment: number): Asked {
  return { ring: "double", segment };
}
