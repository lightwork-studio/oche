import { describe, expect, it } from "vitest";
import {
  BINDINGS,
  bindingsRevision,
  codeLabel,
  isKey,
  keyLabel,
  PAD,
  padKind,
  padLabel,
  pickOf,
  readKeyLayout,
  useBindings,
  useKeyLayout,
} from "./bindings";
import { createPadTracker, DEAD_ZONE, type PadState } from "./gamepad";
import { tableOf } from "./remap";

/** A pad that isn't there: the test holds its buttons. */
function fakePad(index = 0, id = "Test Pad", mapping = "standard") {
  const values = Array.from({ length: 17 }, () => 0);
  const axes = [0, 0, 0, 0];
  const state: PadState = {
    id,
    index,
    connected: true,
    mapping,
    axes,
    get buttons() {
      return values.map((value) => ({ value, pressed: value > 0 }));
    },
  };
  return { state, axes, values };
}

function setup(...pads: ReturnType<typeof fakePad>[]) {
  const page = { active: true, pads: pads.map((p) => p.state) as (PadState | null)[] };
  const tracker = createPadTracker({ pads: () => page.pads, active: () => page.active });
  return { page, tracker };
}

describe("the gamepad", () => {
  it("counts each press once, however often it is looked at", () => {
    const pad = fakePad();
    const { tracker } = setup(pad);
    tracker.poll();
    expect(tracker.presses("confirm")).toBe(0);
    pad.values[PAD.south] = 1;
    tracker.poll();
    tracker.poll();
    expect([tracker.presses("confirm"), tracker.held("confirm")]).toEqual([1, true]);
    pad.values[PAD.south] = 0;
    tracker.poll();
    pad.values[PAD.south] = 1;
    tracker.poll();
    expect(tracker.presses("confirm")).toBe(2);
  });

  it("takes a trigger once it is half way down, and lets go only further up", () => {
    const pad = fakePad();
    const { tracker } = setup(pad);
    const at = (value: number): number => {
      pad.values[PAD.rightTrigger] = value;
      tracker.poll();
      return tracker.presses("throw");
    };
    // A finger that rests on it, and one that trembles half way, throw once.
    expect([0.1, 0.45, 0.55, 0.45, 0.52, 0.3, 0.6].map(at)).toEqual([0, 0, 1, 1, 1, 1, 2]);
  });

  it("has a dead zone in the middle of a stick, and all the way to the rim after it", () => {
    const pad = fakePad();
    const { tracker } = setup(pad);
    const at = (right: number, down: number) => {
      pad.axes.splice(0, 2, right, down);
      tracker.poll();
      return tracker.stick("left");
    };
    expect(at(DEAD_ZONE * 0.9, 0)).toEqual({ x: 0, y: 0 });
    expect(at(0, -1)).toEqual({ x: 0, y: 1 });
    expect(at(0, 1)).toEqual({ x: 0, y: -1 });
    expect(at(DEAD_ZONE + 0.01, 0).x).toBeLessThan(0.02);
    // A worn stick that says more than it should goes no further than the rim.
    const { x, y } = at(1, -1);
    expect(Math.hypot(x, y)).toBeCloseTo(1);
    expect(at(Number.NaN, 0)).toEqual({ x: 0, y: 0 });
  });

  it("lets everything go while the page isn't in front, and as the pad goes", () => {
    const pad = fakePad();
    const { page, tracker } = setup(pad);
    pad.values[PAD.leftTrigger] = 1;
    pad.axes[0] = 1;
    tracker.poll();
    expect(tracker.held("breathe")).toBe(true);
    page.active = false;
    tracker.poll();
    expect([tracker.held("breathe"), tracker.stick("left").x, tracker.kind]).toEqual([
      false,
      0,
      "xbox",
    ]);
    page.active = true;
    page.pads = [null];
    tracker.poll();
    expect(tracker.kind).toBeNull();
  });

  it("follows the pad that was pressed last", () => {
    const one = fakePad(0, "One");
    const two = fakePad(1, "DualSense Wireless Controller");
    const { tracker } = setup(one, two);
    tracker.poll();
    expect(tracker.kind).toBe("xbox");
    two.values[PAD.south] = 1;
    tracker.poll();
    expect([tracker.kind, tracker.presses("confirm")]).toEqual(["playstation", 1]);
    two.values[PAD.south] = 0;
    tracker.poll();
    expect(tracker.kind).toBe("playstation");
  });

  it("tells a touch from a pad that only lies there", () => {
    const pad = fakePad();
    const { tracker } = setup(pad);
    pad.axes[0] = 0.08;
    for (let i = 0; i < 5; i++) tracker.poll();
    expect(tracker.touches).toBe(0);
    pad.axes[2] = 0.7;
    tracker.poll();
    tracker.poll();
    expect(tracker.touches).toBe(1);
  });

  it("leaves out a throttle, pedals and an old joystick, whatever they do", () => {
    const pedals = fakePad(0, "Pedals", "");
    pedals.axes.splice(0, 4, 0, -1, 0);
    const throttle = fakePad(1, "Throttle", "");
    throttle.axes.splice(0, 4, -1, -1, 0, 0);
    const { tracker } = setup(pedals, throttle);
    tracker.poll();
    throttle.axes.splice(0, 4, 0, 0, 0, 0);
    tracker.poll();
    throttle.axes.splice(0, 4, 1, 0, 0, 0);
    throttle.values[PAD.south] = 1;
    tracker.poll();
    expect([tracker.kind, tracker.touches, tracker.downs]).toEqual([null, 0, 0]);
    expect(tracker.stick("left")).toEqual({ x: 0, y: 0 });
  });

  it("finds the gamepad behind a throttle", () => {
    const throttle = fakePad(0, "Throttle", "");
    throttle.axes.splice(0, 2, -1, -1);
    const pad = fakePad(1, "DualSense Wireless Controller");
    const { tracker } = setup(throttle, pad);
    tracker.poll();
    expect([tracker.kind, tracker.touches]).toEqual(["playstation", 0]);
    pad.axes[0] = 1;
    tracker.poll();
    expect([tracker.stick("left").x, tracker.touches]).toEqual([1, 1]);
  });

  it("counts a stick only once it has been in its middle, each for itself", () => {
    const pad = fakePad();
    pad.axes.splice(0, 4, -1, -1, 0, 0);
    const { tracker } = setup(pad);
    tracker.poll();
    expect([tracker.stick("left"), tracker.touches]).toEqual([{ x: 0, y: 0 }, 0]);
    // The other stick and the buttons work meanwhile.
    pad.axes[3] = -1;
    pad.values[PAD.south] = 1;
    tracker.poll();
    expect([tracker.stick("right").y, tracker.presses("confirm")]).toEqual([1, 1]);
    // A worn stick rests a little off the middle, and that is at rest too.
    pad.axes.splice(0, 2, 0.2, 0.05);
    tracker.poll();
    pad.axes.splice(0, 2, 0, -1);
    tracker.poll();
    expect(tracker.stick("left")).toEqual({ x: 0, y: 1 });
  });

  it("knows a pad's sticks again after the page was behind, another pad's turn or a lost connection", () => {
    const one = fakePad(0, "One");
    const two = fakePad(1, "Two");
    const { page, tracker } = setup(one, two);
    tracker.poll();
    one.axes[0] = 1;
    page.active = false;
    tracker.poll();
    page.active = true;
    tracker.poll();
    expect(tracker.stick("left").x).toBe(1);
    // The second pad takes over with its stick already out.
    two.axes[0] = -1;
    tracker.poll();
    two.values[PAD.south] = 1;
    tracker.poll();
    expect(tracker.stick("left").x).toBe(-1);
    page.pads = [one.state, null];
    tracker.poll();
    page.pads = [one.state, two.state];
    two.values[PAD.south] = 0;
    tracker.poll();
    two.values[PAD.south] = 1;
    tracker.poll();
    expect([tracker.kind, tracker.stick("left").x]).toEqual(["xbox", -1]);
    // Another device in its place starts afresh.
    const three = fakePad(1, "Three");
    three.axes[0] = -1;
    three.values[PAD.south] = 1;
    page.pads = [null, three.state];
    tracker.poll();
    expect(tracker.stick("left").x).toBe(0);
  });
});

