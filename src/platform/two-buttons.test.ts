import { afterEach, describe, expect, it } from "vitest";
import { fakeMouse, pushPath } from "../testing/fake-mouse";
import { BINDINGS, useBindings } from "./bindings";
import { tableOf } from "./remap";

/**
 * A mouse with the breath on one button and the throw on the other. A browser says "down" for the first of a
 * mouse's buttons and "up" for the last. What the others do in between comes as moves.
 */
const LEFT = 0;
const RIGHT = 2;
const SCREEN = { width: 1920, height: 1080, lockAfterMs: 15 };

describe("the breath on the right button and the throw on the left", () => {
  afterEach(() => useBindings(BINDINGS));
  const player = (scheme: "click" | "flick") => {
    useBindings(tableOf({ breathe: { hand: "Mouse2" } }));
    const mouse = fakeMouse(SCREEN, scheme);
    mouse.pointer.point(0, 50);
    mouse.step();
    return mouse;
  };

  it("throws once for a click while the breath is held", () => {
    const { pointer, step } = player("click");
    pointer.down(RIGHT);
    expect(step()).toMatchObject({ breathe: true, throw: false });
    for (let dart = 0; dart < 3; dart++) {
      pointer.down(LEFT);
      expect(step()).toMatchObject({ breathe: true, throw: true });
      pointer.up(LEFT);
      expect(step()).toMatchObject({ breathe: true, throw: false });
    }
    pointer.up(RIGHT);
    expect(step()).toMatchObject({ breathe: false, throw: false });
  });

  it.each([
    ["the breath", [RIGHT, LEFT]],
    ["the throw", [LEFT, RIGHT]],
  ])("holds the breath for as long as its button is down when %s is let go first", (_, order) => {
    for (const pressed of [
      [LEFT, RIGHT],
      [RIGHT, LEFT],
    ]) {
      const { pointer, step, input } = player("click");
      for (const button of pressed) pointer.down(button);
      expect(step()).toMatchObject({ breathe: true, throw: true });
      expect(input.snapshot().buttons).toEqual([LEFT, RIGHT]);
      for (const button of order) {
        pointer.up(button);
        expect(step()).toMatchObject({
          breathe: input.snapshot().buttons.includes(RIGHT),
          throw: false,
        });
      }
      expect(input.snapshot().buttons).toEqual([]);
      expect(step().breathe).toBe(false);
    }
  });

  it.each([
    ["before", "in"],
    ["before", "after"],
    ["in", "in"],
    ["in", "after"],
  ])("throws a flick with the breath taken %s it and let go %s it", (taken, letGo) => {
    const { pointer, step, controls, now } = player("flick");
    if (taken === "before") pointer.down(RIGHT);
    pointer.down(LEFT);
    if (taken === "in") pointer.down(RIGHT);
    expect(controls.view.gripped).toBe(true);
    expect(step().breathe).toBe(true);
    const from = now() + 120;
    let last = { x: 0, y: 0 };
    for (const { x, y, atMs } of pushPath({ ms: 100, cm: 5 }, 800)) {
      pointer.move(x - last.x, last.y - y, from + atMs);
      last = { x, y };
    }
    expect(pointer.locked()).toBe(true);
    if (letGo === "in") pointer.up(RIGHT);
    expect(controls.view.gripped).toBe(true);
    pointer.up(LEFT);
    expect(controls.view.gripped).toBe(false);
    expect(step()).toMatchObject({ throw: true, breathe: letGo === "after" });
    expect(pointer.locked()).toBe(false);
    if (letGo === "after") pointer.up(RIGHT);
    expect(step()).toMatchObject({ throw: false, breathe: false });
  });

  /** Every order of pressing and letting go of both: small letters go up. */
  const ORDERS = ["LlRr", "LRlr", "LRrl", "RrLl", "RLrl", "RLlr"];
  const orders = ORDERS.flatMap((order) =>
    [0, 15, 200].flatMap((lockAfterMs) =>
      ["Mouse2", "Space"].map((breath) => ({ order, lockAfterMs, breath })),
    ),
  );

  it.each(orders)(
    "leaves nothing held after a flick, $order with the lock after $lockAfterMs ms and the breath on $breath",
    ({ order, lockAfterMs, breath }) => {
      useBindings(tableOf({ breathe: { hand: breath } }));
      const { pointer, step, controls, input } = fakeMouse({ ...SCREEN, lockAfterMs }, "flick");
      pointer.point(0, 50);
      step();
      const held = new Set<number>();
      for (const act of order) {
        const button = act.toUpperCase() === "L" ? LEFT : RIGHT;
        if (act === act.toUpperCase()) {
          held.add(button);
          pointer.down(button);
        } else {
          held.delete(button);
          pointer.up(button);
        }
        expect(input.snapshot().buttons, act).toEqual([...held].sort());
        expect(controls.view.gripped, act).toBe(held.has(LEFT));
        // The hand goes on, and the lock comes while it does.
        for (let i = 0; i < 6; i++) pointer.move(0, i % 2 === 0 ? -2 : 2);
        step();
        if (!controls.view.gripped) expect(pointer.locked(), act).toBe(false);
      }
      for (let i = 0; i < 20; i++) {
        step();
        pointer.move(0, i % 2 === 0 ? -2 : 2);
      }
      expect(input.snapshot().buttons).toEqual([]);
      expect(controls.view.gripped).toBe(false);
      expect(pointer.locked()).toBe(false);
      expect(step()).toMatchObject({ throw: false, breathe: false });
    },
  );
});
