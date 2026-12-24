import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { GAME_CONTENT } from "../../core/content/game";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { NEW_PROFILE, type Profile } from "../../core/meta/profile";
import {
  decodeProfile,
  encodeProfile,
  PROFILE_FORMAT,
  PROFILE_VERSION,
} from "../../core/meta/profile-save";
import { track } from "../../core/meta/track";
import { withMetUnlocks } from "../../core/meta/unlocks";
import { createRng, type Rng } from "../../core/rng";
import {
  decodeRunSave,
  encodeRunSave,
  NewerSaveError,
  SAVE_VERSION,
  SaveError,
} from "../../core/run/save";
import type { RunSession } from "../../core/run/session";
import { createPatience } from "../../platform/patience";
import { createProfileKeeper, type ProfileKeeper } from "../../platform/profile-save";
import { runSaveSlot, saveRun } from "../../platform/run-save";
import { memorySaveStorage } from "../../platform/save-slot";
import { createHand } from "./hand";
import { readSet, sealed } from "./sets";
import { STEP_MS } from "./twins";

/**
 * Damaged saves: a file that was cut, flipped, emptied or edited is refused, or, when an edit is one
 * the game can live with, plays on. It never crashes the game, and it never takes the place of a
 * good file.
 */

const LONG = import.meta.env.MODE === "saves-long";
const TIMEOUT = { timeout: LONG ? 1_200_000 : 120_000 };
const OPTIONS = { ladder: PLACEHOLDER_LADDER };

/** The saves of today's version, and those of the version before. */
const TODAY = readSet(SAVE_VERSION).map((s) => s.text);
const BEFORE = readSet(SAVE_VERSION - 1).map((s) => s.text);
const inLeg = (text: string): boolean => JSON.parse(text).data.leg !== null;
const pick = (texts: readonly string[], when: (text: string) => boolean): string => {
  const found = texts.find(when);
  if (found === undefined) throw new Error("no set has such a save: `pnpm saves:add` adds a set");
  return found;
};
const PLAYING = pick(TODAY, inLeg);
const IN_SHOP = pick(TODAY, (text) => JSON.parse(text).data.run.shop !== null);
const OLDER = pick(BEFORE, inLeg);

/** The profile of somebody who has played, of `version`. */
const profileOf = (version: number): string =>
  readFileSync(
    new URL(`../../core/meta/fixtures/profile-v${version}.save`, import.meta.url),
    "utf8",
  );
const PROFILE = profileOf(PROFILE_VERSION);
const OLDER_PROFILE = profileOf(PROFILE_VERSION - 1);
const FINISHED = decodeRunSave(
  pick(TODAY, (text) => JSON.parse(text).data.run.status === "won"),
  PLACEHOLDER_LADDER,
).run;
/** One of a single run, for a backup. */
const PROFILE_BEFORE = encodeProfile(track(NEW_PROFILE, FINISHED, null, GAME_CONTENT).profile);

const slotOn = (files: Readonly<Record<string, string>>) => {
  const storage = memorySaveStorage(files);
  return { files: storage.files, slot: runSaveSlot(storage, OPTIONS) };
};

/** `text` with some damage a disk or a bad copy does, and what it was. */
function damaged(text: string, rng: Rng): readonly (readonly [what: string, text: string])[] {
  const at = rng.int(0, text.length - 1);
  const size = rng.int(1, 40);
  const other = String.fromCharCode(rng.int(33, 122));
  const rest = text.slice(at + 1);
  return [
    [`cut at ${at}`, text.slice(0, at)],
    [`without its first ${at + 1}`, rest],
    [`${other} at ${at}`, `${text.slice(0, at)}${other}${rest}`],
    [`one bit flipped at ${at}`, flipped(text, at, rng.int(0, 6))],
    [`${size} gone at ${at}`, text.slice(0, at) + text.slice(at + size)],
    [`${size} twice at ${at}`, text.slice(0, at + size) + text.slice(at)],
    [`zeros from ${at}`, text.slice(0, at) + "\0".repeat(text.length - at)],
  ];
}

function flipped(text: string, at: number, bit: number): string {
  const code = String.fromCharCode(text.charCodeAt(at) ^ (1 << bit));
  return text.slice(0, at) + code + text.slice(at + 1);
}

