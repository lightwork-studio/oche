import { afterEach, describe, expect, it, vi } from "vitest";
import { FIXED_STEP_MS, MAX_FRAME_TIME_MS, startManualLoop, startRealtimeLoop } from "./loop";
import type { SceneView } from "./view";

function recordingView() {
  const log: string[] = [];
  const steps: number[] = [];
  /** Of each draw, whether the loop asked for the same picture again. */
  const again: boolean[] = [];
  const view: SceneView = {
    update(dt) {
      steps.push(dt);
      log.push("update");
    },
    render(asked = false) {
      log.push("render");
      again.push(asked);
      return true;
    },
    resize() {},
    dispose() {},
  };
  return { view, log, steps, again };
}

/** Replaces requestAnimationFrame with a queue the test runs by hand. */
function fakeDisplay() {
  let pending: FrameRequestCallback | null = null;
  vi.stubGlobal("requestAnimationFrame", (cb: FrameRequestCallback) => {
    pending = cb;
    return 1;
  });
  vi.stubGlobal("cancelAnimationFrame", () => {
    pending = null;
  });
  return {
    frameAt(now: number) {
      const cb = pending;
      pending = null;
      cb?.(now);
    },
    get scheduled() {
      return pending !== null;
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("startManualLoop", () => {
  it("draws frame 0 at once and then holds still", () => {
    const display = fakeDisplay();
    const { view, log } = recordingView();
    const loop = startManualLoop(view);
    expect(log).toEqual(["render"]);
    display.frameAt(0);
    display.frameAt(17);
    expect(log).toEqual(["render"]);
    expect(loop.frame).toBe(0);
    expect(loop.timeMs).toBe(0);
  });

  it("advances in fixed 60 Hz steps and draws at once in a frame with no draw yet", () => {
    const display = fakeDisplay();
    const { view, log, steps } = recordingView();
    const loop = startManualLoop(view);
    display.frameAt(0);
    loop.advance(100);
    expect(loop.frame).toBe(6);
    expect(steps).toEqual(Array(6).fill(FIXED_STEP_MS));
    expect(log.filter((e) => e === "render")).toHaveLength(2);
    expect(log.at(-1)).toBe("render");
    expect(loop.timeMs).toBeCloseTo(100, 9);
  });

  it("draws at most once per display frame, then the latest state at the next frame", () => {
    const display = fakeDisplay();
    const { view, log } = recordingView();
    const loop = startManualLoop(view);
    display.frameAt(0);

    // Hundreds of advances between two display frames: time moves at once every time, but only
    // the first draws straight away. A GPU would otherwise have a frame queued for each.
    for (let i = 0; i < 300; i++) {
      loop.advance(FIXED_STEP_MS);
    }
    expect(loop.frame).toBe(300);
    expect(log.filter((e) => e === "update")).toHaveLength(300);
    expect(log.filter((e) => e === "render")).toHaveLength(2);

    // The next frame draws once, after the last step, so it shows the state as it is now.
    display.frameAt(17);
    expect(log.filter((e) => e === "render")).toHaveLength(3);
    expect(log.at(-1)).toBe("render");

    // With nothing new, later frames draw nothing.
    display.frameAt(33);
    display.frameAt(50);
    expect(log.filter((e) => e === "render")).toHaveLength(3);
    loop.advance(FIXED_STEP_MS);
    expect(log.filter((e) => e === "render")).toHaveLength(4);
  });

  it("carries leftover time, so many small advances equal one large one", () => {
    fakeDisplay();
    const small = startManualLoop(recordingView().view);
    for (let i = 0; i < 1000; i++) {
      small.advance(1);
    }
    const large = startManualLoop(recordingView().view);
    large.advance(1000);
    expect(small.frame).toBe(60);
    expect(large.frame).toBe(60);
  });

  it("redraws without moving time, at once or at the next frame", () => {
    const display = fakeDisplay();
    const { view, log } = recordingView();
    const loop = startManualLoop(view);
    loop.redraw();
    expect(log).toEqual(["render"]);
    display.frameAt(0);
    expect(log).toEqual(["render", "render"]);
    display.frameAt(17);
    loop.redraw();
    expect(log).toEqual(["render", "render", "render"]);
    expect(loop.frame).toBe(0);
  });

  it("asks for the same picture again on a redraw, also on one that waits for the next frame", () => {
    const display = fakeDisplay();
    const { view, again } = recordingView();
    const loop = startManualLoop(view);
    expect(again).toEqual([false]);
    // Both wait for the next frame, and share it. An asset that has just loaded must show.
    loop.redraw();
    loop.advance(0);
    display.frameAt(16);
    expect(again).toEqual([false, true]);
    display.frameAt(32);
    loop.advance(0);
    display.frameAt(48);
    loop.redraw();
    expect(again).toEqual([false, true, false, true]);
  });

  it("takes no steps while the view is paused, drops that time, and still draws", () => {
    const display = fakeDisplay();
    const { view, log, steps } = recordingView();
    let paused = false;
    const pausable: SceneView = { ...view, paused: () => paused };
    const loop = startManualLoop(pausable);
    display.frameAt(0);
    loop.advance(100);
    expect(loop.frame).toBe(6);

    paused = true;
    display.frameAt(17);
    loop.advance(5000);
    expect(loop.frame).toBe(6);
    expect(steps).toHaveLength(6);
    // The pause menu still shows.
    expect(log.at(-1)).toBe("render");

    // The paused time isn't made up: the clock goes on from where it stopped.
    paused = false;
    loop.advance(50);
    expect(loop.frame).toBe(9);
    expect(loop.timeMs).toBeCloseTo(150, 9);
  });

  it("takes no more steps once the view pauses part way through an advance", () => {
    fakeDisplay();
    const { view, steps } = recordingView();
    let paused = false;
    const loop = startManualLoop({
      ...view,
      update(dt) {
        view.update(dt);
        if (steps.length === 4) paused = true;
      },
      paused: () => paused,
    });
    loop.advance(1000);
    expect(loop.frame).toBe(4);
    paused = false;
    loop.advance(FIXED_STEP_MS);
    expect(loop.frame).toBe(5);
  });

  it("rejects negative or non-finite time and advances after stop", () => {
    fakeDisplay();
    const loop = startManualLoop(recordingView().view);
    expect(() => loop.advance(-1)).toThrow(RangeError);
    expect(() => loop.advance(Number.NaN)).toThrow(RangeError);
    expect(() => loop.advance(Number.POSITIVE_INFINITY)).toThrow(RangeError);
    loop.stop();
    expect(() => loop.advance(16)).toThrow(/stopped/);
  });

  it("drops a waiting draw and stops asking for frames once stopped", () => {
    const display = fakeDisplay();
    const { view, log } = recordingView();
    const loop = startManualLoop(view);
    loop.advance(FIXED_STEP_MS);
    expect(display.scheduled).toBe(true);
    loop.stop();
    expect(display.scheduled).toBe(false);
    display.frameAt(17);
    expect(log.filter((e) => e === "render")).toHaveLength(1);
  });
});

describe("startRealtimeLoop", () => {
  it("takes the same fixed steps as the manual clock and draws once per display frame", () => {
    const display = fakeDisplay();
    const { view, log, steps } = recordingView();
    const loop = startRealtimeLoop(view);

    display.frameAt(1000); // The first frame only sets the start time.
    display.frameAt(1010); // 10 ms: not yet a whole step.
    expect(loop.frame).toBe(0);
    display.frameAt(1040); // 40 ms in total: two steps.
    expect(loop.frame).toBe(2);
    display.frameAt(1050); // 50 ms in total: three steps.
    expect(loop.frame).toBe(3);

    expect(steps).toEqual(Array(3).fill(FIXED_STEP_MS));
    expect(log.filter((e) => e === "render")).toHaveLength(4);
    expect(loop.timeMs).toBeCloseTo(50, 9);
  });

  it("gives the same steps for the same elapsed time, however the frames fall", () => {
    const smooth = fakeDisplay();
    const a = startRealtimeLoop(recordingView().view);
    for (let t = 0; t <= 1000; t += 1000 / 144) {
      smooth.frameAt(t);
    }
    smooth.frameAt(1000);
    vi.unstubAllGlobals();

    const choppy = fakeDisplay();
    const b = startRealtimeLoop(recordingView().view);
    for (const t of [0, 90, 170, 260, 333, 420, 500, 590, 680, 760, 850, 930, 1000]) {
      choppy.frameAt(t);
    }
    expect(a.frame).toBe(60);
    expect(b.frame).toBe(60);
  });

  it("leaves out frames the graphics card has no room for, and keeps time all the same", () => {
    const display = fakeDisplay();
    const { view, log } = recordingView();
    let room = true;
    let drawn = 0;
    const loop = startRealtimeLoop(view, {
      hasRoom: () => room,
      drawn: () => drawn++,
      limit: 1,
    });
    display.frameAt(0);
    room = false;
    for (let t = 1; t <= 50; t++) display.frameAt(t);
    expect(loop.frame).toBe(3);
    expect(log.filter((e) => e === "render")).toHaveLength(1);
    room = true;
    display.frameAt(51);
    expect(log.filter((e) => e === "render")).toHaveLength(2);
    expect(drawn).toBe(2);
  });

  it("asks for the same picture again only without VSync, and not while paused", () => {
    const queue = { hasRoom: () => true, drawn() {}, limit: 1 };
    for (const [name, given, paused, again] of [
      ["with VSync", null, false, false],
      ["without VSync", queue, false, true],
      ["without VSync, paused", queue, true, false],
    ] as const) {
      const display = fakeDisplay();
      const seen = recordingView();
      const loop = startRealtimeLoop({ ...seen.view, paused: () => paused }, given);
      // Faster than the game steps, so most turns have nothing new to show.
      for (let t = 0; t < 40; t += 2) display.frameAt(t);
      expect(new Set(seen.again), name).toEqual(new Set([again]));
      loop.redraw();
      expect(seen.again.at(-1), `${name}, redraw`).toBe(true);
    }
  });

  it("counts only the frames it drew in the queue, and tells its watch of every turn", () => {
    const display = fakeDisplay();
    let clock = 0;
    vi.stubGlobal("performance", { now: () => clock });
    let changed = true;
    const slow = {
      ...recordingView().view,
      render() {
        clock += changed ? 4 : 1;
        return changed;
      },
    };
    let room = true;
    let queued = 0;
    const turns: [number, number, boolean][] = [];
    startRealtimeLoop(
      slow,
      { hasRoom: () => room, drawn: () => queued++, limit: 1 },
      { frame: (atMs, workMs, drew) => turns.push([atMs, workMs, drew]) },
    );
    display.frameAt(0);
    changed = false;
    display.frameAt(20);
    changed = true;
    room = false;
    display.frameAt(40);
    room = true;
    display.frameAt(60);
    expect(turns).toEqual([
      [0, 4, true],
      [20, 1, false],
      [40, 0, false],
      [60, 4, true],
    ]);
    expect(queued).toBe(2);
  });

  it("takes no steps while the view is paused, keeps drawing, and doesn't jump on resume", () => {
    const display = fakeDisplay();
    const { view, log, steps } = recordingView();
    let paused = false;
    const loop = startRealtimeLoop({ ...view, paused: () => paused });
    display.frameAt(0);
    display.frameAt(50);
    expect(loop.frame).toBe(3);
    paused = true;
    const draws = log.filter((e) => e === "render").length;
    for (let t = 100; t <= 3000; t += 50) display.frameAt(t);
    expect(loop.frame).toBe(3);
    expect(steps).toHaveLength(3);
    expect(log.filter((e) => e === "render").length).toBe(draws + 59);
    paused = false;
    display.frameAt(3050);
    expect(loop.frame).toBe(6);
  });

  it("caps a long stall at MAX_FRAME_TIME_MS", () => {
    const display = fakeDisplay();
    const loop = startRealtimeLoop(recordingView().view);
    display.frameAt(0);
    display.frameAt(5000);
    expect(loop.timeMs).toBeLessThanOrEqual(MAX_FRAME_TIME_MS);
    expect(loop.frame).toBe(Math.floor((MAX_FRAME_TIME_MS * 60) / 1000));
  });

  it("stops scheduling frames once stopped", () => {
    const display = fakeDisplay();
    const loop = startRealtimeLoop(recordingView().view);
    display.frameAt(0);
    expect(display.scheduled).toBe(true);
    loop.stop();
    expect(display.scheduled).toBe(false);
  });
});
