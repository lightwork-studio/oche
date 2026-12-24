import type { Seen } from "../platform/settings";

/**
 * The hints of a player's first runs: what a shop is for the first time they are in one, what hazards are
 * once the first one acts, and what happened at their first bust. Each shows once, ever, and only one at a
 * time. A run without hints shows none, and they keep for one that has them.
 *
 * The shop's hint stays as long as that visit to the shop. The others stand beside the board for
 * `HINT_MS` of play, and wait while the notes of what was just earned have their place.
 */
export type FirstTime = Exclude<Seen, "lesson">;

/** How long a hint beside the board shows, in milliseconds of play. */
export const HINT_MS = 10_000;

export interface FirstTimes {
  /** The hint on show, or null. */
  readonly hint: FirstTime | null;
  /** The game stands at a screen: the shop, or any other. */
  wait(at: { readonly shop: () => boolean; readonly on: () => boolean }): void;
  /** Play moves on by `dtMs`. */
  step(
    dtMs: number,
    at: {
      /** Whether a hazard of the leg has begun to act, with nothing new about any still on show. */
      readonly hazard: boolean;
      /** Whether the player's visit just bust. */
      readonly bust: boolean;
      /** Whether the place beside the board is taken. */
      readonly taken: () => boolean;
      /** Whether the run has its hints on. */
      readonly on: () => boolean;
    },
  ): void;
  /** Another run or the lesson: what is on show goes. */
  clear(): void;
}

export interface FirstTimesOptions {
  readonly seen: (what: FirstTime) => boolean;
  readonly mark: (what: FirstTime) => void;
}

export function createFirstTimes({ seen, mark }: FirstTimesOptions): FirstTimes {
  let hint: FirstTime | null = null;
  let leftMs = 0;
  /** What came up while there was no room for it. */
  let waiting: FirstTime | null = null;
  const show = (what: FirstTime): void => {
    hint = what;
    leftMs = HINT_MS;
    waiting = null;
    mark(what);
  };
  return {
    get hint() {
      return hint;
    },
    wait({ shop, on }) {
      // What came up in the leg says nothing about the next one, so it keeps for another time.
      waiting = null;
      if (hint === null && seen("shop")) return;
      if (!shop()) hint = null;
      else if (hint !== "shop") {
        // A hint beside the board is behind the screen, and has been read by the next leg.
        hint = null;
        if (!seen("shop") && on()) show("shop");
      }
    },
    step(dtMs, { hazard, bust, taken, on }) {
      if (hint === "shop") hint = null;
      if (hint !== null) {
        if (taken()) return;
        leftMs -= dtMs;
        if (leftMs <= 0) hint = null;
        return;
      }
      if (bust && !seen("bust")) waiting = "bust";
      else if (waiting === null && hazard && !seen("hazard")) waiting = "hazard";
      if (waiting === null || taken()) return;
      if (on()) show(waiting);
      else waiting = null;
    },
    clear() {
      hint = null;
      waiting = null;
    },
  };
}
