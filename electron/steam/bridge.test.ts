import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { encodeProfile } from "../../src/core/meta/profile-save";
import { memorySaveStorage } from "../../src/platform/save-slot";
import { createRunGame } from "../../src/render/run-scene";
import type { FileStore } from "../file-store";
import { createFakeSteam, type FakeSteam } from "../testing/fake-steam";
import { createPc } from "../testing/players-pcs";
import { SEND_AFTER_MS, SEND_WITHIN_MS, START_LIMIT_MS, startSteam } from "./bridge";
import { answerCall, CALL_LIMIT_MS, type Call, createSteamClient, type Worker } from "./client";
import { decodeCloudSaves } from "./cloud-files";
import { CLOUD_FILE, STEAM_ACHIEVEMENTS, TEST_APP_ID } from "./config";
import { createSteamworks } from "./steamworks";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

const pass = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** A PC with a player's saves on it, and the bridge as the main process starts it. */
async function pc(steam: FakeSteam, appId: number | null = 1234, seed = "run") {
  const player = createPc({ text: null }, "a");
  await player.start({ sync: false });
  player.playLeg(seed, 20);
  const { files } = player;
  const saves: FileStore = {
    read: (name) => files.get(name) ?? null,
    write: (name, text) => void files.set(name, text),
    remove: (name) => void files.delete(name),
  };
  const states = memorySaveStorage();
  const log: string[] = [];
  const open = vi.fn((_: number) => steam);
  let starts = 0;
  /** Starts the bridge, and says how long that took. */
  const timed = async (as = appId) => {
    const at = performance.now();
    let took = -1;
    const session = `${seed}-${++starts}`;
    const starting = startSteam({
      appId: as,
      open,
      saves,
      states,
      session,
      log: (message) => log.push(message),
    }).then((bridge) => {
      took = performance.now() - at;
      return bridge;
    });
    while (took < 0) await pass(10);
    return { bridge: await starting, took };
  };
  const start = async (as = appId) => (await timed(as)).bridge;
  return { player, files, saves, states, log, open, timed, start };
}

const cloudOf = (steam: FakeSteam) => decodeCloudSaves(steam.files.get(CLOUD_FILE) ?? "");

/** A Steam whose process does what `answer` says. */
const steamOf = (answer: (call: Call, reply: Listener) => void) => {
  let reply: Listener = () => {};
  const kill = vi.fn();
  const worker: Worker = {
    postMessage: (call) => answer(call, reply),
    on: (event, listener) => {
      if (event === "message") reply = listener as Listener;
    },
    kill,
  };
  return {
    steam: Object.assign(
      createFakeSteam(),
      createSteamClient(worker, () => {}),
    ),
    kill,
  };
};
type Listener = (answer: ReturnType<typeof answerCall>) => void;

