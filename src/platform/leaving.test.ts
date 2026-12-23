import { describe, expect, it, vi } from "vitest";
import { LEAVE_WAIT_MS, onLeave } from "./leaving";

const leave = (page: EventTarget): boolean => page.dispatchEvent(new Event("pagehide"));

describe("leaving the page", () => {
  it("stores the run, then the profile, then the settings, whichever asked first, out of one budget", () => {
    let now = 1000;
    const clock = vi.spyOn(performance, "now").mockImplementation(() => now);
    const page = new EventTarget();
    const stored: [string, number][] = [];
    onLeave(page, "settings", (leftMs) => stored.push(["settings", leftMs()]));
    onLeave(page, "profile", (leftMs) => {
      stored.push(["profile", leftMs()]);
      now += 50;
    });
    onLeave(page, "run", (leftMs) => {
      stored.push(["run", leftMs()]);
      now += 300;
    });
    leave(page);
    expect(stored.splice(0)).toEqual([
      ["run", LEAVE_WAIT_MS],
      ["profile", LEAVE_WAIT_MS - 300],
      ["settings", LEAVE_WAIT_MS - 350],
    ]);
    // A page can come back and be left again.
    now += 60_000;
    leave(page);
    expect(stored[0]).toEqual(["run", LEAVE_WAIT_MS]);
    clock.mockRestore();
  });

  it("stores the settings even when the run's save throws", () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    const page = new EventTarget();
    const settings = vi.fn();
    onLeave(page, "run", () => {
      throw new Error("broken");
    });
    onLeave(page, "settings", settings);
    leave(page);
    expect(settings).toHaveBeenCalledTimes(1);
    expect(error).toHaveBeenCalledTimes(1);
    error.mockRestore();
  });

  it("forgets what has stopped, and takes on what comes after", () => {
    const page = new EventTarget();
    const [first, second, third] = [vi.fn(), vi.fn(), vi.fn()];
    const stopFirst = onLeave(page, "run", first);
    const stopSecond = onLeave(page, "settings", second);
    stopFirst();
    leave(page);
    expect(first).not.toHaveBeenCalled();
    expect(second).toHaveBeenCalledTimes(1);
    stopSecond();
    onLeave(page, "run", third);
    leave(page);
    expect(second).toHaveBeenCalledTimes(1);
    expect(third).toHaveBeenCalledTimes(1);
  });
});
