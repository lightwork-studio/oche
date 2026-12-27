import { afterEach, describe, expect, it, vi } from "vitest";
import { BINDINGS } from "./bindings";
import { PATIENCE_MS } from "./patience";
import { tableOf } from "./remap";
import {
  browserSettingsStore,
  createSettingsStore,
  DEFAULT_SETTINGS,
  DRAG_KEEP_MS,
  type MotionQuery,
  parseSettings,
  SETTINGS_FILE,
  SETTINGS_VERSION,
  type Settings,
  serializeSettings,
} from "./settings";
import type { TextStorage } from "./storage";

/** An in-memory storage. */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    read: (key: string) => items.get(key) ?? null,
    write: (key: string, value: string) => {
      items.set(key, String(value));
    },
  } satisfies TextStorage & { items: Map<string, string> };
}

/** A `prefers-reduced-motion` query the test can flip. */
function motionQuery(initial: boolean) {
  const listeners = new Set<() => void>();
  let matches = initial;
  const query: MotionQuery = {
    get matches() {
      return matches;
    },
    addEventListener: (_, l) => listeners.add(l),
    removeEventListener: (_, l) => listeners.delete(l),
  };
  return Object.assign(query, {
    listeners,
    flip(to: boolean) {
      matches = to;
      for (const l of listeners) l();
    },
  });
}

const stored = (data: unknown) => ({ [SETTINGS_FILE]: JSON.stringify(data) });

