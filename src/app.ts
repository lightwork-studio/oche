import { type AudioOut, createAudio } from "./audio/audio";
import { createRng } from "./core/rng";
import { readKeyLayout, useBindings } from "./platform/bindings";
import { desktopBridge } from "./platform/desktop";
import { browserPads, type PadTracker } from "./platform/gamepad";
import { createInputTracker, type InputTracker } from "./platform/input";
import { tableOf } from "./platform/remap";
import { browserSettingsStore, type SettingsStore } from "./platform/settings";
import { createFrameQueue, type FrameQueue } from "./render/frame-queue";
import {
  type ClockMode,
  type ManualLoop,
  type RealtimeLoop,
  startManualLoop,
  startRealtimeLoop,
} from "./render/loop";
import type { SceneFactory, SceneView } from "./render/view";
import { createFrameMeter, type FrameMeter } from "./ui/frame-meter";

export interface AppOptions {
  readonly seed: string;
  readonly clock: ClockMode;
}

/** A running page: one scene, its input and its frame loop. */
export interface App {
  readonly root: HTMLElement;
  readonly seed: string;
  /** The running scene. */
  readonly view: SceneView;
  readonly input: InputTracker;
  /** The player's settings, kept in the page's storage (`pageStorage`). */
  readonly settings: SettingsStore;
  readonly audio: AudioOut;
  readonly loop: RealtimeLoop | ManualLoop;
  /**
   * Settles once the scene's assets and the page's fonts have loaded and the scene has drawn
   * again with them. Rejects if the scene fails to load.
   */
  readonly ready: Promise<void>;
  /** Stops the loop and frees the scene, its input listeners, its canvas and the audio. */
  dispose(): void;
}

/** Starts `scene` in `root`, sized to it, and keeps it sized as the window changes. */
export function startApp(root: HTMLElement, scene: SceneFactory, options: AppOptions): App {
  const input = createInputTracker(root);
  const settings = browserSettingsStore(window);
  const bind = (): void => useBindings(tableOf(settings.get().bindings));
  bind();
  settings.subscribe(bind);
  void readKeyLayout(navigator);
  const audio = createAudio({
    settings,
    target: window,
    page: { events: document, hidden: () => document.visibilityState === "hidden" },
  });
  const services = { input, pads: browserPads(window), settings, audio };
  // With its clock frozen a page has no frame times.
  const meter = options.clock === "manual" ? null : createFrameMeter(root, vsyncOn());
  const { view, loop } = startScene(root, scene, options, services, meter);

  const onResize = (): void => {
    view.resize(root.clientWidth, root.clientHeight);
    // A resize clears the canvas. Draw again so a frozen clock still shows the scene.
    loop.redraw();
  };
  window.addEventListener("resize", onResize);
  // In fullscreen on the desktop, a new resolution changes the drawing but not the window's size.
  const stopDisplay = desktopBridge(window)?.display.onChange(onResize);

  let disposed = false;
  return {
    root,
    seed: options.seed,
    view,
    input,
    settings,
    audio,
    loop,
    ready: whenSceneReady(
      view,
      { redraw: () => (disposed ? undefined : loop.redraw()) },
      document.fonts.ready,
    ),
    dispose() {
      if (disposed) {
        return;
      }
      disposed = true;
      loop.stop();
      meter?.dispose();
      window.removeEventListener("resize", onResize);
      stopDisplay?.();
      view.dispose();
      disposeServices(services);
    },
  };
}

interface Services {
  readonly input: InputTracker;
  readonly pads: PadTracker;
  readonly settings: SettingsStore;
  readonly audio: AudioOut;
}

function disposeServices({ input, settings, audio }: Services): void {
  audio.dispose();
  settings.dispose();
  input.dispose();
}

/**
 * Creates the scene and its loop. If that throws, it frees what it made, the input tracker, the
 * settings, the audio and the meter.
 */
function startScene(
  root: HTMLElement,
  scene: SceneFactory,
  options: AppOptions,
  services: Services,
  meter: FrameMeter | null,
): { view: SceneView; loop: RealtimeLoop | ManualLoop } {
  let view: SceneView | null = null;
  try {
    view = scene({ root, seed: options.seed, rng: createRng(options.seed), ...services });
    view.resize(root.clientWidth, root.clientHeight);
    const loop =
      options.clock === "manual"
        ? startManualLoop(view)
        : startRealtimeLoop(view, queueFor(root), meter);
    return { view, loop };
  } catch (error) {
    view?.dispose();
    meter?.dispose();
    disposeServices(services);
    throw error;
  }
}

/** Whether the game waits for the display. Only the desktop build can choose not to. */
function vsyncOn(): boolean {
  return desktopBridge(window)?.display.get().vsyncNow !== false;
}

/** Without VSync nothing else holds the frames back. */
function queueFor(root: HTMLElement): FrameQueue | null {
  if (vsyncOn()) return null;
  const gl = root.querySelector("canvas")?.getContext("webgl2") ?? null;
  return gl === null ? null : createFrameQueue(gl);
}

/**
 * Waits for the scene's own assets and for `fonts`, then draws once more, so a frozen clock shows
 * the loaded assets rather than the frame drawn before they arrived.
 */
export async function whenSceneReady(
  view: Pick<SceneView, "ready">,
  loop: Pick<RealtimeLoop | ManualLoop, "redraw">,
  fonts: Promise<unknown>,
): Promise<void> {
  await Promise.all([view.ready, fonts]);
  loop.redraw();
}

/**
 * Starts the game for players. If the scene can't start, or its assets fail to load, it stops
 * whatever did start and hands the reason to `report`, so the player sees an error rather than a
 * blank or half-drawn screen. Resolves to the running app, or null when it failed.
 */
export async function launchApp(
  start: () => App,
  report: (message: string) => void,
): Promise<App | null> {
  let app: App | null = null;
  try {
    app = start();
    await app.ready;
    return app;
  } catch (error) {
    app?.dispose();
    report(error instanceof Error ? error.message : String(error));
    return null;
  }
}
