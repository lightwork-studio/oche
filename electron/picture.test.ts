import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PICTURE_TICK_MS, PICTURE_WAIT_MS, watchPicture } from "./picture";

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

/** A page with one canvas. */
function setup() {
  const document = Object.assign(new EventTarget(), { visibilityState: "visible" });
  const page = Object.assign(new EventTarget(), { document });
  const canvas = { isConnected: true };
  const gone = vi.fn();
  watchPicture(page as unknown as Window, gone);
  return {
    canvas,
    gone,
    fire(type: "webglcontextlost" | "webglcontextrestored") {
      const event = new Event(type);
      Object.defineProperty(event, "target", { value: canvas });
      page.dispatchEvent(event);
    },
    show(shown: boolean) {
      document.visibilityState = shown ? "visible" : "hidden";
      document.dispatchEvent(new Event("visibilitychange"));
    },
  };
}

describe("the picture's watch", () => {
  it("says once that a lost picture doesn't come back", () => {
    const { gone, fire } = setup();
    vi.advanceTimersByTime(60_000);
    expect(gone).not.toHaveBeenCalled();
    fire("webglcontextlost");
    vi.advanceTimersByTime(PICTURE_WAIT_MS - 1);
    expect(gone).not.toHaveBeenCalled();
    vi.advanceTimersByTime(60_000);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("says nothing when it comes back in time, each time", () => {
    const { gone, fire } = setup();
    for (let i = 0; i < 3; i++) {
      fire("webglcontextlost");
      vi.advanceTimersByTime(PICTURE_WAIT_MS - 1);
      fire("webglcontextrestored");
    }
    vi.advanceTimersByTime(60_000);
    expect(gone).not.toHaveBeenCalled();
  });

  it("doesn't take a PC that slept or stalled for a picture that stayed gone", () => {
    const { gone, fire } = setup();
    fire("webglcontextlost");
    // After a sleep, however long, whatever was due meanwhile runs once.
    const ticks = PICTURE_WAIT_MS / PICTURE_TICK_MS;
    for (let i = 1; i < ticks; i++) vi.runOnlyPendingTimers();
    expect(ticks).toBe(8);
    expect(gone).not.toHaveBeenCalled();
    vi.runOnlyPendingTimers();
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("doesn't count the time the window is minimized", () => {
    const { gone, fire, show } = setup();
    show(false);
    fire("webglcontextlost");
    vi.advanceTimersByTime(60_000);
    show(true);
    vi.advanceTimersByTime(PICTURE_WAIT_MS - 1);
    show(false);
    vi.advanceTimersByTime(60_000);
    expect(gone).not.toHaveBeenCalled();
    show(true);
    vi.advanceTimersByTime(PICTURE_WAIT_MS);
    expect(gone).toHaveBeenCalledTimes(1);
  });

  it("leaves a canvas alone that the game took off the page", () => {
    const { canvas, gone, fire } = setup();
    fire("webglcontextlost");
    canvas.isConnected = false;
    vi.advanceTimersByTime(60_000);
    expect(gone).not.toHaveBeenCalled();
  });
});