// The first game made takes seconds on a busy PC.
describe("without Steam", { timeout: 30_000 }, () => {
  /** The game starts on the same saves, which are as they were, and goes on saving. */
  const playsOn = async ({ player, files, start }: Awaited<ReturnType<typeof pc>>) => {
    const before = [...files];
    const bridge = await start();
    expect([...files]).toEqual(before);
    const game = createRunGame("page", { storage: bridge.saves, start: "title" });
    game.flush();
    expect(player.run()?.seed).toBe("run");
    player.playLeg("", 15);
    bridge.saved("run");
    bridge.saved("profile");
    await pass(60_000);
    bridge.close();
    expect(player.darts()).toBe(35);
  };

  it("doesn't even load the library when there is no app ID", async () => {
    const game = await pc(createFakeSteam(), null);
    await playsOn(game);
    expect(game.open).not.toHaveBeenCalled();
    expect(game.states.files.size).toBe(0);
    expect(game.log).toEqual([]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it.each([
    ["Steam isn't running", "Steam didn't let the game in: Cannot create IPC pipe"],
    ["the library fails", "panicked"],
  ])("plays on when %s", async (_what, message) => {
    const steam = createFakeSteam();
    steam.now.broken = new Error(message);
    const game = await pc(steam);
    await playsOn(game);
    expect(game.log).toEqual([`off: ${message}`]);
    expect(game.states.files.size).toBe(0);
    expect(steam.isClosed).toBe(true);
  });

  it("plays on when the process for Steam can't even be started", async () => {
    const game = await pc(createFakeSteam());
    game.open.mockImplementation(() => {
      throw new Error("no more processes");
    });
    await playsOn(game);
    expect(game.log).toEqual(["off: no more processes"]);
  });

  it("plays on when the library or its DLL is missing", async () => {
    const library = createSteamworks("no-such-folder", TEST_APP_ID);
    const { steam } = steamOf((call, reply) =>
      queueMicrotask(() => reply(answerCall(library, call))),
    );
    const game = await pc(steam);
    await playsOn(game);
    expect(game.log).toHaveLength(1);
    expect(game.log[0]).toContain("off: the Steam library can't be loaded");
  });

  it.each(["connect", "readCloud"])("plays on when %s never answers", async (method) => {
    const answers = { connect: { account: "76561198000000001", owned: true }, cloudEnabled: true };
    const { steam, kill } = steamOf((call, reply) => {
      if (call.method === method) return;
      const value = answers[call.method as keyof typeof answers];
      queueMicrotask(() => reply({ ok: true, value }));
    });
    const game = await pc(steam);
    const { took, bridge } = await game.timed();
    expect(took).toBeLessThan(START_LIMIT_MS + 100);
    expect(game.log).toContain("the saves stay on this PC for now: Steam takes too long");
    await pass(CALL_LIMIT_MS);
    expect(kill).toHaveBeenCalledOnce();
    bridge.close();
    await playsOn(game);
  });

  it("plays on when the account doesn't own the game", async () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    steam.now.owned = false;
    const game = await pc(steam);
    await playsOn(game);
    expect(game.log).toEqual(["off: this account doesn't own the game"]);
    expect([steam.asked, steam.files.size, steam.isClosed]).toEqual([[], 0, true]);
  });

  it.each(["", "0", "undefined"])("plays on when the account is %j", async (account) => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    steam.now.account = account;
    const game = await pc(steam);
    await playsOn(game);
    expect(game.log).toEqual(["off: nobody is signed in to Steam"]);
    expect([steam.asked, steam.files.size, game.states.files.size]).toEqual([[], 0, 0]);
  });

  it("plays on when Steam is closed or fails while the game runs", async () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    const { player, files, log, start } = await pc(steam);
    const bridge = await start();
    steam.now.broken = new Error("Steam is gone");
    player.playLeg("", 15);
    bridge.saved("run");
    bridge.saved("profile");
    await pass(60_000);
    expect(player.darts()).toBe(35);
    expect(log.at(-1)).toBe("the saves weren't sent: Steam is gone");
    // Steam is back, and the next save brings everything.
    steam.now.broken = null;
    bridge.saved("profile");
    await pass(SEND_AFTER_MS);
    expect(cloudOf(steam).profile).toBe(files.get("profile"));
    expect(log.at(-1)).toBe("the saves are in step with the cloud");
  });

  it.each([
    ["isn't there any more", 1234],
    ["is off", null],
  ])("finishes the last sync's work when Steam %s", async (_what, appId) => {
    const steam = createFakeSteam();
    await (await pc(steam)).start();
    const game = await pc(steam, 1234, "other");
    game.files.clear();
    const { write } = game.saves;
    game.saves.write = (name, text) => {
      if (name.startsWith("profile")) throw new Error("EBUSY");
      write(name, text);
    };
    const bridge = await game.start();
    expect(bridge.saves.read("profile")).toBe(cloudOf(steam).profile);
    expect(game.files.has("profile")).toBe(false);
    bridge.close();
    game.saves.write = write;
    steam.now.broken = new Error("no Steam");
    await game.start(appId);
    expect(game.files.get("profile")).toBe(cloudOf(steam).profile);
    expect(game.player.darts()).toBe(20);
  });
});

