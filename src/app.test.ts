import { afterEach, describe, expect, it, vi } from "vitest";
import { type App, launchApp, startApp, whenSceneReady } from "./app";
import type { SceneView } from "./render/view";

/** A promise with its resolve function, for controlling when assets "arrive". */
function deferred(): { promise: Promise<void>; resolve: () => void } {
  let resolve: () => void = () => {};
  const promise = new Promise<void>((r) => {
    resolve = r;
  });
  return { promise, resolve };
}

async function settle(): Promise<void> {
  for (let i = 0; i < 5; i++) {
    await Promise.resolve();
  }
}

describe("whenSceneReady", () => {
  it("waits for the scene's assets and the fonts, then draws again", async () => {
    const assets = deferred();
    const fonts = deferred();
    const redraw = vi.fn();
    let done = false;
    void whenSceneReady({ ready: assets.promise }, { redraw }, fonts.promise).then(() => {
      done = true;
    });

    await settle();
    expect(done).toBe(false);
    assets.resolve();
    await settle();
    expect(done).toBe(false);
    expect(redraw).not.toHaveBeenCalled();

    fonts.resolve();
    await settle();
    expect(done).toBe(true);
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("only waits for the fonts when the scene has no assets to load", async () => {
    const redraw = vi.fn();
    await whenSceneReady({}, { redraw }, Promise.resolve());
    expect(redraw).toHaveBeenCalledTimes(1);
  });

  it("rejects when the scene's assets fail to load", async () => {
    const failed = Promise.reject(new Error("texture missing"));
    await expect(
      whenSceneReady({ ready: failed }, { redraw() {} }, Promise.resolve()),
    ).rejects.toThrow("texture missing");
  });
});

/** An event target that counts its listeners. */
function listenerCounter() {
  const listeners = new Map<string, Set<unknown>>();
  return {
    addEventListener(type: string, fn: unknown) {
      if (!listeners.has(type)) {
        listeners.set(type, new Set());
      }
      listeners.get(type)?.add(fn);
    },
    removeEventListener(type: string, fn: unknown) {
      listeners.get(type)?.delete(fn);
    },
    count() {
      return [...listeners.values()].reduce((n, set) => n + set.size, 0);
    },
  };
}

describe("startApp", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("dispose stops the loop, removes every listener and frees the scene", async () => {
    const win = listenerCounter();
    vi.stubGlobal("window", win);
    const doc = { ...listenerCounter(), fonts: { ready: Promise.resolve() } };
    vi.stubGlobal("document", doc);
    // The manual loop asks for a display frame after each draw.
    const frames = new Set<number>();
    let nextFrame = 1;
    vi.stubGlobal("requestAnimationFrame", () => {
      frames.add(nextFrame);
      return nextFrame++;
    });
    vi.stubGlobal("cancelAnimationFrame", (id: number) => frames.delete(id));
    const root = { ...listenerCounter(), clientWidth: 1280, clientHeight: 720 };
    const view: SceneView = {
      update: vi.fn(),
      render: vi.fn(),
      resize: vi.fn(),
      dispose: vi.fn(),
    };

    const app = startApp(root as unknown as HTMLElement, () => view, {
      seed: "1",
      clock: "manual",
    });
    await app.ready;
    expect(view.resize).toHaveBeenCalledWith(1280, 720);
    expect(win.count()).toBeGreaterThan(0);
    expect(doc.count()).toBeGreaterThan(0);
    expect(root.count()).toBeGreaterThan(0);
    expect(frames.size).toBeGreaterThan(0);

    app.dispose();
    expect(view.dispose).toHaveBeenCalledTimes(1);
    expect(win.count()).toBe(0);
    expect(doc.count()).toBe(0);
    expect(root.count()).toBe(0);
    expect(frames.size).toBe(0);
    expect(() => app.loop.mode === "manual" && app.loop.advance(16)).toThrow(/stopped/);

    app.dispose();
    expect(view.dispose).toHaveBeenCalledTimes(1);
  });

  it("removes the input listeners when the scene can't start", () => {
    const win = listenerCounter();
    vi.stubGlobal("window", win);
    const doc = { ...listenerCounter(), fonts: { ready: Promise.resolve() } };
    vi.stubGlobal("document", doc);
    const root = { ...listenerCounter(), clientWidth: 1280, clientHeight: 720 };

    expect(() =>
      startApp(
        root as unknown as HTMLElement,
        () => {
          throw new Error("Error creating WebGL context.");
        },
        { seed: "1", clock: "manual" },
      ),
    ).toThrow("Error creating WebGL context.");
    expect(win.count()).toBe(0);
    expect(doc.count()).toBe(0);
    expect(root.count()).toBe(0);
  });

  it("frees the scene and the input when the scene fails after it was made", () => {
    const win = listenerCounter();
    vi.stubGlobal("window", win);
    const doc = { ...listenerCounter(), fonts: { ready: Promise.resolve() } };
    vi.stubGlobal("document", doc);
    const root = { ...listenerCounter(), clientWidth: 1280, clientHeight: 720 };
    const view: SceneView = {
      update: vi.fn(),
      render: vi.fn(),
      resize: () => {
        throw new Error("resize failed");
      },
      dispose: vi.fn(),
    };

    expect(() =>
      startApp(root as unknown as HTMLElement, () => view, { seed: "1", clock: "manual" }),
    ).toThrow("resize failed");
    expect(view.dispose).toHaveBeenCalledTimes(1);
    expect(win.count()).toBe(0);
    expect(doc.count()).toBe(0);
    expect(root.count()).toBe(0);
  });
});

describe("launchApp", () => {
  function fakeApp(ready: Promise<void>) {
    return { ready, dispose: vi.fn() } as unknown as App & { dispose: ReturnType<typeof vi.fn> };
  }

  it("resolves to the running app once its scene is ready", async () => {
    const app = fakeApp(Promise.resolve());
    const report = vi.fn();
    expect(await launchApp(() => app, report)).toBe(app);
    expect(report).not.toHaveBeenCalled();
    expect(app.dispose).not.toHaveBeenCalled();
  });

  it("reports a scene that fails to load and stops the app", async () => {
    const app = fakeApp(Promise.reject(new Error("texture missing")));
    const report = vi.fn();
    expect(await launchApp(() => app, report)).toBeNull();
    expect(report).toHaveBeenCalledWith("texture missing");
    expect(app.dispose).toHaveBeenCalledTimes(1);
  });

  it("reports a scene that can't start at all", async () => {
    const report = vi.fn();
    const result = await launchApp(() => {
      throw new Error("Error creating WebGL context.");
    }, report);
    expect(result).toBeNull();
    expect(report).toHaveBeenCalledWith("Error creating WebGL context.");
  });
});
