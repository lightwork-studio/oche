import type { DisplayMode, DisplayPatch, DisplayState, Resolution } from "../src/platform/desktop";
import { createPatience } from "../src/platform/patience";
import type { Haste, TextStorage } from "../src/platform/storage";

/**
 * The display options: fullscreen or a window, the resolution and VSync. The main process owns
 * them, because it needs them before there is a page: VSync is a switch Chromium only reads as it
 * starts, and the window opens in its mode and size.
 *
 * Fullscreen is a borderless window over the whole screen, at the screen's own resolution, so
 * switching away is instant and no monitor changes mode. The resolution picked there is how finely
 * the scene is drawn (`scenePixelRatio`). In a window it is the size of the picture. Each mode
 * remembers its own.
 */
export interface DisplayOptions {
  readonly mode: DisplayMode;
  /** The picture's size in a window, or null for the default. */
  readonly windowed: Resolution | null;
  /** The scene's resolution in fullscreen, or null for the screen's own. */
  readonly fullscreen: Resolution | null;
  readonly vsync: boolean;
}

export const DEFAULT_DISPLAY: DisplayOptions = Object.freeze({
  mode: "fullscreen",
  windowed: null,
  fullscreen: null,
  vsync: true,
});

/** The options' file in the settings folder. */
export const DISPLAY_FILE = "display";
export const DISPLAY_VERSION = 1;

/** The resolutions on offer, smallest first, as far as the screen has room for them. */
export const RESOLUTIONS: readonly Resolution[] = [
  { width: 960, height: 540 },
  { width: 1280, height: 720 },
  { width: 1280, height: 800 },
  { width: 1600, height: 900 },
  { width: 1920, height: 1080 },
  { width: 1920, height: 1200 },
  { width: 2560, height: 1440 },
  { width: 2560, height: 1600 },
  { width: 3440, height: 1440 },
  { width: 3840, height: 2160 },
];
const DEFAULT_WINDOW: Resolution = { width: 1280, height: 720 };

/** What a window's title bar and borders take off the room on the screen, in CSS pixels. */
const FRAME = { width: 16, height: 40 };

/** The part of Electron's `Display` the options use. Sizes are in CSS pixels. */
export interface ScreenInfo {
  readonly size: Resolution;
  /** The screen without the taskbar. */
  readonly workAreaSize: Resolution;
  readonly scaleFactor: number;
}

/** The screen's own resolution, in its own pixels. */
export function nativeResolution(screen: ScreenInfo): Resolution {
  const width = Math.round(screen.size.width * screen.scaleFactor);
  const height = Math.round(screen.size.height * screen.scaleFactor);
  // With scaling, the size in CSS pixels is rounded, so it can come back a pixel or two off.
  const known = RESOLUTIONS.find(
    (r) => Math.abs(r.width - width) <= 2 && Math.abs(r.height - height) <= 2,
  );
  return known ?? { width, height };
}

/** The resolutions the player can pick in `mode` on `screen`, smallest first. Never empty. */
export function resolutionsFor(mode: DisplayMode, screen: ScreenInfo): readonly Resolution[] {
  if (mode === "fullscreen") {
    const native = nativeResolution(screen);
    const smaller = RESOLUTIONS.filter((r) => r.width <= native.width && r.height < native.height);
    return [...smaller, native];
  }
  const { workAreaSize, scaleFactor } = screen;
  const width = (workAreaSize.width - FRAME.width) * scaleFactor;
  const height = (workAreaSize.height - FRAME.height) * scaleFactor;
  const fitting = RESOLUTIONS.filter((r) => r.width <= width && r.height <= height);
  return fitting.length > 0 ? fitting : RESOLUTIONS.slice(0, 1);
}

/** The resolution in use: the player's choice when this screen offers it, otherwise the default. */
export function currentResolution(options: DisplayOptions, screen: ScreenInfo): Resolution {
  const offered = resolutionsFor(options.mode, screen);
  const largest = offered.at(-1) ?? DEFAULT_WINDOW;
  const find = (size: Resolution | null): Resolution | undefined =>
    offered.find((r) => r.width === size?.width && r.height === size.height);
  if (options.mode === "fullscreen") return find(options.fullscreen) ?? largest;
  return find(options.windowed) ?? find(DEFAULT_WINDOW) ?? largest;
}

