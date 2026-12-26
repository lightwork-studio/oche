import { CONTROLS } from "./bindings";
import type { Scheme } from "./controls";
import { onLeave } from "./leaving";
import { createPatience } from "./patience";
import { type BindingChanges, NO_CHANGES, readChanges } from "./remap";
import { type Haste, pageStorage, SAVE_WAIT_MS, type TextStorage, waitBudget } from "./storage";

/**
 * The player's settings, kept between sessions in the page's storage (`storage.ts`).
 *
 * This is not the run save (M2.T2): it holds a few preferences, so it stays small. It is still
 * versioned and defensive. Whatever is stored, loading never throws: data that isn't JSON, a
 * different version or a store that can't be read gives the defaults, and a field that is out of
 * range or the wrong type falls back to its own default while the valid ones are kept. Writing
 * never throws either: when storage is full or blocked, the settings still apply for the session,
 * and `kept` says that they won't outlast it. Settings of a newer version of the game are left as
 * they are, as a newer save is: nothing is written over them, and `newer` says so.
 *
 * The game may be open in two tabs. So a change is stored on top of what the file holds by then, and not of
 * what this tab knows: neither tab undoes what the other one changed. What the other one changed holds here
 * too from then on.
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
  /** How the player throws: with a click, or with a flick (`controls.ts`). */
  readonly throwing: Scheme;
  /** What the player changed of the keys and buttons (`remap.ts`). */
  readonly bindings: BindingChanges;
  /** The colours of the board's rings and the HUD: the usual ones, or some that nobody mixes up. */
  readonly colours: Colours;
  /** How large the HUD's writing is. */
  readonly textSize: TextSize;
  /** How much steadier the player's hand is than the game's own (`SWAY_LEFT`). */
  readonly swayAssist: SwayAssist;
  /** How fast a career's opponents throw. Left out while the player hasn't changed it: `normal`. */
  readonly opponentPace?: OpponentPace;
  /** What the game has explained to the player already, so that it doesn't again (`render/guide.ts`). */
  readonly seen: readonly Seen[];
  /**
   * The finished run whose summary the player saw last, and the finished daily run, by their keys
   * (`render/summaries.ts`), or null for none.
   */
  readonly runSummary: string | null;
  readonly dailySummary: string | null;
}

/** The save slot of a run whose summary was seen: the daily run's, or the other one's. */
export type SummarySlot = "run" | "daily";
/** What the game notes by itself. The player changed nothing, so they needn't hear if it can't be stored. */
const NOTES: readonly string[] = [
  "seen",
  "runSummary",
  "dailySummary",
] satisfies (keyof Settings)[];

export const COLOURS = ["usual", "safe"] as const;
export type Colours = (typeof COLOURS)[number];
export const TEXT_SIZES = ["normal", "large", "largest"] as const;
export type TextSize = (typeof TEXT_SIZES)[number];
export const SWAY_ASSISTS = ["off", "some", "strong"] as const;
export type SwayAssist = (typeof SWAY_ASSISTS)[number];
/** At their own pace, three times as fast, or with the whole visit in the board at once. */
export const OPPONENT_PACES = ["normal", "quick", "instant"] as const;
export type OpponentPace = (typeof OPPONENT_PACES)[number];
/** The lesson, done or skipped, and the hints for the first shop, hazard and bust of a run. */
export const SEEN = ["lesson", "shop", "hazard", "bust"] as const;
export type Seen = (typeof SEEN)[number];

/** The share of the sway that is left with each sway assist. */
export const SWAY_LEFT: Readonly<Record<SwayAssist, number>> = Object.freeze({
  off: 1,
  some: 0.6,
  strong: 0.25,
});

export const DEFAULT_SETTINGS: Settings = Object.freeze({
  volume: 70,
  effects: 100,
  music: 70,
  crowd: 80,
  muted: false,
  reducedMotion: null,
  throwing: "click",
  bindings: NO_CHANGES,
  colours: "usual",
  textSize: "normal",
  swayAssist: "off",
  seen: Object.freeze([]),
  runSummary: null,
  dailySummary: null,
});

