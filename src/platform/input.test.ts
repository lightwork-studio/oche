import { describe, expect, it } from "vitest";
import { createInputTracker, NUDGE_PX, type PointerSample } from "./input";

function setup() {
  const root = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
  });
  const win = new EventTarget();
  const tracker = createInputTracker(root as unknown as HTMLElement, win as unknown as Window);
  let last = { x: 50, y: 50 };
  const pointer = (type: string, button: number, x = 50, y = 50): void => {
    const moved = { movementX: x - last.x, movementY: y - last.y };
    last = { x, y };
    root.dispatchEvent(
      Object.assign(new Event(type), { button, clientX: x, clientY: y, ...moved }),
    );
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
    const event = (type: string, up: number, button = -1, between: object[] = []) =>
      Object.assign(new Event(type), {
        button,
        buttons: type === "pointerup" ? 0 : 1,
        ...{ clientX: 50, clientY: 50, movementX: 0, movementY: -up },
        getCoalescedEvents: () => between,
      });
    root.dispatchEvent(event("pointerdown", 0, 0));
    root.dispatchEvent(
      event("pointermove", 30, -1, [
        { movementX: 0, movementY: -10, timeStamp: 7 },
        { movementX: 0, movementY: -20, timeStamp: 9 },
      ]),
    );
    // Parts that don't come to the whole can't be trusted.
    root.dispatchEvent(
      event("pointermove", 30, -1, [
        { movementX: 0, movementY: 0, timeStamp: 11 },
        { movementX: 0, movementY: 0, timeStamp: 12 },
      ]),
    );
    win.dispatchEvent(event("pointerup", 0, 0));
    expect(heard.map(({ type, code, dy }) => [type, code, dy])).toEqual([
      ["down", "Mouse0", 0],
      ["move", null, 0.1],
      ["move", null, 0.2],
      ["move", null, 0.3],
      ["up", "Mouse0", 0],
    ]);
    expect(heard.slice(1, 3).map((e) => e.atMs)).toEqual([7, 9]);
    stop?.();
    root.dispatchEvent(event("pointerdown", 0, 0));
    expect(heard).toHaveLength(5);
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
    // The hand on the mouse is still.
    expect(heard.slice(1).map(({ type, code, dx, dy }) => [type, code, dx, dy])).toEqual([
      ["down", "KeyF", 0, 0],
      ["up", "KeyF", 0, 0],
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

  it("counts real use only, not a move of the page under a still mouse or a nudge", () => {
    const { win, tracker, pointer } = setup();
    const used = () => [tracker.touches, tracker.moves];
    for (let i = 0; i < 5; i++) pointer("pointermove", -1, 50, 50);
    for (let i = 0; i < 5; i++) pointer("pointermove", -1, 50 + (i % 2) * 2, 50);
    expect(used()).toEqual([0, 0]);
    pointer("pointermove", -1, 50 + NUDGE_PX, 50);
    expect(used()).toEqual([0, 1]);
    win.dispatchEvent(Object.assign(new Event("keydown"), { code: "KeyA" }));
    pointer("pointerdown", 0, 50 + NUDGE_PX, 50);
    expect(used()).toEqual([2, 1]);
  });

  it("leaves a second button on a control to the control, and forgets one let go out of sight", () => {
    const { root, tracker } = setup();
    const send = (type: string, button: number, buttons: number, target?: object): void => {
      const e = Object.assign(new Event(type), { button, buttons, clientX: 1, clientY: 1 });
      Object.assign(e, { movementX: 0, movementY: 0 });
      if (target !== undefined) Object.defineProperty(e, "target", { value: target });
      root.dispatchEvent(e);
    };
    send("pointerdown", 2, 2);
    send("pointermove", 0, 3, { tagName: "BUTTON", closest: () => ({}) });
    expect(tracker.presses("Mouse0")).toBe(0);
    // Nor does the hold itself count as a press, once the pointer is off the control again.
    send("pointermove", -1, 3);
    expect(tracker.snapshot().buttons).toEqual([2]);
    send("pointermove", -1, 0);
    expect(tracker.snapshot().buttons).toEqual([]);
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
