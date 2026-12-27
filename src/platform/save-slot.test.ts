import { describe, expect, it, vi } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { autoplay, autoplayInput } from "../core/run/autoplay";
import { dealLeg } from "../core/run/deal";
import { checksumOf, encodeRunSave, SAVE_FORMAT, SAVE_VERSION } from "../core/run/save";
import { type RunSession, resumeRunSession, startRunSession } from "../core/run/session";
import { RUN_SLOT, runSaveSlot, saveRun } from "./run-save";
import {
  createSaveSlot,
  MAX_CORRUPT_COPIES,
  memorySaveStorage,
  type SaveStorage,
  slotFiles,
} from "./save-slot";
import { SAVE_WAIT_MS } from "./storage";

const OPTIONS = { ladder: PLACEHOLDER_LADDER };
/** The version 1 save the core's tests keep (`core/run/fixtures`), as a player who updates has it. */
const V1_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v1.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];
/** The version 2 save, as a player who updates from it has it. */
const V2_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v2.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];
/** The version 3 save, as a player who updates from it has it. */
const V3_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v3.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];
/** The version 4 save, made in the shop, as a player who updates from it has it. */
const V4_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v4.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];
/** The version 6 save, mid-leg against a card's opponent, as a player who updates from it has it. */
const V6_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v6.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];

/** The version 7 save, mid-leg with four upgrades, as a player who updates from it has it. */
const V7_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v7.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];

/** The version 8 save, mid-leg on a card with levels, as a player who updates from it has it. */
const V8_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v8.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];

/** The version 5 save, mid-leg with placeholder upgrades, as a player who updates from it has it. */
const V5_SAVE = Object.values(
  import.meta.glob<string>("../core/run/fixtures/run-v5.save", {
    query: "?raw",
    import: "default",
    eager: true,
  }),
)[0];
const FILES = slotFiles(RUN_SLOT);
const STEP = 1000 / 60;

/** The name of the slot's `n`th copy of an unreadable save. */
function copy(n: number): string {
  const name = FILES.corrupt[n - 1];
  if (name === undefined) throw new Error(`the slot keeps no copy ${n}`);
  return name;
}

/** A run, and the save file it would write after `steps` more steps. */
function playing(seed = "slot"): { session: RunSession; next(steps: number): string } {
  const session = startRunSession(seed, OPTIONS);
  return {
    session,
    next(steps) {
      autoplay(session, steps, STEP);
      return encodeRunSave(session.save());
    },
  };
}

/** Three saves of one run, each a few seconds further on. */
function threeSaves(): [string, string, string] {
  const run = playing();
  return [run.next(300), run.next(300), run.next(300)];
}

/** The text a damaged write might leave: the first half of the file. */
function truncated(text: string): string {
  return text.slice(0, Math.floor(text.length / 2));
}

/** `text` as a newer game might write it: a later version, and data this game can't read. */
function fromNewerGame(): string {
  const version = SAVE_VERSION + 1;
  const data = { shape: "new" };
  const checksum = checksumOf(SAVE_FORMAT, version, JSON.stringify(data));
  return JSON.stringify({ format: SAVE_FORMAT, version, checksum, data });
}

/** The storage's files, for comparing before and after. */
function snapshot(storage: { files: Map<string, string> }): Record<string, string> {
  return Object.fromEntries(storage.files);
}

