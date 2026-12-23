import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PLACEHOLDER_LADDER } from "../../src/core/content/ladder";
import { encodeProfile } from "../../src/core/meta/profile-save";
import { decodeRunSave } from "../../src/core/run/save";
import { memorySaveStorage } from "../../src/platform/save-slot";
import { createRunGame } from "../../src/render/run-scene";
import { createFakeSteam, type FakeSteam } from "../testing/fake-steam";
import { createPc } from "../testing/players-pcs";
import { SEND_AFTER_MS, SEND_WITHIN_MS, START_LIMIT_MS, startSteam } from "./bridge";
import { decodeCloudSaves } from "./cloud-files";
import { CLOUD_FILE, TEST_APP_ID } from "./config";
import { openSteamworks } from "./steamworks";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A PC with a player's saves on it, and the bridge as the main process starts it. */
function pc(steam: FakeSteam | (() => never), appId: number | null = 1234, seed = "run") {
  const player = createPc({ text: null }, "a");
  player.startWithoutSteam();
  player.playLeg(seed, 20);
  const { saves } = player;
  const states = memorySaveStorage();
  const log: string[] = [];
  const open = vi.fn(() => (typeof steam === "function" ? steam() : steam));
  let starts = 0;
  const start = (now?: () => number) =>
    startSteam({
      appId,
      open,
      saves,
      states,
      session: `${seed}-${++starts}`,
      log: (message) => log.push(message),
      ...(now === undefined ? {} : { now }),
    });
  return { player, saves, states, log, open, start };
}

const cloudOf = (steam: FakeSteam) => decodeCloudSaves(steam.files.get(CLOUD_FILE) ?? "");

// The first game made takes seconds on a busy PC.
describe("without Steam", { timeout: 30_000 }, () => {
  /** The game starts on the same saves, which are as they were, and goes on saving. */
  const playsOn = ({ player, saves, start }: ReturnType<typeof pc>): void => {
    const before = [...saves.files];
    const bridge = start();
    expect([...saves.files]).toEqual(before);
    const game = createRunGame("page", { storage: saves, start: "title" });
    game.flush();
    expect(player.run()?.seed).toBe("run");
    player.playLeg("", 15);
    expect(() => {
      bridge.saved("run");
      bridge.saved("profile");
      vi.advanceTimersByTime(60_000);
      bridge.close();
    }).not.toThrow();
    expect(player.darts()).toBe(35);
  };

  it("doesn't even load the library when there is no app ID", () => {
    const steam = createFakeSteam();
    const game = pc(steam, null);
    playsOn(game);
    expect(game.open).not.toHaveBeenCalled();
    expect(game.states.files.size).toBe(0);
    expect(game.log).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["Steam isn't running", "Steam didn't let the game in: Cannot create IPC pipe"],
    ["the library fails", "panicked"],
  ])("plays on when %s", (_what, message) => {
    const game = pc(() => {
      throw new Error(message);
    });
    playsOn(game);
    expect(game.log).toEqual([`off: ${message}`]);
    expect(game.states.files.size).toBe(0);
  });

  it("plays on when the library or its DLL is missing", () => {
    const game = pc(() => openSteamworks("no-such-folder", TEST_APP_ID) as never);
    playsOn(game);
    expect(game.log[0]).toContain("off: the Steam library can't be loaded");
  });

  it("plays on when the account doesn't own the game", () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    steam.now.owned = false;
    const game = pc(steam);
    playsOn(game);
    expect(game.log).toEqual(["off: this account doesn't own the game"]);
    expect([steam.asked, steam.files.size]).toEqual([[], 0]);
  });

  it("plays on when Steam is closed or fails while the game runs", () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    const { player, saves, start } = pc(steam);
    const bridge = start();
    steam.now.broken = new Error("Steam is gone");
    player.playLeg("", 15);
    bridge.saved("run");
    bridge.saved("profile");
    expect(() => vi.advanceTimersByTime(60_000)).not.toThrow();
    expect(player.darts()).toBe(35);
    // Steam is back, and the next save brings everything.
    steam.now.broken = null;
    bridge.saved("profile");
    vi.advanceTimersByTime(SEND_AFTER_MS);
    expect(cloudOf(steam).profile).toBe(saves.files.get("profile"));
  });

  it("plays on when every call after the start fails", () => {
    const steam = createFakeSteam();
    const broken = { ...steam, cloud: { ...steam.cloud, enabled: () => fail("cloud") } };
    const fail = (what: string): never => {
      throw new Error(what);
    };
    const game = pc(broken);
    playsOn(game);
    expect(game.log).toContain("the saves stay on this PC for now: cloud");
  });
});

