import { execSync, spawnSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";
import type { Before } from "./steam/test-account";

/**
 * `pnpm steam:test`: builds the game and plays it on the real Steam, as Valve's public test app. It
 * is the only thing that does, and it is for a person to run: Steam shows friends that you play
 * Spacewar, and achievements and a cloud file end up in your account. `docs/steam.md` says what to
 * look at.
 *
 * - `--pc 2` plays with the saves of a second PC, and `--offline` without Steam.
 * - `--app 1234` plays as another app, for the game's own once it is registered. That is on its real
 *   cloud file, so don't start the game itself between the first test and `--clean`.
 * - `--clean` gives your account back what it had before the test, and deletes the test's saves.
 */
// Node runs this file as it is, and finds other TypeScript files only by their full name.
const load = (path: string) => import(new URL(path, import.meta.url).href);
const config: typeof import("./steam/config") = await load("./steam/config.ts");
const account: typeof import("./steam/test-account") = await load("./steam/test-account.ts");
const { CLOUD_FILE, STEAM_APP_ID_VARIABLE, steamAchievements, steamAppId, TEST_APP_ID } = config;

const { values } = parseArgs({
  options: {
    pc: { type: "string", default: "1" },
    app: { type: "string", default: String(TEST_APP_ID) },
    offline: { type: "boolean", default: false },
    clean: { type: "boolean", default: false },
    // Only for the script itself.
    note: { type: "boolean", default: false },
  },
});
const appId = steamAppId({ [STEAM_APP_ID_VARIABLE]: values.app || "none" }, false) ?? 0;

/** The test's own saves, apart from a player's and from a development run's, and by app. */
const folder = join(
  process.env.APPDATA ?? join(homedir(), ".config"),
  "Oche Steam Test",
  String(appId),
);
/** What the account had before the first test. */
const noteFile = join(folder, "before.json");
const names = Object.values(steamAchievements(appId));

try {
  if (!/^[1-9]$/.test(values.pc)) throw new Error("--pc takes a number from 1 to 9");
  if (appId === 0) throw new Error("--app takes an app ID");
  if (values.clean) await clean();
  else if (values.note) await note();
  else play();
} catch (error) {
  console.error(`\n${error instanceof Error ? error.message : error}`);
  process.exitCode = 1;
}
// The connection to Steam would keep this process running.
process.exit();

/** The real Steam, as the app. */
function connect(): ReturnType<typeof import("steamworks.js").init> {
  const library = createRequire(import.meta.url)("steamworks.js") as typeof import("steamworks.js");
  try {
    return library.init(appId);
  } catch (error) {
    const why = error instanceof Error ? error.message : String(error);
    throw new Error(
      `Steam didn't let the test in: ${why}\nStart Steam and sign in, then try again.`,
    );
  }
}

function play(): void {
  if (!values.offline && !existsSync(noteFile)) {
    // In a process of its own, so that only the game is connected to Steam while it runs.
    const args = [import.meta.filename, "--note", "--app", String(appId)];
    const { status } = spawnSync(process.execPath, args, { stdio: "inherit" });
    if (status !== 0) throw new Error("The test doesn't start before it has noted what you have.");
  }
  execSync("pnpm build", { stdio: "inherit" });
  execSync("node electron/build.ts", { stdio: "inherit" });
  spawnSync(
    process.execPath,
    ["node_modules/electron/cli.js", ".", `--user-data-dir=${join(folder, `pc-${values.pc}`)}`],
    {
      stdio: "inherit",
      env: { ...process.env, [STEAM_APP_ID_VARIABLE]: values.offline ? "off" : String(appId) },
    },
  );
}

async function note(): Promise<void> {
  const before = await account.noteAccount(connect(), names, CLOUD_FILE);
  mkdirSync(folder, { recursive: true });
  writeFileSync(noteFile, JSON.stringify(before));
  console.log("Noted which achievements and cloud file you have, for --clean.");
  if (appId !== TEST_APP_ID) {
    console.log("--clean brings back exactly that. Don't start the game itself before you ran it.");
  }
}

async function clean(): Promise<void> {
  if (existsSync(noteFile)) {
    const before: Before = JSON.parse(readFileSync(noteFile, "utf8"));
    await account.restoreAccount(connect(), names, CLOUD_FILE, before, console.log);
    console.log(
      "Steam keeps the time you played and that you played it. Nobody can take that away.",
    );
  } else {
    console.log("The test never played on your Steam account.");
  }
  rmSync(folder, { recursive: true, force: true });
  console.log("The test's saves: deleted");
}
