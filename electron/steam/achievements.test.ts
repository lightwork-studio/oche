import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ACHIEVEMENTS } from "../../src/core/meta/achievements";
import { NEW_PROFILE, type Profile } from "../../src/core/meta/profile";
import { createFakeSteam } from "../testing/fake-steam";
import {
  createAchievementSender,
  FIRST_RETRY_MS,
  LAST_RETRY_MS,
  STEAM_ACHIEVEMENTS,
  steamAchievements,
} from "./achievements";
import { TEST_APP_ID } from "./config";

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
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });
  const names = { one: "ONE", two: "TWO" };

  it("sends what the profile holds, each once, and leaves out what Steam doesn't know", () => {
    const steam = createFakeSteam(["ONE", "TWO"]);
    const sender = createAchievementSender(steam.achievements, names);
    sender.send(holding("one", "from-an-old-version"));
    expect([...steam.achieved]).toEqual(["ONE"]);
    sender.send(holding("one", "two"));
    sender.send(holding("one", "two"));
    expect(steam.asked).toEqual(["ONE", "TWO"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("doesn't ask for one the player has on Steam", () => {
    const steam = createFakeSteam(["ONE"]);
    steam.achieved.add("ONE");
    createAchievementSender(steam.achievements, names).send(holding("one"));
    expect(steam.asked).toEqual([]);
  });

  it("tries again until Steam has loaded the player's stats", () => {
    const steam = createFakeSteam(["ONE"]);
    steam.now.statsLoaded = false;
    createAchievementSender(steam.achievements, names).send(holding("one"));
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect(steam.achieved.size).toBe(0);
    steam.now.statsLoaded = true;
    vi.advanceTimersByTime(FIRST_RETRY_MS * 2);
    expect([...steam.achieved]).toEqual(["ONE"]);
    expect(vi.getTimerCount()).toBe(0);
  });

  it("asks ever less often for one that Steam never takes, and for nothing once closed", () => {
    const steam = createFakeSteam([]);
    const sender = createAchievementSender(steam.achievements, names);
    sender.send(holding("one"));
    vi.advanceTimersByTime(60 * LAST_RETRY_MS);
    expect(steam.asked.length).toBeGreaterThan(50);
    expect(steam.asked.length).toBeLessThan(70);
    sender.close();
    const asked = steam.asked.length;
    vi.advanceTimersByTime(10 * LAST_RETRY_MS);
    expect(steam.asked).toHaveLength(asked);
  });

  it("goes on when Steam fails", () => {
    const steam = createFakeSteam(["ONE"]);
    steam.now.broken = new Error("no more Steam");
    const sender = createAchievementSender(steam.achievements, names);
    expect(() => sender.send(holding("one"))).not.toThrow();
    steam.now.broken = null;
    vi.advanceTimersByTime(FIRST_RETRY_MS);
    expect([...steam.achieved]).toEqual(["ONE"]);
  });
});
