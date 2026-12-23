import { afterEach, describe, expect, it } from "vitest";
import { BINDINGS, PAD, useBindings, useKeyLayout } from "./bindings";
import { createControls, SAID_MS, type Scheme, STICK_REACH } from "./controls";
import { createPadTracker, type PadState } from "./gamepad";
import { createInputTracker } from "./input";
import { tableOf } from "./remap";

const STEP = 1000 / 60;

/**
 * Controls with a mouse, a keyboard and a gamepad the test holds. The window is 200 by 100, and the board
 * point under a pointer is its place in the window, in hundredths from the middle, with +y up.
 */
function setup(scheme: Scheme = "click") {
  const root = Object.assign(new EventTarget(), {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 200, height: 100 }),
  });
  const win = new EventTarget();
  const input = createInputTracker(root as unknown as HTMLElement, win as unknown as Window);
  let nowMs = 0;
  const values = Array.from({ length: 17 }, () => 0);
  const axes = [0, 0, 0, 0];
  const page: { pad: boolean; scheme: Scheme; open: boolean } = { pad: false, scheme, open: true };
  const state: PadState = {
    id: "Test Pad",
    index: 0,
    connected: true,
    axes,
    get buttons() {
      return values.map((value) => ({ value, pressed: value > 0 }));
    },
  };
  const pads = createPadTracker({ pads: () => (page.pad ? [state] : []), active: () => true });
  const controls = createControls({ input, pads, scheme: () => page.scheme, now: () => nowMs });
  let aim = { x: 0, y: 0 };
  const step = () => {
    nowMs += STEP;
    controls.poll();
    const hands = controls.step(STEP, {
      open: page.open,
      aim,
      toBoard: (p) => ({ x: (p.x - 0.5) * 100, y: (0.5 - p.y) * 100 }),
    });
    aim = hands.aim ?? aim;
    return hands;
  };
  const pointer = (type: string, x: number, y: number, atMs = nowMs): void => {
    const event = Object.assign(new Event(type, { bubbles: true }), {
      button: type === "pointermove" ? -1 : 0,
      clientX: x,
      clientY: y,
    });
    Object.defineProperty(event, "timeStamp", { value: atMs });
    (type === "pointerup" ? win : root).dispatchEvent(event);
  };
  const key = (type: "keydown" | "keyup", code: string, atMs = nowMs): void => {
    const event = Object.assign(new Event(type), { code });
    Object.defineProperty(event, "timeStamp", { value: atMs });
    win.dispatchEvent(event);
  };
  /** Grips at `x`, `y` and pushes up by `length` pixels within `ms`, then lets go. */
  const flick = (x: number, y: number, ms = 100, length = 30, lean = 0): void => {
    pointer("pointermove", x, y);
    pointer("pointerdown", x, y);
    const from = nowMs;
    for (let i = 1; i <= 10; i++) {
      pointer("pointermove", x + (lean * i) / 10, y - (length * i) / 10, from + (ms * i) / 10);
    }
    pointer("pointerup", x + lean, y - length, from + ms + 5);
  };
  return { controls, step, pointer, key, flick, page, values, axes, aimNow: () => aim };
}

describe("throwing with a click", () => {
  it("throws once for each click, where the mouse points", () => {
    const { step, pointer } = setup();
    expect(step()).toMatchObject({ aim: null, throw: false, breathe: false });
    pointer("pointermove", 150, 25);
    expect(step().aim).toEqual({ x: 25, y: 25 });
    pointer("pointerdown", 150, 25);
    expect(step()).toMatchObject({ throw: true, push: { x: 0, y: 0 } });
    expect(step().throw).toBe(false);
    pointer("pointerup", 150, 25);
    expect(step().throw).toBe(false);
  });

  it("forgets a click while a screen waits", () => {
    const { step, pointer, page } = setup();
    page.open = false;
    pointer("pointerdown", 100, 50);
    expect(step().throw).toBe(false);
    page.open = true;
    expect(step().throw).toBe(false);
  });

  it("holds the breath with the key or the left trigger", () => {
    const { step, key, page, values } = setup();
    key("keydown", "Space");
    expect(step().breathe).toBe(true);
    key("keyup", "Space");
    expect(step().breathe).toBe(false);
    page.pad = true;
    values[PAD.leftTrigger] = 1;
    expect(step().breathe).toBe(true);
  });
});

