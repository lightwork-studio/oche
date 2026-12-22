/**
 * The player's settings, kept in `localStorage` between sessions.
 *
 * This is not the run save (M2.T2): it holds a few preferences, so it stays small. It is still
 * versioned and defensive. Whatever is stored, loading never throws: data that isn't JSON, a
 * different version or a store that can't be read gives the defaults, and a field that is out of
 * range or the wrong type falls back to its own default while the valid ones are kept. Writing
 * never throws either: when storage is full or blocked, the settings still apply for the session.
 */
export interface Settings {
  /** Master volume, a whole number from 0 to 100. */
  readonly volume: number;
  /** The volume of the sound effects under the master, a whole number from 0 to 100. */
  readonly effects: number;
  /** The volume of the music under the master, a whole number from 0 to 100. */
  readonly music: number;
  /** The volume of the crowd under the master, a whole number from 0 to 100. */
  readonly crowd: number;
  /** Silences every sound without losing the volume. */
  readonly muted: boolean;
  /**
   * Turns off the camera shake and the hit pause, and calms the callouts. Null until the player
   * picks, and then it follows the system's reduced-motion setting.
   */
  readonly reducedMotion: boolean | null;
}

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  volume: 70,
  effects: 100,
  music: 70,
  crowd: 80,
  muted: false,
  reducedMotion: null,
});

/** The `localStorage` key. */
export const SETTINGS_KEY = "oche.settings";
/**
 * Bumped when a stored field changes its meaning. Stored settings of another version are ignored.
 * A new field needs no bump: settings stored before it get its default and keep the rest. So
 * settings from before the mixer, with a single `volume`, load with that as the master.
 */
export const SETTINGS_VERSION = 1;

/** Reads stored settings. Never throws: anything unusable gives the defaults (see above). */
export function parseSettings(raw: string | null): Settings {
  if (raw === null) return DEFAULT_SETTINGS;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return DEFAULT_SETTINGS;
  }
  if (typeof data !== "object" || data === null || Array.isArray(data)) return DEFAULT_SETTINGS;
  const stored = data as Record<string, unknown>;
  if (stored.version !== SETTINGS_VERSION) return DEFAULT_SETTINGS;
  return {
    volume: storedVolume(stored.volume, DEFAULT_SETTINGS.volume),
    effects: storedVolume(stored.effects, DEFAULT_SETTINGS.effects),
    music: storedVolume(stored.music, DEFAULT_SETTINGS.music),
    crowd: storedVolume(stored.crowd, DEFAULT_SETTINGS.crowd),
    muted: typeof stored.muted === "boolean" ? stored.muted : DEFAULT_SETTINGS.muted,
    reducedMotion:
      typeof stored.reducedMotion === "boolean" || stored.reducedMotion === null
        ? stored.reducedMotion
        : DEFAULT_SETTINGS.reducedMotion,
  };
}

function storedVolume(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? clampVolume(value) : fallback;
}

export function serializeSettings(settings: Settings): string {
  return JSON.stringify({
    version: SETTINGS_VERSION,
    volume: settings.volume,
    effects: settings.effects,
    music: settings.music,
    crowd: settings.crowd,
    muted: settings.muted,
    reducedMotion: settings.reducedMotion,
  });
}

/** A volume rounded to a whole number from 0 to 100. Anything that isn't a number gives 0. */
export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 0;
  return Math.min(100, Math.max(0, Math.round(volume)));
}

/** The part of `Storage` the settings use. */
export type SettingsStorage = Pick<Storage, "getItem" | "setItem">;

/** The part of a `MediaQueryList` for `prefers-reduced-motion` the settings use. */
export interface MotionQuery {
  readonly matches: boolean;
  addEventListener(type: "change", listener: () => void): void;
  removeEventListener(type: "change", listener: () => void): void;
}

export interface SettingsStore {
  get(): Settings;
  /** Whether motion is reduced: the player's choice, or the system's when they haven't chosen. */
  reducedMotion(): boolean;
  /** Changes some settings, stores them and tells the subscribers. */
  update(patch: Partial<Settings>): void;
  /** Calls `listener` after every change, including a change of the system's setting. */
  subscribe(listener: () => void): () => void;
  dispose(): void;
}

export interface SettingsStoreOptions {
  /** Where settings are kept, or null to keep them only for this session. */
  readonly storage: SettingsStorage | null;
  /** The system's reduced-motion query, or null when there is none. */
  readonly systemMotion?: MotionQuery | null;
}

export function createSettingsStore(options: SettingsStoreOptions): SettingsStore {
  const { storage } = options;
  const system = options.systemMotion ?? null;
  let settings = load();
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  system?.addEventListener("change", notify);

  function load(): Settings {
    try {
      return parseSettings(storage?.getItem(SETTINGS_KEY) ?? null);
    } catch {
      return DEFAULT_SETTINGS;
    }
  }

  return {
    get: () => settings,
    reducedMotion: () => settings.reducedMotion ?? system?.matches ?? false,
    update(patch) {
      const next: Settings = { ...settings, ...patch };
      settings = {
        volume: clampVolume(next.volume),
        effects: clampVolume(next.effects),
        music: clampVolume(next.music),
        crowd: clampVolume(next.crowd),
        muted: next.muted === true,
        reducedMotion: next.reducedMotion ?? null,
      };
      try {
        storage?.setItem(SETTINGS_KEY, serializeSettings(settings));
      } catch {
        // Storage is full or blocked. The settings still hold for this session.
      }
      notify();
    },
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      system?.removeEventListener("change", notify);
      listeners.clear();
    },
  };
}

/**
 * The settings store for a page: `localStorage`, and the system's `prefers-reduced-motion` query.
 * Either can be missing or blocked (a sandboxed page, a test stub), and then the store does
 * without it.
 */
export function browserSettingsStore(win: Window): SettingsStore {
  let storage: SettingsStorage | null = null;
  try {
    storage = win.localStorage ?? null;
  } catch {
    storage = null;
  }
  let systemMotion: MotionQuery | null = null;
  try {
    systemMotion =
      typeof win.matchMedia === "function"
        ? win.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
  } catch {
    systemMotion = null;
  }
  return createSettingsStore({ storage, systemMotion });
}