describe("the time the start takes", { timeout: 30_000 }, () => {
  it("stays within the limit with every achievement held and a slow Steam", async () => {
    const game = await pc(createFakeSteam());
    const achievements = Object.keys(STEAM_ACHIEVEMENTS).map((id) => ({ id, run: 1 }));
    game.files.set("profile", encodeProfile({ ...game.player.profile(), achievements }));
    // Four calls bring the saves in, and each achievement takes two more.
    for (const callMs of [500, 1000, 2000]) {
      const steam = createFakeSteam(Object.values(STEAM_ACHIEVEMENTS));
      steam.now.callMs = callMs;
      game.open.mockReturnValue(steam);
      const { bridge, took } = await game.timed();
      expect(took, `${callMs} ms per call`).toBeLessThanOrEqual(Math.min(3 * callMs + 10, 3010));
      expect(steam.achieved.size).toBe(0);
      if (callMs === 500) {
        // The saves don't wait until all of them are sent.
        await pass(4 * callMs);
        expect(steam.files.has(CLOUD_FILE)).toBe(true);
        expect(steam.achieved.size).toBeLessThan(3);
      }
      await pass(60 * callMs);
      expect(steam.achieved.size).toBe(achievements.length);
      bridge.close();
    }
  });

  it("goes on with this PC's saves when it runs out, and syncs at the next start", async () => {
    const steam = createFakeSteam();
    await (await pc(steam)).start();
    await pass(0);
    const slow = await pc(steam, 1234, "other");
    const before = [...slow.files];
    steam.now.callMs = START_LIMIT_MS;
    const { bridge, took } = await slow.timed();
    expect(took).toBeLessThanOrEqual(START_LIMIT_MS + 10);
    expect(slow.log).toContain("the saves stay on this PC for now: Steam takes too long");
    // What arrives later changes nothing under the page.
    steam.now.callMs = 0;
    await pass(5 * START_LIMIT_MS);
    bridge.saved("run");
    await pass(SEND_WITHIN_MS);
    expect([...slow.files]).toEqual(before);
    await slow.start();
    expect(slow.player.kept("run")).toHaveLength(1);
  });
});

describe("achievements", { timeout: 30_000 }, () => {
  it("sends what was earned offline at the start, and what is earned now as it is saved", async () => {
    const steam = createFakeSteam(["FIRST_LEG", "FIRST_MAXIMUM"]);
    const { player, saves, start } = await pc(steam);
    expect(player.profile().achievements.map((e) => e.id)).toContain("first-leg");
    const bridge = await start();
    await pass(0);
    expect([...steam.achieved]).toEqual(["FIRST_LEG"]);
    const now = player.profile();
    const achievements = [...now.achievements, { id: "first-maximum", run: 1 }];
    saves.write("profile", encodeProfile({ ...now, achievements }));
    bridge.saved("profile");
    // Not while the page waits for its save.
    expect(steam.achieved.has("FIRST_MAXIMUM")).toBe(false);
    await pass(0);
    expect(steam.achieved.has("FIRST_MAXIMUM")).toBe(true);
  });

  it("never takes one from Steam into the profile", async () => {
    const steam = createFakeSteam(["DARTS_20000"]);
    steam.achieved.add("DARTS_20000");
    const { player, start } = await pc(steam);
    const before = player.profile();
    await start();
    await pass(SEND_WITHIN_MS);
    expect(player.profile()).toEqual(before);
  });

  it("sends the ones that came from another PC", async () => {
    const steam = createFakeSteam(["RUN_WON"]);
    const first = await pc(steam);
    const achievements = [{ id: "run-won", run: 1 }];
    first.saves.write("profile", encodeProfile({ ...first.player.profile(), achievements }));
    await first.start();
    await pass(0);
    steam.achieved.clear();
    const second = await pc(steam);
    second.files.clear();
    await second.start();
    await pass(0);
    expect([...steam.achieved]).toEqual(["RUN_WON"]);
  });

  it("sends them with Steam Cloud switched off, and leaves the cloud alone", async () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    steam.now.cloudOn = false;
    const { player, log, start } = await pc(steam);
    const bridge = await start();
    player.playLeg("", 15);
    bridge.saved("run");
    await pass(SEND_WITHIN_MS);
    expect([...steam.achieved]).toEqual(["FIRST_LEG"]);
    expect(steam.files.size).toBe(0);
    expect(log).toEqual(["on, as app 1234", "the cloud is switched off"]);
  });
});

