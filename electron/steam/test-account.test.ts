import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { noteAccount, restoreAccount, STATS_LIMIT_MS, type TestedSteam } from "./test-account";

const FILE = "saves.json";
const NAMES = ["ONE", "TWO", "THREE"];

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** An account with `achieved` and `cloud`, on a Steam that needs a second to load it. */
function account(achieved: string[], cloud: string | null) {
  const has = new Set(achieved);
  const files = new Map(cloud === null ? [] : [[FILE, cloud]]);
  const now = { answers: true };
  const ready = performance.now() + 1000;
  const isLoaded = (): boolean => now.answers && performance.now() >= ready;
  const steam: TestedSteam = {
    achievement: {
      isActivated: (name) => isLoaded() && has.has(name),
      clear: (name) => isLoaded() && has.delete(name),
    },
    cloud: {
      fileExists: (name) => files.has(name),
      readFile: (name) => files.get(name) ?? "",
      writeFile: (name, text) => files.set(name, text).size > 0,
      deleteFile: (name) => files.delete(name),
    },
    stats: { store: isLoaded },
  };
  const everything = () => ({ achieved: [...has].sort(), cloud: files.get(FILE) ?? null });
  return { steam, has, files, now, everything };
}

/** Waits for `work`, and lets the time it needs go by. */
async function done<T>(work: Promise<T>): Promise<T> {
  const settled = Promise.allSettled([work]);
  await vi.advanceTimersByTimeAsync(STATS_LIMIT_MS);
  await settled;
  return work;
}

it.each([
  [["TWO", "OF-ANOTHER"], "a real save"],
  [[], null],
])("gives the account back what it had: %j and %j", async (achieved, cloud) => {
  const { steam, has, files, everything } = account(achieved, cloud);
  const had = everything();
  const before = await done(noteAccount(steam, NAMES, FILE));
  for (const name of ["ONE", "TWO"]) has.add(name);
  files.set(FILE, "a test's save");
  const said: string[] = [];
  await done(restoreAccount(steam, NAMES, FILE, before, (m) => said.push(m)));
  expect(everything()).toEqual(had);
  expect(said).toContain("ONE: taken away");
});

it("fails and changes nothing when Steam doesn't answer", async () => {
  const { steam, now, everything } = account(["ONE"], "a test's save");
  now.answers = false;
  await expect(done(noteAccount(steam, NAMES, FILE))).rejects.toThrow("didn't load");
  const before = { achievements: [], cloud: null };
  await expect(done(restoreAccount(steam, NAMES, FILE, before, () => {}))).rejects.toThrow(
    "didn't load",
  );
  expect(everything()).toEqual({ achieved: ["ONE"], cloud: "a test's save" });
});

it("fails when Steam doesn't do what it is asked", async () => {
  const before = { achievements: [], cloud: null };
  const one = account(["ONE"], null);
  vi.spyOn(one.steam.achievement, "clear").mockReturnValue(false);
  await expect(done(restoreAccount(one.steam, NAMES, FILE, before, () => {}))).rejects.toThrow(
    "didn't take ONE away",
  );
  const two = account([], "a test's save");
  vi.spyOn(two.steam.cloud, "deleteFile").mockReturnValue(false);
  await expect(done(restoreAccount(two.steam, NAMES, FILE, before, () => {}))).rejects.toThrow(
    "didn't delete",
  );
  const three = account([], "a test's save");
  vi.spyOn(three.steam.cloud, "writeFile").mockReturnValue(true);
  await expect(
    done(restoreAccount(three.steam, NAMES, FILE, { ...before, cloud: "old" }, () => {})),
  ).rejects.toThrow("didn't put saves.json back");
});
