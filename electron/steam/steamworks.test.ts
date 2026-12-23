import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it } from "vitest";
import { openSteamworks } from "./steamworks";

/**
 * The way to the real library, with a stand-in for `steamworks.js` in a folder of the test's own. The
 * real one is never loaded here: it would find the Steam client on the PC the test runs on.
 */
let dir = "";
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), "oche-steamworks-"));
  // The stand-in is CommonJS, as the package is.
  writeFileSync(join(dir, "package.json"), "{}");
});
afterEach(() => rmSync(dir, { recursive: true, force: true }));

const standIn = (code: string): void => writeFileSync(join(dir, "index.js"), code);

it("asks the library for the right things", () => {
  standIn(`
    const files = new Map();
    const got = new Set();
    exports.init = (appId) => ({
      localplayer: { getSteamId: () => ({ steamId64: 76561190000000001n }) },
      apps: { isSubscribed: () => appId === 7 },
      achievement: { isActivated: (n) => got.has(n), activate: (n) => n === "A" && !!got.add(n) },
      cloud: {
        isEnabledForAccount: () => true,
        isEnabledForApp: () => appId === 7,
        fileExists: (n) => files.has(n),
        readFile: (n) => files.get(n),
        writeFile: (n, text) => text !== "full" && !!files.set(n, text),
      },
    });`);
  const steam = openSteamworks(dir, 7);
  expect(steam.account()).toBe("76561190000000001");
  expect(steam.owned()).toBe(true);
  expect(openSteamworks(dir, 8).owned()).toBe(false);
  expect(steam.achievements.has("A")).toBe(false);
  expect(steam.achievements.unlock("A")).toBe(true);
  expect(steam.achievements.has("A")).toBe(true);
  expect(steam.achievements.unlock("B")).toBe(false);
  expect(steam.cloud.enabled()).toBe(true);
  expect(openSteamworks(dir, 8).cloud.enabled()).toBe(false);
  expect(steam.cloud.read("saves")).toBeNull();
  steam.cloud.write("saves", "text");
  expect(steam.cloud.read("saves")).toBe("text");
  expect(() => steam.cloud.write("saves", "full")).toThrow("didn't take");
});

it("says that the library is missing, or its DLL, or that it doesn't load", () => {
  expect(() => openSteamworks(join(dir, "nowhere"), 7)).toThrow("can't be loaded");
  // What the package does when its library or Valve's DLL beside it is gone.
  mkdirSync(join(dir, "dist"));
  standIn(`module.exports = require("./dist/steamworksjs.win32-x64-msvc.node");`);
  expect(() => openSteamworks(dir, 7)).toThrow("can't be loaded");
  writeFileSync(join(dir, "dist", "steamworksjs.win32-x64-msvc.node"), "not a library");
  expect(() => openSteamworks(dir, 7)).toThrow("can't be loaded");
});

it("says that Steam didn't let the game in", () => {
  standIn(`exports.init = () => { throw new Error("Cannot create IPC pipe to Steam client"); };`);
  expect(() => openSteamworks(dir, 7)).toThrow(
    "Steam didn't let the game in: Cannot create IPC pipe to Steam client",
  );
});
