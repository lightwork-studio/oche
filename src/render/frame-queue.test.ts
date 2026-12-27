import { describe, expect, it } from "vitest";
import {
  createFrameQueue,
  type FrameQueue,
  MAX_QUEUED_FRAMES,
  MIN_QUEUED_FRAMES,
  QUEUE_BUDGET_MS,
  queueOnShow,
  whenDrawn,
} from "./frame-queue";

/**
 * A page without VSync and its graphics card, on a clock of their own. The page asks for a frame
 * every 0.4 ms. The card draws one frame after another, `frameMs` each, and the page hears of the
 * finished ones only every 8 ms and 4 ms late, about as Chromium does it.
 */
function pageAndCard(frameMs: number | (() => number)) {
  const PAGE_MS = 0.4;
  const state = { frameMs, at: 0, busyUntil: 0, drawn: 0, context: 1, lost: false };
  interface Mark {
    readonly doneAt: number;
    readonly context: number;
  }
  const live = new Set<Mark>();
  const heardAt = (): number => Math.floor(state.at / 8) * 8 - 4;
  const valid = (mark: Mark): boolean =>
    !state.lost && mark.context === state.context && live.has(mark);
  const gl = {
    SYNC_STATUS: 1,
    SIGNALED: 2,
    SYNC_GPU_COMMANDS_COMPLETE: 3,
    isContextLost: () => state.lost,
    isSync: valid,
    fenceSync: () => {
      const mark = { doneAt: state.busyUntil, context: state.context };
      live.add(mark);
      return mark;
    },
    // WebGL has no answer for a mark from before the context was lost.
    getSyncParameter: (mark: Mark) => (valid(mark) ? (mark.doneAt <= heardAt() ? 2 : 0) : null),
    deleteSync: (mark: Mark) => live.delete(mark),
    flush: () => {},
  };
  const queue: FrameQueue = createFrameQueue(
    gl as unknown as WebGL2RenderingContext,
    () => state.at,
  );
  /** Runs for `ms`. Gives the frames drawn, the limits seen and the longest wait for a frame. */
  const run = (ms: number) => {
    const until = state.at + ms;
    const before = state.drawn;
    const limits: number[] = [];
    let longestMs = 0;
    for (; state.at < until; state.at += PAGE_MS) {
      if (queue.hasRoom()) {
        const takes = typeof state.frameMs === "number" ? state.frameMs : state.frameMs();
        state.busyUntil = Math.max(state.busyUntil, state.at) + takes;
        longestMs = Math.max(longestMs, state.busyUntil - state.at);
        state.drawn++;
        queue.drawn();
      }
      if (queue.limit !== limits.at(-1)) limits.push(queue.limit);
    }
    return { perSecond: (state.drawn - before) / (ms / 1000), limits, longestMs };
  };
  return { state, live, run };
}

