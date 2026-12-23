import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { leave } from "./leave";

describe("ending the game", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
  });

  it("waits for the main loop, which starts after the ready event", async () => {
    const exits: number[] = [];
    let ready = (): void => {};
    const isReady = new Promise<void>((resolve) => {
      ready = resolve;
    });
    const left = leave({ whenReady: () => isReady, exit: (code) => exits.push(code) }, 1);

    await vi.advanceTimersByTimeAsync(1000);
    expect(exits).toEqual([]);

    // Electron runs what waits for the event before it starts the loop, and timers only in the loop.
    ready();
    await left;
    expect(exits).toEqual([]);

    await vi.advanceTimersByTimeAsync(0);
    expect(exits).toEqual([1]);
  });
});