describe("settings store", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("starts from safe defaults with nothing stored, and follows the system's reduced motion", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      volume: 70,
      effects: 100,
      music: 70,
      crowd: 80,
      muted: false,
      reducedMotion: null,
      throwing: "click",
      bindings: {},
      colours: "usual",
      textSize: "normal",
      swayAssist: "off",
      seen: [],
      runSummary: null,
      dailySummary: null,
    });
    const calm = createSettingsStore({ storage: memoryStorage(), systemMotion: motionQuery(true) });
    expect(calm.get()).toEqual(DEFAULT_SETTINGS);
    expect(calm.reducedMotion()).toBe(true);
    const busy = createSettingsStore({
      storage: memoryStorage(),
      systemMotion: motionQuery(false),
    });
    expect(busy.reducedMotion()).toBe(false);
    // With no system query at all, motion is on.
    expect(createSettingsStore({ storage: null }).reducedMotion()).toBe(false);
  });

  it("keeps changes between sessions", () => {
    const storage = memoryStorage();
    const first = createSettingsStore({ storage, systemMotion: motionQuery(false) });
    first.update({ volume: 35 });
    first.update({ reducedMotion: true, muted: true });
    expect(JSON.parse(storage.items.get(SETTINGS_FILE) ?? "")).toEqual({
      version: SETTINGS_VERSION,
      volume: 35,
      effects: 100,
      music: 70,
      crowd: 80,
      muted: true,
      reducedMotion: true,
      throwing: "click",
      bindings: {},
      colours: "usual",
      textSize: "normal",
      swayAssist: "off",
      seen: [],
      runSummary: null,
      dailySummary: null,
    });

    const next = createSettingsStore({ storage, systemMotion: motionQuery(false) });
    expect(next.get()).toEqual({
      ...DEFAULT_SETTINGS,
      volume: 35,
      muted: true,
      reducedMotion: true,
    });
    expect(next.reducedMotion()).toBe(true);
  });

  it("lets the player's choice of reduced motion win over the system's", () => {
    const system = motionQuery(true);
    const store = createSettingsStore({ storage: memoryStorage(), systemMotion: system });
    store.update({ reducedMotion: false });
    expect(store.reducedMotion()).toBe(false);
    system.flip(false);
    store.update({ reducedMotion: null });
    expect(store.reducedMotion()).toBe(false);
    system.flip(true);
    expect(store.reducedMotion()).toBe(true);
  });

  it("tells subscribers about changes, including the system's, until they unsubscribe", () => {
    const system = motionQuery(false);
    const store = createSettingsStore({ storage: memoryStorage(), systemMotion: system });
    let calls = 0;
    const stop = store.subscribe(() => calls++);
    store.update({ volume: 10 });
    system.flip(true);
    expect(calls).toBe(2);
    stop();
    store.update({ volume: 20 });
    expect(calls).toBe(2);
    store.dispose();
    expect(system.listeners.size).toBe(0);
  });

  it("rounds and clamps the volume", () => {
    const store = createSettingsStore({ storage: memoryStorage() });
    store.update({ volume: 140 });
    expect(store.get().volume).toBe(100);
    store.update({ volume: -3 });
    expect(store.get().volume).toBe(0);
    store.update({ volume: 41.6 });
    expect(store.get().volume).toBe(42);
    store.update({ volume: Number.NaN });
    expect(store.get().volume).toBe(0);
  });

  it("falls back to the defaults for corrupt data", () => {
    for (const raw of ["", "{", "not json", "null", "42", '"text"', "[1,2]", "true"]) {
      const store = createSettingsStore({ storage: memoryStorage({ [SETTINGS_FILE]: raw }) });
      expect(store.get(), raw).toEqual(DEFAULT_SETTINGS);
    }
  });

  it("ignores settings stored by another version", () => {
    const good = {
      volume: 12,
      effects: 90,
      music: 0,
      crowd: 33,
      muted: true,
      reducedMotion: true,
      throwing: "flick",
    };
    for (const version of [0, 2, SETTINGS_VERSION + 1, "1", null, undefined]) {
      expect(parseSettings(JSON.stringify({ ...good, version })), String(version)).toEqual(
        DEFAULT_SETTINGS,
      );
    }
    expect(parseSettings(JSON.stringify({ ...good, version: SETTINGS_VERSION }))).toEqual({
      ...DEFAULT_SETTINGS,
      ...good,
    });
  });

  it("leaves the settings of a newer version as they are, and says so", () => {
    const newer = { version: SETTINGS_VERSION + 1, volume: 11, glow: "blue" };
    const storage = memoryStorage(stored(newer));
    const text = storage.items.get(SETTINGS_FILE);
    const page = new EventTarget();
    const store = createSettingsStore({ storage, page });
    expect(store.newer()).toBe(true);
    expect(store.kept()).toBe(false);
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    // What the player changes holds for this session, and is written nowhere.
    store.update({ muted: true });
    store.see("lesson");
    page.dispatchEvent(new Event("pagehide"));
    store.dispose();
    expect(store.get()).toMatchObject({ muted: true, seen: ["lesson"] });
    expect(storage.items.get(SETTINGS_FILE)).toBe(text);
    // Settings that make no sense aren't a newer game's, and make way.
    for (const version of [0, "2", null]) {
      const odd = memoryStorage(stored({ ...newer, version }));
      const other = createSettingsStore({ storage: odd });
      expect(other.newer(), String(version)).toBe(false);
      other.update({ volume: 5 });
      expect(createSettingsStore({ storage: odd }).get().volume).toBe(5);
    }
  });

  it("writes nothing over a newer version's settings when only the game has something to note", () => {
    const storage = memoryStorage(stored({ version: SETTINGS_VERSION + 1, volume: 11 }));
    const write = vi.spyOn(storage, "write");
    const page = new EventTarget();
    const store = createSettingsStore({ storage, page });
    store.see("lesson");
    store.sawSummary("run", "0123abcd");
    store.sawSummary("daily", "89ef4567");
    store.flush();
    page.dispatchEvent(new Event("visibilitychange"));
    page.dispatchEvent(new Event("pagehide"));
    store.dispose();
    expect(write).not.toHaveBeenCalled();
  });

  it("finds out that settings it couldn't read are a newer version's, and tells the subscribers", () => {
    const storage = memoryStorage(stored({ version: SETTINGS_VERSION + 1, volume: 11 }));
    const text = storage.items.get(SETTINGS_FILE);
    const { read } = storage;
    storage.read = () => {
      throw new Error("EBUSY");
    };
    const store = createSettingsStore({ storage });
    const heard: boolean[] = [];
    store.subscribe(() => heard.push(store.newer()));
    store.see("shop");
    store.flush();
    expect(store.newer()).toBe(false);
    storage.read = read;
    store.flush();
    expect(heard).toEqual([true]);
    expect(store.get().seen).toEqual(["shop"]);
    expect(storage.items.get(SETTINGS_FILE)).toBe(text);
  });

  it("keeps the valid fields and defaults the broken ones", () => {
    const store = createSettingsStore({
      storage: memoryStorage(
        stored({ version: SETTINGS_VERSION, volume: "loud", muted: true, reducedMotion: "yes" }),
      ),
    });
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, volume: 70, muted: true });
    expect(
      parseSettings(JSON.stringify({ version: SETTINGS_VERSION, volume: 250, muted: 1 })),
    ).toEqual({ ...DEFAULT_SETTINGS, volume: 100 });
    expect(parseSettings(JSON.stringify({ version: SETTINGS_VERSION, volume: null }))).toEqual(
      DEFAULT_SETTINGS,
    );
  });

  it("loads settings from before the mixer, with the one volume they had as the master", () => {
    const old = { version: 1, volume: 35, muted: true, reducedMotion: false };
    const store = createSettingsStore({ storage: memoryStorage(stored(old)) });
    expect(store.get()).toEqual({
      volume: 35,
      effects: DEFAULT_SETTINGS.effects,
      music: DEFAULT_SETTINGS.music,
      crowd: DEFAULT_SETTINGS.crowd,
      muted: true,
      reducedMotion: false,
      throwing: "click",
      bindings: {},
      colours: "usual",
      textSize: "normal",
      swayAssist: "off",
      seen: [],
      runSummary: null,
      dailySummary: null,
    });
  });

  it("keeps each channel's volume, rounded and clamped like the master", () => {
    const storage = memoryStorage();
    const store = createSettingsStore({ storage });
    store.update({ effects: 55.4, music: 140, crowd: -1 });
    expect(store.get()).toMatchObject({ volume: 70, effects: 55, music: 100, crowd: 0 });
    expect(createSettingsStore({ storage }).get()).toEqual(store.get());
  });

  it("throws with a click unless the stored settings say flick", () => {
    const stored = (throwing: unknown): string =>
      JSON.stringify({ ...JSON.parse(serializeSettings(DEFAULT_SETTINGS)), throwing });
    expect(parseSettings(stored("flick")).throwing).toBe("flick");
    for (const other of ["click", "punt", 1, null, undefined]) {
      expect(parseSettings(stored(other)).throwing).toBe("click");
    }
  });

  it("falls back one by one where the options and the keys make no sense", () => {
    const parse = (changed: object) =>
      parseSettings(JSON.stringify({ version: SETTINGS_VERSION, volume: 12, ...changed }));
    expect(
      parse({
        colours: "loud",
        textSize: "large",
        swayAssist: 3,
        bindings: { throw: { hand: "F5", pad: 5 }, reroll: { hand: "KeyT" } },
      }),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      volume: 12,
      textSize: "large",
      bindings: { throw: { pad: 5 }, reroll: { hand: "KeyT" } },
    });
    expect(parse({ colours: null, textSize: "huge", swayAssist: "strong", bindings: 7 })).toEqual({
      ...DEFAULT_SETTINGS,
      volume: 12,
      swayAssist: "strong",
    });
  });

  it("keeps the pace of a career's opponents, and nothing where the player hasn't picked one", () => {
    expect(
      parseSettings(serializeSettings({ ...DEFAULT_SETTINGS, opponentPace: "quick" })),
    ).toEqual({
      ...DEFAULT_SETTINGS,
      opponentPace: "quick",
    });
    expect(serializeSettings(DEFAULT_SETTINGS)).not.toContain("opponentPace");
    const odd = JSON.stringify({ version: SETTINGS_VERSION, opponentPace: "backwards" });
    expect(parseSettings(odd)).toEqual(DEFAULT_SETTINGS);
  });

  it("keeps what the player has seen, once each, and drops what it doesn't know", () => {
    const parse = (seen: unknown) =>
      parseSettings(JSON.stringify({ version: SETTINGS_VERSION, volume: 12, seen })).seen;
    expect(parse(["bust", "lesson", "bust", "fire", 7])).toEqual(["lesson", "bust"]);
    for (const other of [undefined, null, "lesson", { lesson: true }]) {
      expect(parse(other)).toEqual([]);
    }
  });

  it("gives a control that was on Ctrl its first key back, and keeps the rest of the file", () => {
    const old = {
      version: SETTINGS_VERSION,
      volume: 35,
      throwing: "flick",
      bindings: {
        breathe: { hand: "ControlLeft", pad: 5 },
        throw: { hand: "KeyF" },
        reroll: { hand: "ControlRight" },
      },
    };
    const storage = memoryStorage(stored(old));
    const store = createSettingsStore({ storage });
    const read = {
      ...DEFAULT_SETTINGS,
      volume: 35,
      throwing: "flick",
      bindings: { throw: { hand: "KeyF" }, breathe: { pad: 5 } },
    };
    expect(store.get()).toEqual(read);
    const table = tableOf(store.get().bindings);
    expect(table.breathe.keys).toEqual(BINDINGS.breathe.keys);
    expect(table.reroll.keys).toEqual(BINDINGS.reroll.keys);
    // The next change of the keys stores the file without Ctrl.
    store.update({ volume: 40 });
    expect(createSettingsStore({ storage }).get()).toEqual({ ...read, volume: 40 });
    store.update({ bindings: store.get().bindings });
    expect(storage.items.get(SETTINGS_FILE)).not.toContain("Control");
    expect(createSettingsStore({ storage }).get()).toEqual({ ...read, volume: 40 });
  });

  it("round-trips what it writes", () => {
    const settings = {
      volume: 0,
      effects: 100,
      music: 45,
      crowd: 0,
      muted: true,
      reducedMotion: false,
      throwing: "flick",
      bindings: { throw: { hand: "KeyF", pad: 5 }, pageRight: { pad: 7 } },
      colours: "safe",
      textSize: "largest",
      swayAssist: "some",
      seen: ["lesson", "bust"],
      runSummary: "0123abcd",
      dailySummary: "89ef4567",
    } as const;
    expect(parseSettings(serializeSettings(settings))).toEqual(settings);
    expect(parseSettings(serializeSettings(DEFAULT_SETTINGS))).toEqual(DEFAULT_SETTINGS);
  });

  it("works on when storage throws on read or write", () => {
    const broken: TextStorage = {
      read: () => {
        throw new Error("SecurityError");
      },
      write: () => {
        throw new Error("QuotaExceededError");
      },
    };
    const store = createSettingsStore({ storage: broken });
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    store.update({ volume: 5 });
    expect(store.get().volume).toBe(5);
  });

  it("says when the settings aren't kept, tells the subscribers, and tries again as the page is left", () => {
    const storage = memoryStorage();
    const page = new EventTarget();
    const { write } = storage;
    const store = createSettingsStore({ storage, page });
    expect(store.kept()).toBe(true);
    storage.write = () => {
      throw new Error("disk full");
    };
    const heard: boolean[] = [];
    store.subscribe(() => heard.push(store.kept()));
    store.update({ volume: 15 });
    expect(heard).toEqual([false]);
    storage.write = write;
    page.dispatchEvent(new Event("pagehide"));
    expect(heard).toEqual([false, true]);
    expect(createSettingsStore({ storage }).get().volume).toBe(15);
    // With no storage at all, nothing is ever kept.
    expect(createSettingsStore({ storage: null }).kept()).toBe(false);
  });

  it("waits for a held file once, then only every so often until the settings are stored", () => {
    vi.useFakeTimers();
    const hastes: unknown[] = [];
    let held = true;
    const storage: TextStorage = {
      ...memoryStorage(),
      write: (_name, _text, haste) => {
        hastes.push(typeof haste === "number" ? "last" : haste);
        if (held) throw new Error("EPERM");
      },
    };
    const page = new EventTarget();
    const store = createSettingsStore({ storage, page });
    for (const volume of [10, 20, 30]) store.update({ volume });
    expect(hastes.splice(0)).toEqual([undefined, "quick", "quick"]);
    vi.advanceTimersByTime(PATIENCE_MS);
    for (const volume of [31, 32]) store.update({ volume });
    expect(hastes.splice(0)).toEqual([undefined, "quick"]);
    // Nothing tries again after the page is left, so that one always waits.
    page.dispatchEvent(new Event("pagehide"));
    expect(hastes.splice(0)).toEqual(["last"]);
    held = false;
    store.update({ volume: 40 });
    store.update({ volume: 50 });
    expect(hastes).toEqual(["quick", undefined]);
  });

  it("doesn't write over settings it couldn't read, and adds the changes once it can", () => {
    const before = {
      volume: 20,
      effects: 11,
      music: 22,
      crowd: 33,
      muted: true,
      reducedMotion: true,
      throwing: "flick",
      bindings: { reroll: { hand: "KeyT" } },
      colours: "safe",
      textSize: "large",
      swayAssist: "strong",
      seen: ["shop"],
      runSummary: "0123abcd",
      dailySummary: null,
    };
    const storage = memoryStorage(stored({ version: SETTINGS_VERSION, ...before }));
    const text = storage.items.get(SETTINGS_FILE);
    const { read } = storage;
    storage.read = () => {
      throw new Error("EBUSY");
    };
    const store = createSettingsStore({ storage });
    store.update({ volume: 60 });
    store.update({ music: 5 });
    expect(store.kept()).toBe(false);
    expect(storage.items.get(SETTINGS_FILE)).toBe(text);
    storage.read = read;
    store.update({ reducedMotion: false });
    expect(store.kept()).toBe(true);
    const after = { ...before, volume: 60, music: 5, reducedMotion: false };
    expect(store.get()).toEqual(after);
    expect(createSettingsStore({ storage }).get()).toEqual(after);
  });

  it("stores only its own changes, on top of what another tab has stored since", () => {
    const storage = memoryStorage(
      stored({ version: SETTINGS_VERSION, volume: 70, seen: ["lesson"] }),
    );
    const first = createSettingsStore({ storage });
    const second = createSettingsStore({ storage });
    const heard: number[] = [];
    second.subscribe(() => heard.push(second.get().volume));
    first.update({ volume: 65 });
    first.see("shop");
    first.flush();
    second.see("bust");
    second.update({ muted: true });
    const both = { volume: 65, muted: true, seen: ["lesson", "shop", "bust"] };
    expect(createSettingsStore({ storage }).get()).toMatchObject(both);
    // What came in from the other tab holds here too, and whoever goes by it hears.
    expect(second.get()).toMatchObject(both);
    expect(heard).toEqual([65]);
    first.update({ volume: 30 });
    second.see("hazard");
    second.flush();
    expect(heard).toEqual([65, 30]);
    expect(createSettingsStore({ storage }).get()).toMatchObject({ volume: 30, muted: true });
  });

  it("stores what the game notes by itself without undoing what another tab changed", () => {
    // Every other setting, changed in the tab that isn't looked at.
    const changed: Required<Omit<Settings, "seen" | "dailySummary">> = {
      volume: 12,
      effects: 34,
      music: 56,
      crowd: 78,
      muted: true,
      reducedMotion: true,
      throwing: "flick",
      bindings: { throw: { hand: "KeyF" }, breathe: { pad: 5 } },
      colours: "safe",
      textSize: "largest",
      swayAssist: "strong",
      opponentPace: "quick",
      runSummary: "0123abcd",
    };
    const storage = memoryStorage();
    const page = new EventTarget();
    const idle = createSettingsStore({ storage, page });
    createSettingsStore({ storage }).update(changed);
    idle.see("lesson");
    idle.sawSummary("daily", "89ef4567");
    page.dispatchEvent(new Event("pagehide"));
    const after = { ...changed, seen: ["lesson"], dailySummary: "89ef4567" };
    expect(createSettingsStore({ storage }).get()).toEqual(after);
  });

  it("keeps values it doesn't know in fields it does, which a newer build stored", () => {
    const newer = {
      ...{ version: SETTINGS_VERSION, volume: 20, colours: "deuter", textSize: "huge" },
      ...{ throwing: "swipe", seen: ["lesson", "career"] },
      bindings: { zoom: { hand: "KeyZ" }, throw: { hand: "KeyF" } },
    };
    const storage = memoryStorage(stored(newer));
    const now = (): unknown => JSON.parse(storage.items.get(SETTINGS_FILE) ?? "");
    const store = createSettingsStore({ storage });
    store.update({ muted: true });
    expect(now()).toEqual({ ...newer, muted: true });
    store.see("bust");
    store.update({ colours: "safe", bindings: { reroll: { hand: "KeyT" } } });
    expect(now()).toEqual({
      ...newer,
      ...{ muted: true, colours: "safe" },
      seen: ["lesson", "career", "bust"],
      bindings: { zoom: { hand: "KeyZ" }, reroll: { hand: "KeyT" } },
    });
    // A file that is of no use gets all of them.
    storage.items.set(SETTINGS_FILE, "{ damaged");
    store.update({ muted: false });
    expect(now()).toEqual({ version: SETTINGS_VERSION, ...store.get() });
  });

  it("keeps fields it doesn't know, which another build of the game stored", () => {
    const other = { version: SETTINGS_VERSION, volume: 20, glow: "blue" };
    const storage = memoryStorage(stored(other));
    const store = createSettingsStore({ storage });
    store.see("lesson");
    store.flush();
    store.update({ muted: true });
    const text = storage.items.get(SETTINGS_FILE) ?? "";
    expect(JSON.parse(text)).toMatchObject({ ...other, muted: true, seen: ["lesson"] });
  });

  it("goes on from its own settings when the file is gone or damaged since", () => {
    for (const text of [null, "{ damaged"]) {
      const storage = memoryStorage(stored({ version: SETTINGS_VERSION, volume: 20 }));
      const store = createSettingsStore({ storage });
      if (text === null) storage.items.clear();
      else storage.items.set(SETTINGS_FILE, text);
      store.update({ muted: true });
      expect(createSettingsStore({ storage }).get()).toMatchObject({ volume: 20, muted: true });
    }
  });

  it("goes on from what another tab has stored when asked, with its own changes on top", () => {
    const storage = memoryStorage();
    const store = createSettingsStore({ storage });
    const heard = vi.fn();
    store.subscribe(heard);
    store.refresh();
    expect(heard).not.toHaveBeenCalled();
    store.see("lesson");
    const other = createSettingsStore({ storage });
    other.update({ volume: 12, colours: "safe" });
    other.sawSummary("run", "0123abcd");
    other.flush();
    const { read } = storage;
    storage.read = () => {
      throw new Error("EBUSY");
    };
    store.refresh();
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, seen: ["lesson"] });
    storage.read = read;
    store.refresh();
    const now = { volume: 12, colours: "safe", runSummary: "0123abcd" };
    expect(store.get()).toEqual({ ...DEFAULT_SETTINGS, ...now, seen: ["lesson"] });
    expect(heard).toHaveBeenCalledTimes(1);
  });

  it("stops writing once a newer version has stored settings from another tab", () => {
    const storage = memoryStorage();
    const store = createSettingsStore({ storage });
    const newer = JSON.stringify({ version: SETTINGS_VERSION + 1, volume: 11 });
    storage.items.set(SETTINGS_FILE, newer);
    store.update({ volume: 40 });
    expect(store.newer()).toBe(true);
    expect(store.get().volume).toBe(40);
    expect(storage.items.get(SETTINGS_FILE)).toBe(newer);
  });

  it("stores what the player has seen at the next flush or change, not in the middle of play", () => {
    const storage = memoryStorage();
    const write = vi.spyOn(storage, "write");
    const store = createSettingsStore({ storage });
    store.see("hazard");
    store.see("hazard");
    expect(store.get().seen).toEqual(["hazard"]);
    expect(write).not.toHaveBeenCalled();
    store.flush();
    store.flush();
    expect(write).toHaveBeenCalledTimes(1);
    store.see("bust");
    store.update({ volume: 5 });
    expect(createSettingsStore({ storage }).get()).toMatchObject({
      volume: 5,
      seen: ["hazard", "bust"],
    });
  });

  it("doesn't say that settings aren't kept when the player changed none", () => {
    const storage = memoryStorage();
    storage.write = () => {
      throw new Error("EISDIR");
    };
    const store = createSettingsStore({ storage });
    store.see("lesson");
    store.flush();
    expect(store.kept()).toBe(true);
    store.update({ muted: true });
    expect(store.kept()).toBe(false);
  });

  it("adds what the player has seen to what they had seen before, once it can read that", () => {
    const storage = memoryStorage(
      stored({ version: SETTINGS_VERSION, volume: 20, seen: ["lesson", "shop"] }),
    );
    const { read } = storage;
    storage.read = () => {
      throw new Error("EBUSY");
    };
    const store = createSettingsStore({ storage });
    const heard: number[] = [];
    store.subscribe(() => heard.push(store.get().volume));
    store.see("bust");
    store.flush();
    expect(heard).toEqual([]);
    storage.read = read;
    store.flush();
    // What the player had set before holds from now on, so whoever goes by it has to hear.
    expect(heard).toEqual([20]);
    const after = { volume: 20, seen: ["lesson", "shop", "bust"] };
    expect(store.get()).toMatchObject(after);
    expect(createSettingsStore({ storage }).get()).toMatchObject(after);
  });

  it("remembers the summary seen last of each kind of run, and complains to nobody if it can't", () => {
    const storage = memoryStorage(
      stored({ version: SETTINGS_VERSION, volume: 20, dailySummary: "89ef4567", runSummary: 7 }),
    );
    const { read, write } = storage;
    storage.read = () => {
      throw new Error("EBUSY");
    };
    const store = createSettingsStore({ storage });
    store.sawSummary("run", "0123abcd");
    store.flush();
    expect(store.kept()).toBe(true);
    storage.read = read;
    storage.write = () => {
      throw new Error("ENOSPC");
    };
    store.flush();
    expect(store.kept()).toBe(true);
    storage.write = write;
    store.flush();
    // What was stored of the other kind stays, and so does everything else.
    const after = { volume: 20, runSummary: "0123abcd", dailySummary: "89ef4567" };
    expect(store.get()).toMatchObject(after);
    expect(createSettingsStore({ storage }).get()).toMatchObject(after);
    // Anything that isn't a run's key counts as none.
    for (const runSummary of [7, "", "0123ABCD", "0123abcde", null, ["0123abcd"]]) {
      const text = JSON.stringify({ version: SETTINGS_VERSION, volume: 20, runSummary });
      expect(parseSettings(text)).toMatchObject({ volume: 20, runSummary: null });
    }
  });

  describe("a slider on the move", () => {
    /** A store that counts its writes. */
    function dragged(page: EventTarget | null = null) {
      vi.useFakeTimers();
      const storage = memoryStorage();
      const write = vi.spyOn(storage, "write");
      const store = createSettingsStore({ storage, page });
      const heard: number[] = [];
      store.subscribe(() => heard.push(store.get().volume));
      for (let volume = 69; volume >= 30; volume--) store.drag({ volume });
      expect(heard).toHaveLength(40);
      expect(store.get().volume).toBe(30);
      expect(write).not.toHaveBeenCalled();
      return { storage, write, store };
    }
    const kept = (storage: TextStorage) => parseSettings(storage.read(SETTINGS_FILE)).volume;

    it("applies every step at once, and stores the last one when it rests", () => {
      const { storage, write } = dragged();
      vi.advanceTimersByTime(DRAG_KEEP_MS);
      expect(write).toHaveBeenCalledTimes(1);
      expect(kept(storage)).toBe(30);
      vi.advanceTimersByTime(60_000);
      expect(write).toHaveBeenCalledTimes(1);
    });

    it("keeps the last step when the page is left before that, or the store is disposed of", () => {
      const page = new EventTarget();
      const left = dragged(page);
      page.dispatchEvent(new Event("pagehide"));
      expect(kept(left.storage)).toBe(30);
      const disposed = dragged();
      disposed.store.dispose();
      expect(kept(disposed.storage)).toBe(30);
      vi.advanceTimersByTime(60_000);
      expect(disposed.write).toHaveBeenCalledTimes(1);
    });
  });

  it("does without storage and the system query on a page that has neither", () => {
    const blocked = {
      get localStorage(): Storage {
        throw new Error("SecurityError");
      },
    } as unknown as Window;
    const store = browserSettingsStore(blocked);
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    expect(store.reducedMotion()).toBe(false);
    store.update({ muted: true });
    expect(store.get().muted).toBe(true);
    store.dispose();
  });
});
