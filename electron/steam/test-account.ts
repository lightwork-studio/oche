import type { init } from "steamworks.js";

/**
 * What the live test (`electron/steam-test.ts`) leaves in the account of whoever runs it, and how it
 * goes away again. Node runs this file as it is, so it may import nothing but types.
 */
type Library = ReturnType<typeof init>;
export interface TestedSteam {
  readonly achievement: Pick<Library["achievement"], "isActivated" | "clear">;
  readonly cloud: Pick<Library["cloud"], "fileExists" | "readFile" | "writeFile" | "deleteFile">;
  readonly stats: Pick<Library["stats"], "store">;
}

/** What the account had before the first test. */
export interface Before {
  /** Those of the tested achievements it held, by Steam's names. */
  readonly achievements: readonly string[];
  /** The text of the game's file in the cloud, or null when there was none. */
  readonly cloud: string | null;
}

/** How long Steam may take to load the player's stats, in milliseconds. */
export const STATS_LIMIT_MS = 10_000;

/** Waits until Steam knows which achievements the player has. Until then it says none. */
async function loaded({ stats }: TestedSteam): Promise<void> {
  for (let waited = 0; waited < STATS_LIMIT_MS; waited += 250) {
    // Nothing is changed, so this stores nothing. It only works once the stats are there.
    if (stats.store()) return;
    await new Promise((resolve) => setTimeout(resolve, 250));
  }
  throw new Error("Steam didn't load your achievements");
}

/** Notes what the account has of `names` and of the cloud's file `file`. */
export async function noteAccount(
  steam: TestedSteam,
  names: readonly string[],
  file: string,
): Promise<Before> {
  await loaded(steam);
  return {
    achievements: names.filter((name) => steam.achievement.isActivated(name)),
    cloud: steam.cloud.fileExists(file) ? steam.cloud.readFile(file) : null,
  };
}

/** Gives the account back what it had. Throws when Steam doesn't do that, and can be tried again. */
export async function restoreAccount(
  steam: TestedSteam,
  names: readonly string[],
  file: string,
  before: Before,
  log: (message: string) => void,
): Promise<void> {
  await loaded(steam);
  for (const name of names) {
    if (!steam.achievement.isActivated(name)) continue;
    if (before.achievements.includes(name)) {
      log(`${name}: you had it before the test, so it stays`);
      continue;
    }
    if (!steam.achievement.clear(name)) throw new Error(`Steam didn't take ${name} away`);
    log(`${name}: taken away`);
  }
  const { cloud } = steam;
  if (before.cloud !== null) {
    if (!cloud.writeFile(file, before.cloud) || cloud.readFile(file) !== before.cloud) {
      throw new Error(`Steam didn't put ${file} back`);
    }
    log(`${file}: as it was before the test`);
  } else if (cloud.fileExists(file)) {
    if (!cloud.deleteFile(file)) throw new Error(`Steam didn't delete ${file}`);
    log(`${file}: deleted`);
  }
}
