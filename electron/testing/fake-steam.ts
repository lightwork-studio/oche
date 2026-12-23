import type { SteamClient } from "../steam/client";

/** A Steam of the test's own. Nothing here loads the real library or talks to a Steam client. */
export interface FakeSteam extends SteamClient {
  /** What a test can change about it. */
  readonly now: {
    account: string;
    owned: boolean;
    /** Whether the player's stats are loaded. Until then Steam takes no achievement. */
    statsLoaded: boolean;
    cloudOn: boolean;
    /** Thrown by every call, as by a library that fails, or null. */
    broken: Error | null;
  };
  /** The achievements the player has on Steam, by Steam's names. */
  readonly achieved: Set<string>;
  /** Every achievement the game asked for, in order. */
  readonly asked: string[];
  /** Steam's copy of the cloud's files on this PC. */
  readonly files: Map<string, string>;
}

/** `names` are the achievements the game has on Steam. */
export function createFakeSteam(names: readonly string[] = []): FakeSteam {
  const now: FakeSteam["now"] = {
    account: "76561190000000001",
    owned: true,
    statsLoaded: true,
    cloudOn: true,
    broken: null,
  };
  const achieved = new Set<string>();
  const asked: string[] = [];
  const files = new Map<string, string>();
  const answer = <T>(value: () => T): T => {
    if (now.broken !== null) throw now.broken;
    return value();
  };
  return {
    now,
    achieved,
    asked,
    files,
    account: () => answer(() => now.account),
    owned: () => answer(() => now.owned),
    achievements: {
      has: (name) => answer(() => now.statsLoaded && achieved.has(name)),
      unlock: (name) =>
        answer(() => {
          asked.push(name);
          if (!now.statsLoaded || !names.includes(name)) return false;
          achieved.add(name);
          return true;
        }),
    },
    cloud: {
      enabled: () => answer(() => now.cloudOn),
      read: (name) => answer(() => files.get(name) ?? null),
      write: (name, text) =>
        answer(() => {
          files.set(name, text);
        }),
    },
  };
}
