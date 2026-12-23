import { execSync, spawnSync } from "node:child_process";
import { rmSync } from "node:fs";
import { createRequire } from "node:module";
import { homedir } from "node:os";
import { join } from "node:path";
import { parseArgs } from "node:util";

/**
 * `pnpm steam:test`: builds the game and plays it on the real Steam, as Valve's public test app. It
 * is the only thing that does, and it is for a person to run: Steam shows friends that you play
 * Spacewar, and achievements and a cloud file end up in your account. `docs/steam.md` says what to
 * look at.
 *
 * - `--pc 2` plays with the saves of a second PC, and `--offline` without Steam.
 * - `--clean` takes the test's achievements, cloud file and saves away again.
 */
// Node runs this file as it is, and finds other TypeScript files only by their full name.
const config: typeof import("./steam/config") = await import(
  new URL("./steam/config.ts", import.meta.url).href
);
const { CLOUD_FILE, STEAM_APP_ID_VARIABLE, TEST_ACHIEVEMENTS, TEST_APP_ID } = config;

const { values } = parseArgs({
  options: {
    pc: { type: "string", default: "1" },
    offline: { type: "boolean", default: false },
    clean: { type: "boolean", default: false },
  },
});
if (!/^[1-9]$/.test(values.pc)) throw new Error("--pc takes a number from 1 to 9");

/** The test's own saves, apart from a player's and from a development run's. */
const folder = join(process.env.APPDATA ?? join(homedir(), ".config"), "Oche Steam Test");

if (values.clean) clean();
else play();

function play(): void {
  execSync("pnpm build", { stdio: "inherit" });
  execSync("node electron/build.ts", { stdio: "inherit" });
  const appId = values.offline ? "off" : String(TEST_APP_ID);
  spawnSync(
    process.execPath,
    ["node_modules/electron/cli.js", ".", `--user-data-dir=${join(folder, `pc-${values.pc}`)}`],
    { stdio: "inherit", env: { ...process.env, [STEAM_APP_ID_VARIABLE]: appId } },
  );
}

function clean(): void {
  const { init } = createRequire(import.meta.url)(
    "steamworks.js",
  ) as typeof import("steamworks.js");
  const { achievement, cloud } = init(TEST_APP_ID);
  // Steam answers for achievements once it has loaded them.
  setTimeout(() => {
    for (const name of Object.values(TEST_ACHIEVEMENTS)) {
      console.log(`${name}: ${achievement.clear(name) ? "taken away" : "Steam didn't answer"}`);
    }
    const deleted = cloud.fileExists(CLOUD_FILE) && cloud.deleteFile(CLOUD_FILE);
    console.log(`${CLOUD_FILE}: ${deleted ? "deleted" : "there was none"}`);
    rmSync(folder, { recursive: true, force: true });
    process.exit(0);
  }, 3000);
}