/** The size of a window's content in CSS pixels, for a picture of `resolution` on `screen`. */
export function contentSize(resolution: Resolution, screen: ScreenInfo): Resolution {
  return {
    width: Math.round(resolution.width / screen.scaleFactor),
    height: Math.round(resolution.height / screen.scaleFactor),
  };
}

/** Reads stored options. Never throws: whatever can't be used gives its default. */
export function parseDisplay(raw: string | null): DisplayOptions {
  let data: unknown;
  try {
    data = JSON.parse(raw ?? "");
  } catch {
    return DEFAULT_DISPLAY;
  }
  if (typeof data !== "object" || data === null) return DEFAULT_DISPLAY;
  const stored = data as Record<string, unknown>;
  if (stored.version !== DISPLAY_VERSION) return DEFAULT_DISPLAY;
  return {
    mode: isMode(stored.mode) ? stored.mode : DEFAULT_DISPLAY.mode,
    windowed: toResolution(stored.windowed),
    fullscreen: toResolution(stored.fullscreen),
    vsync: typeof stored.vsync === "boolean" ? stored.vsync : DEFAULT_DISPLAY.vsync,
  };
}

/** `options` with the page's `patch`. */
export function patchDisplay(options: DisplayOptions, patch: unknown): DisplayOptions {
  return { ...options, ...displayChanges(options, patch) };
}

/**
 * What the page's `patch` sets in `options`. The page is not trusted to send only what its types
 * say. A resolution is for the mode on show, so it comes with that mode.
 */
function displayChanges(options: DisplayOptions, patch: unknown): Partial<DisplayOptions> {
  if (typeof patch !== "object" || patch === null) return {};
  const { mode, resolution, vsync } = patch as Record<keyof DisplayPatch, unknown>;
  const next = isMode(mode) ? mode : options.mode;
  const size = toResolution(resolution);
  return {
    ...(isMode(mode) || size !== null ? { mode: next } : {}),
    ...(size === null ? {} : { [next]: size }),
    ...(typeof vsync === "boolean" ? { vsync } : {}),
  };
}

function isMode(value: unknown): value is DisplayMode {
  return value === "windowed" || value === "fullscreen";
}

function toResolution(value: unknown): Resolution | null {
  if (typeof value !== "object" || value === null) return null;
  const { width, height } = value as Record<string, unknown>;
  const valid = (n: unknown): n is number => typeof n === "number" && Number.isInteger(n) && n > 0;
  return valid(width) && valid(height) ? { width, height } : null;
}

/** The part of Electron's `BrowserWindow` the options drive. */
export interface GameWindow {
  isFullScreen(): boolean;
  isMinimized(): boolean;
  setFullScreen(on: boolean): void;
  /** The picture's size now, in CSS pixels: width and height. */
  getContentSize(): number[];
  setContentSize(width: number, height: number): void;
  center(): void;
  on(event: "leave-full-screen", listener: () => void): unknown;
}

export interface DisplayController {
  state(): DisplayState;
  /** Applies `patch` to the window, keeps it, and tells the page. */
  set(patch: unknown): DisplayState;
  /**
   * Something outside the game may have changed the window or its screen: Windows snapped it, it
   * moved to another monitor, or the monitor changed. Gives the window its size back, where it is
   * now, and tells the page when that changed what the options show.
   */
  refresh(): void;
  /** The window is closing: the last chance to keep a choice that couldn't be kept yet. */
  close(): void;
}

export interface DisplayControllerOptions {
  readonly window: GameWindow;
  /** The screen the window is on now. */
  readonly screen: () => ScreenInfo;
  readonly storage: TextStorage;
  /** The options the game started with, which the window already shows. */
  readonly initial: DisplayOptions;
  /**
   * Whether `initial` are the defaults because the stored options couldn't be read. They are not
   * written over until they have been read. False by default.
   */
  readonly unread?: boolean;
  readonly onChange: (state: DisplayState) => void;
}

