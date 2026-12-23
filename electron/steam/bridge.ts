import { decodeProfile } from "../../src/core/meta/profile-save";
import { PROFILE_SLOT } from "../../src/platform/profile-save";
import { RUN_SLOT } from "../../src/platform/run-save";
import type { TextStorage } from "../../src/platform/storage";
import type { FileStore } from "../file-store";
import { type AchievementSender, createAchievementSender } from "./achievements";
import type { SteamClient } from "./client";
import { type CloudSync, createCloudSync, finishReplacing } from "./cloud-sync";
import { CLOUD_FILE, steamAchievements } from "./config";
import { claimSaves } from "./owner";
import { createReplacement } from "./replacement";

/**
 * The game's side of Steam, in the main process. The page knows nothing of it: the bridge goes by
 * the files the page saves, so it needs no message of its own, and no page can ask Steam for
 * anything.
 *
 * Nothing here may keep the game from starting or playing. Without an app ID nothing is loaded. When
 * the library is missing, or Steam doesn't run, isn't signed in to an account that owns the game, or
 * fails at anything, the bridge says so in the log and leaves the game alone. Steam's own calls are
 * made in another process (`worker.ts`), so none of them can hold up this one.
 */
export interface SteamBridge {
  /** The player's saves, as the page is to read and write them. */
  readonly saves: TextStorage;
  /** Says that the page has saved the file `name` in the player's saves. */
  saved(name: string): void;
  /** Stops everything, for good. Call it as soon as the game begins to end. */
  close(): void;
}

export interface SteamOptions {
  /** The app ID, or null for no Steam. */
  readonly appId: number | null;
  /** Starts what talks to Steam as `appId`. */
  readonly open: (appId: number) => SteamClient;
  /** The folder of the player's saves. */
  readonly saves: FileStore;
  /** The bridge's own folder. */
  readonly states: TextStorage;
  /** A name for this start of the game that no other has. */
  readonly session: string;
  readonly log: (message: string) => void;
}

/**
 * How long the player waits for Steam at the start, in milliseconds. After that the game starts with
 * the saves on this PC, and syncs nothing until the next start.
 */
export const START_LIMIT_MS = 3000;

/** How long after a save the cloud gets it: once the saves have settled, and at the latest. */
export const SEND_AFTER_MS = 1500;
export const SEND_WITHIN_MS = 10_000;

/** Resolves once the page may read its saves. It never rejects. */
export async function startSteam(options: SteamOptions): Promise<SteamBridge> {
  const { appId, states, session, log } = options;
  const files = createReplacement(options.saves);
  const { saves } = files;
  const failed = (what: string, error: unknown): void => log(`${what}: ${messageOf(error)}`);
  try {
    // Also when Steam is off or isn't there this time.
    finishReplacing(files, states);
  } catch (error) {
    failed("the last sync wasn't finished", error);
  }
  if (appId === null) return { saves, saved() {}, close() {} };
  let steam: SteamClient | null = null;
  let sync: CloudSync | null = null;
  let sender: AchievementSender | null = null;
  let closed = false;
  let achievementsDue: NodeJS.Timeout | undefined;
  let sendDue: NodeJS.Timeout | undefined;
  /** When the oldest save that wasn't sent yet was made, or null while there is none. */
  let unsentSince: number | null = null;
  let sending = false;
  /** What was last said of the cloud, to say it once. */
  let said = "";

  const sayOnce = (message: string): void => {
    if (!closed && message !== said) log(message);
    said = message;
  };

  const sendAchievements = (): void => {
    try {
      const text = saves.read(PROFILE_SLOT, "quick");
      if (text !== null) sender?.send(decodeProfile(text));
    } catch (error) {
      failed("the achievements weren't sent", error);
    }
  };
  /** Whatever fails here is tried again with the next save, and at the next start. */
  const sendSaves = async (): Promise<void> => {
    if (sync === null || sending || closed) return;
    sending = true;
    unsentSince = null;
    try {
      await sync.send();
      sayOnce("the saves are in step with the cloud");
    } catch (error) {
      sayOnce(`the saves weren't sent: ${messageOf(error)}`);
    }
    sending = false;
    if (unsentSince !== null) sendSoon();
  };
  const sendSoon = (): void => {
    if (closed || sync === null) return;
    unsentSince ??= performance.now();
    const left = Math.max(0, unsentSince + SEND_WITHIN_MS - performance.now());
    clearTimeout(sendDue);
    sendDue = setTimeout(sendSaves, Math.min(SEND_AFTER_MS, left));
  };

  /** The cloud's file, once Steam has let the game in, or `off` when the player has no cloud. */
  const connect = async (client: SteamClient) => {
    const { account, owned } = await client.connect();
    if (!owned) throw new Error("this account doesn't own the game");
    claimSaves(states, account);
    log(`on, as app ${appId}`);
    // The achievements follow once the start is over, so they don't add to it.
    const readCloud = async () =>
      (await client.cloudEnabled()) ? { text: await client.readCloud(CLOUD_FILE) } : null;
    return { account, cloud: readCloud() };
  };

  const limit = startLimit();
  try {
    const client = options.open(appId);
    steam = client;
    const connected = connect(client);
    // Steam may still answer after the limit. The achievements can go then.
    void connected
      .then(({ cloud }) => cloud.catch(() => {}))
      .then(() => {
        if (closed) return;
        sender = createAchievementSender(client, steamAchievements(appId), log);
        sendAchievements();
      })
      .catch((error) => {
        if (!closed) failed("off", error);
        client.close();
      });
    const { account, cloud } = await limit.within(connected);
    try {
      const found = await limit.within(cloud);
      if (found === null) log("the cloud is switched off");
      else {
        const next = createCloudSync({
          files,
          states,
          account,
          session,
          upload: (text) => client.writeCloud(CLOUD_FILE, text),
          log,
        });
        next.start(found.text);
        sync = next;
        void sendSaves();
      }
    } catch (error) {
      failed("the saves stay on this PC for now", error);
    }
  } catch (error) {
    // Anything else is in the log already.
    if (error instanceof TooLong) failed("the saves stay on this PC for now", error);
    else if (steam === null) failed("off", error);
  }
  limit.clear();

  return {
    saves,
    saved(name) {
      if (closed) return;
      // The page waits until its save is answered, so everything here comes after that.
      if (name === PROFILE_SLOT) {
        clearTimeout(achievementsDue);
        achievementsDue = setTimeout(sendAchievements, 0);
      }
      if (name !== PROFILE_SLOT && name !== RUN_SLOT) return;
      if (sending) unsentSince ??= performance.now();
      else sendSoon();
    },
    close() {
      closed = true;
      clearTimeout(achievementsDue);
      clearTimeout(sendDue);
      sender?.close();
      steam?.close();
    },
  };
}

const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

class TooLong extends Error {}

/** One limit for everything the start waits for. */
function startLimit() {
  let timer: NodeJS.Timeout | undefined;
  const over = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new TooLong("Steam takes too long")), START_LIMIT_MS);
  });
  // Nobody may be waiting for it by then.
  over.catch(() => {});
  return {
    within: <T>(work: Promise<T>): Promise<T> => Promise.race([work, over]),
    clear: () => clearTimeout(timer),
  };
}
