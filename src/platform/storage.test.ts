import { describe, expect, it } from "vitest";
import { type DesktopBridge, type DisplayState, scenePixelRatio } from "./desktop";
import { pageStorage } from "./storage";

function browserPage() {
  const items = new Map<string, string>();
  const localStorage = {
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => items.set(key, value),
  };
  return { items, win: { localStorage, devicePixelRatio: 1 } as unknown as Window };
}

/** A page in the desktop build, with its files as `<area>/<name>`. */
function desktopPage(display: Partial<DisplayState> = {}, devicePixelRatio = 1) {
  const files = new Map<string, string>();
  const storage: DesktopBridge["storage"] = {
    read: (area, name) => files.get(`${area}/${name}`) ?? null,
    write: (area, name, text) => {
      files.set(`${area}/${name}`, text);
    },
  };
  const ocheDesktop = { storage, display: { get: () => display } };
  return {
    files,
    win: { ...browserPage().win, ocheDesktop, devicePixelRatio } as unknown as Window,
  };
}

describe("page storage", () => {
  it("keeps files in localStorage in a browser, under the keys players already have", () => {
    const { items, win } = browserPage();
    const { saves, settings } = pageStorage(win);
    expect(saves?.read("run")).toBeNull();
    saves?.write("run", "a run");
    saves?.write("run.backup", "an older run");
    settings?.write("settings", "loud");
    expect(Object.fromEntries(items)).toEqual({
      "oche.save.run": "a run",
      "oche.save.run.backup": "an older run",
      "oche.settings": "loud",
    });
    expect(saves?.read("run")).toBe("a run");
    expect(settings?.read("settings")).toBe("loud");
  });

  it("is null when localStorage is blocked", () => {
    const win = {
      get localStorage(): Storage {
        throw new Error("SecurityError");
      },
    } as unknown as Window;
    expect(pageStorage(win)).toEqual({ saves: null, settings: null });
  });

  it("keeps files in the user data folder in the desktop build, and nothing in localStorage", () => {
    const { files, win } = desktopPage();
    const { saves, settings } = pageStorage(win);
    saves?.write("run", "a run");
    settings?.write("settings", "loud");
    expect(Object.fromEntries(files)).toEqual({
      "saves/run": "a run",
      "settings/settings": "loud",
    });
    expect(saves?.read("run")).toBe("a run");
    expect(saves?.read("run.backup")).toBeNull();
    expect(win.localStorage.getItem("oche.save.run")).toBeNull();
  });
});

describe("the 3D scene's pixel ratio", () => {
  const fullHd = { width: 1920, height: 1080 };

  it("follows the screen's density up to 2 in a browser and in a window", () => {
    const { win } = browserPage();
    expect(scenePixelRatio(win, 720)).toBe(1);
    expect(scenePixelRatio({ ...win, devicePixelRatio: 3 }, 720)).toBe(2);
    const windowed = desktopPage(
      { mode: "windowed", resolution: { width: 1280, height: 720 } },
      1.5,
    );
    expect(scenePixelRatio(windowed.win, 480)).toBe(1.5);
  });

  it("draws as many lines as the resolution in fullscreen, and never more than the screen has", () => {
    // A 4K screen at 150%: 1440 CSS pixels tall.
    const at = (resolution: DisplayState["resolution"], ratio = 1.5) =>
      scenePixelRatio(desktopPage({ mode: "fullscreen", resolution }, ratio).win, 1440) * 1440;
    expect(at(fullHd)).toBeCloseTo(1080);
    expect(at({ width: 3840, height: 2160 })).toBeCloseTo(2160);
    expect(at({ width: 3840, height: 2160 }, 1)).toBeCloseTo(1440);
  });
});
