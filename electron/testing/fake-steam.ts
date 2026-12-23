import type { SteamCalls, SteamClient } from "../steam/client";

/** A Steam of the test's own. Nothing here loads the real library or talks to a Steam client. */
export interface FakeSteam extends SteamClient {
  /** What a test can change about it. */
  readonly now: {
    account: string;
    owned: boolean;
    /** Whether the player's stats are loaded. Until then Steam takes no achievement. */
    statsLoaded: boolean;
    cloudOn: boolean;
    /** What every call fails with, as when the library does, or null. */
    broken: Error | null;
    /** How long each call takes, in milliseconds. */
    callMs: number;
  };
  /** The achievements the player has on Steam, by Steam's names. */
  readonly achieved: Set<string>;
  /** Every achievement the game asked for, in order. */
  readonly asked: string[];
  /** Steam's copy of the cloud's files on this PC. */
  readonly files: Map<string, string>;
  readonly isClosed: boolean;
}

/** `names` are the achievements the game has on Steam. */
export function createFakeSteam(names: readonly string[] = []): FakeSteam {
  const now: FakeSteam["now"] = {
    account: "76561198000000001",
    owned: true,
    statsLoaded: true,
    cloudOn: true,
    broken: null,
    callMs: 0,
  };
  const achieved = new Set<string>();
  const asked: string[] = [];
  const files = new Map<string, string>();
  let isClosed = false;
  let last: Promise<unknown> = Promise.resolve();
  /** One call at a time, as the worker does them. */
  const call =
    <A extends readonly unknown[], T>(answer: (...args: A) => T) =>
    (...args: A): Promise<T> => {
      const answered = last.then(async () => {
        if (now.callMs > 0) await new Promise((resolve) => setTimeout(resolve, now.callMs));
        if (isClosed) throw new Error("the game has closed Steam");
        if (now.broken !== null) throw now.broken;
        return answer(...args);
      });
      last = answered.catch(() => {});
      return answered;
    };
  const calls: SteamCalls = {
    connect: () => ({ account: now.account, owned: now.owned }),
    hasAchievement: (name) => now.statsLoaded && achieved.has(name),
    unlockAchievement(name) {
      asked.push(name);
      if (!now.statsLoaded || !names.includes(name)) return false;
      achieved.add(name);
      return true;
    },
    cloudEnabled: () => now.cloudOn,
    readCloud: (name) => files.get(name) ?? null,
    writeCloud: (name, text) => {
      files.set(name, text);
    },
  };
  return {
    now,
    achieved,
    asked,
    files,
    get isClosed() {
      return isClosed;
    },
    connect: call(calls.connect),
    hasAchievement: call(calls.hasAchievement),
    unlockAchievement: call(calls.unlockAchievement),
    cloudEnabled: call(calls.cloudEnabled),
    readCloud: call(calls.readCloud),
    writeCloud: call(calls.writeCloud),
    close() {
      isClosed = true;
    },
  };
}