describe("controls the player has moved", () => {
  afterEach(() => useBindings(BINDINGS));

  it("throw with a key and breathe with a mouse button", () => {
    useBindings(tableOf({ throw: { hand: "KeyF" }, breathe: { hand: "Mouse0" } }));
    const { step, key, pointer } = setup();
    step();
    key("keydown", "KeyF");
    expect(step().throw).toBe(true);
    pointer("pointerdown", 100, 50);
    expect(step()).toMatchObject({ throw: false, breathe: true });
    pointer("pointerup", 100, 50);
    expect(step().breathe).toBe(false);
  });

  it("flick with a key held down, as with the mouse button", () => {
    useBindings(tableOf({ throw: { hand: "KeyF" } }));
    const { step, key, pointer } = setup("flick");
    step();
    pointer("pointermove", 120, 60, 1000);
    key("keydown", "KeyF", 1000);
    for (let i = 1; i <= 10; i++) pointer("pointermove", 120, 60 - 3 * i, 1000 + 10 * i);
    key("keyup", "KeyF", 1105);
    expect(step().throw).toBe(true);
  });

  it("lose no press to the names of the keys, which the browser tells late", () => {
    const { step, page, values } = setup();
    page.pad = true;
    step();
    values[PAD.rightTrigger] = 1;
    useKeyLayout(new Map([["KeyQ", "a"]]));
    const { throw: thrown } = step();
    useKeyLayout(null);
    expect(thrown).toBe(true);
  });

  it("don't take a press for the button they had before", () => {
    const { step, controls, page, values } = setup();
    page.pad = true;
    const press = (button: number): void => {
      values[button] = 1;
      controls.poll();
      values[button] = 0;
      controls.poll();
    };
    for (let i = 0; i < 3; i++) press(PAD.west);
    step();
    controls.menu();
    useBindings(
      tableOf({ throw: { pad: PAD.west }, confirm: { pad: PAD.west }, reroll: { pad: 0 } }),
    );
    expect(step().throw).toBe(false);
    expect(controls.menu()).toEqual([]);
    press(PAD.west);
    // On a screen it selects, and doesn't also throw once the screen is gone.
    expect(controls.menu(true)).toEqual(["confirm"]);
    expect(step().throw).toBe(false);
    press(PAD.west);
    expect(step().throw).toBe(true);
  });

  it("hand the next button to whoever listens, and do nothing by it", () => {
    const { step, controls, page, values } = setup();
    page.pad = true;
    step();
    controls.menu();
    const heard: number[] = [];
    controls.listen((button) => heard.push(button));
    expect(controls.menu()).toEqual([]);
    values[PAD.down] = 1;
    controls.poll();
    expect(controls.menu()).toEqual([]);
    expect(heard).toEqual([PAD.down]);
    // Still held, it doesn't start to move the focus either.
    for (let i = 0; i < 60; i++) step();
    expect(controls.menu()).toEqual([]);
    values[PAD.down] = 0;
    step();
    controls.menu();
    values[PAD.down] = 1;
    step();
    expect(controls.menu()).toEqual(["down"]);
    expect(heard).toHaveLength(1);
  });
});