describe("the run save slot", () => {
  it("loads nothing from empty storage", () => {
    const slot = runSaveSlot(memorySaveStorage(), OPTIONS);
    expect(slot.load()).toEqual({ status: "empty", problems: [] });
  });

  it("keeps the previous save as the backup on every save", () => {
    const [a, b, c] = threeSaves();
    const storage = memorySaveStorage();
    const slot = runSaveSlot(storage, OPTIONS);
    expect(slot.save(a)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(a);
    expect(storage.files.has(FILES.backup)).toBe(false);
    expect(slot.save(b)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(b);
    expect(storage.files.get(FILES.backup)).toBe(a);
    expect(slot.save(c)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(c);
    expect(storage.files.get(FILES.backup)).toBe(b);
    // The same save again changes nothing: the backup stays the save before it.
    expect(slot.save(c)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(c);
    expect(storage.files.get(FILES.backup)).toBe(b);
  });

  it("resumes the latest save as a session", () => {
    const run = playing("resume-slot");
    run.next(900);
    const storage = memorySaveStorage();
    expect(saveRun(runSaveSlot(storage, OPTIONS), run.session)).toEqual({ ok: true });
    const loaded = runSaveSlot(storage, OPTIONS).load();
    if (loaded.status !== "loaded") throw new Error(`expected a save, got ${loaded.status}`);
    expect(loaded.from).toBe("save");
    expect(loaded.value.state).toEqual(run.session.state);
    expect(loaded.value.run).toEqual(run.session.run);
  });

  it("falls back to the backup when the latest save is corrupt, and keeps both", () => {
    const [a, b] = threeSaves();
    const storage = memorySaveStorage({ [FILES.save]: truncated(b), [FILES.backup]: a });
    const loaded = runSaveSlot(storage, OPTIONS).load();
    expect(loaded).toMatchObject({ status: "loaded", from: "backup" });
    expect(loaded.problems).toEqual([expect.stringContaining("isn't valid JSON")]);
    if (loaded.status !== "loaded") throw new Error("expected the backup");
    expect(encodeRunSave(loaded.value.save())).toBe(a);
    // Nothing was deleted, and the corrupt save is kept aside for inspection.
    expect(storage.files.get(FILES.save)).toBe(truncated(b));
    expect(storage.files.get(FILES.backup)).toBe(a);
    expect(storage.files.get(copy(1))).toBe(truncated(b));
  });

  it("keeps an older version's save as the backup after an update, and falls back to it", () => {
    if (V1_SAVE === undefined) throw new Error("no version 1 save fixture");
    // The update loads the version 1 save, migrated, and its first save keeps the old file.
    const storage = memorySaveStorage({ [FILES.save]: V1_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error("expected the version 1 save to load");
    expect(loaded.value.state.economy).toEqual({ gold: 0, score: 0, crowd: 30, streak: 0 });
    autoplay(loaded.value, 300, STEP);
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    expect(storage.files.get(FILES.backup)).toBe(V1_SAVE);
    expect(JSON.parse(storage.files.get(FILES.save) ?? "").version).toBe(SAVE_VERSION);
    // The new save is damaged: the game goes on from the old version's save, and keeps both.
    const damaged = truncated(storage.files.get(FILES.save) ?? "");
    storage.files.set(FILES.save, damaged);
    const again = runSaveSlot(storage, OPTIONS).load();
    expect(again).toMatchObject({ status: "loaded", from: "backup" });
    if (again.status !== "loaded") throw new Error("expected the backup");
    expect(again.value.run).toMatchObject({ seed: "fixture-v1", leg: 1, score: 0 });
    expect(storage.files.get(FILES.backup)).toBe(V1_SAVE);
    expect(storage.files.get(copy(1))).toBe(damaged);
  });

  it("doesn't overwrite the good backup with a corrupt save on the next save", () => {
    const [a, b, c] = threeSaves();
    const storage = memorySaveStorage({ [FILES.save]: truncated(b), [FILES.backup]: a });
    const slot = runSaveSlot(storage, OPTIONS);
    slot.load();
    expect(slot.save(c)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(c);
    expect(storage.files.get(FILES.backup)).toBe(a);
    expect(storage.files.get(copy(1))).toBe(truncated(b));
    // The corrupt save was kept on load, and isn't kept a second time.
    expect(storage.files.has(copy(2))).toBe(false);
    // The same on a slot that was never loaded.
    const fresh = memorySaveStorage({ [FILES.save]: truncated(b), [FILES.backup]: a });
    expect(runSaveSlot(fresh, OPTIONS).save(c)).toEqual({ ok: true });
    expect(fresh.files.get(FILES.backup)).toBe(a);
    expect(fresh.files.get(copy(1))).toBe(truncated(b));
  });

  it("keeps a version 2 save as the backup when it plays on as the current version, and falls back to it", () => {
    if (V2_SAVE === undefined) throw new Error("no version 2 save fixture");
    expect(JSON.parse(V2_SAVE).version).toBe(2);
    expect(SAVE_VERSION).toBeGreaterThan(2);
    const storage = memorySaveStorage({ [FILES.save]: V2_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error(`expected the save, got ${loaded.status}`);
    expect(loaded).toMatchObject({ from: "save", problems: [] });
    expect(loaded.value.run.hazards).toEqual([]);
    autoplay(loaded.value, 300, STEP);
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    const v3 = storage.files.get(FILES.save) ?? "";
    expect(JSON.parse(v3).version).toBe(SAVE_VERSION);
    expect(storage.files.get(FILES.backup)).toBe(V2_SAVE);
    // A current save damaged later falls back to the version 2 backup, which is kept as it was.
    storage.files.set(FILES.save, truncated(v3));
    const fallback = runSaveSlot(storage, OPTIONS).load();
    expect(fallback).toMatchObject({ status: "loaded", from: "backup" });
    if (fallback.status !== "loaded") throw new Error("expected the backup");
    expect(fallback.value.run).toMatchObject({ seed: "fixture-v2", leg: 1, gold: 78, hazards: [] });
    expect(storage.files.get(FILES.backup)).toBe(V2_SAVE);
    expect(storage.files.get(copy(1))).toBe(truncated(v3));
  });

  it("keeps a version 3 save as the backup when it plays on as the current version, and falls back to it", () => {
    if (V3_SAVE === undefined) throw new Error("no version 3 save fixture");
    expect(JSON.parse(V3_SAVE).version).toBe(3);
    expect(SAVE_VERSION).toBeGreaterThan(3);
    const storage = memorySaveStorage({ [FILES.save]: V3_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error(`expected the save, got ${loaded.status}`);
    expect(loaded).toMatchObject({ from: "save", problems: [] });
    // Saved mid-leg before there was a shop: the shop is closed, and the leg goes on.
    expect(loaded.value.run).toMatchObject({ seed: "fixture-v3-a", leg: 5, shop: null });
    autoplay(loaded.value, 300, STEP);
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    const v4 = storage.files.get(FILES.save) ?? "";
    expect(JSON.parse(v4).version).toBe(SAVE_VERSION);
    expect(JSON.parse(v4).data.run.shop).toBeNull();
    expect(storage.files.get(FILES.backup)).toBe(V3_SAVE);
    // A current save damaged later falls back to the version 3 backup, which is kept as it was.
    storage.files.set(FILES.save, truncated(v4));
    const fallback = runSaveSlot(storage, OPTIONS).load();
    expect(fallback).toMatchObject({ status: "loaded", from: "backup" });
    if (fallback.status !== "loaded") throw new Error("expected the backup");
    expect(fallback.value.run).toMatchObject({
      seed: "fixture-v3-a",
      leg: 5,
      gold: 442,
      hazards: ["spinning-board", "sticky-floor"],
      shop: null,
    });
    expect(storage.files.get(FILES.backup)).toBe(V3_SAVE);
    expect(storage.files.get(copy(1))).toBe(truncated(v4));
  });

  it("keeps a version 4 save as the backup when it plays on as the current version, and falls back to it", () => {
    if (V4_SAVE === undefined) throw new Error("no version 4 save fixture");
    expect(JSON.parse(V4_SAVE).version).toBe(4);
    expect(SAVE_VERSION).toBeGreaterThan(4);
    const storage = memorySaveStorage({ [FILES.save]: V4_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error(`expected the save, got ${loaded.status}`);
    expect(loaded).toMatchObject({ from: "save", problems: [] });
    // Saved in the shop before there was a choice: no cards for the leg after it.
    expect(loaded.value.run).toMatchObject({ seed: "fixture-v4", leg: 3, choice: null });
    expect(loaded.value.run.shop).not.toBeNull();
    // The player leaves the shop and plays on into the next leg.
    autoplay(loaded.value, 300, STEP);
    expect(loaded.value.run.shop).toBeNull();
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    const v5 = storage.files.get(FILES.save) ?? "";
    expect(JSON.parse(v5).version).toBe(SAVE_VERSION);
    expect(JSON.parse(v5).data.run.choice).toBeNull();
    expect(JSON.parse(v5).data.leg).not.toBeNull();
    expect(storage.files.get(FILES.backup)).toBe(V4_SAVE);
    // A newer save damaged later falls back to the version 4 backup, which is kept as it was.
    storage.files.set(FILES.save, truncated(v5));
    const fallback = runSaveSlot(storage, OPTIONS).load();
    expect(fallback).toMatchObject({ status: "loaded", from: "backup" });
    if (fallback.status !== "loaded") throw new Error("expected the backup");
    // Its placeholder upgrades are refunded as it loads (`v5ToV6`): 221 gold, plus 20 and 35.
    expect(fallback.value.run).toMatchObject({
      seed: "fixture-v4",
      leg: 3,
      gold: 276,
      upgrades: ["bar-towel"],
      choice: null,
    });
    expect(fallback.value.run.shop).not.toBeNull();
    expect(storage.files.get(FILES.backup)).toBe(V4_SAVE);
    expect(storage.files.get(copy(1))).toBe(truncated(v5));
  });

  it("keeps a version 5 save with placeholders as the backup when it plays on as the current version, and falls back to it", () => {
    if (V5_SAVE === undefined) throw new Error("no version 5 save fixture");
    expect(JSON.parse(V5_SAVE).version).toBe(5);
    expect(SAVE_VERSION).toBeGreaterThan(5);
    const storage = memorySaveStorage({ [FILES.save]: V5_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error(`expected the save, got ${loaded.status}`);
    expect(loaded).toMatchObject({ from: "save", problems: [] });
    // Saved mid-leg with three placeholders owned: they are gone, and their 165 gold is back.
    const migrated = { seed: "fixture-v5-h", leg: 3, gold: 182 + 165, upgrades: [], effects: {} };
    expect(loaded.value.run).toMatchObject(migrated);
    expect(loaded.value.state.economy.gold).toBe(212 + 165);
    autoplay(loaded.value, 300, STEP);
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    const v6 = storage.files.get(FILES.save) ?? "";
    expect(JSON.parse(v6).version).toBe(SAVE_VERSION);
    expect(v6).not.toMatch(/placeholder-(grip|exhale|change|bell)/);
    expect(storage.files.get(FILES.backup)).toBe(V5_SAVE);
    // A current save damaged later falls back to the version 5 backup, which is kept as it was
    // and migrated again as it loads.
    storage.files.set(FILES.save, truncated(v6));
    const fallback = runSaveSlot(storage, OPTIONS).load();
    expect(fallback).toMatchObject({ status: "loaded", from: "backup" });
    if (fallback.status !== "loaded") throw new Error("expected the backup");
    expect(fallback.value.run).toMatchObject(migrated);
    expect(fallback.value.state.economy.gold).toBe(212 + 165);
    expect(storage.files.get(FILES.backup)).toBe(V5_SAVE);
    expect(storage.files.get(copy(1))).toBe(truncated(v6));
  });

  it("keeps a version 6 save with opponent cards as the backup when it plays on as the current version, and falls back to it", () => {
    if (V6_SAVE === undefined) throw new Error("no version 6 save fixture");
    expect(JSON.parse(V6_SAVE).version).toBe(6);
    expect(SAVE_VERSION).toBeGreaterThan(6);
    const storage = memorySaveStorage({ [FILES.save]: V6_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error(`expected the save, got ${loaded.status}`);
    expect(loaded).toMatchObject({ from: "save", problems: [] });
    // Saved mid-leg against the Deckhand, by name: the cards name their opponents by ID now, and the
    // leg goes on against the same one.
    const migrated = {
      seed: "fixture-v6-3",
      leg: 3,
      choice: {
        riskier: { opponent: "net-mender" },
        safer: { opponent: "deckhand" },
        picked: "safer",
      },
    };
    expect(loaded.value.run).toMatchObject(migrated);
    expect(loaded.value.config.seats[1]).toMatchObject({
      id: "deckhand",
      profile: { average: 56, checkoutRate: 0.24 },
    });
    autoplay(loaded.value, 300, STEP);
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    const v7 = storage.files.get(FILES.save) ?? "";
    expect(JSON.parse(v7).version).toBe(SAVE_VERSION);
    expect(v7).not.toContain("Deckhand");
    expect(storage.files.get(FILES.backup)).toBe(V6_SAVE);
    // A current save damaged later falls back to the version 6 backup, which is kept as it was
    // and migrated again as it loads.
    storage.files.set(FILES.save, truncated(v7));
    const fallback = runSaveSlot(storage, OPTIONS).load();
    expect(fallback).toMatchObject({ status: "loaded", from: "backup" });
    if (fallback.status !== "loaded") throw new Error("expected the backup");
    expect(fallback.value.run).toMatchObject(migrated);
    expect(storage.files.get(FILES.backup)).toBe(V6_SAVE);
    expect(storage.files.get(copy(1))).toBe(truncated(v7));
  });

  it("keeps a version 7 save without levels as the backup when it plays on as the current version, and falls back to it", () => {
    if (V7_SAVE === undefined) throw new Error("no version 7 save fixture");
    expect(JSON.parse(V7_SAVE).version).toBe(7);
    const storage = memorySaveStorage({ [FILES.save]: V7_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error(`expected the save, got ${loaded.status}`);
    expect(loaded).toMatchObject({ from: "save", problems: [] });
    // Saved mid-leg with four upgrades that all have levels now: they are at their first.
    const migrated = {
      seed: "fixture-v7-1",
      leg: 6,
      gold: 714,
      upgrades: ["fat-wire", "pint-money", "chalked-fingers", "wide-lane"],
      levels: {},
    };
    expect(loaded.value.run).toMatchObject(migrated);
    autoplay(loaded.value, 300, STEP);
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    const updated = storage.files.get(FILES.save) ?? "";
    expect(JSON.parse(updated).version).toBe(SAVE_VERSION);
    expect(JSON.parse(updated).data.run.levels).toEqual({});
    expect(storage.files.get(FILES.backup)).toBe(V7_SAVE);
    // A save damaged later falls back to the version 7 backup, which is kept as it was
    // and migrated again as it loads.
    storage.files.set(FILES.save, truncated(updated));
    const fallback = runSaveSlot(storage, OPTIONS).load();
    expect(fallback).toMatchObject({ status: "loaded", from: "backup" });
    if (fallback.status !== "loaded") throw new Error("expected the backup");
    expect(fallback.value.run).toMatchObject(migrated);
    expect(storage.files.get(FILES.backup)).toBe(V7_SAVE);
    expect(storage.files.get(copy(1))).toBe(truncated(updated));
  });

  it("keeps a version 8 save with its cards as the backup when it plays on as the current version, and falls back to it", () => {
    if (V8_SAVE === undefined) throw new Error("no version 8 save fixture");
    expect(JSON.parse(V8_SAVE).version).toBe(8);
    const storage = memorySaveStorage({ [FILES.save]: V8_SAVE });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    if (loaded.status !== "loaded") throw new Error(`expected the save, got ${loaded.status}`);
    expect(loaded).toMatchObject({ from: "save", problems: [] });
    // Saved mid-leg on a card, from pools that have more twists now: it keeps the cards it had.
    const migrated = {
      seed: "fixture-v8-5",
      leg: 4,
      gold: 166,
      choice: JSON.parse(V8_SAVE).data.run.choice,
      deal: null,
    };
    expect(loaded.value.run).toMatchObject(migrated);
    autoplay(loaded.value, 300, STEP);
    expect(saveRun(slot, loaded.value)).toEqual({ ok: true });
    const updated = storage.files.get(FILES.save) ?? "";
    expect(JSON.parse(updated).version).toBe(SAVE_VERSION);
    expect(JSON.parse(updated).data.run.deal).toBeNull();
    expect(storage.files.get(FILES.backup)).toBe(V8_SAVE);
    // The updated save loads as it is, with the same cards.
    const again = runSaveSlot(storage, OPTIONS).load();
    expect(again).toMatchObject({ status: "loaded", from: "save", problems: [] });
    if (again.status !== "loaded") throw new Error("expected the updated save");
    expect(again.value.run).toMatchObject(migrated);
    // A save damaged later falls back to the version 8 backup, which is kept as it was and
    // migrated again as it loads.
    storage.files.set(FILES.save, truncated(updated));
    const fallback = runSaveSlot(storage, OPTIONS).load();
    expect(fallback).toMatchObject({ status: "loaded", from: "backup" });
    if (fallback.status !== "loaded") throw new Error("expected the backup");
    expect(fallback.value.run).toMatchObject(migrated);
    expect(storage.files.get(FILES.backup)).toBe(V8_SAVE);
    expect(storage.files.get(copy(1))).toBe(truncated(updated));
  });

  it("loads a won run and not its backup when the ladder has grown since, so it isn't won twice", () => {
    // The last leg, from a run that has won the eight before it: played until the player wins it.
    const last = PLACEHOLDER_LADDER.legs.length - 1;
    const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
    const storage = memorySaveStorage();
    const slot = runSaveSlot(storage, OPTIONS);
    let session: RunSession | null = null;
    for (let n = 0; n < 40 && session?.run.status !== "won"; n++) {
      const { run } = startRunSession(`won-${n}`, OPTIONS);
      const dealt = dealLeg(PLACEHOLDER_LADDER, GAME_CONTENT, run.seed, last);
      const results = Array.from({ length: last }, (_, leg) => ({ leg, ...won }));
      const at = { ...run, leg: last, results, gold: 200, ...dealt };
      session = resumeRunSession({ run: at, leg: null }, OPTIONS);
      // Saved as the game does, after every dart.
      for (let i = 0; i < 60_000 && session.state.phase !== "leg-over"; i++) {
        if (session.step(autoplayInput(session), STEP).checkpoint) saveRun(slot, session);
      }
    }
    expect(session?.run.status).toBe("won");
    const files = [FILES.save, FILES.backup].map((name) =>
      JSON.parse(storage.files.get(name) ?? ""),
    );
    // The backup is the leg before the winning dart: loading it would let the run be won again.
    expect(files.map((f) => f.data.run.status)).toEqual(["won", "playing"]);

    const top = PLACEHOLDER_LADDER.legs[last];
    if (top === undefined) throw new Error("the ladder has no last leg");
    // One more leg against a regular, whom the leg before the boss's leaves by offering no rival.
    const plain = { venue: top.venue, strength: top.strength };
    const legs = [...PLACEHOLDER_LADDER.legs.slice(0, -2), plain, top, plain];
    const longer = { ...PLACEHOLDER_LADDER, legs };
    const loaded = runSaveSlot(storage, { ladder: longer }).load();
    expect(loaded).toMatchObject({ status: "loaded", from: "save", problems: [] });
    if (loaded.status !== "loaded") throw new Error("expected the won run");
    expect(loaded.value.run).toMatchObject({ status: "won", leg: last });
    expect(loaded.value.between).toBe(true);
    expect(() => loaded.value.nextLeg()).toThrow();
  });

  it("falls back to the backup for a save whose checksum fails", () => {
    const [a, b] = threeSaves();
    const tampered = b.replace('"status":"playing"', '"status":"lost"   ');
    const storage = memorySaveStorage({ [FILES.save]: tampered, [FILES.backup]: a });
    const loaded = runSaveSlot(storage, OPTIONS).load();
    expect(loaded).toMatchObject({ status: "loaded", from: "backup" });
    expect(loaded.problems.join()).toContain("checksum");
    expect(storage.files.get(FILES.save)).toBe(tampered);
  });

  it("leaves a newer game's save as it is, and saves nothing over it", () => {
    const [a, b, c] = threeSaves();
    const newer = fromNewerGame();
    const storage = memorySaveStorage({ [FILES.save]: newer, [FILES.backup]: a });
    const before = snapshot(storage);
    const slot = runSaveSlot(storage, OPTIONS);
    expect(slot.readOnly).toBe(false);
    const loaded = slot.load();
    expect(loaded.status).toBe("newer");
    expect(loaded.problems).toEqual([expect.stringContaining("newer game")]);
    expect(slot.readOnly).toBe(true);
    expect(slot.save(c)).toMatchObject({ ok: false, reason: "read-only" });
    expect(slot.save(c)).toMatchObject({ ok: false, reason: "read-only" });
    // Not copied aside, not moved to the backup, not written over.
    expect(snapshot(storage)).toEqual(before);

    // The same when only the backup is from a newer game, behind a damaged save.
    const behind = memorySaveStorage({ [FILES.save]: truncated(b), [FILES.backup]: newer });
    const second = runSaveSlot(behind, OPTIONS);
    expect(second.load().status).toBe("newer");
    expect(second.save(c)).toMatchObject({ ok: false, reason: "read-only" });
    expect(behind.files.get(FILES.backup)).toBe(newer);
    expect(behind.files.get(FILES.save)).toBe(truncated(b));
  });

  it("takes saves again once a load finds the newer game's save gone, and not before", () => {
    const [a, b, c] = threeSaves();
    const newer = fromNewerGame();
    const storage = memorySaveStorage({ [FILES.save]: newer, [FILES.backup]: a });
    const slot = runSaveSlot(storage, OPTIONS);
    for (let i = 0; i < 2; i++) {
      expect(slot.load().status).toBe("newer");
      expect(slot.readOnly).toBe(true);
      expect(slot.save(c)).toMatchObject({ ok: false, reason: "read-only" });
      expect(snapshot(storage)).toEqual({ [FILES.save]: newer, [FILES.backup]: a });
    }
    storage.files.set(FILES.save, b);
    expect(slot.save(c)).toMatchObject({ ok: false, reason: "read-only" });
    expect(slot.load()).toMatchObject({ status: "loaded", from: "save" });
    expect(slot.readOnly).toBe(false);
    expect(slot.save(c)).toEqual({ ok: true });
    expect(snapshot(storage)).toEqual({ [FILES.save]: c, [FILES.backup]: b });
  });

  it("replaces a newer game's backup behind a good save, opened anew or loaded again", () => {
    const [a, b, c] = threeSaves();
    const newer = fromNewerGame();
    for (const again of [false, true]) {
      const storage = memorySaveStorage({
        [FILES.save]: again ? truncated(b) : b,
        [FILES.backup]: newer,
      });
      const slot = runSaveSlot(storage, OPTIONS);
      if (again) {
        expect(slot.load().status).toBe("newer");
        storage.files.set(FILES.save, b);
      }
      expect(slot.load()).toMatchObject({ status: "loaded", from: "save" });
      expect(slot.save(c)).toEqual({ ok: true });
      expect(storage.files.get(FILES.save)).toBe(c);
      expect(storage.files.get(FILES.backup)).toBe(b);
    }
    expect(a).not.toBe(b);
  });

  it("counts a save whose version number was damaged as damaged, not newer", () => {
    const [a, b, c] = threeSaves();
    const damaged = b.replace(`"version":${SAVE_VERSION}`, `"version":${SAVE_VERSION + 1}`);
    expect(damaged).not.toBe(b);
    const storage = memorySaveStorage({ [FILES.save]: damaged, [FILES.backup]: a });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    expect(loaded).toMatchObject({ status: "loaded", from: "backup" });
    expect(loaded.problems.join()).toContain("checksum");
    expect(slot.readOnly).toBe(false);
    expect(slot.save(c)).toEqual({ ok: true });
    expect(storage.files.get(copy(1))).toBe(damaged);
  });

  it("stops saving when a newer game writes the save while this one plays", () => {
    const [a, , c] = threeSaves();
    const storage = memorySaveStorage();
    const slot = runSaveSlot(storage, OPTIONS);
    expect(slot.save(a)).toEqual({ ok: true });
    const newer = fromNewerGame();
    storage.files.set(FILES.save, newer);
    expect(slot.save(c)).toMatchObject({ ok: false, reason: "read-only" });
    expect(slot.readOnly).toBe(true);
    expect(storage.files.get(FILES.save)).toBe(newer);
    expect(storage.files.has(FILES.backup)).toBe(false);
  });

  it("skips a copy it can't read rather than writing over it", () => {
    const storage = memorySaveStorage({ [FILES.save]: "damaged", [copy(1)]: "kept before" });
    const flaky: SaveStorage = {
      read: (name) => {
        if (name === copy(1)) throw new Error("can't read it now");
        return storage.read(name);
      },
      write: (name, text) => storage.write(name, text),
    };
    const loaded = runSaveSlot(flaky, OPTIONS).load();
    expect(loaded.status).toBe("unreadable");
    expect(loaded.problems.join()).toContain("can't read it now");
    expect(storage.files.get(copy(1))).toBe("kept before");
    expect(storage.files.get(copy(2))).toBe("damaged");
  });

  it("keeps every unreadable save in its own copy, and never writes over one", () => {
    const [a] = threeSaves();
    const storage = memorySaveStorage();
    const load = (save: string): void => {
      storage.files.set(FILES.save, save);
      storage.files.delete(FILES.backup);
      runSaveSlot(storage, OPTIONS).load();
    };
    load("damaged 1");
    load("damaged 2");
    // The same text again is already kept.
    load("damaged 1");
    expect(storage.files.get(copy(1))).toBe("damaged 1");
    expect(storage.files.get(copy(2))).toBe("damaged 2");
    expect(storage.files.has(copy(3))).toBe(false);

    for (let i = 3; i <= MAX_CORRUPT_COPIES; i++) load(`damaged ${i}`);
    const full = snapshot(storage);
    expect(FILES.corrupt.map((f) => full[f])).toEqual(
      Array.from({ length: MAX_CORRUPT_COPIES }, (_, i) => `damaged ${i + 1}`),
    );
    // With every copy taken, one more is reported and dropped, and the copies stay as they are.
    storage.files.set(FILES.save, "one too many");
    const loaded = runSaveSlot(storage, OPTIONS).load();
    expect(loaded.problems.join()).toContain(`all ${MAX_CORRUPT_COPIES} copies`);
    expect(FILES.corrupt.map((f) => storage.files.get(f))).toEqual(
      FILES.corrupt.map((f) => full[f]),
    );
    // And the game still saves.
    expect(runSaveSlot(storage, OPTIONS).save(a)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(a);
  });

  it("falls back to the backup for a save whose leg doesn't replay under the rules", () => {
    const [a, b] = threeSaves();
    // Every field has its type and the checksum matches, but the leg has no player 7 to start it.
    const data = JSON.parse(b).data;
    data.leg.play.firstStarter = 7;
    const misfit = JSON.stringify({
      ...JSON.parse(b),
      checksum: checksumOf(SAVE_FORMAT, SAVE_VERSION, JSON.stringify(data)),
      data,
    });
    const storage = memorySaveStorage({ [FILES.save]: misfit, [FILES.backup]: a });
    expect(runSaveSlot(storage, OPTIONS).load()).toMatchObject({
      status: "loaded",
      from: "backup",
    });
  });

  it("starts fresh without throwing when both files are corrupt, and keeps them for inspection", () => {
    const [a, b, c] = threeSaves();
    const storage = memorySaveStorage({
      [FILES.save]: truncated(b),
      [FILES.backup]: "{}",
    });
    const slot = runSaveSlot(storage, OPTIONS);
    const loaded = slot.load();
    expect(loaded.status).toBe("unreadable");
    expect(loaded.problems).toHaveLength(2);
    expect(storage.files.get(FILES.save)).toBe(truncated(b));
    expect(storage.files.get(FILES.backup)).toBe("{}");
    expect(storage.files.get(copy(1))).toBe(truncated(b));
    expect(storage.files.get(copy(2))).toBe("{}");

    // The fresh run saves beside them, and the corrupt files stay where they can be looked at.
    expect(slot.save(a)).toEqual({ ok: true });
    expect(storage.files.get(FILES.save)).toBe(a);
    expect(storage.files.get(copy(1))).toBe(truncated(b));
    expect(storage.files.get(copy(2))).toBe("{}");
    expect(storage.files.has(copy(3))).toBe(false);
    expect(slot.save(c)).toEqual({ ok: true });
    expect(storage.files.get(FILES.backup)).toBe(a);
  });

  it("refuses to save text it couldn't load again, and keeps the files as they were", () => {
    const [a, b] = threeSaves();
    const storage = memorySaveStorage({ [FILES.save]: b, [FILES.backup]: a });
    const slot = runSaveSlot(storage, OPTIONS);
    expect(slot.save(truncated(b))).toMatchObject({ ok: false, reason: "invalid" });
    expect(slot.save("{}")).toMatchObject({ ok: false, reason: "invalid" });
    expect(storage.files.get(FILES.save)).toBe(b);
    expect(storage.files.get(FILES.backup)).toBe(a);
  });

  it("is locked while a file is there but can't be read, and takes saves again once a load read it", () => {
    const [a, b, c] = threeSaves();
    const problem = (file: string) => [expect.stringContaining(`${file}: can't be read`)];
    for (const file of [FILES.save, FILES.backup]) {
      // The backup only matters when there is no save to use before it.
      const kept: Record<string, string> =
        file === FILES.save ? { [FILES.save]: b, [FILES.backup]: a } : { [FILES.backup]: a };
      const storage = memorySaveStorage(kept);
      const { read } = storage;
      storage.read = (name) => {
        if (name === file) throw new Error("EBUSY");
        return read(name);
      };
      const slot = runSaveSlot(storage, OPTIONS);
      expect(slot.locked).toBe(false);
      expect(slot.load(), file).toEqual({ status: "locked", problems: problem(file) });
      expect(slot.locked).toBe(true);
      expect(slot.save(c)).toMatchObject({ ok: false, reason: "locked" });
      storage.read = read;
      expect(slot.save(c)).toMatchObject({ ok: false, reason: "locked" });
      expect(Object.fromEntries(storage.files)).toEqual(kept);
      expect(slot.load()).toMatchObject({ status: "loaded" });
      expect(slot.locked).toBe(false);
      expect(slot.save(c)).toEqual({ ok: true });
    }
  });

  it("passes on to the storage how long it may wait", () => {
    const [a, b] = threeSaves();
    const storage = memorySaveStorage({ [FILES.save]: a });
    const hastes = new Set<unknown>();
    const { read, write } = storage;
    storage.read = (name, haste) => {
      hastes.add(haste);
      return read(name);
    };
    storage.write = (name, text, haste) => {
      hastes.add(haste);
      write(name, text);
    };
    const slot = runSaveSlot(storage, OPTIONS);
    slot.load("quick");
    slot.save(b, "quick");
    expect([...hastes]).toEqual(["quick"]);
    hastes.clear();
    slot.load();
    expect(hastes.size).toBeGreaterThan(0);
    for (const haste of hastes) expect(haste).toBeGreaterThan(SAVE_WAIT_MS / 2);
    for (const haste of hastes) expect(haste).toBeLessThanOrEqual(SAVE_WAIT_MS);
  });

  it("shares one wait between all the files of a save", () => {
    let now = 0;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const [a, b] = threeSaves();
    const storage = memorySaveStorage({ [FILES.save]: a });
    const { read, write } = storage;
    const calls: [string, unknown][] = [];
    storage.read = (name, haste) => {
      calls.push([`read ${name}`, haste]);
      now += 50;
      return read(name);
    };
    storage.write = (name, text, haste) => {
      calls.push([`write ${name}`, haste]);
      now += 180;
      write(name, text);
    };
    const slot = runSaveSlot(storage, OPTIONS);
    expect(slot.save(b)).toEqual({ ok: true });
    expect(calls.splice(0)).toEqual([
      [`read ${FILES.save}`, SAVE_WAIT_MS],
      [`write ${FILES.backup}`, SAVE_WAIT_MS - 50],
      [`write ${FILES.save}`, SAVE_WAIT_MS - 230],
    ]);
    // The next save has a budget of its own. This one is smaller, and never goes below nothing.
    expect(slot.save(a, 100)).toEqual({ ok: true });
    expect(calls.map(([, haste]) => haste)).toEqual([100, 50, 0]);
    clock.mockRestore();
  });

  it("doesn't write the backup again for a save that failed after it", () => {
    const [a, b, c] = threeSaves();
    const storage = memorySaveStorage({ [FILES.save]: a });
    const { write } = storage;
    const written: string[] = [];
    let held = true;
    storage.write = (name, text) => {
      if (name === FILES.save && held) throw new Error("held");
      written.push(name);
      write(name, text);
    };
    const slot = runSaveSlot(storage, OPTIONS);
    expect(slot.save(b)).toMatchObject({ ok: false, reason: "storage" });
    expect(slot.save(b)).toMatchObject({ ok: false, reason: "storage" });
    expect(written.splice(0)).toEqual([FILES.backup]);
    expect(storage.files.get(FILES.backup)).toBe(a);
    held = false;
    expect(slot.save(b)).toEqual({ ok: true });
    expect(written.splice(0)).toEqual([FILES.save]);
    // The backup is still the save before the latest one, after this save and after the next.
    expect(storage.files.get(FILES.backup)).toBe(a);
    expect(slot.save(c)).toEqual({ ok: true });
    expect(storage.files.get(FILES.backup)).toBe(b);
    expect(storage.files.get(FILES.save)).toBe(c);
  });

  it("writes the backup again for a save that failed after it, if another window has saved since", () => {
    const storage = memorySaveStorage({ x: "first" });
    const { write } = storage;
    const open = () => createSaveSlot(storage, "x", { decode: (text) => text });
    const [a, b] = [open(), open()];
    storage.write = (name, text) => {
      if (name === "x") throw new Error("held");
      write(name, text);
    };
    expect(a.save("second")).toMatchObject({ ok: false, reason: "storage" });
    storage.write = write;
    b.save("theirs");
    b.save("first");
    expect(Object.fromEntries(storage.files)).toEqual({ x: "first", "x.backup": "theirs" });
    expect(a.save("second")).toEqual({ ok: true });
    expect(Object.fromEntries(storage.files)).toEqual({ x: "second", "x.backup": "first" });
  });

  it("has the save before as the backup, however two windows save in turn without a load", () => {
    const storage = memorySaveStorage();
    const open = () => createSaveSlot(storage, "x", { decode: (text) => text });
    const [a, b] = [open(), open()];
    a.save("4");
    b.save("0");
    a.save("4");
    expect(Object.fromEntries(storage.files)).toEqual({ x: "4", "x.backup": "0" });
    b.save("6");
    expect(Object.fromEntries(storage.files)).toEqual({ x: "6", "x.backup": "4" });
  });

  it("trusts what it wrote to the backup only until it loads, as another window may write there", () => {
    const storage = memorySaveStorage({ x: "first" });
    const { write } = storage;
    storage.write = (name, text) => {
      if (name === "x") throw new Error("held");
      write(name, text);
    };
    const slot = createSaveSlot(storage, "x", { decode: (text) => text });
    expect(slot.save("second")).toMatchObject({ ok: false, reason: "storage" });
    expect(storage.files.get("x.backup")).toBe("first");
    storage.write = write;
    // The other window goes on, and then back to the first.
    storage.files.set("x.backup", "theirs");
    storage.files.set("x", "first");
    expect(slot.load()).toMatchObject({ status: "loaded", from: "save", value: "first" });
    expect(slot.save("third")).toEqual({ ok: true });
    expect(Object.fromEntries(storage.files)).toEqual({ x: "third", "x.backup": "first" });
  });

  it("never throws when storage is missing, blocked or full", () => {
    const [a, b] = threeSaves();
    const none = runSaveSlot(null, OPTIONS);
    expect(none.load()).toEqual({ status: "empty", problems: [] });
    expect(none.save(a)).toMatchObject({ ok: false, reason: "storage" });

    const blocked: SaveStorage = {
      read: () => {
        throw new Error("blocked");
      },
      write: () => {
        throw new Error("blocked");
      },
    };
    const slot = runSaveSlot(blocked, OPTIONS);
    // It may hold a save, so this isn't the same as having none.
    expect(slot.load()).toMatchObject({ status: "locked", problems: [expect.any(String)] });
    expect(slot.save(a)).toMatchObject({ ok: false, reason: "locked" });

    // Full: the backup is written, then the save fails. The previous save stays the latest.
    const files = new Map([[FILES.save, a]]);
    let writes = 0;
    const full: SaveStorage = {
      read: (name) => files.get(name) ?? null,
      write: (name, text) => {
        if (++writes > 1) throw new Error("quota exceeded");
        files.set(name, text);
      },
    };
    expect(runSaveSlot(full, OPTIONS).save(b)).toMatchObject({ ok: false, reason: "storage" });
    expect(files.get(FILES.save)).toBe(a);
    expect(files.get(FILES.backup)).toBe(a);
    const loaded = runSaveSlot(full, OPTIONS).load();
    expect(loaded).toMatchObject({ status: "loaded", from: "save" });
  });

  it("says whether it could keep a copy of what it couldn't read", () => {
    const load = (files: Record<string, string>) =>
      runSaveSlot(memorySaveStorage(files), OPTIONS).load();
    expect(load({ [FILES.save]: "{", [FILES.backup]: "}" })).toMatchObject({ kept: true });
    // Room for one of the two.
    const most = Object.fromEntries(FILES.corrupt.slice(1).map((name, i) => [name, `old ${i}`]));
    expect(load({ ...most, [FILES.save]: "{" })).toMatchObject({
      status: "unreadable",
      kept: true,
    });
    expect(load({ ...most, [FILES.save]: "{", [FILES.backup]: "}" })).toMatchObject({
      status: "unreadable",
      kept: false,
    });
  });

  it("notices when someone else wrote the save, and looks into the backup without touching it", () => {
    const storage = memorySaveStorage({ x: "1", "x.backup": "0" });
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text === "damaged") throw new Error("damaged");
        return text;
      },
    });
    slot.load();
    expect(slot.look()).toBe("same");
    expect(slot.peekBackup()).toBe("0");
    slot.save("2");
    expect(slot.look()).toBe("same");
    storage.files.set("x", "3");
    expect(slot.look()).toBe("changed");
    slot.load();
    expect(slot.look()).toBe("same");
    // Gone, it says nothing new, and a damaged one it has seen isn't news either.
    storage.files.delete("x");
    expect(slot.look()).toBe("same");
    storage.files.set("x", "damaged");
    expect(slot.look()).toBe("changed");
    slot.load();
    expect(slot.look()).toBe("same");
    storage.files.set("x.backup", "damaged");
    const before = new Map(storage.files);
    expect(slot.peekBackup()).toBeNull();
    expect(storage.files).toEqual(before);
  });

  it("never makes a backup of its own save that a load couldn't decode", () => {
    const storage = memorySaveStorage();
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text === "misfit") throw new Error("misfit");
        return text;
      },
      check: () => {},
    });
    slot.save("good");
    // The quick check lets it through, and only the load finds out.
    expect(slot.save("misfit")).toEqual({ ok: true });
    expect(slot.load()).toMatchObject({ status: "loaded", from: "backup", value: "good" });
    expect(slot.save("next")).toEqual({ ok: true });
    expect(Object.fromEntries(storage.files)).toEqual({
      x: "next",
      "x.backup": "good",
      "x.corrupt.1": "misfit",
    });
    // What it wrote after that is known again.
    expect(slot.save("last")).toEqual({ ok: true });
    expect(storage.files.get("x.backup")).toBe("next");
  });

  it("says what someone else saved, also when only the backup still has it", () => {
    const storage = memorySaveStorage({ x: "1", "x.backup": "0" });
    const { read } = storage;
    let held = "";
    storage.read = (name) => {
      if (name === held) throw new Error("EBUSY");
      return read(name);
    };
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text.startsWith("bad")) throw new Error(text);
        return text;
      },
      isNewer: (error) => (error as Error).message === "bad: newer",
    });
    slot.load();
    slot.save("2");
    expect(slot.peekOthers()).toBeNull();
    storage.files.set("x", "3");
    expect(slot.peekOthers()).toBe("3");
    // Damaged: the backup says it, unless this slot wrote that.
    storage.files.set("x", "bad");
    expect(slot.peekOthers()).toBeNull();
    storage.files.set("x.backup", "theirs");
    expect(slot.peekOthers()).toBe("theirs");
    held = "x.backup";
    expect(slot.peekOthers()).toBe("held");
    held = "x";
    expect(slot.peekOthers()).toBe("held");
    held = "";
    storage.files.set("x", "bad: newer");
    expect(slot.peekOthers()).toBeNull();
    storage.files.delete("x");
    expect(slot.peekOthers()).toBeNull();
  });

  it("knows the backup it has loaded, however the save is damaged after that", () => {
    const storage = memorySaveStorage({ x: "bad", "x.backup": "1" });
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text.startsWith("bad")) throw new Error(text);
        return text;
      },
    });
    expect(slot.load()).toMatchObject({ status: "loaded", from: "backup", value: "1" });
    storage.files.set("x", "bad again");
    expect(slot.peekOthers()).toBeNull();
    storage.files.set("x.backup", "theirs");
    expect(slot.peekOthers()).toBe("theirs");
  });

  it.each([
    { was: "held", isOwn: true, foreign: false },
    { was: "held", isOwn: false, foreign: true },
    { was: "missing", isOwn: true, foreign: true },
    { was: "different", isOwn: true, foreign: true },
  ])(
    "takes a backup that was $was for its own only if it never could read it: $isOwn",
    ({ was, isOwn, foreign }) => {
      const storage = memorySaveStorage({ x: "1" });
      if (was === "different") storage.files.set("x.backup", "0");
      const { read } = storage;
      const slot = createSaveSlot(storage, "x", {
        decode: (text) => {
          if (text === "bad") throw new Error(text);
          return text;
        },
      });
      slot.load();
      storage.read = (name) => {
        if (was === "held" && name === "x.backup") throw new Error("EBUSY");
        return read(name);
      };
      slot.peekBackup();
      slot.claimBackup(() => true);
      storage.read = read;
      storage.files.set("x", "bad");
      storage.files.set("x.backup", "2");
      slot.claimBackup((value) => value === "2" && isOwn);
      expect(slot.load()).toMatchObject({ from: "backup", value: "2", foreign });
    },
  );

  it("says whether someone else saved since a save that failed, too", () => {
    const storage = memorySaveStorage({ x: "1" });
    const { read, write } = storage;
    const slot = createSaveSlot(storage, "x", { decode: (text) => text });
    slot.load();
    storage.files.set("x", "theirs");
    expect(slot.look(undefined, "tried")).toBe("changed");
    storage.read = () => {
      throw new Error("EBUSY");
    };
    slot.save("2");
    storage.read = read;
    // It couldn't tell what it was to go over.
    expect(slot.look(undefined, "tried")).toBe("changed");
    storage.write = () => {
      throw new Error("EPERM");
    };
    slot.save("2");
    storage.write = write;
    expect(slot.look(undefined, "tried")).toBe("same");
    expect(slot.look()).toBe("changed");
    storage.files.set("x", "theirs, later");
    expect(slot.look(undefined, "tried")).toBe("changed");
    slot.load();
    storage.files.set("x", "theirs");
    expect(slot.look(undefined, "tried")).toBe("changed");
  });

  it("never goes over a backup it can't read behind a damaged save, whatever it knew before", () => {
    const storage = memorySaveStorage({ x: "1" });
    const { read } = storage;
    let held = "";
    storage.read = (name) => {
      if (name === held) throw new Error("EBUSY");
      return read(name);
    };
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text.startsWith("bad")) throw new Error(text);
        return text;
      },
      check: () => {},
      isNewer: (error) => (error as Error).message === "bad: newer",
    });
    slot.load();
    storage.files.set("x", "bad");
    storage.files.set("x.backup", "bad: newer");
    expect(slot.save("2")).toMatchObject({ ok: false, reason: "read-only" });
    // The next load forgets that, and can't see that it is still so.
    held = "x.backup";
    expect(slot.load(undefined, true)).toMatchObject({ status: "locked" });
    expect(slot.readOnly).toBe(false);
    expect(slot.save("2")).toMatchObject({ ok: false, reason: "storage" });
    held = "";
    expect(slot.save("2")).toMatchObject({ ok: false, reason: "read-only" });
    expect(Object.fromEntries(storage.files)).toEqual({
      x: "bad",
      "x.backup": "bad: newer",
      "x.corrupt.1": "bad",
    });
    // Once the newer game's has gone, it saves again.
    storage.files.set("x", "3");
    expect(slot.load()).toMatchObject({ status: "loaded", value: "3" });
    expect(slot.save("4")).toEqual({ ok: true });
    expect(Object.fromEntries(storage.files)).toEqual({
      x: "4",
      "x.backup": "3",
      "x.corrupt.1": "bad",
    });
  });

  it("never goes over a newer game's backup that a load has found, also once it was held", () => {
    const storage = memorySaveStorage({ x: "bad", "x.backup": "bad: newer" });
    const { read } = storage;
    let held = "";
    storage.read = (name) => {
      if (name === held) throw new Error("EBUSY");
      return read(name);
    };
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text.startsWith("bad")) throw new Error(text);
        return text;
      },
      check: () => {},
      isNewer: (error) => (error as Error).message === "bad: newer",
    });
    expect(slot.load()).toMatchObject({ status: "newer" });
    held = "x.backup";
    expect(slot.load(undefined, true)).toMatchObject({ status: "locked" });
    held = "";
    expect(slot.save("2")).toMatchObject({ ok: false, reason: "read-only" });
    expect(slot.save("3")).toMatchObject({ ok: false, reason: "read-only" });
    expect(storage.files.get("x.backup")).toBe("bad: newer");
    expect(storage.files.get("x")).toBe("bad");
  });

  it("knows its backup again after a save tried again that found it right already", () => {
    const storage = memorySaveStorage({ x: "1" });
    const { write } = storage;
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text === "bad") throw new Error(text);
        return text;
      },
    });
    slot.load();
    storage.write = (name, text) => {
      if (name === "x") throw new Error("EPERM");
      write(name, text);
    };
    expect(slot.save("2")).toMatchObject({ ok: false, reason: "storage" });
    // Someone else's is there for a while, and the slot has seen it.
    storage.files.set("x.backup", "theirs");
    expect(slot.peekBackup()).toBe("theirs");
    storage.files.set("x.backup", "1");
    storage.write = write;
    expect(slot.save("2")).toEqual({ ok: true });
    storage.files.set("x", "bad");
    expect(slot.peekOthers()).toBeNull();
    expect(slot.load()).toMatchObject({ from: "backup", value: "1", foreign: false });
  });

  it("keeps its backup from its own save that can't be read, also while the backup is held", () => {
    const storage = memorySaveStorage();
    const { read } = storage;
    let held = "";
    storage.read = (name) => {
      if (name === held) throw new Error("EBUSY");
      return read(name);
    };
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        if (text === "misfit") throw new Error(text);
        return text;
      },
      check: () => {},
    });
    slot.save("good");
    slot.save("misfit");
    held = "x.backup";
    // The owner goes on with what it has.
    expect(slot.load(undefined, true)).toMatchObject({ status: "locked" });
    expect(slot.save("next")).toMatchObject({ ok: false, reason: "storage" });
    held = "";
    expect(slot.save("next")).toEqual({ ok: true });
    expect(Object.fromEntries(storage.files)).toEqual({
      x: "next",
      "x.backup": "good",
      "x.corrupt.1": "misfit",
    });
  });

  it("runs the full decode on load but only the quick check on save", () => {
    const decoded: string[] = [];
    const checked: string[] = [];
    const storage = memorySaveStorage();
    const slot = createSaveSlot(storage, "x", {
      decode: (text) => {
        decoded.push(text);
        return text;
      },
      check: (text) => {
        checked.push(text);
      },
    });
    slot.save("one");
    slot.save("two");
    expect(checked).toEqual(["one", "two"]);
    // The previous save is the one this slot wrote, so it needs no decoding before the backup.
    expect(decoded).toEqual([]);
    expect(slot.load()).toMatchObject({ status: "loaded", value: "two" });
    expect(decoded).toEqual(["two"]);
  });
});
