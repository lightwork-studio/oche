import { createRequire } from "node:module";
import { join } from "node:path";
import type { Client } from "steamworks.js";
import type { SteamClient } from "./client";

/** What we use of `steamworks.js`, so a test can put a stand-in of the package in a folder. */
type Library = {
  init(appId: number): Pick<Client, "localplayer" | "apps" | "achievement" | "cloud">;
};

/**
 * Loads `steamworks.js` from `folder` and connects to the Steam client that runs on this PC, as the
 * game `appId`. Throws when the library is missing or doesn't load, when Steam doesn't run, and when
 * Steam refuses the game.
 *
 * The package is loaded from a folder and not bundled, because its library finds Valve's
 * `steam_api64.dll` beside itself (`electron/package.ts` puts both in the packaged game).
 */
export function openSteamworks(folder: string, appId: number): SteamClient {
  let library: Library;
  try {
    library = createRequire(import.meta.url)(join(folder, "index.js"));
  } catch (error) {
    throw new Error(`the Steam library can't be loaded: ${firstLine(error)}`);
  }
  let steam: ReturnType<Library["init"]>;
  try {
    steam = library.init(appId);
  } catch (error) {
    throw new Error(`Steam didn't let the game in: ${firstLine(error)}`);
  }
  const { localplayer, apps, achievement, cloud } = steam;
  return {
    account: () => String(localplayer.getSteamId().steamId64),
    owned: () => apps.isSubscribed(),
    achievements: {
      has: (name) => achievement.isActivated(name),
      unlock: (name) => achievement.activate(name),
    },
    cloud: {
      enabled: () => cloud.isEnabledForAccount() && cloud.isEnabledForApp(),
      read: (name) => (cloud.fileExists(name) ? cloud.readFile(name) : null),
      write(name, text) {
        if (!cloud.writeFile(name, text)) throw new Error(`Steam Cloud didn't take "${name}"`);
      },
    },
  };
}

/** Node adds the list of files that asked for a missing one, which only fills the log. */
function firstLine(error: unknown): string {
  return (error instanceof Error ? error.message : String(error)).split("\n")[0] ?? "";
}
