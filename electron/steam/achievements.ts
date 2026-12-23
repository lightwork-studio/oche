import type { Profile } from "../../src/core/meta/profile";
import type { SteamClient } from "./client";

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
 * refuses is tried again. There is one call at a time, so a save for the cloud never waits for all of
 * them.
 */
export function createAchievementSender(
  steam: Pick<SteamClient, "hasAchievement" | "unlockAchievement">,
  names: Readonly<Record<string, string>>,
): AchievementSender {
  const confirmed = new Set<string>();
  let waiting: readonly string[] = [];
  let timer: NodeJS.Timeout | undefined;
  let waitMs = FIRST_RETRY_MS;
  let busy = false;
  let closed = false;

  const taken = async (name: string): Promise<boolean> => {
    try {
      return (await steam.hasAchievement(name)) || (await steam.unlockAchievement(name));
    } catch {
      return false;
    }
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
