import { describe, expect, it, vi } from "vitest";
import type { DisplayState } from "../src/platform/desktop";
import { PATIENCE_MS } from "../src/platform/patience";
import type { TextStorage } from "../src/platform/storage";
import {
  contentSize,
  createDisplayController,
  currentResolution,
  DEFAULT_DISPLAY,
  DISPLAY_FILE,
  type DisplayOptions,
  parseDisplay,
  patchDisplay,
  resolutionsFor,
  type ScreenInfo,
} from "./display";

/** A screen of `width` by `height` pixels at `scaleFactor`, with a 48 pixel high taskbar. */
function screenOf(width: number, height: number, scaleFactor = 1): ScreenInfo {
  const size = { width: Math.round(width / scaleFactor), height: Math.round(height / scaleFactor) };
  return { size, workAreaSize: { width: size.width, height: size.height - 48 }, scaleFactor };
}

const FULL_HD = screenOf(1920, 1080);
const WINDOWED: DisplayOptions = { ...DEFAULT_DISPLAY, mode: "windowed" };
const names = (mode: "windowed" | "fullscreen", screen: ScreenInfo): string[] =>
  resolutionsFor(mode, screen).map((r) => `${r.width}x${r.height}`);

/** A window that leaves fullscreen a moment after it is asked to, at its old size, as Windows does. */
function setup(initial: DisplayOptions, screen = FULL_HD, unread = false) {
  const listeners: (() => void)[] = [];
  /** The screen the window is on, for a test to change. */
  const at = { screen };
  const window = {
    full: initial.mode === "fullscreen",
    minimized: false,
    size: [0, 0],
    centered: 0,
    isMinimized: () => window.minimized,
    getContentSize: () => window.size,
    isFullScreen: () => window.full,
    setFullScreen(on: boolean) {
      window.full = on;
    },
    setContentSize(width: number, height: number) {
      window.size = [width, height];
    },
    center: () => {
      window.centered++;
    },
    on: (_event: "leave-full-screen", listener: () => void) => listeners.push(listener),
    left() {
      window.size = [111, 111];
      for (const listener of listeners) listener();
    },
  };
  const files = new Map<string, string>();
  const storage: TextStorage = {
    read: (name) => files.get(name) ?? null,
    write: (name, text) => {
      files.set(name, text);
    },
  };
  const told: DisplayState[] = [];
  const controller = createDisplayController({
    window,
    screen: () => at.screen,
    storage,
    initial,
    unread,
    onChange: (state) => told.push(state),
  });
  return { window, storage, told, controller, at };
}

describe("the resolutions on offer", () => {
  it("are the windows that fit beside the taskbar, or everything up to the screen's own", () => {
    expect(names("windowed", FULL_HD)).toEqual(["960x540", "1280x720", "1280x800", "1600x900"]);
    expect(names("fullscreen", FULL_HD).at(-1)).toBe("1920x1080");
    expect(names("fullscreen", FULL_HD)).toContain("1280x720");
    // A size nobody listed is still offered as the screen's own.
    expect(names("fullscreen", screenOf(1366, 768)).at(-1)).toBe("1366x768");
  });

  it("are in the screen's pixels, also when Windows scales it", () => {
    for (const scale of [1.25, 1.5, 1.75]) {
      expect(names("fullscreen", screenOf(2560, 1440, scale)).at(-1), String(scale)).toBe(
        "2560x1440",
      );
    }
    expect(contentSize({ width: 1280, height: 720 }, screenOf(2560, 1440, 1.25))).toEqual({
      width: 1024,
      height: 576,
    });
  });

  it("always hold one, and the one in use is among them", () => {
    const tiny = screenOf(640, 480);
    for (const screen of [tiny, FULL_HD, screenOf(3840, 2160, 2)]) {
      for (const mode of ["windowed", "fullscreen"] as const) {
        const wild = { width: 99999, height: 1 };
        const options = { mode, windowed: wild, fullscreen: wild, vsync: true };
        expect(resolutionsFor(mode, screen)).toContainEqual(currentResolution(options, screen));
      }
    }
  });
});