describe("a damaged save", () => {
  const files = [
    { name: "a run in a leg", text: PLAYING, read: readRun },
    { name: "a run in the shop", text: IN_SHOP, read: readRun },
    { name: "a run of the version before", text: OLDER, read: readRun },
    {
      name: "a profile",
      text: PROFILE,
      read: (text: string) => encodeProfile(decodeProfile(text)),
    },
    {
      name: "a profile of the version before",
      text: OLDER_PROFILE,
      read: (text: string) => encodeProfile(decodeProfile(text)),
    },
  ];

  /** The save as the game would write it again. */
  function readRun(text: string): string {
    const { slot } = slotOn({ run: text });
    const load = slot.load();
    if (load.status === "newer") throw new NewerSaveError(SAVE_VERSION + 1, SAVE_VERSION);
    // The slot says why it refused a save, but not with which error.
    if (load.status !== "loaded") throw new SaveError(load.problems.join("; "));
    return encodeRunSave(load.value.save());
  }

  it.each(files)("is refused, whatever happened to it: $name", TIMEOUT, ({ name, text, read }) => {
    const whole = read(text);
    const rng = createRng(`damage/${name}`);
    const taken: string[] = [];
    for (let i = 0; i < (LONG ? 3000 : 60); i++) {
      for (const [what, bad] of damaged(text, rng)) {
        if (bad === text) continue;
        try {
          // Damage can leave what the file says as it was: a field that is in it twice, say.
          if (read(bad) !== whole) taken.push(what);
        } catch (error) {
          // Damage is never taken for a newer game's save, which would stop the game from saving.
          if (!(error instanceof SaveError) || error instanceof NewerSaveError) throw error;
        }
      }
    }
    expect(taken).toEqual([]);
  });

  it.each(files)(
    "isn't a newer game's because its version number changed: $name",
    ({ text, read }) => {
      const raised = text.replace(/"version":(\d+)/, (_, v) => `"version":${Number(v) + 100}`);
      expect(raised).not.toBe(text);
      const refusal = (() => {
        try {
          return read(raised);
        } catch (error) {
          return error;
        }
      })();
      expect(refusal).toBeInstanceOf(SaveError);
      expect(refusal).not.toBeInstanceOf(NewerSaveError);
      // With a checksum that fits, it is one.
      const { format, version, data } = JSON.parse(text);
      expect(() => read(sealed(version + 100, data, format))).toThrow(NewerSaveError);
    },
  );

  const broken = brokenWaysOf(PLAYING, edited(PLAYING, "gold", -1));

  it.each(broken)("that was $what falls back to the backup, and leaves both files", ({ text }) => {
    const { files, slot } = slotOn({ run: text, "run.backup": OLDER });
    const load = slot.load();
    expect(load).toMatchObject({ status: "loaded", from: "backup" });
    expect(Object.fromEntries(files)).toEqual({
      run: text,
      "run.backup": OLDER,
      "run.corrupt.1": text,
    });
    if (load.status !== "loaded") return;
    // The run goes on from the backup, which stays until there are two good saves again.
    expect(saveRun(slot, load.value)).toEqual({ ok: true });
    expect(files.get("run")).toBe(encodeRunSave(load.value.save()));
    expect(files.get("run.backup")).toBe(OLDER);
  });

  it.each(broken)("that was $what is never written over a good one", ({ text }) => {
    const { files, slot } = slotOn({ run: PLAYING, "run.backup": OLDER });
    expect(slot.load().status).toBe("loaded");
    expect(slot.save(text)).toMatchObject({ ok: false, reason: "invalid" });
    expect(Object.fromEntries(files)).toEqual({ run: PLAYING, "run.backup": OLDER });
  });

  it.each(broken)(
    "that was $what, and has no backup, starts a new game and is kept",
    ({ text }) => {
      for (const backup of [{}, { "run.backup": text.slice(1) }]) {
        const { files, slot } = slotOn({ run: text, ...backup });
        expect(slot.load()).toMatchObject({ status: "unreadable", kept: true });
        expect(files.get("run")).toBe(text);
        expect(files.get("run.corrupt.1")).toBe(text);
      }
    },
  );

  it("beside a newer game's save leaves that alone, and nothing is saved over it", () => {
    const newer = sealed(SAVE_VERSION + 1, JSON.parse(PLAYING).data);
    const cut = PLAYING.slice(0, 900);
    for (const start of [
      { run: newer, "run.backup": OLDER },
      { run: cut, "run.backup": newer },
    ]) {
      const { files, slot } = slotOn(start);
      expect(slot.load().status).toBe("newer");
      expect(slot.save(PLAYING)).toMatchObject({ ok: false, reason: "read-only" });
      expect(Object.fromEntries(files)).toMatchObject(start);
    }
  });

  it("of an older version is kept as the backup by the first save after it", () => {
    const { files, slot } = slotOn({ run: OLDER });
    const load = slot.load();
    if (load.status !== "loaded") throw new Error(load.problems.join("; "));
    expect(saveRun(slot, load.value)).toEqual({ ok: true });
    expect(files.get("run.backup")).toBe(OLDER);
    expect(JSON.parse(files.get("run") ?? "").version).toBe(SAVE_VERSION);
  });
});

