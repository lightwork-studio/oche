import type { EarnedNow } from "../core/meta/track";

/**
 * What the player just unlocked or achieved, as it shows at the oche: a few lines at a time, each for
 * a moment, the next when there is room. It lives on the game's own time, so what is earned as a leg
 * ends waits while the shop or a pause is up, and shows in the next leg.
 */

/** How long each one shows, in milliseconds of play. */
export const EARNED_MS = 4500;
/** The most on show at once. */
export const EARNED_AT_ONCE = 3;
/** How long after one comes on show the next may: they come one by one, each with its sound. */
export const EARNED_GAP_MS = 350;

export interface EarnedOnShow extends EarnedNow {
  /** Its place in all that came on show, from 1, so two of the same are told apart. */
  readonly key: number;
}

export interface EarnedQueue {
  /** What is on show, the oldest first. */
  readonly list: readonly EarnedOnShow[];
  /** How many have come on show so far. */
  readonly shown: number;
  add(earned: readonly EarnedNow[]): void;
  step(dtMs: number): void;
  /** Forgets what is on show and what waits. */
  clear(): void;
}

export function createEarnedQueue(): EarnedQueue {
  let waiting: readonly EarnedNow[] = [];
  let onShow: readonly (EarnedOnShow & { readonly leftMs: number })[] = [];
  let list: readonly EarnedOnShow[] = [];
  let shown = 0;
  let sinceMs = EARNED_GAP_MS;
  return {
    get list() {
      return list;
    },
    get shown() {
      return shown;
    },
    add(earned) {
      waiting = [...waiting, ...earned];
    },
    step(dtMs) {
      sinceMs += dtMs;
      if (onShow.length === 0 && waiting.length === 0) return;
      const before = onShow.length;
      onShow = onShow.map((e) => ({ ...e, leftMs: e.leftMs - dtMs })).filter((e) => e.leftMs > 0);
      const [next, ...rest] = waiting;
      const room = onShow.length < EARNED_AT_ONCE && sinceMs >= EARNED_GAP_MS;
      if (next !== undefined && room) {
        waiting = rest;
        shown++;
        sinceMs = 0;
        onShow = [...onShow, { ...next, key: shown, leftMs: EARNED_MS }];
      } else if (onShow.length === before) {
        return;
      }
      list = onShow.map(({ kind, id, key }) => ({ kind, id, key }));
    },
    clear() {
      waiting = [];
      onShow = [];
      list = [];
    },
  };
}
