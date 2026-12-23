import "./frame-meter.css";
import type { FrameWatch } from "../render/loop";

/** The key that shows and hides the read-out. No screen names it: it is for whoever checks a PC. */
export const FRAME_METER_KEY = "F3";

/** How often the read-out changes, in milliseconds: slow enough to read. */
const EVERY_MS = 500;
/** How far back its numbers look, in milliseconds. */
export const LOOK_BACK_MS = 5000;

/** What the last `LOOK_BACK_MS` of frames were like. All times are in milliseconds. */
export interface FrameTimes {
  readonly fps: number;
  /** The mean time from one frame to the next, and the longest. */
  readonly mean: number;
  readonly longest: number;
  /** The mean time the game worked on a frame, before the graphics card draws it. */
  readonly work: number;
}

export interface FrameLog {
  /** Notes a frame that started at `atMs` and took the game `workMs`. */
  add(atMs: number, workMs: number): void;
  /** What the frames were like, or null before there are two. */
  times(): FrameTimes | null;
}

export function createFrameLog(): FrameLog {
  let frames: { readonly atMs: number; readonly workMs: number }[] = [];
  return {
    add(atMs, workMs) {
      frames.push({ atMs, workMs });
      const from = atMs - LOOK_BACK_MS;
      if ((frames[0]?.atMs ?? atMs) < from) frames = frames.filter((f) => f.atMs >= from);
    },
    times() {
      const first = frames[0];
      const last = frames.at(-1);
      if (first === undefined || last === undefined || last.atMs <= first.atMs) return null;
      const gaps = frames.slice(1).map((f, i) => f.atMs - (frames[i]?.atMs ?? f.atMs));
      const mean = (last.atMs - first.atMs) / gaps.length;
      return {
        fps: 1000 / mean,
        mean,
        longest: Math.max(...gaps),
        work: frames.reduce((sum, f) => sum + f.workMs, 0) / frames.length,
      };
    },
  };
}

export interface FrameMeter extends FrameWatch {
  dispose(): void;
}

/**
 * The frame-time read-out: how many frames a second the game draws, how evenly, how much work each
 * is, in how many pixels, and how soon after its page opened the game had its first picture on
 * screen. It is hidden until `FRAME_METER_KEY` is pressed, and costs next to nothing until then.
 */
export function createFrameMeter(root: HTMLElement, win: Window = window): FrameMeter {
  /** Whether a frame was drawn, and when the first one was on screen, from the page's start. */
  let drawn = false;
  let firstMs: number | null = null;
  let shown: { readonly box: HTMLElement; readonly log: FrameLog; drawnAt: number } | null = null;

  const draw = (box: HTMLElement, log: FrameLog): void => {
    const times = log.times();
    const canvas = root.querySelector("canvas");
    box.textContent = [
      times === null
        ? "Measuring"
        : `${times.fps.toFixed(0)} fps · ${times.mean.toFixed(1)} ms a frame, longest ${times.longest.toFixed(1)} ms`,
      `${times?.work.toFixed(1) ?? "–"} ms of work a frame · ${canvas?.width ?? 0} × ${canvas?.height ?? 0} pixels`,
      `First picture ${((firstMs ?? 0) / 1000).toFixed(2)} s after the page opened`,
    ].join("\n");
  };
  const onKey = (e: KeyboardEvent): void => {
    if (e.code !== FRAME_METER_KEY || e.repeat) return;
    // In a browser the key would open the search.
    e.preventDefault();
    if (shown !== null) {
      shown.box.remove();
      shown = null;
      return;
    }
    const box = document.createElement("div");
    box.className = "frame-meter";
    box.dataset.testid = "frame-meter";
    shown = { box, log: createFrameLog(), drawnAt: Number.NEGATIVE_INFINITY };
    draw(box, shown.log);
    root.append(box);
  };
  win.addEventListener("keydown", onKey);

  return {
    frame(atMs, workMs) {
      // A frame's picture is on screen by the time the next one starts.
      if (drawn) firstMs ??= atMs;
      drawn = true;
      if (shown === null) return;
      shown.log.add(atMs, workMs);
      if (atMs - shown.drawnAt < EVERY_MS) return;
      shown.drawnAt = atMs;
      draw(shown.box, shown.log);
    },
    dispose() {
      win.removeEventListener("keydown", onKey);
      shown?.box.remove();
      shown = null;
    },
  };
}