/** The ways a file breaks. `edited` is it with a value the game never writes, under a fitting checksum. */
function brokenWaysOf(text: string, edited: string): { what: string; text: string }[] {
  return [
    { what: "cut", text: text.slice(0, text.length / 2) },
    { what: "flipped", text: flipped(text, text.length / 2, 1) },
    { what: "emptied", text: "" },
    { what: "edited", text: text.replace(/"gold":\d+/, '"gold":99999') },
    { what: "edited, with a checksum that fits,", text: edited },
    { what: "not a save at all, but JSON,", text: "null" },
  ];
}

/** The save with the run's `field` set to `value`, under a checksum that fits. */
function edited(text: string, field: string, value: unknown): string {
  const { version, data } = JSON.parse(text);
  return sealed(version, { ...data, run: { ...data.run, [field]: value } });
}

describe("a damaged profile", () => {
  /** Every way in which `text` breaks. */
  const brokenProfile = (text: string): ReturnType<typeof brokenWaysOf> => {
    const { version, data } = JSON.parse(text);
    const totals = { ...data.totals, darts: -1 };
    return brokenWaysOf(text, sealed(version, { ...data, totals }, PROFILE_FORMAT));
  };
  const broken = [
    ...brokenProfile(PROFILE),
    ...brokenProfile(OLDER_PROFILE).map(({ what, text }) => ({
      what: `of the version before and ${what}`,
      text,
    })),
  ];

  /** The profile as the game has it with these files. It says on the console what was wrong. */
  function keeperOn(start: Readonly<Record<string, string>>): {
    files: ReadonlyMap<string, string>;
    keeper: ProfileKeeper;
  } {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const storage = memorySaveStorage(start);
    const keeper = createProfileKeeper(storage, GAME_CONTENT, createPatience());
    expect(warn).toHaveBeenCalled();
    warn.mockRestore();
    return { files: storage.files, keeper };
  }

  it.each(broken)("that was $what falls back to the backup, and leaves both files", ({ text }) => {
    const { files, keeper } = keeperOn({ profile: text, "profile.backup": PROFILE_BEFORE });
    expect(keeper.notice).toBe("backup");
    expect(encodeProfile(keeper.profile)).toBe(PROFILE_BEFORE);
    expect(Object.fromEntries(files)).toEqual({
      profile: text,
      "profile.backup": PROFILE_BEFORE,
      "profile.corrupt.1": text,
    });
    // It counts on from the backup, which the broken file never replaces.
    keeper.track({ ...FINISHED, number: 2, seed: "after the damage" }, null);
    expect(decodeProfile(files.get("profile") ?? "")).toEqual(keeper.profile);
    expect(keeper.profile.totals.runs).toBe(2);
    expect(files.get("profile.backup")).toBe(PROFILE_BEFORE);
  });

  it("falls back to a backup of the version before, which stays as it is", () => {
    const cut = PROFILE.slice(0, 500);
    const { files, keeper } = keeperOn({ profile: cut, "profile.backup": OLDER_PROFILE });
    expect(keeper.notice).toBe("backup");
    expect(keeper.profile).toEqual(withMetUnlocks(decodeProfile(OLDER_PROFILE)));
    const { runs } = keeper.profile.totals;
    keeper.track({ ...FINISHED, number: 100, seed: "after the damage" }, null);
    expect(files.get("profile.backup")).toBe(OLDER_PROFILE);
    const written = files.get("profile") ?? "";
    expect(JSON.parse(written).version).toBe(PROFILE_VERSION);
    expect(decodeProfile(written).totals.runs).toBe(runs + 1);
  });

  it.each(broken)("that was $what, and has no backup, starts a new one and is kept", ({ text }) => {
    for (const backup of [{}, { "profile.backup": text.slice(1) }]) {
      const { files, keeper } = keeperOn({ profile: text, ...backup });
      expect(keeper.notice).toBe("unreadable");
      expect(keeper.profile).toEqual(NEW_PROFILE);
      expect(files.get("profile")).toBe(text);
      expect(files.get("profile.corrupt.1")).toBe(text);
    }
  });
});

/** The profile in `text`, or null for one that is refused as it should be. */
function profileOrNull(text: string): Profile | null {
  try {
    return decodeProfile(text);
  } catch (error) {
    if (error instanceof SaveError && !(error instanceof NewerSaveError)) return null;
    throw error;
  }
}

