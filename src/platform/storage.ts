import { desktopBridge, type StorageArea } from "./desktop";

/**
 * Where the game keeps things between sessions: a few named text files. The run's save slot
 * (`save-slot.ts`) and the settings (`settings.ts`) both go through this, so neither knows whether
 * it is in a browser (`localStorage`) or in the desktop build (files in the user data folder).
 */
export interface TextStorage {
  /** The file's text, or null when there is none. Throws when there is one it can't read. */
  read(name: string, haste?: Haste): string | null;
  /** Replaces the file's text, all or nothing. May throw when storage is full or blocked. */
  write(name: string, text: string, haste?: Haste): void;
}

/**
 * What a file that another program holds for a moment, such as a virus scanner, is worth waiting
 * for. By default storage waits a little, up to about a third of a second, and the page stands
 * still that long. `quick` is for a game in play: it fails at once, and the caller tries again
 * later.
 */
export type Haste = "quick";

export interface PageStorage {
  /** The save slots' files, or null when there is nowhere to keep them. */
  readonly saves: TextStorage | null;
  /** The settings' files, or null when there is nowhere to keep them. */
  readonly settings: TextStorage | null;
}

/** The `localStorage` key prefix for save files: the save `run` is `oche.save.run`. */
export const SAVE_KEY_PREFIX = "oche.save.";
/** The `localStorage` key prefix for settings files: `settings` is `oche.settings`. */
export const SETTINGS_KEY_PREFIX = "oche.";

/** The page's storage: the user data folder in the desktop build, otherwise `localStorage`. */
export function pageStorage(win: Window): PageStorage {
  const desktop = desktopBridge(win);
  if (desktop !== null) {
    const files = (area: StorageArea): TextStorage => ({
      read: (name, haste) => desktop.storage.read(area, name, haste),
      write: (name, text, haste) => desktop.storage.write(area, name, text, haste),
    });
    return { saves: files("saves"), settings: files("settings") };
  }
  return {
    saves: localStorageFiles(win, SAVE_KEY_PREFIX),
    settings: localStorageFiles(win, SETTINGS_KEY_PREFIX),
  };
}

/** Files in `localStorage`, under `<prefix><name>`, or null when it is missing or blocked. */
function localStorageFiles(win: Window, prefix: string): TextStorage | null {
  let local: Storage | null;
  try {
    local = win.localStorage ?? null;
  } catch {
    return null;
  }
  if (local === null) return null;
  const store = local;
  return {
    read: (name) => store.getItem(`${prefix}${name}`),
    write: (name, text) => store.setItem(`${prefix}${name}`, text),
  };
}
