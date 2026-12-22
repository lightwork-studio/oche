import { describe, expect, it } from "vitest";
import {
  browserSettingsStore,
  createSettingsStore,
  DEFAULT_SETTINGS,
  type MotionQuery,
  parseSettings,
  SETTINGS_KEY,
  SETTINGS_VERSION,
  type SettingsStorage,
  serializeSettings,
} from "./settings";

/** An in-memory `localStorage`. */
function memoryStorage(initial: Record<string, string> = {}) {
  const items = new Map(Object.entries(initial));
  return {
    items,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => {
      items.set(key, String(value));
    },
  } satisfies SettingsStorage & { items: Map<string, string> };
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

const stored = (data: unknown) => ({ [SETTINGS_KEY]: JSON.stringify(data) });

describe("settings store", () => {
  it("starts from safe defaults with nothing stored, and follows the system's reduced motion", () => {
    expect(DEFAULT_SETTINGS).toEqual({
      volume: 70,
      effects: 100,
      music: 70,
      crowd: 80,
      muted: false,
      reducedMotion: null,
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
    expect(JSON.parse(storage.items.get(SETTINGS_KEY) ?? "")).toEqual({
      version: SETTINGS_VERSION,
      volume: 35,
      effects: 100,
      music: 70,
      crowd: 80,
      muted: true,
      reducedMotion: true,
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
      const store = createSettingsStore({ storage: memoryStorage({ [SETTINGS_KEY]: raw }) });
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
    };
    for (const version of [0, 2, SETTINGS_VERSION + 1, "1", null, undefined]) {
      expect(parseSettings(JSON.stringify({ ...good, version })), String(version)).toEqual(
        DEFAULT_SETTINGS,
      );
    }
    expect(parseSettings(JSON.stringify({ ...good, version: SETTINGS_VERSION }))).toEqual(good);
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
    });
  });

  it("keeps each channel's volume, rounded and clamped like the master", () => {
    const storage = memoryStorage();
    const store = createSettingsStore({ storage });
    store.update({ effects: 55.4, music: 140, crowd: -1 });
    expect(store.get()).toMatchObject({ volume: 70, effects: 55, music: 100, crowd: 0 });
    expect(createSettingsStore({ storage }).get()).toEqual(store.get());
  });

  it("round-trips what it writes", () => {
    const settings = {
      volume: 0,
      effects: 100,
      music: 45,
      crowd: 0,
      muted: true,
      reducedMotion: false,
    };
    expect(parseSettings(serializeSettings(settings))).toEqual(settings);
    expect(parseSettings(serializeSettings(DEFAULT_SETTINGS))).toEqual(DEFAULT_SETTINGS);
  });

  it("works on when storage throws on read or write", () => {
    const broken: SettingsStorage = {
      getItem: () => {
        throw new Error("SecurityError");
      },
      setItem: () => {
        throw new Error("QuotaExceededError");
      },
    };
    const store = createSettingsStore({ storage: broken });
    expect(store.get()).toEqual(DEFAULT_SETTINGS);
    store.update({ volume: 5 });
    expect(store.get().volume).toBe(5);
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