/** The settings' file. In a browser it is the `localStorage` key `oche.settings`. */
export const SETTINGS_FILE = "settings";
/**
 * Bumped when a stored field changes its meaning. Stored settings of another version are ignored.
 * A new field needs no bump: settings stored before it get its default and keep the rest. So
 * settings from before the mixer, with a single `volume`, load with that as the master.
 */
export const SETTINGS_VERSION = 1;

/** The fields of stored settings, or null when `raw` holds none. */
function fieldsOf(raw: string | null): Readonly<Record<string, unknown>> | null {
  if (raw === null) return null;
  let data: unknown;
  try {
    data = JSON.parse(raw);
  } catch {
    return null;
  }
  const isObject = typeof data === "object" && data !== null && !Array.isArray(data);
  return isObject ? (data as Record<string, unknown>) : null;
}

/** Whether a newer version of the game stored these settings. */
export function isNewerSettings(raw: string | null): boolean {
  const version = fieldsOf(raw)?.version;
  return typeof version === "number" && version > SETTINGS_VERSION;
}

/** Reads stored settings. Never throws: anything unusable gives the defaults (see above). */
export function parseSettings(raw: string | null): Settings {
  return usableSettings(raw) ?? DEFAULT_SETTINGS;
}

/** The settings `raw` holds, or null when it is of no use as a whole. */
function usableSettings(raw: string | null): Settings | null {
  const stored = fieldsOf(raw);
  if (stored === null || stored.version !== SETTINGS_VERSION) return null;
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
    throwing: stored.throwing === "flick" ? "flick" : DEFAULT_SETTINGS.throwing,
    bindings: readChanges(stored.bindings),
    colours: oneOf(COLOURS, stored.colours, DEFAULT_SETTINGS.colours),
    textSize: oneOf(TEXT_SIZES, stored.textSize, DEFAULT_SETTINGS.textSize),
    swayAssist: oneOf(SWAY_ASSISTS, stored.swayAssist, DEFAULT_SETTINGS.swayAssist),
    ...paceOf(stored.opponentPace),
    seen: seenOf(stored.seen),
    runSummary: summaryOf(stored.runSummary),
    dailySummary: summaryOf(stored.dailySummary),
  };
}

function paceOf(value: unknown): Pick<Settings, "opponentPace"> {
  const pace = OPPONENT_PACES.find((one) => one === value);
  return pace === undefined ? {} : { opponentPace: pace };
}

function oneOf<T>(all: readonly T[], value: unknown, fallback: T): T {
  return all.find((one) => one === value) ?? fallback;
}

/** What of `value` the game knows, once each and in one order. */
function seenOf(value: unknown): readonly Seen[] {
  return Array.isArray(value) ? SEEN.filter((one) => value.includes(one)) : [];
}

/** A finished run's key, which is a `checksum`, or null for anything else. */
function summaryOf(value: unknown): string | null {
  return typeof value === "string" && /^[0-9a-f]{8}$/.test(value) ? value : null;
}

function storedVolume(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value) ? clampVolume(value) : fallback;
}

/** All settings as the text to store, for a file that holds none that can be used. */
export function serializeSettings(settings: Settings): string {
  return JSON.stringify({
    version: SETTINGS_VERSION,
    volume: settings.volume,
    effects: settings.effects,
    music: settings.music,
    crowd: settings.crowd,
    muted: settings.muted,
    reducedMotion: settings.reducedMotion,
    throwing: settings.throwing,
    bindings: settings.bindings,
    colours: settings.colours,
    textSize: settings.textSize,
    swayAssist: settings.swayAssist,
    ...paceOf(settings.opponentPace),
    seen: settings.seen,
    runSummary: settings.runSummary,
    dailySummary: settings.dailySummary,
  });
}

/**
 * The text to store when only `changed` of the settings did, on top of the file's text `stored`. The rest stays
 * as it is in the file, also what this game doesn't know: a page may still be open from before an update.
 */
