import { describe, expect, it } from "vitest";
import { createDoublePress, DOUBLE_PRESS_MS } from "./double-press";

describe("a double press", () => {
  const presses = (...at: readonly (readonly [string, number])[]): boolean[] => {
    let now = 0;
    const isSecond = createDoublePress(() => now);
    return at.map(([what, ms]) => {
      now = ms;
      return isSecond(what);
    });
  };

  it("is a second one on the same thing soon after the first", () => {
    expect(presses(["towel", 0], ["towel", DOUBLE_PRESS_MS - 1])).toEqual([false, true]);
    expect(presses(["towel", 0], ["towel", DOUBLE_PRESS_MS])).toEqual([false, false]);
    expect(presses(["towel", 0], ["water", 10], ["towel", 20])).toEqual([false, false, false]);
  });

  it("ends with that one, so the press after it counts at once", () => {
    const quick = [0, 100, 200, 300].map((ms) => ["towel", ms] as const);
    expect(presses(...quick)).toEqual([false, true, false, true]);
  });
});
