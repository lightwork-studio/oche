import type { FrameQueue } from "./frame-queue";
import type { SceneView } from "./view";

/**
 * Both clocks move the game in the same fixed 60 Hz steps. `realtime` takes as many steps as the
 * display's elapsed time covers and draws once per display frame. `manual` freezes time: steps
 * only happen when a test calls `advance`, so a test build renders the same picture every run. It
 * too draws at most once per display frame. Neither takes a step while the view is paused
 * (`SceneView.paused`), but both keep asking the view to draw, so the pause menu shows. A view
 * leaves out a picture that is on the canvas already (`picture.ts`).
 */
export type ClockMode = "realtime" | "manual";

/** One simulation step, 60 Hz. */
export const FIXED_STEP_MS = 1000 / 60;

/**
 * The most time the realtime clock takes from one display frame, so a stalled or hidden tab
 * doesn't jump the game ahead.
 */
export const MAX_FRAME_TIME_MS = 100;

export interface FrameLoop {
  readonly mode: ClockMode;
  /** Fixed steps taken since the loop started. */
  readonly frame: number;
  /** Simulated milliseconds since the loop started: `frame` steps of `FIXED_STEP_MS`. */
  readonly timeMs: number;
  /**
   * Draws the current state again without moving time, for example after a resize or once an asset has
   * loaded. The view draws even if nothing in its state changed.
   */
  redraw(): void;
  /** Stops the loop for good. Later calls to `advance` throw. */
  stop(): void;
}

/** Hears of every turn of the realtime loop. */
export interface FrameWatch {
  /**
   * A turn that started at `atMs`, on the page's clock, and took `workMs` of the main thread. `drew`
   * says whether it drew a picture, or left it out because it would have been the last one again.
   */
  frame(atMs: number, workMs: number, drew: boolean): void;
}

export interface RealtimeLoop extends FrameLoop {
  readonly mode: "realtime";
}

export interface ManualLoop extends FrameLoop {
  readonly mode: "manual";
  /**
   * Moves time forward by `ms` in fixed steps, then draws once: at once if nothing was drawn yet
   * in this display frame, otherwise at the next one. Leftover time carries over.
   */
  advance(ms: number): void;
}

/**
 * Turns elapsed time into whole fixed steps. Steps are counted from the running total, so many
 * small amounts add up to exactly the steps one large amount gives, without float drift.
 *
 * While the view says it is paused, time stands still: no steps are taken, and the time that
 * passes is dropped rather than made up later. A view that pauses part way through a stretch of
 * time takes none of the steps after it.
 */
function createStepper(view: SceneView) {
  let frame = 0;
  let totalMs = 0;
  const paused = (): boolean => view.paused?.() === true;
  return {
    get frame() {
      return frame;
    },
    add(ms: number): void {
      if (paused()) return;
      totalMs += ms;
      const target = Math.floor((totalMs * 60) / 1000 + 1e-9);
      while (frame < target) {
        view.update(FIXED_STEP_MS);
        frame++;
        if (paused()) {
          totalMs = frame * FIXED_STEP_MS;
          return;
        }
      }
    },
  };
}

/**
 * Starts a loop that never moves on its own. It draws frame 0 straight away.
 *
 * Like the realtime loop, it draws at most once per display frame. The first draw in a frame
 * happens at once. A later `advance` or `redraw` in the same frame moves time at once, but draws
 * only at the next display frame, once, with the state as it is then. Without this limit, a test
 * that advances hundreds of times would queue hundreds of frames for the GPU. A software GPU
 * (SwiftShader, on machines without one) takes a fraction of a second for each, so the queue
 * would outlive the page and hold up the browser for the next test.
 */
export function startManualLoop(view: SceneView): ManualLoop {
  const stepper = createStepper(view);
  let stopped = false;
  /** Whether a draw has happened since the last display frame. */
  let drewThisFrame = false;
  /** Whether a draw waits for the next display frame, and whether it draws the same state again. */
  let drawPending = false;
  let againPending = false;
  let handle = 0;

  const onFrame = (): void => {
    drewThisFrame = false;
    if (drawPending && !stopped) {
      drawPending = false;
      draw(againPending);
    }
  };
  const draw = (again: boolean): void => {
    if (drewThisFrame) {
      againPending = again || (drawPending && againPending);
      drawPending = true;
      return;
    }
    view.render(again);
    drewThisFrame = true;
    handle = requestAnimationFrame(onFrame);
  };
  draw(false);

  return {
    mode: "manual",
    get frame() {
      return stepper.frame;
    },
    get timeMs() {
      return stepper.frame * FIXED_STEP_MS;
    },
    advance(ms) {
      if (!Number.isFinite(ms) || ms < 0) {
        throw new RangeError(`advance needs a finite, non-negative time, got ${ms}`);
      }
      if (stopped) {
        throw new Error("the loop has stopped");
      }
      stepper.add(ms);
      draw(false);
    },
    redraw() {
      draw(true);
    },
    stop() {
      stopped = true;
      drawPending = false;
      cancelAnimationFrame(handle);
    },
  };
}

/**
 * Starts a loop that steps with the display's elapsed time and draws once per display frame. With
 * `queue`, it leaves out the frames the graphics card has no room for. Time moves on either way.
 * `watch` hears of every turn it takes.
 *
 * A `queue` means that VSync is off, and then the view draws every time, even the same picture again.
 * Without VSync, drawing is what makes the browser ask for the next frame at once: after a turn that
 * draws nothing it lets several milliseconds pass, and clicks would wait that long. Only a paused game
 * has nothing to lose by it.
 */
export function startRealtimeLoop(
  view: SceneView,
  queue: FrameQueue | null = null,
  watch: FrameWatch | null = null,
): RealtimeLoop {
  const stepper = createStepper(view);
  let last: number | null = null;
  let handle = 0;
  let stopped = false;

  const tick = (now: number): void => {
    if (stopped) {
      return;
    }
    const began = watch === null ? 0 : performance.now();
    if (last !== null) {
      stepper.add(Math.min(Math.max(now - last, 0), MAX_FRAME_TIME_MS));
    }
    last = now;
    let drew = false;
    if (queue?.hasRoom() !== false) {
      drew = view.render(queue !== null && view.paused?.() !== true);
      if (drew) queue?.drawn();
    }
    watch?.frame(now, performance.now() - began, drew);
    if (!stopped) {
      handle = requestAnimationFrame(tick);
    }
  };
  handle = requestAnimationFrame(tick);

  return {
    mode: "realtime",
    get frame() {
      return stepper.frame;
    },
    get timeMs() {
      return stepper.frame * FIXED_STEP_MS;
    },
    redraw() {
      view.render(true);
    },
    stop() {
      stopped = true;
      cancelAnimationFrame(handle);
    },
  };
}