describe("throwing with a flick", () => {
  it("throws as the button is let go, with the aim where it was gripped", () => {
    const { step, pointer, controls } = setup("flick");
    step();
    pointer("pointermove", 120, 40);
    const gripped = { x: expect.closeTo(10), y: expect.closeTo(10) };
    expect(step().aim).toEqual(gripped);
    pointer("pointerdown", 120, 40, 100);
    expect(step().throw).toBe(false);
    expect(controls.view.gripped).toBe(true);
    for (let i = 1; i <= 10; i++) pointer("pointermove", 120, 40 - i * 3, 100 + i * 10);
    expect(step()).toMatchObject({ throw: false, aim: gripped });
    pointer("pointerup", 120, 10, 205);
    const { aim, throw: thrown, push } = step();
    expect(thrown).toBe(true);
    expect(aim).toEqual(gripped);
    expect(Math.hypot(push.x, push.y)).toBeCloseTo(0);
    expect(controls.view).toMatchObject({
      gripped: false,
      said: { speed: "clean", side: "clean" },
    });
    expect(step().throw).toBe(false);
  });

  it("sends the dart off by how the push went, and says so for a while", () => {
    const { step, flick, controls } = setup("flick");
    step();
    flick(100, 60, 600, 30, 15);
    const { push } = step();
    expect(push.x).toBeGreaterThan(20);
    expect(push.y).toBeLessThan(-50);
    expect(controls.view.said).toEqual({ speed: "soft", side: "right" });
    for (let ms = 0; ms < SAID_MS + STEP; ms += STEP) step();
    expect(controls.view.said).toBeNull();
  });

  it("leaves the aim where it was after the throw, and brings it back to the mouse as it moves", () => {
    const { step, flick, pointer } = setup("flick");
    step();
    flick(100, 60);
    // The mouse is 30 pixels higher now.
    for (let i = 0; i < 3; i++) expect(step().aim?.y).toBeCloseTo(-10);
    pointer("pointermove", 104, 30);
    const near = step().aim;
    expect(near?.x).toBeGreaterThan(1);
    expect(near?.y).toBeGreaterThan(-10);
    expect(near?.y).toBeLessThan(-8);
    for (let i = 0; i < 40; i++) {
      pointer("pointermove", 100 + (i % 2) * 8, 30);
      step();
    }
    expect(step().aim?.y).toBeCloseTo(20);
  });

  it("throws nothing for a click without a push, and says what is missing", () => {
    const { step, pointer, controls } = setup("flick");
    step();
    pointer("pointermove", 100, 50);
    pointer("pointerdown", 100, 50);
    pointer("pointerup", 100, 50);
    expect(step()).toMatchObject({ throw: false, pressed: true });
    expect(controls.view.said).toBe("short");
  });

  it("drops a push that a screen came up over", () => {
    const { step, pointer, page, controls } = setup("flick");
    step();
    pointer("pointermove", 100, 80);
    pointer("pointerdown", 100, 80, 100);
    step();
    page.open = false;
    step();
    for (let i = 1; i <= 10; i++) pointer("pointermove", 100, 80 - i * 3, 100 + i * 10);
    pointer("pointerup", 100, 50, 205);
    page.open = true;
    expect(step().throw).toBe(false);
    expect(controls.view).toMatchObject({ gripped: false, said: null });
    // And the aim is under the mouse, wherever the push took it.
    expect(step().aim?.y).toBeCloseTo(0);
  });

  it("throws with a push of the right stick, once until it comes back", () => {
    const { step, page, axes } = setup("flick");
    page.pad = true;
    const push = (...ups: number[]) =>
      ups.map((up) => {
        axes[3] = -up;
        return step();
      });
    expect(push(0, -0.6, -1, -1).some((h) => h.throw)).toBe(false);
    const [, , top] = push(-0.4, 0.4, 1);
    expect(top).toMatchObject({ throw: true, push: { x: 0, y: 0 } });
    expect(push(1, 0.9, 1, 0.95, 1).some((h) => h.throw)).toBe(false);
    // Let go, a stick springs back past its middle, which is no push.
    expect(push(0.2, 0, -1, 0, 0.1, 0).some((h) => h.throw)).toBe(false);
    expect(push(0.5, 1).filter((h) => h.throw)).toHaveLength(1);
    // A slow one drops.
    const slow = [0, 0, ...Array.from({ length: 41 }, (_, i) => i / 40)];
    const thrown = push(...slow).find((h) => h.throw);
    expect(thrown?.push.y).toBeLessThan(-20);
  });

  it("isn't thrown by the trigger, nor a click by the stick", () => {
    const { step, page, axes, values } = setup("flick");
    page.pad = true;
    values[PAD.rightTrigger] = 1;
    expect(step().throw).toBe(false);
    values[PAD.rightTrigger] = 0;
    page.scheme = "click";
    step();
    axes[3] = -1;
    expect([step(), step()].some((h) => h.throw)).toBe(false);
    values[PAD.rightTrigger] = 1;
    expect(step().throw).toBe(true);
  });
});

