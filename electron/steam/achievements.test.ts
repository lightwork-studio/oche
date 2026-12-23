import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACHIEVEMENTS } from "../../src/core/meta/achievements";
import { NEW_PROFILE, type Profile } from "../../src/core/meta/profile";
import { createFakeSteam } from "../testing/fake-steam";
import {
  createAchievementSender,
  FIRST_RETRY_MS,
  LAST_RETRY_MS,
  REFUSALS_TO_LOG,
} from "./achievements";
import { STEAM_ACHIEVEMENTS, steamAchievements, TEST_APP_ID } from "./config";

const holding = (...ids: string[]): Profile => ({
  ...NEW_PROFILE,
  achievements: ids.map((id) => ({ id, run: 1 })),
});

describe("the names on Steam", () => {
  it("has one of its own for every achievement, and none for anything else", () => {
    expect(Object.keys(STEAM_ACHIEVEMENTS).sort()).toEqual(ACHIEVEMENTS.map((a) => a.id).sort());
    const names = Object.values(STEAM_ACHIEVEMENTS);
    expect(new Set(names).size).toBe(names.length);
    for (const name of names) expect(name).toMatch(/^[A-Z0-9_]{1,100}$/);
  });

  it("uses the test app's names only for the test app", () => {
    expect(steamAchievements(1234)).toBe(STEAM_ACHIEVEMENTS);
    const ids = ACHIEVEMENTS.map((a) => a.id);
    for (const [id, name] of Object.entries(steamAchievements(TEST_APP_ID))) {
      expect(ids).toContain(id);
      expect(name).toMatch(/^ACH_/);
    }
  });
});

describe("the sender", () => {
  const log = vi.fn();
  beforeEach(() => {
    vi.useFakeTimers();
    log.mockClear();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const names = { one: "ONE", two: "TWO" };

  it("sends what the profile holds, each once, and leaves out what Steam doesn't know", async () => {
    const steam = createFakeSteam(["ONE", "TWO"]);
    const sender = createAchievementSender(steam, names, log);
    sender.send(holding("one", "from-an-old-version"));
    await vi.advanceTimersByTimeAsync(0);
    expect([...steam.achieved]).toEqual(["ONE"]);
    sender.send(holding("one", "two"));
    sender.send(holding("one", "two"));
    await vi.advanceTimersByTimeAsync(0);
    sender.send(holding("one", "two"));
    await vi.advanceTimersByTimeAsync(0);
    expect(steam.asked).toEqual(["ONE", "TWO"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("takes in one that is earned while it is still sending", async () => {
    const steam = createFakeSteam(["ONE", "TWO"]);
    steam.now.callMs = 100;
    const sender = createAchievementSender(steam, names, log);
    sender.send(holding("one"));
    await vi.advanceTimersByTimeAsync(50);
    sender.send(holding("one", "two"));
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
    expect(steam.asked).toEqual(["ONE", "TWO"]);
    expect([...steam.achieved]).toEqual(["ONE", "TWO"]);
  });

  it("doesn't ask for one the player has on Steam", async () => {
    const steam = createFakeSteam(["ONE"]);
    steam.achieved.add("ONE");
    createAchievementSender(steam, names, log).send(holding("one"));
    await vi.advanceTimersByTimeAsync(LAST_RETRY_MS);
    expect(steam.asked).toEqual([]);
  });

  it("tries again until Steam has loaded the player's stats", async () => {
    const steam = createFakeSteam(["ONE"]);
    steam.now.statsLoaded = false;
    createAchievementSender(steam, names, log).send(holding("one"));
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
    expect(steam.achieved.size).toBe(0);
    steam.now.statsLoaded = true;
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS * 2);
    expect([...steam.achieved]).toEqual(["ONE"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks ever less often for one that Steam never takes, and for nothing once closed", async () => {
    const steam = createFakeSteam([]);
    const sender = createAchievementSender(steam, names, log);
    sender.send(holding("one"));
    await vi.advanceTimersByTimeAsync(60 * LAST_RETRY_MS);
    expect(steam.asked.length).toBeGreaterThan(50);
    expect(steam.asked.length).toBeLessThan(70);
    sender.close();
    const asked = steam.asked.length;
    await vi.advanceTimersByTimeAsync(10 * LAST_RETRY_MS);
    expect(steam.asked).toHaveLength(asked);
  });

  it("names those that Steam never takes, once and in one line, and only after a few tries", async () => {
    const steam = createFakeSteam(["TWO"]);
    const three = { ...names, three: "THREE" };
    createAchievementSender(steam, three, log).send(holding("one", "two", "three"));
    const isAsked = () => steam.asked.filter((name) => name === "ONE").length >= REFUSALS_TO_LOG;
    while (!isAsked()) {
      expect(log).not.toHaveBeenCalled();
      await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
    }
    await vi.advanceTimersByTimeAsync(60 * LAST_RETRY_MS);
    expect(log.mock.calls).toEqual([[expect.stringContaining("these achievements: ONE, THREE.")]]);
  });

  it("blames no achievement when it is Steam that fails", async () => {
    const steam = createFakeSteam(["ONE"]);
    steam.now.broken = new Error("no more Steam");
    createAchievementSender(steam, names, log).send(holding("one"));
    await vi.advanceTimersByTimeAsync(60 * LAST_RETRY_MS);
    expect(log).not.toHaveBeenCalled();
  });

  it("goes on when Steam fails", async () => {
    const steam = createFakeSteam(["ONE"]);
    steam.now.broken = new Error("no more Steam");
    createAchievementSender(steam, names, log).send(holding("one"));
    await vi.advanceTimersByTimeAsync(0);
    steam.now.broken = null;
    await vi.advanceTimersByTimeAsync(FIRST_RETRY_MS);
    expect([...steam.achieved]).toEqual(["ONE"]);
  });
});
