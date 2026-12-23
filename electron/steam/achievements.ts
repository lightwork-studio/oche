import type { Profile } from "../../src/core/meta/profile";
import type { SteamClient } from "./client";

/** How long after a try that Steam didn't take the next one comes. Each wait is twice the last. */
export const FIRST_RETRY_MS = 1000;
export const LAST_RETRY_MS = 60_000;

/** How often Steam refuses one before the log says so: by then it has long loaded the stats. */
export const REFUSALS_TO_LOG = 6;

export interface AchievementSender {
  /** Sends what `profile` holds and Steam hasn't confirmed since the game started. */
  send(profile: Profile): void;
  close(): void;
}

/**
 * Hands the profile's achievements on to Steam. It only ever sends: what Steam has doesn't change the
 * profile. Everything is sent again at each start, so what was earned without Steam arrives later.
 * Steam takes none until it has loaded the player's stats, a moment after the start, so what it
 * refuses is tried again. One it keeps refusing, since it isn't set up in Steamworks under that name,
 * is named once by `log`, with any others. There is one call at a time, so a save for the cloud never waits for all of
 * them.
 */
export function createAchievementSender(
  steam: Pick<SteamClient, "hasAchievement" | "unlockAchievement">,
  names: Readonly<Record<string, string>>,
  log: (message: string) => void,
): AchievementSender {
  const confirmed = new Set<string>();
  /** How often Steam has refused each name. A call that fails says nothing about the name. */
  const refusals = new Map<string, number>();
  /** The refused names that the log doesn't have yet. */
  let refused: string[] = [];
  let waiting: readonly string[] = [];
  let timer: NodeJS.Timeout | undefined;
  let waitMs = FIRST_RETRY_MS;
  let busy = false;
  let closed = false;

  const taken = async (name: string): Promise<boolean> => {
    try {
      if ((await steam.hasAchievement(name)) || (await steam.unlockAchievement(name))) return true;
    } catch {
      return false;
    }
    const times = (refusals.get(name) ?? 0) + 1;
    refusals.set(name, times);
    if (times === REFUSALS_TO_LOG) refused.push(name);
    return false;
  };
  const left = (): string[] => waiting.filter((name) => !confirmed.has(name));
  const attempt = async (): Promise<void> => {
    if (busy) return;
    busy = true;
    clearTimeout(timer);
    // More may come in while it is at it.
    const tried = new Set<string>();
    for (;;) {
      const name = left().find((n) => !tried.has(n));
      if (name === undefined || closed) break;
      tried.add(name);
      if (await taken(name)) confirmed.add(name);
    }
    busy = false;
    if (refused.length > 0 && !closed) {
      log(
        `Steam doesn't take these achievements: ${refused.join(", ")}. ` +
          "They aren't published in Steamworks, or Steam hasn't loaded your stats.",
      );
      refused = [];
    }
    if (closed || left().length === 0) return;
    timer = setTimeout(attempt, waitMs);
    waitMs = Math.min(waitMs * 2, LAST_RETRY_MS);
  };
  return {
    send({ achievements }) {
      const held = achievements.flatMap(({ id }) =>
        Object.hasOwn(names, id) ? [names[id] ?? ""] : [],
      );
      if (held.every((name) => confirmed.has(name) || waiting.includes(name))) return;
      waiting = held;
      waitMs = FIRST_RETRY_MS;
      void attempt();
    },
    close() {
      closed = true;
      clearTimeout(timer);
    },
  };
}