function patchStored(
  stored: string | null,
  settings: Settings,
  changed: readonly (keyof Settings)[],
): string {
  const fields = usableSettings(stored) === null ? null : fieldsOf(stored);
  if (fields === null) return serializeSettings(settings);
  const next: Record<string, unknown> = { ...fields };
  for (const key of changed) next[key] = settings[key];
  if (changed.includes("seen") && Array.isArray(fields.seen)) {
    next.seen = [...new Set([...fields.seen, ...settings.seen])];
  }
  const { bindings } = fields;
  if (changed.includes("bindings") && typeof bindings === "object" && bindings !== null) {
    const known: readonly string[] = CONTROLS;
    const others = Object.entries(bindings).filter(([control]) => !known.includes(control));
    next.bindings = { ...Object.fromEntries(others), ...settings.bindings };
  }
  return JSON.stringify(next);
}

/** A volume rounded to a whole number from 0 to 100. Anything that isn't a number gives 0. */
export function clampVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 0;
  return Math.min(100, Math.max(0, Math.round(volume)));
}

/** How long after the last `drag` its settings are stored, in milliseconds. */
export const DRAG_KEEP_MS = 300;

function withPatch(settings: Settings, patch: Partial<Settings>): Settings {
  const next: Settings = { ...settings, ...patch };
  return {
    volume: clampVolume(next.volume),
    effects: clampVolume(next.effects),
    music: clampVolume(next.music),
    crowd: clampVolume(next.crowd),
    muted: next.muted === true,
    reducedMotion: next.reducedMotion ?? null,
    throwing: next.throwing === "flick" ? "flick" : "click",
    bindings: next.bindings ?? NO_CHANGES,
    colours: oneOf(COLOURS, next.colours, DEFAULT_SETTINGS.colours),
    textSize: oneOf(TEXT_SIZES, next.textSize, DEFAULT_SETTINGS.textSize),
    swayAssist: oneOf(SWAY_ASSISTS, next.swayAssist, DEFAULT_SETTINGS.swayAssist),
    ...paceOf(next.opponentPace),
    seen: seenOf(next.seen),
    runSummary: summaryOf(next.runSummary),
    dailySummary: summaryOf(next.dailySummary),
  };
}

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
  /**
   * `update` for a slider on the move: the change applies at once, and is stored once the slider
   * has rested for `DRAG_KEEP_MS`, or at `flush`.
   */
  drag(patch: Partial<Settings>): void;
  /**
   * Adds to what the player has seen. It is stored at the next `flush`, or with the next change, since a
   * write may have to wait for the file and this comes up in the middle of play. The player changed nothing,
   * so if it can't be stored, `kept` doesn't say so.
   */
  see(what: Seen): void;
  /** Notes that the player saw the summary of the run `key` names. It is stored as `see` is. */
  sawSummary(slot: SummarySlot, key: string): void;
  /** Goes on from what the file holds by now, without waiting for it: another tab may have changed it. */
  refresh(): void;
  /** Stores what isn't stored yet, for example because the page is being left. */
  flush(): void;
  /** Whether the settings outlast the page: there is storage, and it took them last time. */
  kept(): boolean;
  /** Whether a newer version of the game stored settings, which are left as they are. */
  newer(): boolean;
  /** Calls `listener` after every change, including a change of the system's setting. */
  subscribe(listener: () => void): () => void;
  /** Stores what isn't stored yet and stops. */
  dispose(): void;
}

export interface SettingsStoreOptions {
  /** Where settings are kept, or null to keep them only for this session. */
  readonly storage: TextStorage | null;
  /** The system's reduced-motion query, or null when there is none. */
  readonly systemMotion?: MotionQuery | null;
  /** The page, whose hiding or leaving stores what isn't stored yet. None by default. */
  readonly page?: EventTarget | null;
}

