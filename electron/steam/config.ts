/**
 * The game's app ID on Steam. **The real one goes here**, once the game is registered with
 * Steamworks (`docs/steam.md`). While it is null the Steam bridge is off: the library isn't even
 * loaded.
 */
export const STEAM_APP_ID: number | null = null;

/** Valve's public test app, Spacewar. Only a test run asks for it, with `STEAM_APP_ID_VARIABLE`. */
export const TEST_APP_ID = 480;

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

/**
 * Stand-ins for a test run: the test app has only its own achievements, so four of ours that come
 * early take their names.
 */
export const TEST_ACHIEVEMENTS: Readonly<Record<string, string>> = Object.freeze({
  "first-leg": "ACH_WIN_ONE_GAME",
  "first-ton": "ACH_TRAVEL_FAR_SINGLE",
  "first-run": "ACH_TRAVEL_FAR_ACCUM",
  "first-maximum": "ACH_WIN_100_GAMES",
});

/** The names for `appId`: Steam's for each of ours. */
export function steamAchievements(appId: number): Readonly<Record<string, string>> {
  return appId === TEST_APP_ID ? TEST_ACHIEVEMENTS : STEAM_ACHIEVEMENTS;
}

/** The name of the one file the game has in Steam Cloud. */
export const CLOUD_FILE = "oche-saves.json";

/** The environment variable that sets another app ID for one start, or `off` for none. */
export const STEAM_APP_ID_VARIABLE = "OCHE_STEAM_APP_ID";

/** The largest app ID there can be. */
const MAX_APP_ID = 0xffff_ffff;

/**
 * The app ID to start with, or null to leave Steam alone, as anything but a number does. Only a
 * packaged game (`isPackaged`) uses the game's own: a development run would mix its saves with the
 * real ones of whoever plays it.
 */
export function steamAppId(
  env: Readonly<Record<string, string | undefined>>,
  isPackaged: boolean,
  configured: number | null = STEAM_APP_ID,
): number | null {
  const asked = env[STEAM_APP_ID_VARIABLE];
  if (asked === undefined || asked === "") return isPackaged ? configured : null;
  const id = /^\d+$/.test(asked) ? Number(asked) : 0;
  return id >= 1 && id <= MAX_APP_ID ? id : null;
}
