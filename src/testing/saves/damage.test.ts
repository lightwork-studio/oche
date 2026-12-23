import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../../core/content/ladder";
import { NEW_PROFILE } from "../../core/meta/profile";
import { decodeProfile, encodeProfile } from "../../core/meta/profile-save";
import { createRng, type Rng } from "../../core/rng";
import { encodeRunSave, NewerSaveError, SAVE_VERSION, SaveError } from "../../core/run/save";
import type { RunSession } from "../../core/run/session";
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

/** Today's saves, and two of the version before. */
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
      text: encodeProfile(NEW_PROFILE),
      read: (text: string) => encodeProfile(decodeProfile(text)),
    },
  ];

  /** The save as the game would write it again. */
  function readRun(text: string): string {
    const { slot } = slotOn({ run: text });
    const load = slot.load();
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

  const broken = [
    { what: "cut", text: PLAYING.slice(0, PLAYING.length / 2) },
    { what: "flipped", text: flipped(PLAYING, PLAYING.length / 2, 1) },
    { what: "emptied", text: "" },
    { what: "edited", text: PLAYING.replace(/"gold":\d+/, '"gold":99999') },
    { what: "edited, with a checksum that fits,", text: edited(PLAYING, "gold", -1) },
    { what: "not a save at all, but JSON,", text: "null" },
  ];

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

/** The save with the run's `field` set to `value`, under a checksum that fits. */
function edited(text: string, field: string, value: unknown): string {
  const { version, data } = JSON.parse(text);
  return sealed(version, { ...data, run: { ...data.run, [field]: value } });
}

describe("a save that somebody edited, with a checksum that fits", () => {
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
        const all = places(data).filter(
          ({ path }) => !/actions|unlocked|pattern/.test(path) || rng.next() < 0.05,
        );
        const place = all[rng.int(0, all.length - 1)];
        if (place === undefined) continue;
        const was = JSON.stringify(place.in[place.key]);
        const how = rng.next();
        const value = place.in[place.key];
        if (how < 0.12) delete place.in[place.key];
        else if (how < 0.35 && typeof value === "number") place.in[place.key] = value + 1;
        else place.in[place.key] = WORTH_A_TRY[rng.int(0, WORTH_A_TRY.length - 1)];
        const what = `v${version}${place.path} from ${was} to ${JSON.stringify(place.in[place.key])}`;
        if (JSON.stringify(place.in[place.key]) === was) continue;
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
});