describe("achievements", () => {
  it("sends what was earned offline at the start, and what is earned now as it is saved", () => {
    const steam = createFakeSteam(["FIRST_LEG", "FIRST_MAXIMUM"]);
    const { player, saves, start } = pc(steam);
    expect(player.profile().achievements.map((e) => e.id)).toContain("first-leg");
    const bridge = start();
    expect([...steam.achieved]).toEqual(["FIRST_LEG"]);
    const more = { ...player.profile() };
    saves.write(
      "profile",
      encodeProfile({
        ...more,
        achievements: [...more.achievements, { id: "first-maximum", run: 1 }],
      }),
    );
    bridge.saved("profile");
    // Not while the page waits for its save.
    expect(steam.achieved.has("FIRST_MAXIMUM")).toBe(false);
    vi.advanceTimersByTime(0);
    expect(steam.achieved.has("FIRST_MAXIMUM")).toBe(true);
  });

  it("never takes one from Steam into the profile", () => {
    const steam = createFakeSteam(["DARTS_20000"]);
    steam.achieved.add("DARTS_20000");
    const { player, start } = pc(steam);
    const before = player.profile();
    start();
    expect(player.profile()).toEqual(before);
  });

  it("sends the ones that came from another PC", () => {
    const steam = createFakeSteam(["RUN_WON"]);
    const first = pc(steam);
    const { profile } = first.player;
    first.saves.write(
      "profile",
      encodeProfile({ ...profile(), achievements: [{ id: "run-won", run: 1 }] }),
    );
    first.start();
    steam.achieved.clear();
    const second = pc(steam);
    second.saves.files.clear();
    second.start();
    expect([...steam.achieved]).toEqual(["RUN_WON"]);
  });

  it("sends them with Steam Cloud switched off, and leaves the cloud alone", () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    steam.now.cloudOn = false;
    const { player, start } = pc(steam);
    const bridge = start();
    player.playLeg("", 15);
    bridge.saved("run");
    vi.advanceTimersByTime(SEND_WITHIN_MS);
    expect([...steam.achieved]).toEqual(["FIRST_LEG"]);
    expect(steam.files.size).toBe(0);
  });
});

describe("cloud saves", () => {
  it("brings the saves in before the page can read them", () => {
    const steam = createFakeSteam();
    pc(steam).start();
    const second = pc(steam);
    second.saves.files.clear();
    second.start();
    expect(decodeRunSave(second.saves.files.get("run") ?? "", PLACEHOLDER_LADDER).run.seed).toBe(
      "run",
    );
    expect(second.player.darts()).toBe(20);
  });

  it("sends a save once the saves have settled, never inside the write itself", () => {
    const steam = createFakeSteam();
    const { player, saves, start } = pc(steam);
    const bridge = start();
    const before = steam.files.get(CLOUD_FILE);
    player.playLeg("", 15);
    bridge.saved("run");
    bridge.saved("profile");
    vi.advanceTimersByTime(SEND_AFTER_MS - 1);
    expect(steam.files.get(CLOUD_FILE)).toBe(before);
    vi.advanceTimersByTime(1);
    expect(cloudOf(steam)).toMatchObject({
      run: saves.files.get("run"),
      profile: saves.files.get("profile"),
    });
  });

  it("doesn't wait for ever while the game keeps saving", () => {
    const steam = createFakeSteam();
    const { player, start } = pc(steam);
    const bridge = start();
    const before = steam.files.get(CLOUD_FILE);
    player.playLeg("", 15);
    for (let ms = 0; ms < SEND_WITHIN_MS; ms += 1000) {
      expect(steam.files.get(CLOUD_FILE)).toBe(before);
      bridge.saved("run");
      vi.advanceTimersByTime(1000);
    }
    expect(steam.files.get(CLOUD_FILE)).not.toBe(before);
  });

  it("syncs nothing once the game ends, and the rest at the next start", () => {
    const steam = createFakeSteam();
    const { player, saves, start } = pc(steam);
    const bridge = start();
    const before = steam.files.get(CLOUD_FILE);
    player.playLeg("", 15);
    bridge.saved("run");
    bridge.close();
    bridge.saved("profile");
    vi.advanceTimersByTime(60_000);
    expect(steam.files.get(CLOUD_FILE)).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
    start();
    expect(cloudOf(steam).profile).toBe(saves.files.get("profile"));
  });

  it("goes on with this PC's saves when Steam takes too long, and syncs at the next start", () => {
    const steam = createFakeSteam();
    pc(steam).start();
    const slow = pc(steam, 1234, "other");
    const before = [...slow.saves.files];
    let ms = 0;
    const bridge = slow.start(() => {
      ms += START_LIMIT_MS;
      return ms;
    });
    expect(slow.log).toContain("the saves stay on this PC for now: it took too long");
    bridge.saved("run");
    vi.advanceTimersByTime(SEND_WITHIN_MS);
    expect([...slow.saves.files]).toEqual(before);
    slow.start();
    expect(slow.player.darts()).toBe(40);
  });

  it("leaves another account's cloud and achievements alone", () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    const game = pc(steam);
    game.start();
    const other = createFakeSteam(["FIRST_LEG"]);
    other.now.account = "76561190000000002";
    game.open.mockReturnValue(other);
    game.start();
    expect(game.log.at(-1)).toBe("off: the saves on this PC belong to another Steam account");
    expect([other.asked, other.files.size]).toEqual([[], 0]);
  });

  it("puts no account in the cloud or the log", () => {
    const steam = createFakeSteam();
    const { log, start } = pc(steam);
    start();
    expect(steam.files.get(CLOUD_FILE)).not.toContain(steam.now.account);
    expect(log.join("\n")).not.toContain(steam.now.account);
  });
});
