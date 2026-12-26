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
  const page = { pad: false, scheme, open: true, takes: true };
  const state: PadState = {
    id: "Test Pad",
    index: 0,
    connected: true,
    mapping: "standard",
    axes,
    get buttons() {
      return values.map((value) => ({ value, pressed: value > 0 }));
    },
  };
  const pads = createPadTracker({ pads: () => (page.pad ? [state] : []), active: () => true });
  /** The controls of a scene on the page. */
  const scene = () => createControls({ input, pads, scheme: () => page.scheme, now: () => nowMs });
  const controls = scene();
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
    if (page.takes) controls.answered();
    return hands;
  };
  let last: { x: number; y: number } | null = null;
  let held = false;
  const pointer = (type: string, x: number, y: number, atMs = nowMs, target?: object): void => {
    if (type !== "pointermove") held = type === "pointerdown";
    const event = Object.assign(new Event(type, { bubbles: true }), {
      button: type === "pointermove" ? -1 : 0,
      buttons: held ? 1 : 0,
      clientX: x,
      clientY: y,
      movementX: x - (last?.x ?? x),
      movementY: y - (last?.y ?? y),
    });
    last = { x, y };
    Object.defineProperty(event, "timeStamp", { value: atMs });
    if (target !== undefined) Object.defineProperty(event, "target", { value: target });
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
  /** A gamepad at rest, before the player takes it up. */
  const plugIn = (): void => {
    page.pad = true;
    controls.poll();
  };
  return {
    controls,
    scene,
    step,
    plugIn,
    pointer,
    key,
    flick,
    page,
    values,
    axes,
    aimNow: () => aim,
  };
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

  it("forgets a press of either kind while the game is paused", () => {
    const { controls, step, pointer, page, values } = setup();
    page.pad = true;
    step();
    controls.rest();
    pointer("pointerdown", 100, 50);
    values[PAD.rightTrigger] = 1;
    controls.poll();
    controls.rest();
    expect(step().throw).toBe(false);
    // Nor does a flick begin in a pause.
    page.scheme = "flick";
    controls.rest();
    pointer("pointerdown", 100, 50);
    expect(controls.view.gripped).toBe(false);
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

  it("leaves the aim where it was after the throw, and brings it along as the mouse goes on", () => {
    const { step, flick, pointer } = setup("flick");
    step();
    flick(100, 60);
    // The mouse is 30 pixels higher now.
    for (let i = 0; i < 3; i++) expect(step().aim?.y).toBeCloseTo(-10);
    pointer("pointermove", 104, 30);
    expect(step().aim).toEqual({ x: expect.closeTo(2), y: expect.closeTo(-10) });
    // On and up, the aim follows a little faster than the mouse goes.
    pointer("pointermove", 104, 20);
    expect(step().aim?.y).toBeCloseTo(3.5);
    // The way back is the pointer's own until it has come to the aim.
    pointer("pointermove", 104, 30);
    expect(step().aim?.y).toBeCloseTo(3.5);
    pointer("pointermove", 104, 80);
    expect(step().aim?.y).toBeCloseTo(-30);
  });

  it("says how a flick went only when the game took it", () => {
    const { step, flick, page, controls } = setup("flick");
    step();
    // A dart is in the air, or it is the opponent's turn.
    page.takes = false;
    flick(100, 60);
    expect(step().throw).toBe(true);
    expect(controls.view.said).toBeNull();
    page.takes = true;
    flick(100, 60);
    step();
    expect(controls.view.said).toEqual({ speed: "clean", side: "clean" });
    // One that is lost doesn't take back what was said of the last.
    page.takes = false;
    flick(100, 60, 600);
    step();
    expect(controls.view.said).toEqual({ speed: "clean", side: "clean" });
  });

  it("isn't gripped by a press on a button of the page", () => {
    const { step, pointer, controls } = setup("flick");
    step();
    pointer("pointerdown", 100, 50, 0, { closest: () => ({}) });
    expect(controls.view.gripped).toBe(false);
    pointer("pointerup", 100, 50);
    step();
    expect(controls.view.said).toBeNull();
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

  it("throws nothing by a press that was for something else, until it is let go", () => {
    const { controls, step, pointer, flick, page } = setup("flick");
    // Presses only grip once the game has been going for a step.
    step();
    pointer("pointermove", 100, 50);
    pointer("pointerdown", 100, 50);
    expect(controls.view.gripped).toBe(true);
    expect(step().pressed).toBe(true);
    controls.spend();
    expect(controls.view.gripped).toBe(false);
    // Held on for long, pushed up and let go.
    for (let i = 0; i < 50; i++) step();
    for (let y = 48; y >= 10; y -= 4) pointer("pointermove", 100, y);
    pointer("pointerup", 100, 10);
    expect(step()).toMatchObject({ throw: false, pressed: false });
    expect(controls.view.said).toBeNull();
    // The next press is a grip again.
    flick(100, 50);
    expect(step().throw).toBe(true);
    // Neither is a push over that came in the same step.
    flick(100, 50);
    controls.spend();
    expect(step().throw).toBe(false);
    page.scheme = "click";
    pointer("pointerdown", 100, 50);
    expect(step().throw).toBe(true);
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

  it("goes by how far the stick is out, so a push that leans throws too, and to its side", () => {
    const { step, page, axes, controls } = setup("flick");
    page.pad = true;
    const push = (leanDeg: number) => {
      const lean = (leanDeg * Math.PI) / 180;
      const all = [0, 0.4, 0.8, 1, 0.5, 0].map((r) => {
        axes[2] = r * Math.sin(lean);
        axes[3] = -r * Math.cos(lean);
        return step();
      });
      return all.filter((h) => h.throw);
    };
    for (const lean of [0, 25, 40, 50, 58]) {
      const [right, ...more] = push(lean);
      expect(more, `${lean}°`).toEqual([]);
      expect(right?.push.x, `${lean}°`).toBeCloseTo(Math.min(90, Math.max(0, lean - 10) * 2.2), 0);
      expect(push(-lean)[0]?.push.x, `-${lean}°`).toBeCloseTo(-(right?.push.x ?? 0), 5);
    }
    // To the side or down it is no push.
    for (const lean of [75, 90, 180]) expect(push(lean), `${lean}°`).toEqual([]);
    expect(controls.view.said).not.toBe("short");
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
    const { step, plugIn, pointer, axes, controls } = setup();
    pointer("pointermove", 120, 40);
    step();
    plugIn();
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

  it("keeps the aim when the mouse is only nudged", () => {
    const { step, plugIn, pointer, axes, controls } = setup();
    pointer("pointermove", 120, 40);
    step();
    plugIn();
    axes[1] = -1;
    for (let i = 0; i < 10; i++) step();
    axes[1] = 0;
    const { aim } = step();
    for (let i = 1; i <= 3; i++) {
      pointer("pointermove", 120 + i, 40);
      expect(step().aim).toEqual(aim);
    }
    expect(controls.device).toBe("gamepad");
    // A move on purpose has it, also in small steps.
    for (let i = 1; i <= 4; i++) pointer("pointermove", 123 + i * 2, 40);
    expect(step().aim?.x).toBeCloseTo(15.5);
    expect(controls.device).toBe("mouse");
  });

  it("keeps the aim while a stick is out of its middle, unless the mouse is clicked", () => {
    const { step, plugIn, pointer, axes, controls } = setup();
    plugIn();
    axes[0] = 0.3;
    step();
    expect(controls.device).toBe("gamepad");
    for (let i = 1; i <= 20; i++) {
      pointer("pointermove", 100 + i * 4, 50);
      step();
    }
    expect(controls.device).toBe("gamepad");
    pointer("pointerdown", 180, 50);
    step();
    expect(controls.device).toBe("mouse");
    pointer("pointerup", 180, 50);
    // Let go and pushed again, a little is enough to have it back.
    axes[0] = 0;
    step();
    axes[0] = 0.3;
    step();
    expect(controls.device).toBe("gamepad");
  });

  it.each(["click", "flick"] as const)(
    "leaves the aim to the mouse with a stick stuck far out (%s)",
    (scheme) => {
      const { step, plugIn, pointer, flick, axes, controls } = setup(scheme);
      plugIn();
      axes[0] = 0.6;
      step();
      expect(controls.device).toBe("gamepad");
      const throwAt = (x: number) => {
        pointer("pointermove", x, 50);
        step();
        if (scheme === "flick") flick(x, 50);
        else pointer("pointerdown", x, 50);
        const hands = step();
        pointer("pointerup", x, 50);
        return hands;
      };
      const there = (x: number) => ({
        throw: true,
        aim: { x: expect.closeTo(x), y: expect.closeTo(0) },
      });
      // The first one takes the aim to the mouse, and from there on it only follows that.
      expect(throwAt(20)).toMatchObject(there(-40));
      for (let i = 0; i < 60; i++) expect(step().aim?.x).toBeCloseTo(-40);
      expect(controls.device).toBe("mouse");
      // Going further out, it isn't back in the middle either.
      axes[0] = 0.9;
      step();
      expect(throwAt(160)).toMatchObject(there(30));
      expect(controls.device).toBe("mouse");
      // Back in the middle and out again, the stick has the aim at once.
      axes[0] = 0;
      step();
      axes[0] = 0.9;
      const { aim } = step();
      expect(controls.device).toBe("gamepad");
      expect(aim?.x).toBeGreaterThan(30);
    },
  );

  it("stays quiet with a stick that rests at the edge of its dead zone", () => {
    const { step, pointer, page, axes, controls } = setup();
    page.pad = true;
    let flips = 0;
    for (let i = 0; i < 120; i++) {
      const before = controls.device;
      axes[0] = 0.18 + (i % 2 === 0 ? 0.005 : -0.005);
      pointer("pointermove", 60 + i, 50);
      step();
      if (controls.device !== before) flips++;
    }
    expect(flips).toBe(0);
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
    const { step, plugIn, axes, controls } = setup();
    plugIn();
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

describe("the next scene's controls", () => {
  it("take no press from the scene before for one of theirs", () => {
    const { controls, scene, plugIn, values } = setup();
    plugIn();
    const buttons = [PAD.south, PAD.east, PAD.start, PAD.down, PAD.rightTrigger];
    for (const value of [1, 0]) {
      for (const button of buttons) values[button] = value;
      controls.poll();
    }
    const next = scene();
    next.poll();
    expect(next.menu()).toEqual([]);
    const hands = next.step(STEP, { open: true, aim: { x: 0, y: 0 }, toBoard: () => null });
    expect(hands).toMatchObject({ throw: false, pressed: false });
    values[PAD.start] = 1;
    next.poll();
    expect(next.menu()).toEqual(["pause"]);
  });

  it("wait until a direction is let go that was held before them", () => {
    for (const by of ["button", "stick"] as const) {
      const { controls, scene, plugIn, values, axes, step } = setup();
      const hold = (down: boolean): void => {
        if (by === "button") values[PAD.down] = down ? 1 : 0;
        else axes[1] = down ? 0.9 : 0;
      };
      plugIn();
      hold(true);
      controls.poll();
      const next = scene();
      const look = () => {
        // Time goes on, and long enough for a repeat.
        step();
        next.poll();
        return next.menu();
      };
      expect(Array.from({ length: 60 }, look).flat()).toEqual([]);
      hold(false);
      expect(look()).toEqual([]);
      hold(true);
      expect(look()).toEqual(["down"]);
    }
  });

  it("go by what the player had in their hands last", () => {
    const { controls, scene, plugIn, values, pointer, page } = setup();
    expect(scene().device).toBe("mouse");
    plugIn();
    values[PAD.south] = 1;
    controls.poll();
    expect(scene().device).toBe("gamepad");
    pointer("pointerdown", 100, 50);
    controls.poll();
    expect(scene().device).toBe("mouse");
    values[PAD.south] = 0;
    controls.poll();
    values[PAD.south] = 1;
    controls.poll();
    // A pad that goes between two scenes is missed by the next one.
    const next = scene();
    page.pad = false;
    next.poll();
    expect(next.device).toBe("mouse");
    expect(next.lost()).toBe(true);
  });
});