describe("stored display options", () => {
  it("start in fullscreen at the screen's resolution with VSync", () => {
    expect(parseDisplay(null)).toEqual(DEFAULT_DISPLAY);
    expect(currentResolution(DEFAULT_DISPLAY, FULL_HD)).toEqual({ width: 1920, height: 1080 });
    expect(currentResolution(WINDOWED, FULL_HD)).toEqual({ width: 1280, height: 720 });
  });

  it("give the defaults for damaged data, and keep the fields that are fine", () => {
    for (const raw of ["", "{", "null", "[]", "7", '{"version":2,"vsync":false}']) {
      expect(parseDisplay(raw), raw).toEqual(DEFAULT_DISPLAY);
    }
    const mixed = { version: 1, mode: "windowed", windowed: { width: -1, height: 2 }, vsync: "no" };
    expect(parseDisplay(JSON.stringify(mixed))).toEqual(WINDOWED);
  });

  it("take only sound values from the page", () => {
    for (const patch of [null, 1, "x", {}, { mode: "huge" }, { resolution: { width: "1" } }]) {
      expect(patchDisplay(WINDOWED, patch)).toEqual(WINDOWED);
    }
  });
});

describe("the display controller", () => {
  it("resizes the window, keeps the choice and tells the page", () => {
    const { window, controller, storage, told } = setup(WINDOWED);
    expect(window.size).toEqual([1280, 720]);
    const state = controller.set({ resolution: { width: 1600, height: 900 } });
    expect(window.size).toEqual([1600, 900]);
    expect(state.resolution).toEqual({ width: 1600, height: 900 });
    expect(told).toEqual([state]);
    expect(parseDisplay(storage.read(DISPLAY_FILE)).windowed).toEqual({ width: 1600, height: 900 });
  });

  it("goes to fullscreen and back to the window's own size, each mode with its own resolution", () => {
    const { window, controller } = setup({ ...WINDOWED, windowed: { width: 960, height: 540 } });
    expect(controller.set({ mode: "fullscreen" }).resolution).toEqual({
      width: 1920,
      height: 1080,
    });
    expect(window.full).toBe(true);
    controller.set({ resolution: { width: 1280, height: 720 } });
    expect(window.size).toEqual([960, 540]);
    expect(controller.set({ mode: "windowed" }).resolution).toEqual({ width: 960, height: 540 });
    expect(window.full).toBe(false);
    window.left();
    expect(window.size).toEqual([960, 540]);
    expect(controller.set({ mode: "fullscreen" }).resolution).toEqual({ width: 1280, height: 720 });
  });

  it("keeps a change of VSync for the next start, and says what runs now", () => {
    const { controller, storage } = setup(WINDOWED);
    expect(controller.set({ vsync: false })).toMatchObject({ vsync: false, vsyncNow: true });
    const next = setup(parseDisplay(storage.read(DISPLAY_FILE)));
    expect(next.controller.state()).toMatchObject({ vsync: false, vsyncNow: false });
  });

  it("still applies a choice it can't keep", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { window, controller, storage } = setup(WINDOWED);
    storage.write = () => {
      throw new Error("disk full");
    };
    controller.set({ mode: "fullscreen" });
    expect(window.full).toBe(true);
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("says whether the choices are kept", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { controller, storage, told } = setup(WINDOWED);
    const { write } = storage;
    expect(controller.state().kept).toBe(true);
    storage.write = () => {
      throw new Error("disk full");
    };
    expect(controller.set({ vsync: false }).kept).toBe(false);
    expect(told.at(-1)?.kept).toBe(false);
    storage.write = write;
    expect(controller.set({ vsync: true }).kept).toBe(true);
    warn.mockRestore();
  });

  it("waits for a held file once, then only every so often until the choices are kept", () => {
    vi.useFakeTimers();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { controller, storage } = setup(WINDOWED);
    const hastes: unknown[] = [];
    let held = true;
    storage.write = (_name, _text, haste) => {
      hastes.push(haste);
      if (held) throw new Error("EPERM");
    };
    for (const vsync of [false, true]) controller.set({ vsync });
    expect(hastes.splice(0)).toEqual([undefined, "quick"]);
    vi.advanceTimersByTime(PATIENCE_MS);
    for (const vsync of [false, true]) controller.set({ vsync });
    expect(hastes.splice(0)).toEqual([undefined, "quick"]);
    held = false;
    for (const vsync of [false, true]) controller.set({ vsync });
    expect(hastes).toEqual(["quick", undefined]);
    vi.useRealTimers();
    warn.mockRestore();
  });

  it("waits once more for a choice that isn't kept yet as the window closes", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { controller, storage } = setup(WINDOWED);
    const { write } = storage;
    const hastes: unknown[] = [];
    let held = false;
    storage.write = (name, text, haste) => {
      hastes.push(haste);
      if (held) throw new Error("EPERM");
      write(name, text);
    };
    controller.set({ vsync: false });
    controller.close();
    expect(hastes.splice(0)).toEqual([undefined]);
    held = true;
    controller.set({ vsync: true });
    controller.set({ mode: "fullscreen" });
    held = false;
    controller.close();
    expect(hastes).toEqual([undefined, "quick", undefined]);
    expect(parseDisplay(storage.read(DISPLAY_FILE))).toMatchObject({
      mode: "fullscreen",
      vsync: true,
    });
    warn.mockRestore();
  });

  it("puts changes on top of stored options it couldn't read at the start, never over them", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const stored: DisplayOptions = {
      mode: "windowed",
      windowed: { width: 1600, height: 900 },
      fullscreen: { width: 1280, height: 720 },
      vsync: true,
    };
    const text = JSON.stringify({ version: 1, ...stored });
    const { window, controller, storage, told } = setup(DEFAULT_DISPLAY, FULL_HD, true);
    storage.write(DISPLAY_FILE, text);
    const { read } = storage;
    storage.read = () => {
      throw new Error("EBUSY");
    };
    expect(controller.set({ vsync: false })).toMatchObject({
      mode: "fullscreen",
      vsync: false,
      kept: false,
    });
    expect(read(DISPLAY_FILE)).toBe(text);

    // Let go of, the player's other options are back with the next change, and both are kept.
    storage.read = read;
    const state = controller.set({ mode: "windowed" });
    expect(state).toMatchObject({ mode: "windowed", vsync: false, kept: true });
    expect(state.resolution).toEqual({ width: 1600, height: 900 });
    window.left();
    expect(window.size).toEqual([1600, 900]);
    expect(parseDisplay(storage.read(DISPLAY_FILE))).toEqual({ ...stored, vsync: false });
    expect(told).toHaveLength(2);
    warn.mockRestore();
  });

  it("keeps a resolution picked before the stored options are read in the mode it was for", () => {
    const { window, controller, storage } = setup(DEFAULT_DISPLAY, FULL_HD, true);
    const windowed = { width: 1600, height: 900 };
    storage.write(DISPLAY_FILE, JSON.stringify({ version: 1, ...WINDOWED, windowed }));
    const state = controller.set({ resolution: { width: 1280, height: 720 } });
    expect(state).toMatchObject({ mode: "fullscreen", resolution: { width: 1280, height: 720 } });
    expect(window.full).toBe(true);
    expect(parseDisplay(storage.read(DISPLAY_FILE)).windowed).toEqual(windowed);
  });

  it("gives a window its size back when Windows snaps it, where it is now", () => {
    const { window, controller, told } = setup(WINDOWED);
    const { centered } = window;
    window.size = [960, 1032];
    controller.refresh();
    expect(window.size).toEqual([1280, 720]);
    expect(window.centered).toBe(centered);
    // The options show what they did before, so the page has nothing to hear.
    expect(told).toEqual([]);
  });

  it("fits the window to the screen it moved to, and tells the page what that screen offers", () => {
    const { window, controller, told, at } = setup({
      ...WINDOWED,
      windowed: { width: 1600, height: 900 },
    });
    expect(window.size).toEqual([1600, 900]);
    // To a smaller screen, which has no room for the choice.
    at.screen = screenOf(1366, 768);
    controller.refresh();
    expect(window.size).toEqual([960, 540]);
    expect(told).toHaveLength(1);
    expect(told[0]).toMatchObject({
      resolution: { width: 960, height: 540 },
      resolutions: [{ width: 960, height: 540 }],
    });
    // And back: the choice still stands. The scale changes too.
    at.screen = screenOf(3840, 2160, 2);
    controller.refresh();
    expect(window.size).toEqual([800, 450]);
    expect(told.at(-1)?.resolution).toEqual({ width: 1600, height: 900 });
    controller.refresh();
    expect(told).toHaveLength(2);
  });

  it("tells the page about another screen in fullscreen too, and leaves the window alone", () => {
    const { window, controller, told, at } = setup(DEFAULT_DISPLAY);
    at.screen = screenOf(2560, 1440);
    window.size = [2560, 1440];
    controller.refresh();
    expect(window.size).toEqual([2560, 1440]);
    expect(told.map((state) => state.resolution)).toEqual([{ width: 2560, height: 1440 }]);
  });

  it("asks once for a size Windows won't give, and never while the window is minimized", () => {
    const { window, controller } = setup(WINDOWED);
    let asked = 0;
    window.setContentSize = (width, height) => {
      asked++;
      window.size = [width + 3, height + 2];
    };
    window.size = [500, 500];
    controller.refresh();
    controller.refresh();
    expect(asked).toBe(1);
    window.minimized = true;
    window.size = [160, 0];
    controller.refresh();
    expect(asked).toBe(1);
  });
});
