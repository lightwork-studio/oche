import { describe, expect, it } from "vitest";
import { createDoublePress, DOUBLE_PRESS_MS, type DoublePress } from "./double-press";

describe("a double press", () => {
  /** Whether each press is a second one: on what, when, and how. */
  const presses = (
    ...all: readonly (readonly [string, number, ("focus" | "forget" | number)?])[]
  ): boolean[] => {
    let now = 0;
    const press: DoublePress = createDoublePress(() => now);
    return all.map(([what, ms, how = 0]) => {
      now = ms;
      if (how === "forget") {
        press.forget();
        return false;
      }
      return how === "focus" ? press.againOnFocus(what) : press.again(what, how);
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

  it("may be a slower double click, but no third click, and on nothing else", () => {
    expect(presses(["towel", 0, 1], ["towel", 450, 2], ["towel", 900, 3])).toEqual([
      false,
      true,
      false,
    ]);
    expect(presses(["towel", 0, 1], ["water", 200, 2])).toEqual([false, false]);
  });

  it("is one on anything by the focus, which the first may have moved on", () => {
    expect(presses(["towel", 0, "focus"], ["water", 20, "focus"], ["water", 90, "focus"])).toEqual([
      false,
      true,
      false,
    ]);
    const slow = DOUBLE_PRESS_MS;
    expect(presses(["towel", 0, "focus"], ["water", slow, "focus"])).toEqual([false, false]);
    // Once the player has moved it themselves, or the first did nothing, the next is a first.
    const moved = presses(
      ["towel", 0, "focus"],
      ["", 90, "forget"],
      ["water", 100, "focus"],
      ["water", 150, "focus"],
    );
    expect(moved).toEqual([false, false, false, true]);
    // A key of the thing's own says what it means.
    expect(presses(["towel", 0, "focus"], ["water", 20])).toEqual([false, false]);
  });
});