describe("the bindings", () => {
  it("name each control on every kind of pad", () => {
    expect(padKind("Xbox 360 Controller (XInput STANDARD GAMEPAD)")).toBe("xbox");
    expect(padKind("Wireless Controller (STANDARD GAMEPAD Vendor: 054c Product: 0ce6)")).toBe(
      "playstation",
    );
    expect(padKind("Pro Controller (STANDARD GAMEPAD Vendor: 057e Product: 2009)")).toBe(
      "nintendo",
    );
    for (const kind of ["xbox", "playstation", "nintendo"] as const) {
      for (const control of ["throw", "breathe", "confirm", "back", "pause", "reroll"] as const) {
        expect(padLabel(control, kind), `${control} on ${kind}`).not.toMatch(/^(Button.*)?$/);
      }
    }
    expect([padLabel("confirm", "xbox"), padLabel("confirm", "nintendo")]).toEqual(["A", "B"]);
    expect([keyLabel("breathe"), keyLabel("reroll")]).toEqual(["Space", "R"]);
  });

  it("have no button do two things at the same place", () => {
    // At the oche, then on a screen.
    for (const place of [
      ["throw", "breathe", "pause"],
      ["confirm", "back", "pause", "reroll", "onward", "pageLeft", "pageRight", "up", "down"],
    ] as const) {
      const buttons = place.flatMap((control) => [...BINDINGS[control].pad]);
      expect(new Set(buttons).size).toBe(buttons.length);
    }
  });

  it("have a name in words for every key a player can press, also one that is refused", () => {
    const codes = [
      ...["CapsLock", "NumLock", "ScrollLock", "PrintScreen", "ContextMenu", "IntlRo", "IntlYen"],
      ...["Shift", "Control", "Alt", "Meta"].flatMap((k) => [`${k}Left`, `${k}Right`]),
      ...["Backspace", "Delete", "Insert", "Home", "End", "PageUp", "PageDown", "Tab", "Enter"],
      ...["Escape", "Space", "ArrowUp", "NumpadEnter", "NumpadAdd", "NumpadDecimal", "Numpad7"],
      ...["Backquote", "Minus", "BracketLeft", "Backslash", "IntlBackslash", "Quote", "Slash"],
    ];
    for (const code of codes) expect(codeLabel(code), code).not.toMatch(/[a-z][A-Z]|Intl|^Meta/);
    expect(["CapsLock", "IntlRo", "IntlYen"].map(codeLabel)).toEqual(["Caps Lock", "Ro", "Yen"]);
  });

  it("say what is printed on the player's own keyboard, where the browser tells", async () => {
    const nav = (printed: Record<string, string>) =>
      ({
        keyboard: { getLayoutMap: async () => new Map(Object.entries(printed)) },
      }) as unknown as Navigator;
    expect(["KeyQ", "Semicolon", "Numpad4", "Digit0", "Mouse2", "F7"].map(codeLabel)).toEqual([
      "Q",
      ";",
      "Num 4",
      "0",
      "Right click",
      "F7",
    ]);
    await readKeyLayout(nav({ KeyQ: "a", KeyR: "r", Semicolon: "ß", Space: " " }));
    expect(["KeyQ", "Semicolon", "KeyZ", "Space"].map(codeLabel)).toEqual(["A", "ß", "Z", "Space"]);
    expect(keyLabel("reroll")).toBe("R");
    // A browser that doesn't tell changes nothing.
    await readKeyLayout({} as Navigator);
    expect(codeLabel("KeyQ")).toBe("A");
    useKeyLayout(null);
  });

  it("are the player's where they changed them, for the keys, the pad and what is printed", () => {
    const pad = fakePad();
    const { tracker } = setup(pad);
    const before = bindingsRevision();
    useBindings(tableOf({ reroll: { hand: "KeyE", pad: PAD.select }, back: { hand: "KeyQ" } }));
    expect(bindingsRevision()).toBeGreaterThan(before);
    expect([keyLabel("reroll"), padLabel("reroll", "xbox")]).toEqual(["E", "View"]);
    const key = (code: string) => ({ code });
    expect([isKey(key("KeyE"), "reroll"), isKey(key("KeyR"), "reroll")]).toEqual([true, false]);
    // Escape goes back whatever else does.
    expect([isKey(key("KeyQ"), "back"), isKey(key("Escape"), "back")]).toEqual([true, true]);
    pad.values[PAD.select] = 1;
    tracker.poll();
    expect([tracker.held("reroll"), tracker.presses("reroll")]).toEqual([true, 1]);
    // A letter typed into a field is the field's.
    const target = { tagName: "INPUT", type: "text" } as unknown as EventTarget;
    expect(isKey({ code: "KeyE", key: "e", target }, "reroll")).toBe(false);
    expect(isKey({ code: "Escape", key: "Escape", target }, "back")).toBe(true);
    useBindings(BINDINGS);
  });

  it("read the number keys, on the top row and the keypad", () => {
    expect(["Digit1", "Numpad9", "Digit0", "KeyA"].map(pickOf)).toEqual(["1", "9", null, null]);
  });
});