const WORTH_A_TRY: readonly unknown[] = [
  ...[null, 0, 1, -1, 2, 7, 0.5, 20, 1e9, "", "regular", "copycat", true, false],
  ...["last-orders", "x y", "won", [], {}],
];
type Node = Record<string, unknown>;

/** Every place in `data`, as the object it is in and its key. */
function places(data: unknown, path = ""): { in: Node; key: string; path: string }[] {
  if (typeof data !== "object" || data === null) return [];
  return Object.entries(data).flatMap(([key, value]) => [
    { in: data as Node, key, path: `${path}.${key}` },
    ...places(value, `${path}.${key}`),
  ]);
}

/** Changes the value at one place in `data`, and says what it did, or null if that changed nothing. */
function editOne(data: unknown, rng: Rng, among: (path: string) => boolean): string | null {
  const all = places(data).filter(({ path }) => among(path));
  const place = all[rng.int(0, all.length - 1)];
  if (place === undefined) return null;
  const value = place.in[place.key];
  const was = JSON.stringify(value);
  const how = rng.next();
  if (how < 0.12) delete place.in[place.key];
  else if (how < 0.35 && typeof value === "number") place.in[place.key] = value + 1;
  else place.in[place.key] = WORTH_A_TRY[rng.int(0, WORTH_A_TRY.length - 1)];
  const is = JSON.stringify(place.in[place.key]);
  return is === was ? null : `${place.path} from ${was} to ${is}`;
}

describe("a save that somebody edited, with a checksum that fits", () => {
  /** Plays on for a while, through the shop and the cards, and saves and loads at the end. */
  function playOn(session: RunSession, seed: string): void {
    if (session.run.status === "playing" && session.between) {
      if (session.run.shop !== null) session.leaveShop();
      if (session.run.choice?.picked === null) session.choose("safer");
      session.nextLeg();
    }
    const hand = createHand(seed, "plain");
    for (let i = 0; i < 800 && !session.between; i++) {
      if (session.step(hand.input(session), STEP_MS).checkpoint) hand.next();
    }
    const { slot } = slotOn({ run: encodeRunSave(session.save()) });
    const load = slot.load();
    if (load.status !== "loaded") throw new Error(`doesn't load again: ${load.problems}`);
  }

  it("is refused, or plays on and saves", TIMEOUT, () => {
    const rng = createRng("edits");
    const broken: string[] = [];
    let refused = 0;
    let played = 0;
    const saves = LONG ? [...TODAY, ...BEFORE] : [PLAYING, IN_SHOP, OLDER, ...TODAY.slice(1, 6)];
    for (const text of saves) {
      const { version } = JSON.parse(text);
      for (let i = 0; i < (LONG ? 200 : 25); i++) {
        const { data } = JSON.parse(text);
        // The lists of darts and unlocks have most of the places, and one of each is as good as all.
        const edit = editOne(
          data,
          rng,
          (path) => !/actions|unlocked|pattern/.test(path) || rng.next() < 0.05,
        );
        if (edit === null) continue;
        const what = `v${version}${edit}`;
        const { slot } = slotOn({ run: sealed(version, data) });
        try {
          const load = slot.load();
          if (load.status !== "loaded") {
            refused++;
            continue;
          }
          played++;
          playOn(load.value, what);
        } catch (error) {
          broken.push(`${what}: ${error instanceof Error ? error.message : error}`);
        }
      }
    }
    expect(broken).toEqual([]);
    expect(refused).toBeGreaterThan(played);
    expect(played).toBeGreaterThan(5);
  });

  it("is refused, or counts on and is written, if it is the profile", TIMEOUT, () => {
    const rng = createRng("profile-edits");
    const broken: string[] = [];
    let refused = 0;
    let counted = 0;
    for (let i = 0; i < (LONG ? 5000 : 400); i++) {
      const { version, data } = JSON.parse(i % 2 === 0 ? PROFILE : OLDER_PROFILE);
      const what = editOne(data, rng, () => true);
      if (what === null) continue;
      try {
        const profile = profileOrNull(sealed(version, data, PROFILE_FORMAT));
        if (profile === null) {
          refused++;
          continue;
        }
        counted++;
        const run = { ...FINISHED, number: 100, seed: "after the edit" };
        const next = track(profile, run, null, GAME_CONTENT).profile;
        expect(decodeProfile(encodeProfile(next))).toEqual(next);
      } catch (error) {
        broken.push(`v${version}${what}: ${error instanceof Error ? error.message : error}`);
      }
    }
    expect(broken).toEqual([]);
    expect(refused).toBeGreaterThan(50);
    expect(counted).toBeGreaterThan(20);
  });
});