describe("the gamepad at the oche", () => {
  it("moves the aim on from where the mouse left it, faster the further the stick goes", () => {
    const { step, pointer, page, axes, controls } = setup();
    pointer("pointermove", 120, 40);
    step();
    page.pad = true;
    axes[0] = 1;
    const first = step().aim;
    expect(controls.device).toBe("gamepad");
    expect(first?.x).toBeGreaterThan(10);
    expect(first?.y).toBeCloseTo(10);
    const full = (step().aim?.x ?? 0) - (first?.x ?? 0);
    axes[0] = 0.5;
    const before = step().aim?.x ?? 0;
    const half = (step().aim?.x ?? 0) - before;
    expect(half).toBeGreaterThan(0);
    expect(half).toBeLessThan(full / 2);
    axes[0] = 0;
    const rest = step().aim;
    expect(step().aim).toEqual(rest);
    // It stops at the edge of the board.
    axes[0] = 1;
    for (let i = 0; i < 200; i++) step();
    const { x = 0, y = 0 } = step().aim ?? {};
    expect(Math.hypot(x, y)).toBeCloseTo(STICK_REACH);
    // The mouse takes the aim back as it moves.
    axes[0] = 0;
    step();
    pointer("pointermove", 100, 50);
    expect(step().aim).toEqual({ x: 0, y: 0 });
    expect(controls.device).toBe("mouse");
  });

  it("is what the prompts name while it was used last, and says when it is gone", () => {
    const { step, key, page, values, controls } = setup();
    page.pad = true;
    step();
    // A pad that only lies there changes nothing.
    expect(controls.device).toBe("mouse");
    values[PAD.south] = 1;
    step();
    expect(controls.device).toBe("gamepad");
    key("keydown", "KeyR");
    values[PAD.south] = 0;
    step();
    expect(controls.device).toBe("mouse");
    values[PAD.south] = 1;
    step();
    expect(controls.lost()).toBe(false);
    page.pad = false;
    step();
    expect([controls.device, controls.lost(), controls.lost()]).toEqual(["mouse", true, false]);
  });
});

describe("the gamepad in the menus", () => {
  it("says each press once, and repeats a direction that is held", () => {
    const { step, page, values, controls } = setup();
    page.pad = true;
    const look = () => {
      step();
      return controls.menu();
    };
    expect(look()).toEqual([]);
    values[PAD.south] = 1;
    expect(look()).toEqual(["confirm"]);
    expect(look()).toEqual([]);
    values[PAD.south] = 0;
    values[PAD.down] = 1;
    const second = Array.from({ length: 60 }, look).flat();
    // One at once, then after a moment some more.
    expect(second.length).toBeGreaterThan(3);
    expect(second.length).toBeLessThan(8);
    expect(new Set(second)).toEqual(new Set(["down"]));
    values[PAD.down] = 0;
    expect(look()).toEqual([]);
  });

  it("takes the left stick as a direction, the one it leans to the most", () => {
    const { step, page, axes, controls } = setup();
    page.pad = true;
    const at = (right: number, down: number) => {
      axes.splice(0, 2, right, down);
      step();
      return controls.menu();
    };
    expect(at(0.3, 0)).toEqual([]);
    expect(at(0.9, 0.3)).toEqual(["right"]);
    // It has to come back a good way before it counts again.
    expect([at(0.6, 0), at(0.95, 0)]).toEqual([[], []]);
    expect(at(0, 0)).toEqual([]);
    expect(at(0.2, 0.9)).toEqual(["down"]);
    expect(at(0.2, -0.9)).toEqual(["up"]);
  });
});
