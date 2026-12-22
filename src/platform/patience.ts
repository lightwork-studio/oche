import type { Haste } from "./storage";

/**
 * How long after waiting in vain for a file nothing waits for it again, in milliseconds. Long
 * enough that a folder that can't be written doesn't hold the game up at every button, and short
 * enough that little is lost when only the writes that wait can work: a virus scanner that opens
 * every new file for a moment makes each one in a hurry fail.
 */
export const PATIENCE_MS = 10_000;

/**
 * Decides whether a write that may wait for a file another program holds (`Haste`) does so. It
 * waits, until one has waited in vain. After that the writes are in a hurry until one of them has
 * worked, or until `PATIENCE_MS` are over and the next may wait again.
 */
export interface Patience {
  /** How long the next write may wait. */
  haste(): Haste | undefined;
  /** Says whether a write with `haste` worked. */
  tried(haste: Haste | undefined, worked: boolean): void;
}

/** `now` is the time in milliseconds, for tests that keep their own. */
export function createPatience(now: () => number = () => performance.now()): Patience {
  /** When a write last waited in vain, or null once one has worked. */
  let vainAt: number | null = null;
  return {
    haste: () => (vainAt !== null && now() - vainAt < PATIENCE_MS ? "quick" : undefined),
    tried(haste, worked) {
      if (worked) vainAt = null;
      else if (haste === undefined) vainAt = now();
    },
  };
}
