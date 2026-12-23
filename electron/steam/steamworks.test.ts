import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { createSteamworks, LIBRARY_FILE } from "./steamworks";

/**
 * The way to the real library, with a stand-in for it. The real one is never loaded here: it would
 * find the Steam client on the PC the test runs on.
 */
beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

function standIn() {
  const files = new Map<string, string>();
  const got = new Set<string>();
  /** What Steam makes of a text it is given, when it says that it has written it. */
  const cloud = { keep: (text: string): string | null => text, says: true };
  let game = 0;
  const library = {
    init: vi.fn((appId: number) => {
      game = appId;
    }),
    runCallbacks: vi.fn(),
    localplayer: { getSteamId: () => ({ steamId64: 76561198000000001n }) },
    apps: { isSubscribed: () => game === 7 },
    achievement: {
      isActivated: (name: string) => got.has(name),
      activate: (name: string) => name === "A" && got.add(name).size > 0,
    },
    cloud: {
      isEnabledForAccount: () => true,
      isEnabledForApp: () => game === 7,
      fileExists: (name: string) => files.has(name),
      readFile: (name: string) => files.get(name) ?? "",
      writeFile(name: string, text: string) {
        const kept = cloud.keep(text);
        if (kept !== null) files.set(name, kept);
        return cloud.says;
      },
    },
  };
  const load = vi.fn((_: string): unknown => library);
  return { library, load, cloud, steam: (appId = 7) => createSteamworks("lib", appId, load) };
}

it("asks the library for the right things", () => {
  const { library, load, steam: open } = standIn();
  const steam = open();
  expect(load).not.toHaveBeenCalled();
  expect(() => steam.cloudEnabled()).toThrow("isn't connected");
  expect(steam.connect()).toEqual({ account: "76561198000000001", owned: true });
  expect(load).toHaveBeenCalledExactlyOnceWith(join("lib", LIBRARY_FILE));
  expect(library.init).toHaveBeenCalledExactlyOnceWith(7);
  // Steam's news come only when they are asked for.
  vi.advanceTimersByTime(1000);
  expect(library.runCallbacks.mock.calls.length).toBeGreaterThan(20);

  expect(steam.hasAchievement("A")).toBe(false);
  expect(steam.unlockAchievement("A")).toBe(true);
  expect(steam.hasAchievement("A")).toBe(true);
  expect(steam.unlockAchievement("B")).toBe(false);
  expect(steam.cloudEnabled()).toBe(true);
  expect(steam.readCloud("saves")).toBeNull();
  steam.writeCloud("saves", "text");
  expect(steam.readCloud("saves")).toBe("text");

  const other = open(8);
  expect(other.connect().owned).toBe(false);
  expect(other.cloudEnabled()).toBe(false);
});

it("doesn't believe a write that Steam didn't keep", () => {
  const { cloud, steam: open } = standIn();
  const steam = open();
  steam.connect();
  steam.writeCloud("saves", "old");
  Object.assign(cloud, { says: false, keep: () => null });
  expect(() => steam.writeCloud("saves", "new")).toThrow("didn't take");
  cloud.says = true;
  for (const kept of [null, "", "ne"]) {
    cloud.keep = () => kept;
    expect(() => steam.writeCloud("saves", "new"), `kept ${kept}`).toThrow("didn't take");
  }
});

it("says that Steam didn't let the game in", () => {
  const { library, steam } = standIn();
  library.init.mockImplementation(() => {
    throw new Error("Cannot create IPC pipe to Steam client\nmore");
  });
  expect(() => steam().connect()).toThrow(
    /^Steam didn't let the game in: Cannot create IPC pipe to Steam client$/,
  );
  expect(vi.getTimerCount()).toBe(0);
});

it("says that the library is missing, or what else may be when it doesn't load", () => {
  const dir = mkdtempSync(join(tmpdir(), "oche-steamworks-"));
  try {
    // These go through Node's own loader, which finds no library here.
    expect(() => createSteamworks(dir, 7).connect()).toThrow(
      /^the Steam library can't be loaded: .*It isn't there$/,
    );
    writeFileSync(join(dir, LIBRARY_FILE), "not a library");
    expect(() => createSteamworks(dir, 7).connect()).toThrow(
      /^the Steam library can't be loaded: .*It is there.*steam_api64\.dll.*Visual C\+\+ runtime$/,
    );
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
