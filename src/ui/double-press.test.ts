import { describe, expect, it } from "vitest";
import {
  createDoublePress,
  DOUBLE_PRESS_MS,
  type DoublePress,
  SAME_PLACE_PX,
} from "./double-press";

describe("a double press", () => {
  /**
   * Whether each press is ignored: on what, when, and how. A number is a click, the system's count of it, all
   * at one place unless `x` says otherwise. `each` is for a thing on which every press counts.
   */
  const presses = (
    ...all: readonly (readonly [
      what: string,
      ms: number,
      how?: "focus" | "forget" | number,
      where?: { readonly x?: number; readonly each?: true },
    ])[]
  ): boolean[] => {
    let now = 0;
    const press: DoublePress = createDoublePress(() => now);
    return all.map(([what, ms, how, { x = 0, each } = {}]) => {
      now = ms;
      if (how === "forget") {
        press.forget();
        return false;
      }
      if (how === "focus") return each ? press.strays(what, how) : press.againOnFocus(what);
      const click = how === undefined ? undefined : { count: how, x, y: 0 };
      return each && click !== undefined ? press.strays(what, click) : press.again(what, click);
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

  it("may be a slower double click, but no third click", () => {
    expect(presses(["towel", 0, 1], ["towel", 450, 2], ["towel", 900, 3])).toEqual([
      false,
      true,
      false,
    ]);
  });

  it("is any click at one place once something else has come there, however many follow", () => {
    const [here, near, away] = [{}, { x: SAME_PLACE_PX }, { x: SAME_PLACE_PX + 1 }];
    // Quick ones, and slow ones that the system still counts as one row.
    expect(presses(["towel", 0, 1], ["water", 200, 1, here])).toEqual([false, true]);
    expect(presses(["towel", 0, 1], ["water", 450, 2, near])).toEqual([false, true]);
    const row = [1, 2, 3, 4, 5].map((n) => [n === 1 ? "towel" : "water", 200 * n, n] as const);
    expect(presses(...row)).toEqual([false, true, true, true, true]);
    // The second on the first thing is ignored and the third counts. What that brings there gets none.
    expect(
      presses(["towel", 0, 1], ["towel", 200, 2], ["towel", 400, 3], ["water", 600, 4]),
    ).toEqual([false, true, false, true]);
    // After a stop, or somewhere else, it is a click of its own.
    expect(presses(["towel", 0, 1], ["water", DOUBLE_PRESS_MS, 1])).toEqual([false, false]);
    expect(presses(["towel", 0, 1], ["water", 100, 1, away])).toEqual([false, false]);
    // So is a key's press after a click.
    expect(presses(["towel", 0, 1], ["water", 100])).toEqual([false, false]);
  });

  it("is none on a thing where each counts, but for a press meant for something else", () => {
    const each = { each: true } as const;
    const raise = (ms: number, n: number) => ["level", ms, n, each] as const;
    expect(presses(raise(0, 1), raise(100, 2), raise(200, 3))).toEqual([false, false, false]);
    const keys = [0, 100, 200].map((ms) => ["level", ms, "focus", each] as const);
    expect(presses(...keys)).toEqual([false, false, false]);
    expect(presses(["towel", 0, 1], raise(100, 2), raise(200, 3))).toEqual([false, true, true]);
    expect(presses(["towel", 0, "focus"], ["level", 100, "focus", each])).toEqual([false, true]);
    // What comes after the last of them isn't meant either.
    expect(presses(raise(0, 1), raise(100, 2), ["towel", 200, 3])).toEqual([false, false, true]);
    expect(presses(["level", 0, "focus", each], ["towel", 100, "focus"])).toEqual([false, true]);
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