describe("cloud saves", { timeout: 30_000 }, () => {
  it("brings the saves in before the page can read them", async () => {
    const steam = createFakeSteam();
    await (await pc(steam)).start();
    await pass(0);
    const second = await pc(steam);
    second.files.clear();
    const bridge = await second.start();
    expect(bridge.saves.read("run")).toBe(cloudOf(steam).run);
    expect(second.player.run()?.seed).toBe("run");
    expect(second.player.darts()).toBe(20);
  });

  it("sends a save once the saves have settled, never inside the write itself", async () => {
    const steam = createFakeSteam();
    const { player, files, start } = await pc(steam);
    const bridge = await start();
    await pass(0);
    const before = steam.files.get(CLOUD_FILE);
    player.playLeg("", 15);
    bridge.saved("run");
    bridge.saved("profile");
    await pass(SEND_AFTER_MS - 1);
    expect(steam.files.get(CLOUD_FILE)).toBe(before);
    await pass(1);
    expect(cloudOf(steam)).toMatchObject({ run: files.get("run"), profile: files.get("profile") });
  });

  it("doesn't wait for ever while the game keeps saving", async () => {
    const steam = createFakeSteam();
    const { player, start } = await pc(steam);
    const bridge = await start();
    await pass(0);
    const before = steam.files.get(CLOUD_FILE);
    player.playLeg("", 15);
    for (let ms = 0; ms < SEND_WITHIN_MS; ms += 1000) {
      expect(steam.files.get(CLOUD_FILE)).toBe(before);
      bridge.saved("run");
      await pass(1000);
    }
    expect(steam.files.get(CLOUD_FILE)).not.toBe(before);
  });

  it("sends what was saved while it was sending", async () => {
    const steam = createFakeSteam();
    const { player, files, start } = await pc(steam);
    const bridge = await start();
    await pass(0);
    steam.now.callMs = 5000;
    player.playLeg("", 15);
    bridge.saved("profile");
    await pass(SEND_AFTER_MS + 1000);
    player.playLeg("", 16);
    bridge.saved("profile");
    await pass(20_000);
    expect(cloudOf(steam).profile).toBe(files.get("profile"));
  });

  it("syncs nothing once the game ends, and the rest at the next start", async () => {
    const steam = createFakeSteam();
    const { player, files, log, open, start } = await pc(steam);
    const bridge = await start();
    await pass(0);
    const [before, said] = [steam.files.get(CLOUD_FILE), log.length];
    player.playLeg("", 15);
    bridge.saved("run");
    bridge.close();
    bridge.saved("profile");
    await pass(60_000);
    expect(steam.files.get(CLOUD_FILE)).toBe(before);
    expect(vi.getTimerCount()).toBe(0);
    expect(steam.isClosed).toBe(true);
    expect(log).toHaveLength(said);
    const again = createFakeSteam();
    again.files.set(CLOUD_FILE, before ?? "");
    open.mockReturnValue(again);
    await start();
    await pass(0);
    expect(cloudOf(again).profile).toBe(files.get("profile"));
  });

  it("says that the first upload failed, and nothing else until one arrives", async () => {
    const steam = createFakeSteam();
    const full = vi.fn(() => Promise.reject(new Error("Steam Cloud didn't take it")));
    const { writeCloud } = steam;
    Object.assign(steam, { writeCloud: full });
    const { player, log, start } = await pc(steam);
    const bridge = await start();
    await pass(0);
    const failed = "the saves weren't sent: Steam Cloud didn't take it";
    expect(log).toEqual(["on, as app 1234", failed]);
    player.playLeg("", 15);
    bridge.saved("profile");
    await pass(SEND_AFTER_MS);
    expect(full).toHaveBeenCalledTimes(2);
    expect(log).toHaveLength(2);
    // Without anything new saved, it is still to be sent.
    Object.assign(steam, { writeCloud });
    bridge.saved("profile");
    await pass(SEND_AFTER_MS);
    expect(log).toEqual(["on, as app 1234", failed, "the saves are in step with the cloud"]);
    expect(steam.files.has(CLOUD_FILE)).toBe(true);
  });

  it("leaves another account's cloud and achievements alone", async () => {
    const steam = createFakeSteam(["FIRST_LEG"]);
    const game = await pc(steam);
    await game.start();
    // Also once the state of the sync is damaged.
    for (const state of [game.states.files.get("sync") ?? "", "damaged"]) {
      const other = createFakeSteam(["FIRST_LEG"]);
      other.now.account = "76561198000000002";
      game.open.mockReturnValue(other);
      game.states.files.set("sync", state);
      await game.start();
      await pass(SEND_WITHIN_MS);
      expect(game.log.at(-1)).toBe("off: the saves on this PC belong to another Steam account");
      expect([other.asked, other.files.size]).toEqual([[], 0]);
    }
  });

  it("puts no account in the cloud or the log", async () => {
    const steam = createFakeSteam();
    const { log, start } = await pc(steam);
    await start();
    await pass(0);
    expect(steam.files.get(CLOUD_FILE)).not.toContain(steam.now.account);
    expect(log.join("\n")).not.toContain(steam.now.account);
  });
});
