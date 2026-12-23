import type { Profile } from "../../src/core/meta/profile";
import type { SteamClient } from "./client";
import { TEST_ACHIEVEMENTS, TEST_APP_ID } from "./config";

/**
 * The name each of the game's achievements (`src/core/meta/achievements.ts`) has on Steam: its "API
 * Name" in Steamworks. Both sides are fixed once the game is out: a profile keeps ours, and Steam
 * keeps which of theirs a player has.
 */
export const STEAM_ACHIEVEMENTS: Readonly<Record<string, string>> = Object.freeze({
  "first-leg": "FIRST_LEG",
  "first-ton": "FIRST_TON",
  "first-run": "FIRST_RUN",
  "first-maximum": "FIRST_MAXIMUM",
  harbour: "HARBOUR",
  lodge: "LODGE",
  "run-won": "RUN_WON",
  "ton-checkout": "TON_CHECKOUT",
  "leg-18": "LEG_18",
  "level-3": "LEVEL_3",
  "full-set": "FULL_SET",
  "deep-pockets": "DEEP_POCKETS",
  "busts-50": "BUSTS_50",
  "runs-10": "RUNS_10",
  "bulls-100": "BULLS_100",
  "same-double-10": "SAME_DOUBLE_10",
  "risky-25": "RISKY_25",
  "maximums-25": "MAXIMUMS_25",
  "leg-12": "LEG_12",
  everyone: "EVERYONE",
  "every-double": "EVERY_DOUBLE",
  "checkout-170": "CHECKOUT_170",
  "runs-won-10": "RUNS_WON_10",
  "runs-100": "RUNS_100",
  "darts-20000": "DARTS_20000",
});

export function steamAchievements(appId: number): Readonly<Record<string, string>> {
  return appId === TEST_APP_ID ? TEST_ACHIEVEMENTS : STEAM_ACHIEVEMENTS;
}

/** How long after a try that Steam didn't take the next one comes. Each wait is twice the last. */
export const FIRST_RETRY_MS = 1000;
export const LAST_RETRY_MS = 60_000;

export interface AchievementSender {
  /** Sends what `profile` holds and Steam hasn't confirmed since the game started. */
  send(profile: Profile): void;
  close(): void;
}

/**
 * Hands the profile's achievements on to Steam. It only ever sends: what Steam has doesn't change the
 * profile. Everything is sent again at each start, so what was earned without Steam arrives later.
 * Steam takes none until it has loaded the player's stats, a moment after the start, so what it
 * refuses is tried again.
 */
export function createAchievementSender(
  steam: SteamClient["achievements"],
  names: Readonly<Record<string, string>>,
): AchievementSender {
  const confirmed = new Set<string>();
  let waiting: readonly string[] = [];
  let timer: NodeJS.Timeout | undefined;
  let waitMs = FIRST_RETRY_MS;

  const taken = (name: string): boolean => {
    try {
      return steam.has(name) || steam.unlock(name);
    } catch {
      return false;
    }
  };
  const attempt = (): void => {
    clearTimeout(timer);
    for (const name of waiting) if (taken(name)) confirmed.add(name);
    waiting = waiting.filter((name) => !confirmed.has(name));
    if (waiting.length === 0) return;
    timer = setTimeout(attempt, waitMs);
    waitMs = Math.min(waitMs * 2, LAST_RETRY_MS);
  };
  return {
    send({ achievements }) {
      const held = achievements.flatMap(({ id }) =>
        Object.hasOwn(names, id) ? [names[id] ?? ""] : [],
      );
      const fresh = held.filter((name) => !confirmed.has(name));
      if (fresh.every((name) => waiting.includes(name))) return;
      waiting = fresh;
      waitMs = FIRST_RETRY_MS;
      attempt();
    },
    close: () => clearTimeout(timer),
  };
}
