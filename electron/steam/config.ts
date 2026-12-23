/**
 * The game's app ID on Steam. **The real one goes here**, once the game is registered with
 * Steamworks (`docs/steam.md`). While it is null the Steam bridge is off: the library isn't even
 * loaded.
 */
export const STEAM_APP_ID: number | null = null;

/** Valve's public test app, Spacewar. Only a test run asks for it, with `STEAM_APP_ID_VARIABLE`. */
export const TEST_APP_ID = 480;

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

/** The name of the one file the game has in Steam Cloud. */
export const CLOUD_FILE = "oche-saves.json";

/** The environment variable that sets another app ID for one start, or `off` for none. */
export const STEAM_APP_ID_VARIABLE = "OCHE_STEAM_APP_ID";

/** The largest app ID there can be. */
const MAX_APP_ID = 0xffff_ffff;

/** The app ID to start with, or null to leave Steam alone, as anything but a number does. */
export function steamAppId(
  env: Readonly<Record<string, string | undefined>>,
  configured: number | null = STEAM_APP_ID,
): number | null {
  const asked = env[STEAM_APP_ID_VARIABLE];
  if (asked === undefined || asked === "") return configured;
  const id = /^\d+$/.test(asked) ? Number(asked) : 0;
  return id >= 1 && id <= MAX_APP_ID ? id : null;
}
