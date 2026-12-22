import type { Rng } from "../core/rng";
import type { VenueId } from "../render/venue";
import type { BedLayer, BitId } from "./crowd";

/**
 * When the crowd's one-off sounds come: someone laughs, two glasses meet, the bar's timbers give.
 * An ear picks such a sound out of the murmur and soon notices one that comes back on the dot, so
 * none is part of a loop. Each habit draws the wait, the take, the pitch, the level and the place
 * of its next sound from the crowd's own stream, which is never the game's.
 */
export interface Habit {
  /** The loop it belongs to, whose level it follows. */
  readonly layer: BedLayer;
  readonly takes: readonly BitId[];
  /** The least and the most time from one to the next, in seconds. */
  readonly every: readonly [least: number, most: number];
}

const LAUGHS: readonly BitId[] = ["laugh-1", "laugh-2", "laugh-3", "laugh-4", "laugh-5"];
const CLINKS: readonly BitId[] = ["clink-1", "clink-2", "clink-3"];

export const HABITS: Readonly<Record<VenueId, readonly Habit[]>> = Object.freeze({
  "back-room": [
    { layer: "lively", takes: LAUGHS, every: [2.5, 11] },
    { layer: "room", takes: CLINKS, every: [2, 9] },
  ],
  "harbour-bar": [
    { layer: "lively", takes: LAUGHS, every: [2.5, 11] },
    { layer: "room", takes: CLINKS, every: [4, 16] },
    { layer: "room", takes: ["creak-1", "creak-2"], every: [4, 14] },
  ],
  "ski-lodge": [{ layer: "lively", takes: LAUGHS, every: [3, 12] }],
  "league-final": [{ layer: "lively", takes: LAUGHS, every: [2, 8] }],
});

/** One sound to come. */
export interface Bit {
  readonly id: BitId;
  /** Seconds after the one before it, from start to start. */
  readonly wait: number;
  /** Playback speed, which moves the pitch with it. */
  readonly speed: number;
  readonly gain: number;
  /** From -1, left, to 1, right. */
  readonly pan: number;
}

/** Draws a habit's next sound: never the take that came just `before`, unless it is the only one. */
export function nextBit(habit: Habit, rng: Rng, before: BitId | null): Bit {
  const others = habit.takes.length > 1 ? habit.takes.filter((id) => id !== before) : habit.takes;
  const [least, most] = habit.every;
  return {
    id: others[rng.int(0, others.length - 1)] ?? (habit.takes[0] as BitId),
    wait: least + (most - least) * rng.next(),
    speed: 0.84 + 0.36 * rng.next(),
    gain: 0.45 + 0.55 * rng.next(),
    pan: 1.7 * rng.next() - 0.85,
  };
}
