import "./frame-meter.css";
import type { FrameWatch } from "../render/loop";

/** The key that shows and hides the read-out. No screen names it: it is for whoever checks a PC. */
export const FRAME_METER_KEY = "F3";

/** How often the read-out changes, in milliseconds: slow enough to read. */
const EVERY_MS = 500;
/** How far back its numbers look, in milliseconds. */
export const LOOK_BACK_MS = 5000;

/**
 * What a PC that keeps up shows: the game moves in 60 steps a second, so it has 60 new pictures a
 * second on any display that shows as many.
 */
const FULL_SPEED = 60;

/** What the last `LOOK_BACK_MS` were like. All times are in milliseconds. */
export interface FrameTimes {
  /** The pictures drawn a second. Those left out because nothing had changed don't count. */
  readonly fps: number;
  /** The mean time from one picture to the next, and the longest. */
  readonly mean: number;
  readonly longest: number;
  /** The mean time the game worked on a picture, before the graphics card draws it. */
  readonly work: number;
  /** How often a second the browser asked for a picture: the display's rate, with VSync. */
  readonly asked: number;
}

export interface FrameLog extends FrameWatch {
  /** What the frames were like, or null while no two were drawn. */
  times(): FrameTimes | null;
}

export function createFrameLog(): FrameLog {
  let turns: { readonly atMs: number; readonly workMs: number; readonly drew: boolean }[] = [];
  return {
    frame(atMs, workMs, drew) {
      turns.push({ atMs, workMs, drew });
      const from = atMs - LOOK_BACK_MS;
      if ((turns[0]?.atMs ?? atMs) < from) turns = turns.filter((t) => t.atMs >= from);
    },
    times() {
      const drawn = turns.filter((t) => t.drew);
      const span = (of: typeof turns): number => (of.at(-1)?.atMs ?? 0) - (of[0]?.atMs ?? 0);
      if (span(drawn) <= 0) return null;
      const gaps = drawn.slice(1).map((t, i) => t.atMs - (drawn[i]?.atMs ?? t.atMs));
      const mean = span(drawn) / gaps.length;
      return {
        fps: 1000 / mean,
        mean,
        longest: Math.max(...gaps),
        work: drawn.reduce((sum, t) => sum + t.workMs, 0) / drawn.length,
        asked: ((turns.length - 1) * 1000) / span(turns),
      };
    },
  };
}

/**
 * The read-out's lines. `firstMs` is when the page first showed something, from its start. Without
 * `vsync` every turn draws, the same picture too, so there is no full speed to compare with.
 */
export function meterText(
  times: FrameTimes | null,
  canvas: { readonly width: number; readonly height: number } | null,
  firstMs: number | null,
  vsync = true,
): string {
  const ms = (value: number): string => `${value.toFixed(1)} ms`;
  const goal = vsync ? `${FULL_SPEED} is full speed` : "VSync off";
  const first = firstMs === null ? "–" : `${(firstMs / 1000).toFixed(2)} s`;
  return [
    ...(times === null
      ? ["No new pictures"]
      : [
          `${times.fps.toFixed(0)} fps, ${goal} · asked for ${times.asked.toFixed(0)} a second`,
          `${ms(times.mean)} a picture, longest ${ms(times.longest)} · ${ms(times.work)} of work each`,
        ]),
    `${canvas?.width ?? 0} × ${canvas?.height ?? 0} pixels · first picture after ${first}`,
  ].join("\n");
}

/** When the browser first showed something of the page: the game's first frame, or null before it. */
function firstPictureMs(): number | null {
  const [entry] = performance.getEntriesByName("first-contentful-paint", "paint");
  return entry?.startTime ?? null;
}

export interface FrameMeter extends FrameWatch {
  dispose(): void;
}

/**
 * The frame-time read-out: how many pictures a second the game draws, how evenly, how much work each
 * is, in how many pixels, and how soon after its page opened the first one was on screen. It is
 * hidden until `FRAME_METER_KEY` is pressed, and costs next to nothing until then. `vsync` says whether
 * the game waits for the display.
 */
export function createFrameMeter(
  root: HTMLElement,
  vsync: boolean,
  win: Window = window,
): FrameMeter {
  let shown: { readonly box: HTMLElement; readonly log: FrameLog; drawnAt: number } | null = null;

  const draw = (box: HTMLElement, log: FrameLog): void => {
    const canvas = root.querySelector("canvas");
    box.textContent = meterText(log.times(), canvas, firstPictureMs(), vsync);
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
    frame(atMs, workMs, drew) {
      if (shown === null) return;
      shown.log.frame(atMs, workMs, drew);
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
