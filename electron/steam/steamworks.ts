import { existsSync } from "node:fs";
import { createRequire } from "node:module";
import { join } from "node:path";
import type { SteamCalls } from "./client";

/** What we use of the native library in the package `steamworks.js`. */
type Native = typeof import("steamworks.js/client");
export interface SteamLibrary
  extends Pick<Native, "init" | "runCallbacks" | "localplayer" | "apps" | "achievement"> {
  readonly cloud: Pick<
    Native["cloud"],
    "isEnabledForAccount" | "isEnabledForApp" | "fileExists" | "readFile" | "writeFile"
  >;
}

/** The library. It finds Valve's `steam_api64.dll` beside itself. */
export const LIBRARY_FILE = "steamworksjs.win32-x64-msvc.node";

/** How often Steam gets to deliver its news, such as the player's stats, in milliseconds. */
const CALLBACKS_MS = 1000 / 30;

/**
 * Steam through the library in `folder`, for the game `appId`. It is loaded with `connect`, which
 * throws when the library is missing or doesn't load, when Steam doesn't run, and when Steam refuses
 * the game. We load the library itself and not the package's script around it, so that all script the
 * game runs is in its own archive. `load` is for tests, which never load the real one.
 */
export function createSteamworks(
  folder: string,
  appId: number,
  load: (file: string) => unknown = createRequire(import.meta.url),
): SteamCalls {
  let steam: SteamLibrary | null = null;
  const connected = (): SteamLibrary => {
    if (steam === null) throw new Error("Steam isn't connected");
    return steam;
  };
  return {
    connect() {
      const library = loadLibrary(join(folder, LIBRARY_FILE), load);
      try {
        library.init(appId);
      } catch (error) {
        throw new Error(`Steam didn't let the game in: ${firstLine(error)}`);
      }
      setInterval(library.runCallbacks, CALLBACKS_MS);
      steam = library;
      return {
        account: String(library.localplayer.getSteamId().steamId64),
        owned: library.apps.isSubscribed(),
      };
    },
    hasAchievement: (name) => connected().achievement.isActivated(name),
    unlockAchievement: (name) => connected().achievement.activate(name),
    cloudEnabled() {
      const { cloud } = connected();
      return cloud.isEnabledForAccount() && cloud.isEnabledForApp();
    },
    readCloud(name) {
      const { cloud } = connected();
      return cloud.fileExists(name) ? cloud.readFile(name) : null;
    },
    writeCloud(name, text) {
      const { cloud } = connected();
      // The library says yes once it has handed the text over, whether Steam kept it or not.
      if (
        !cloud.writeFile(name, text) ||
        !cloud.fileExists(name) ||
        cloud.readFile(name) !== text
      ) {
        throw new Error(`Steam Cloud didn't take "${name}"`);
      }
    },
  };
}

function loadLibrary(file: string, load: (file: string) => unknown): SteamLibrary {
  try {
    return load(file) as SteamLibrary;
  } catch (error) {
    // Windows says the same for a missing library and for one that needs another that is missing.
    const hint = existsSync(file)
      ? "It is there, so what it needs may be missing: steam_api64.dll beside it, or Microsoft's Visual C++ runtime"
      : "It isn't there";
    throw new Error(`the Steam library can't be loaded: ${firstLine(error)}. ${hint}`);
  }
}

/** Node adds the list of files that asked for a missing one, which only fills the log. */
function firstLine(error: unknown): string {
  const [line = ""] = (error instanceof Error ? error.message : String(error)).split(/\r?\n/);
  return line.replace(/\.$/, "");
}