describe("the frame queue", () => {
  it("lets a fast card draw far more frames than a screen shows, which is what VSync off is for", () => {
    const { run } = pageAndCard(0.5);
    run(500);
    // The fastest screens show 500 frames a second.
    expect(run(1000).perSecond).toBeGreaterThan(750);
  });

  it("keeps the wait short on a slow card, from the first frame on", () => {
    for (const frameMs of [25, 40, 120, 500]) {
      const { run } = pageAndCard(frameMs);
      const { longestMs, limits } = run(100 * frameMs);
      expect(limits, `${frameMs} ms`).toEqual([MIN_QUEUED_FRAMES]);
      expect(longestMs, `${frameMs} ms`).toBeLessThanOrEqual(MIN_QUEUED_FRAMES * frameMs);
      // And the card is never left idle for long.
      expect(run(100 * frameMs).perSecond).toBeGreaterThan(0.7 * (1000 / frameMs));
    }
  });

  it("settles on a number of frames for every speed, and none waits long", () => {
    for (let frameMs = 0.25; frameMs <= 60; frameMs *= 1.07) {
      const { run } = pageAndCard(frameMs);
      run(5000);
      const { limits, longestMs } = run(5000);
      expect(limits, `${frameMs} ms`).toHaveLength(1);
      expect(longestMs, `${frameMs} ms`).toBeLessThanOrEqual(
        Math.max(1.25 * QUEUE_BUDGET_MS, MIN_QUEUED_FRAMES * frameMs),
      );
    }
  });

  it("stays near one number when the frames take unequally long", () => {
    // From 5 to 11 ms, over and over in the same order.
    const times = [5, 9, 11, 6, 8, 10, 7];
    let n = 0;
    const { run } = pageAndCard(() => times[n++ % times.length] ?? 0);
    run(2000);
    const { limits } = run(10_000);
    expect(Math.max(...limits) - Math.min(...limits)).toBeLessThanOrEqual(1);
  });

  it("waits for little more than a second at worst when a fast card suddenly gets slow", () => {
    for (const before of [0.5, 1, 2, 4, 8]) {
      const { state, run } = pageAndCard(before);
      run(1000);
      state.frameMs = 140;
      // The frames that wait already are the worst of it.
      expect(run(2000).longestMs, `${before} ms`).toBeLessThanOrEqual(1200);
      expect(run(5000).longestMs, `${before} ms`).toBeLessThanOrEqual(2 * 140);
    }
  });

  it("goes down within a second when the card gets slow, and up again when it recovers", () => {
    const { state, run } = pageAndCard(0.5);
    run(1000);
    expect(run(100).limits).toEqual([MAX_QUEUED_FRAMES]);
    state.frameMs = 50;
    expect(run(1000).longestMs).toBeLessThanOrEqual(450);
    const { limits, longestMs } = run(2000);
    expect(limits).toEqual([MIN_QUEUED_FRAMES]);
    expect(longestMs).toBeLessThanOrEqual(100);
    state.frameMs = 0.5;
    run(1000);
    expect(run(100).limits).toEqual([MAX_QUEUED_FRAMES]);
  });

  it("keeps no marks of finished frames", () => {
    const { live, run } = pageAndCard(0.5);
    run(1000);
    expect(live.size).toBeLessThanOrEqual(MAX_QUEUED_FRAMES);
  });

  it("goes on drawing after the context was lost and restored between two looks at the queue", () => {
    const { state, run } = pageAndCard(500);
    // Two frames wait as the window is minimized, so nothing looks at the queue for a while.
    run(100);
    expect(run(100).perSecond).toBe(0);
    state.context++;
    state.busyUntil = state.at;
    state.frameMs = 20;
    expect(run(1000).perSecond).toBeGreaterThan(30);
  });

  it("doesn't wait for frames a lost card will never finish", () => {
    const { state, run } = pageAndCard(500);
    run(100);
    state.lost = true;
    expect(run(1).perSecond).toBeGreaterThan(0);
  });
});

describe("whenDrawn", () => {
  /** A card that finishes a mark after `looks` looks, or loses its context after them. */
  function card(looks: number, lost = false) {
    let looked = 0;
    let marks = 1;
    const gl = {
      SYNC_STATUS: 1,
      SIGNALED: 2,
      SYNC_GPU_COMMANDS_COMPLETE: 3,
      fenceSync: () => ({}),
      flush: () => {},
      isSync: () => !(lost && looked >= looks),
      getSyncParameter: () => (looked++ >= looks && !lost ? 2 : 0),
      deleteSync: () => marks--,
    } as unknown as WebGL2RenderingContext;
    return { gl, looked: () => looked, marks: () => marks };
  }

  it("waits until the card has drawn everything so far, and keeps no mark", async () => {
    const { gl, looked, marks } = card(3);
    await whenDrawn(gl);
    expect(looked()).toBe(4);
    expect(marks()).toBe(0);
  });

  it("doesn't wait for a context that is lost", async () => {
    const { gl, looked } = card(2, true);
    await whenDrawn(gl);
    expect(looked()).toBe(2);
  });
});

describe("the queue of the canvas on show", () => {
  /** A canvas whose card never finishes a frame. */
  const stuck = () => {
    const marks = new Set<object>();
    const gl = {
      isSync: (mark: object) => marks.has(mark),
      fenceSync: () => {
        const mark = {};
        marks.add(mark);
        return mark;
      },
      getSyncParameter: () => 0,
      deleteSync: (mark: object) => marks.delete(mark),
      flush: () => {},
    };
    return { getContext: () => gl } as unknown as HTMLCanvasElement;
  };

  it("starts anew with another scene's canvas, holds that one back too, and lets a page without one go", () => {
    let canvas: HTMLCanvasElement | null = stuck();
    const root = { querySelector: () => canvas } as unknown as HTMLElement;
    const queue = queueOnShow(root);
    const fill = (): number => {
      let drawn = 0;
      for (; drawn < 50 && queue.hasRoom(); drawn++) queue.drawn();
      return drawn;
    };
    expect(fill()).toBe(MIN_QUEUED_FRAMES);
    canvas = null;
    expect(fill()).toBe(50);
    canvas = stuck();
    expect(fill()).toBe(MIN_QUEUED_FRAMES);
  });
});