export function createDisplayController(options: DisplayControllerOptions): DisplayController {
  const { window, screen, storage, initial, onChange } = options;
  let current = initial;
  let unread = options.unread ?? false;
  /** What the player changed while the stored options couldn't be read. */
  let changes: Partial<DisplayOptions> = {};
  /** Whether the last choice reached the disk. */
  let kept = true;
  /** The size the window took when it was last fitted, which rounding can put a few pixels off. */
  let fitted = "";
  let told = "";

  const state = (): DisplayState => ({
    mode: current.mode,
    resolution: currentResolution(current, screen()),
    resolutions: resolutionsFor(current.mode, screen()),
    vsync: current.vsync,
    vsyncNow: initial.vsync,
    kept,
  });
  const tell = (): DisplayState => {
    const next = state();
    told = JSON.stringify(next);
    onChange(next);
    return next;
  };
  const targetSize = (): Resolution => contentSize(currentResolution(current, screen()), screen());
  /** The size the window should have, with the one it has. */
  const sizes = (): string => `${JSON.stringify(targetSize())} ${window.getContentSize().join()}`;
  const fitWindow = (): void => {
    if (current.mode !== "windowed") return;
    const { width, height } = targetSize();
    window.setContentSize(width, height);
    window.center();
    // On a scaled screen, moving the window rounds its size up by a few pixels.
    window.setContentSize(width, height);
    fitted = sizes();
  };
  fitWindow();
  told = JSON.stringify(state());
  // Leaving fullscreen brings the window back at its old size, some time after it was asked to.
  window.on("leave-full-screen", fitWindow);

  /** After waiting in vain for the file, the game doesn't stand still for it at every choice. */
  const patience = createPatience();
  /** Tries again to read the stored options, and puts the changes on top. Gives what failed. */
  const readStored = (haste: Haste | undefined): Error | null => {
    try {
      current = { ...parseDisplay(storage.read(DISPLAY_FILE, haste)), ...changes };
      unread = false;
      return null;
    } catch (error) {
      return new Error("the stored display options can't be read yet", { cause: error });
    }
  };

  /** Writes the options, unless `failure` says that the stored ones couldn't be read. */
  const keep = (failure: Error | null, haste: Haste | undefined): void => {
    try {
      if (failure !== null) throw failure;
      const text = JSON.stringify({ version: DISPLAY_VERSION, ...current });
      storage.write(DISPLAY_FILE, text, haste);
      kept = true;
    } catch (error) {
      kept = false;
      // The disk is full or blocked. The options still hold until the game closes.
      console.warn("oche: the display options weren't kept:", error);
    }
    patience.tried(haste, kept);
  };

  const set = (patch: unknown): DisplayState => {
    const before = current;
    changes = unread ? { ...changes, ...displayChanges(current, patch) } : {};
    current = patchDisplay(current, patch);
    const haste = patience.haste();
    // Another program held the file as the game started. The changes go on top of what is in it.
    const failure = unread ? readStored(haste) : null;
    const fullscreen = current.mode === "fullscreen";
    if (window.isFullScreen() !== fullscreen) window.setFullScreen(fullscreen);
    else if (current.windowed !== before.windowed) fitWindow();
    keep(failure, haste);
    return tell();
  };

  const close = (): void => {
    if (!kept) keep(unread ? readStored(undefined) : null, undefined);
  };

  const refresh = (): void => {
    if (window.isMinimized()) return;
    // It stays where the player put it. `fitted` is what came of the last try, so a size Windows
    // won't give isn't asked for again and again.
    if (current.mode === "windowed" && !window.isFullScreen() && sizes() !== fitted) {
      const { width, height } = targetSize();
      window.setContentSize(width, height);
      fitted = sizes();
    }
    if (JSON.stringify(state()) !== told) tell();
  };

  return { state, set, refresh, close };
}
