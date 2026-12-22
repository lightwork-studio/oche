import { describe, expect, it } from "vitest";
import { createInputTracker } from "./input";

function setup() {
  const root = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
  });
  const win = new EventTarget();
  const tracker = createInputTracker(root as unknown as HTMLElement, win as unknown as Window);
  const pointer = (type: string, button: number, x = 50, y = 50): void => {
    root.dispatchEvent(Object.assign(new Event(type), { button, clientX: x, clientY: y }));
  };
  return { root, win, tracker, pointer };
}

describe("input tracker", () => {
  it("counts presses of each button, even when let go before anyone looks", () => {
    const { tracker, pointer, win } = setup();
    expect(tracker.presses(0)).toBe(0);
    pointer("pointerdown", 0);
    win.dispatchEvent(Object.assign(new Event("pointerup"), { button: 0 }));
    pointer("pointerdown", 0);
    win.dispatchEvent(Object.assign(new Event("pointerup"), { button: 0 }));
    pointer("pointerdown", 2);
    expect(tracker.presses(0)).toBe(2);
    expect(tracker.presses(2)).toBe(1);
    expect(tracker.presses(1)).toBe(0);
    expect(tracker.snapshot().buttons).toEqual([2]);
  });

  it("stops counting once disposed", () => {
    const { tracker, pointer } = setup();
    pointer("pointerdown", 0);
    tracker.dispose();
    pointer("pointerdown", 0);
    expect(tracker.presses(0)).toBe(1);
  });
});