export function createSettingsStore(options: SettingsStoreOptions): SettingsStore {
  const { storage } = options;
  const system = options.systemMotion ?? null;
  const page = options.page ?? null;
  /** Whether a newer version's settings are stored. Nothing is written over them. */
  let newer = false;
  let settings = DEFAULT_SETTINGS;
  /** The changes that aren't stored yet. */
  let changes: Partial<Settings> = {};
  let kept = storage !== null;
  const patience = createPatience();
  let timer: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<() => void>();
  const notify = (): void => {
    for (const listener of [...listeners]) listener();
  };
  system?.addEventListener("change", notify);

  /**
   * Goes on from what the file holds, with the changes that aren't stored yet on top, and gives the file's
   * text. Throws if it is held.
   */
  function read(haste?: Haste): string | null {
    const text = storage?.read(SETTINGS_FILE, haste) ?? null;
    newer = isNewerSettings(text);
    const stored = usableSettings(text);
    if (stored === null) return text;
    // What the player has seen only ever grows, so what both have counts.
    const seen = [...stored.seen, ...(changes.seen ?? [])];
    settings = withPatch(stored, { ...changes, seen });
    return text;
  }
  try {
    read();
  } catch {
    // Another program holds the file. The first change to be stored reads it again.
  }

  /**
   * Stores the changes that aren't stored yet, and says whether that changed anything else: `kept`, `newer`,
   * or settings that came in from the file. After waiting in vain for the file, the page doesn't stand still
   * for it at every change. `leftMs` is for the last chance to store them, which always waits, as long as it
   * says.
   */
  function store(leftMs?: () => number): boolean {
    clearTimeout(timer);
    if (storage === null || newer || Object.keys(changes).length === 0) return false;
    const before = now();
    const usual = patience.haste();
    const haste = (): Haste | undefined => (leftMs === undefined ? usual : leftMs());
    try {
      // Settings that can't be read aren't written over.
      const text = read(haste());
      if (newer) return true;
      const changed = Object.keys(changes) as (keyof Settings)[];
      storage.write(SETTINGS_FILE, patchStored(text, settings, changed), haste());
      changes = {};
      kept = true;
    } catch {
      // Storage is held, full or blocked. The settings still hold for this session.
      if (Object.keys(changes).some((key) => !NOTES.includes(key))) kept = false;
    }
    patience.tried(haste(), Object.keys(changes).length === 0);
    return now() !== before;
  }
  /** Everything a subscriber could want to know of. */
  const now = (): string => `${kept} ${newer} ${serializeSettings(settings)}`;
  const apply = (patch: Partial<Settings>): void => {
    settings = withPatch(settings, patch);
    changes = { ...changes, ...patch };
  };
  const flush = (): void => {
    if (store()) notify();
  };
  const leave = (leftMs: () => number): void => {
    if (store(leftMs)) notify();
  };
  page?.addEventListener("visibilitychange", flush);
  const stayed = page === null ? null : onLeave(page, "settings", leave);

  return {
    get: () => settings,
    reducedMotion: () => settings.reducedMotion ?? system?.matches ?? false,
    update(patch) {
      apply(patch);
      store();
      notify();
    },
    drag(patch) {
      apply(patch);
      clearTimeout(timer);
      timer = setTimeout(flush, DRAG_KEEP_MS);
      notify();
    },
    see(what) {
      if (!settings.seen.includes(what)) apply({ seen: [...settings.seen, what] });
    },
    sawSummary(slot, key) {
      const field = slot === "run" ? "runSummary" : "dailySummary";
      if (settings[field] !== key) apply({ [field]: key });
    },
    refresh() {
      const before = now();
      try {
        read("quick");
      } catch {
        // Another program holds the file. What the page knows of it still holds.
      }
      if (now() !== before) notify();
    },
    flush,
    kept: () => kept && !newer,
    newer: () => newer,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      leave(waitBudget(SAVE_WAIT_MS));
      page?.removeEventListener("visibilitychange", flush);
      stayed?.();
      system?.removeEventListener("change", notify);
      listeners.clear();
    },
  };
}

/**
 * The settings store for a page: its storage, and the system's `prefers-reduced-motion` query.
 * What isn't stored yet is stored as the page is hidden or left. Either can be missing or blocked
 * (a sandboxed page, a test stub), and then the store does without it.
 */
export function browserSettingsStore(win: Window): SettingsStore {
  let systemMotion: MotionQuery | null = null;
  try {
    systemMotion =
      typeof win.matchMedia === "function"
        ? win.matchMedia("(prefers-reduced-motion: reduce)")
        : null;
  } catch {
    systemMotion = null;
  }
  const page = typeof win.addEventListener === "function" ? win : null;
  return createSettingsStore({ storage: pageStorage(win).settings, systemMotion, page });
}
