import { decodeProfile } from "../../src/core/meta/profile-save";
import { PROFILE_SLOT } from "../../src/platform/profile-save";
import { RUN_SLOT } from "../../src/platform/run-save";
import type { TextStorage } from "../../src/platform/storage";
import { createAchievementSender, steamAchievements } from "./achievements";
import type { SteamClient } from "./client";
import { encodeSyncState } from "./cloud-files";
import {
  type CloudSync,
  createCloudSync,
  newSyncState,
  readSyncState,
  SYNC_FILE,
} from "./cloud-sync";

/**
 * The game's side of Steam, in the main process. The page knows nothing of it: the bridge goes by
 * the files the page saves, so it needs no message of its own, and no page can ask Steam for
 * anything.
 *
 * Nothing here may keep the game from starting or playing. Without an app ID nothing is loaded. When
 * the library is missing, or Steam doesn't run, isn't signed in to an account that owns the game, or
 * fails at anything, the bridge says so in the log and leaves the game alone.
 */
export interface SteamBridge {
  /** Says that the page has saved the file `name` in the player's saves. */
  saved(name: string): void;
  /** Stops everything, for good. Call it as soon as the game begins to end. */
  close(): void;
}

export interface SteamOptions {
  /** The app ID, or null for no Steam. */
  readonly appId: number | null;
  /** Connects to Steam as `appId`. Throws when it can't. */
  readonly open: (appId: number) => SteamClient;
  /** The folder of the player's saves. */
  readonly saves: TextStorage;
  /** The bridge's own folder. */
  readonly states: TextStorage;
  /** A name for this start of the game that no other has. */
  readonly session: string;
  readonly log: (message: string) => void;
  /** The time in milliseconds, for tests that keep their own. */
  readonly now?: () => number;
}

/**
 * How long the player waits for Steam at the start, in milliseconds. A call that is under way can't
 * be stopped, but no other is made after this, and the game starts with the saves on this PC.
 */
export const START_LIMIT_MS = 3000;

/** How long after a save the cloud gets it: once the saves have settled, and at the latest. */
export const SEND_AFTER_MS = 1500;
export const SEND_WITHIN_MS = 10_000;

const NO_STEAM: SteamBridge = Object.freeze({ saved() {}, close() {} });

export function startSteam(options: SteamOptions): SteamBridge {
  const { appId, saves, states, session, log } = options;
  if (appId === null) return NO_STEAM;
  const now = options.now ?? (() => performance.now());
  const startedAt = now();
  const late = (): boolean => now() - startedAt > START_LIMIT_MS;

  let steam: SteamClient;
  try {
    steam = options.open(appId);
    if (!steam.owned()) throw new Error("this account doesn't own the game");
    const account = steam.account();
    const known = readSyncState(states);
    if (known === null) states.write(SYNC_FILE, encodeSyncState(newSyncState(account)));
    // The saves on this PC would otherwise end up in both accounts.
    else if (known.account !== account) {
      throw new Error("the saves on this PC belong to another Steam account");
    }
  } catch (error) {
    log(`off: ${messageOf(error)}`);
    return NO_STEAM;
  }
  log(`on, as app ${appId}`);

  const cloud = startCloud();
  const sender = createAchievementSender(steam.achievements, steamAchievements(appId));
  let closed = false;
  let achievementsDue: NodeJS.Timeout | undefined;
  let sendDue: NodeJS.Timeout | undefined;
  /** When the oldest save that wasn't sent yet was made, or null while there is none. */
  let unsentSince: number | null = null;
  sendAchievements();
  log(`ready after ${Math.round(now() - startedAt)} ms`);

  return {
    saved(name) {
      if (closed) return;
      // The page waits until its save is answered, so everything here comes after that.
      if (name === PROFILE_SLOT) {
        clearTimeout(achievementsDue);
        achievementsDue = setTimeout(sendAchievements, 0);
      }
      if (cloud === null || (name !== PROFILE_SLOT && name !== RUN_SLOT)) return;
      unsentSince ??= now();
      const left = Math.max(0, unsentSince + SEND_WITHIN_MS - now());
      clearTimeout(sendDue);
      sendDue = setTimeout(sendSaves, Math.min(SEND_AFTER_MS, left));
    },
    close() {
      closed = true;
      clearTimeout(achievementsDue);
      clearTimeout(sendDue);
      sender.close();
    },
  };

  /** The cloud, once both sides are the same, or null when it stays out of it this time. */
  function startCloud(): CloudSync | null {
    try {
      if (!steam.cloud.enabled()) {
        log("the cloud is switched off");
        return null;
      }
      if (late()) throw new Error("it took too long");
      const account = steam.account();
      const sync = createCloudSync({ cloud: steam.cloud, saves, states, account, session, log });
      sync.start(late);
      log("the saves are in step with the cloud");
      return sync;
    } catch (error) {
      log(`the saves stay on this PC for now: ${messageOf(error)}`);
      return null;
    }
  }

  /** Whatever fails here is tried again with the next save, and at the next start. */
  function sendSaves(): void {
    unsentSince = null;
    try {
      cloud?.send();
    } catch (error) {
      log(`the saves weren't sent: ${messageOf(error)}`);
    }
  }

  function sendAchievements(): void {
    try {
      const text = saves.read(PROFILE_SLOT, "quick");
      if (text !== null) sender.send(decodeProfile(text));
    } catch (error) {
      log(`the achievements weren't sent: ${messageOf(error)}`);
    }
  }
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
