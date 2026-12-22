import type { Haste } from "./storage";

/**
 * The desktop build's bridge: what the Electron shell (`electron/preload.ts`) puts on the page as
 * `window.ocheDesktop`, and nothing else. The page has no other way out of its sandbox. In a
 * browser the bridge is missing, and the game keeps to what the browser offers.
 */
export interface DesktopBridge {
  /** Text files in the user data folder. */
  readonly storage: {
    /** The file's text, or null when there is none. Throws when it can't be read. */
    read(area: StorageArea, name: string, haste?: Haste): string | null;
    /** Replaces the file's text, all or nothing. Throws when it can't, and the old text stays. */
    write(area: StorageArea, name: string, text: string, haste?: Haste): void;
  };
  readonly display: {
    get(): DisplayState;
    /** Applies and keeps the choice. The answer, and `onChange`, have the state after it. */
    set(patch: DisplayPatch): DisplayState;
    /**
     * Calls `listener` after every change, also one from outside the game, such as a move to
     * another screen. Returns the way to stop.
     */
    onChange(listener: () => void): () => void;
  };
  /** Closes the window and the game. The page saves as it is left. */
  quit(): void;
}

/** The two folders the page may keep files in. */
export type StorageArea = "saves" | "settings";

export type DisplayMode = "windowed" | "fullscreen";

/** A size in the screen's own pixels. */
export interface Resolution {
  readonly width: number;
  readonly height: number;
}

export interface DisplayState {
  readonly mode: DisplayMode;
  /**
   * The resolution of the mode in use. In a window it is the size of the picture in the window.
   * In fullscreen the window always covers the screen, and it is how finely the 3D scene is drawn
   * before it is scaled to the screen. Text and buttons stay sharp.
   */
  readonly resolution: Resolution;
  /** What the player can pick in this mode on this screen, smallest first. */
  readonly resolutions: readonly Resolution[];
  /** The player's choice, which takes effect when the game starts. */
  readonly vsync: boolean;
  /** Whether the running game waits for the screen's refresh. */
  readonly vsyncNow: boolean;
  /** Whether the choices are kept for the next start. False when the last one couldn't be. */
  readonly kept: boolean;
}

/** A change of the display options. A resolution is for the mode in use after the change. */
export interface DisplayPatch {
  readonly mode?: DisplayMode;
  readonly resolution?: Resolution;
  readonly vsync?: boolean;
}

declare global {
  interface Window {
    readonly ocheDesktop?: DesktopBridge;
  }
}

/** The desktop build's bridge, or null in a browser. */
export function desktopBridge(win: Window): DesktopBridge | null {
  return win.ocheDesktop ?? null;
}

/** The most device pixels the 3D scene draws for one CSS pixel. */
const MAX_PIXEL_RATIO = 2;

/**
 * How many pixels the 3D scene draws for one CSS pixel, on a page `height` CSS pixels tall. It
 * follows the screen's pixel density, up to 2. In fullscreen on the desktop, the chosen resolution
 * lowers it, so the scene is drawn that many lines tall and scaled up to the screen.
 */
export function scenePixelRatio(win: Window, height: number): number {
  const ratio = Math.min(win.devicePixelRatio, MAX_PIXEL_RATIO);
  const display = desktopBridge(win)?.display.get();
  if (display?.mode !== "fullscreen" || height <= 0) return ratio;
  return Math.min(ratio, display.resolution.height / height);
}
