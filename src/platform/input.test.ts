import { describe, expect, it } from "vitest";
import { createInputTracker, type PointerSample } from "./input";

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
    expect(tracker.presses("Mouse0")).toBe(0);
    pointer("pointerdown", 0);
    win.dispatchEvent(Object.assign(new Event("pointerup"), { button: 0 }));
    pointer("pointerdown", 0);
    win.dispatchEvent(Object.assign(new Event("pointerup"), { button: 0 }));
    pointer("pointerdown", 2);
    expect(tracker.presses("Mouse0")).toBe(2);
    expect(tracker.presses("Mouse2")).toBe(1);
    expect(tracker.presses("Mouse1")).toBe(0);
    expect(tracker.snapshot().buttons).toEqual([2]);
  });

  it("stops counting once disposed", () => {
    const { tracker, pointer } = setup();
    pointer("pointerdown", 0);
    tracker.dispose();
    pointer("pointerdown", 0);
    expect(tracker.presses("Mouse0")).toBe(1);
  });

  it("tells every place a fast mouse was, in window heights with up counting up", () => {
    const { root, win, tracker } = setup();
    const heard: PointerSample[] = [];
    const stop = tracker.onPointer?.((e) => heard.push(e));
    const event = (type: string, x: number, y: number, button = -1, between: object[] = []) =>
      Object.assign(new Event(type), {
        button,
        clientX: x,
        clientY: y,
        getCoalescedEvents: () => between,
      });
    root.dispatchEvent(event("pointerdown", 50, 50, 0));
    root.dispatchEvent(
      event("pointermove", 50, 20, -1, [
        { clientX: 50, clientY: 40, timeStamp: 7 },
        { clientX: 50, clientY: 20, timeStamp: 9 },
      ]),
    );
    win.dispatchEvent(event("pointerup", 50, 20, 0));
    expect(heard.map(({ type, code, x, y }) => [type, code, x, y])).toEqual([
      ["down", "Mouse0", 0.5, -0.5],
      ["move", null, 0.5, -0.4],
      ["move", null, 0.5, -0.2],
      ["up", "Mouse0", 0.5, -0.2],
    ]);
    expect(heard.slice(1, 3).map((e) => e.atMs)).toEqual([7, 9]);
    stop?.();
    root.dispatchEvent(event("pointerdown", 50, 50, 0));
    expect(heard).toHaveLength(4);
  });

  it("counts keys like buttons, once however long they are held, and not on a control", () => {
    const { win, tracker, pointer } = setup();
    const heard: PointerSample[] = [];
    tracker.onPointer?.((e) => heard.push(e));
    pointer("pointermove", -1, 50, 50);
    const key = (type: string, more: object = {}) =>
      win.dispatchEvent(Object.assign(new Event(type), { code: "KeyF" }, more));
    key("keydown");
    key("keydown", { repeat: true });
    key("keyup");
    expect(tracker.presses("KeyF")).toBe(1);
    // It holds on where the pointer is, as a button would.
    expect(heard.slice(1).map(({ type, code, x, y }) => [type, code, x, y])).toEqual([
      ["down", "KeyF", 0.5, -0.5],
      ["up", "KeyF", 0.5, -0.5],
    ]);
    const onButton = Object.assign(new Event("keydown"), { code: "KeyF" });
    Object.defineProperty(onButton, "target", { value: { closest: () => ({}) } });
    win.dispatchEvent(onButton);
    expect(tracker.presses("KeyF")).toBe(1);
  });

  it("gives a push up when the window loses the focus", () => {
    const { win, tracker, pointer } = setup();
    const heard: string[] = [];
    tracker.onPointer?.((e) => heard.push(e.type));
    pointer("pointerdown", 0);
    win.dispatchEvent(new Event("blur"));
    expect(heard).toEqual(["down", "cancel"]);
    expect(tracker.snapshot().buttons).toEqual([]);
  });

  it("counts real use only, not a move of the page under a still mouse", () => {
    const { win, tracker, pointer } = setup();
    pointer("pointermove", -1, 50, 50);
    const before = tracker.touches ?? 0;
    pointer("pointermove", -1, 50, 50);
    expect(tracker.touches).toBe(before);
    pointer("pointermove", -1, 51, 50);
    win.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyA" }));
    expect(tracker.touches).toBe(before + 2);
  });

  it("holds the pointer for a throw, but not for a press on a button", () => {
    const { root } = setup();
    const held: number[] = [];
    const press = (inside: boolean): void => {
      const e = Object.assign(new Event("pointerdown"), { button: 0, clientX: 1, clientY: 1 });
      Object.assign(e, { pointerId: inside ? 2 : 1 });
      Object.defineProperty(e, "target", {
        value: {
          closest: () => (inside ? {} : null),
          setPointerCapture: (id: number) => held.push(id),
        },
      });
      root.dispatchEvent(e);
    };
    press(false);
    press(true);
    expect(held).toEqual([1]);
  });
});
