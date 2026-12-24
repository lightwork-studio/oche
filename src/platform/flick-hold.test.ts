import { describe, expect, it } from "vitest";
import { fakeMouse, type HandPush, pushPath } from "../testing/fake-mouse";

/**
 * The Flick controls with a pointer that stops at the edges of the screen: with the browser holding it for
 * the push, and without.
 */
const HELD = { width: 1920, height: 1080, lockAfterMs: 15 };
const REFUSED = { ...HELD, lockAfterMs: null };
const T20 = { x: 0, y: 103 };
/** 4 cm straight up in a tenth of a second. */
const PUSH = { ms: 100, cm: 4 };
const DPI = 800;

type Mouse = ReturnType<typeof fakeMouse>;

/** Points at the treble 20, or `y` millimetres over the middle, and steps once. */
function ready(screen: { [K in keyof typeof HELD]: number | null }, y = T20.y): Mouse {
  const mouse = fakeMouse({ ...HELD, lockAfterMs: screen.lockAfterMs }, "flick");
  mouse.pointer.point(T20.x, y);
  expect(mouse.step().aim?.y).toBeCloseTo(y, 0);
  return mouse;
}

/** Moves the hand back down by what `push` moved it up, in small steps, and says how the aim went. */
function comeBack(mouse: Mouse, push: HandPush, dpi: number): number[] {
  const all = (push.cm / 2.54) * dpi;
  return Array.from({ length: 20 }, () => {
    mouse.pointer.move(0, all / 20);
    return mouse.step().aim?.y ?? Number.NaN;
  });
}

describe("a flick with the pointer held", () => {
  it.each([800, 1600, 3200])("is clean at the edge of the screen too, at %i DPI", (dpi) => {
    const mouse = ready(HELD);
    mouse.pointer.push(pushPath(PUSH, dpi));
    expect(mouse.step()).toMatchObject({ throw: true });
    expect(mouse.controls.view.said).toEqual({ speed: "clean", side: "clean" });
    expect(mouse.pointer.locked()).toBe(false);
  });

  it("throws three darts from one aim, and the pointer is back in its place after each", () => {
    const mouse = ready(HELD);
    const { aim } = mouse.step();
    const place = mouse.pointer.at();
    for (let dart = 0; dart < 3; dart++) {
      mouse.pointer.push(pushPath(PUSH, 1600));
      expect(mouse.step(), `dart ${dart + 1}`).toMatchObject({ throw: true, aim });
      expect(mouse.pointer.at()).toEqual(place);
    }
    // And the aim goes with the mouse again, one to one.
    mouse.pointer.move(0, 108);
    expect(mouse.step().aim?.y).toBeCloseTo((aim?.y ?? 0) - 34, 5);
  });

  it("counts what the hand did before the pointer was held, once", () => {
    // It comes a third into the push, and everything before it is in the push as well.
    const { pointer, step, controls } = ready({ ...HELD, lockAfterMs: 45 }, -80);
    pointer.push(pushPath({ ...PUSH, leanDeg: 20 }, DPI), 10);
    const { push } = step();
    expect(controls.view.said).toEqual({ speed: "clean", side: "right" });
    expect(push.x).toBeCloseTo(22, 0);
  });

  it("can be too hard, unlike one the edge may have cut off", () => {
    const jerk = pushPath({ ms: 20, cm: 2 }, DPI);
    const held = ready(HELD);
    held.pointer.push(jerk);
    expect(held.step().push.y).toBeGreaterThan(5);
    const refused = ready(REFUSED);
    refused.pointer.push(jerk);
    expect(refused.step()).toMatchObject({ throw: true, push: { x: 0, y: 0 } });
  });

  it("ends without a throw when the browser takes the pointer away", () => {
    const mouse = ready(HELD);
    const { aim } = mouse.step();
    mouse.pointer.down();
    for (let i = 1; i <= 10; i++) mouse.pointer.move(0, -20, mouse.now() + 10);
    expect(mouse.pointer.locked()).toBe(true);
    mouse.doc.exitPointerLock();
    expect(mouse.controls.view.gripped).toBe(false);
    mouse.pointer.up();
    expect(mouse.step()).toMatchObject({ throw: false, aim });
    expect(mouse.controls.view.said).toBeNull();
    // The next one is as good as ever.
    mouse.pointer.push(pushPath(PUSH, DPI));
    expect(mouse.step().throw).toBe(true);
  });

  it("lets the pointer go when it only comes after the button is up", () => {
    const mouse = ready({ ...HELD, lockAfterMs: 500 });
    mouse.pointer.push(pushPath(PUSH, DPI));
    expect(mouse.step().throw).toBe(true);
    mouse.pointer.move(1, 0, mouse.now() + 1000);
    expect(mouse.pointer.locked()).toBe(false);
  });

  it("doesn't hold the pointer for a click", () => {
    const mouse = fakeMouse({ ...HELD, lockAfterMs: 0 }, "click");
    mouse.pointer.down();
    mouse.pointer.move(0, -10, mouse.now() + 50);
    expect(mouse.pointer.locked()).toBe(false);
    expect(mouse.step().throw).toBe(true);
  });
});

describe("the left and the right button together", () => {
  const [LEFT, RIGHT] = [0, 2];
  const ORDERS = [
    ["left, right, left up, right up", LEFT, LEFT],
    ["left, right, right up, left up", LEFT, RIGHT],
    ["right, left, left up, right up", RIGHT, LEFT],
    ["right, left, right up, left up", RIGHT, RIGHT],
  ] as const;
  const other = (button: number): number => (button === LEFT ? RIGHT : LEFT);
  const expectFree = (mouse: Mouse): void => {
    expect(mouse.pointer.locked()).toBe(false);
    expect(mouse.controls.view.gripped).toBe(false);
    expect(mouse.input.snapshot().buttons).toEqual([]);
  };

  it.each(ORDERS)("throw one flick, as the left one is let go: %s", (_, first, firstUp) => {
    const mouse = ready(HELD);
    const { pointer, controls, step } = mouse;
    pointer.down(first);
    pointer.down(other(first));
    expect(controls.view.gripped).toBe(true);
    const from = mouse.now();
    for (let i = 1; i <= 10; i++) pointer.move(0, -20, from + i * 10);
    expect(pointer.locked()).toBe(true);
    let thrown = 0;
    for (const button of [firstUp, other(firstUp)]) {
      pointer.up(button);
      const hands = step();
      expect(hands.throw).toBe(button === LEFT);
      expect(controls.view.gripped).toBe(button === RIGHT && firstUp === RIGHT);
      expect(pointer.locked()).toBe(controls.view.gripped);
      if (hands.throw) thrown++;
    }
    expect(thrown).toBe(1);
    expect(controls.view.said).toEqual({ speed: "clean", side: "clean" });
    expectFree(mouse);
  });

  it.each(ORDERS)(
    "throw one dart with a click, as the left one goes down: %s",
    (_, first, firstUp) => {
      const mouse = fakeMouse(HELD, "click");
      const thrown = [
        () => mouse.pointer.down(first),
        () => mouse.pointer.down(other(first)),
        () => mouse.pointer.up(firstUp),
        () => mouse.pointer.up(other(firstUp)),
      ].map((act) => {
        act();
        return mouse.step().throw;
      });
      expect(thrown).toEqual([first === LEFT, first === RIGHT, false, false]);
      expectFree(mouse);
    },
  );
});

describe("Escape while the dart is gripped", () => {
  const press = (mouse: Mouse): Event => {
    const e = Object.assign(new Event("keydown", { cancelable: true }), { code: "Escape" });
    mouse.win.dispatchEvent(e);
    return e;
  };

  it.each([["held", HELD] as const, ["not held", REFUSED] as const])(
    "takes the push back and does nothing else, with the pointer %s",
    (_, screen) => {
      const mouse = ready(screen);
      const heard: string[] = [];
      mouse.win.addEventListener("keydown", () => heard.push("page"));
      mouse.pointer.down();
      for (let i = 1; i <= 10; i++) mouse.pointer.move(0, -20, mouse.now() + 10);
      expect(press(mouse).defaultPrevented).toBe(true);
      expect(heard).toEqual([]);
      expect(mouse.pointer.locked()).toBe(false);
      mouse.pointer.up();
      const { throw: thrown, aim } = mouse.step();
      expect(thrown).toBe(false);
      expect(aim?.y).toBeCloseTo(T20.y, 0);
      // The next Escape is the page's.
      expect(press(mouse).defaultPrevented).toBe(false);
      expect(heard).toEqual(["page"]);
    },
  );

  it("does nothing else either when the browser let go of the pointer for it first", () => {
    const mouse = ready(HELD);
    mouse.pointer.down();
    mouse.pointer.move(0, -20, mouse.now() + 50);
    mouse.doc.exitPointerLock();
    expect(press(mouse).defaultPrevented).toBe(true);
    expect(press(mouse).defaultPrevented).toBe(false);
  });
});

describe("a flick where the browser doesn't hold the pointer", () => {
  it.each([800, 1600, 3200])("is never hard, however soon the edge stops it (%i DPI)", (dpi) => {
    const mouse = ready(REFUSED);
    mouse.pointer.push(pushPath(PUSH, dpi));
    expect(mouse.step()).toMatchObject({ throw: true, push: { x: 0, y: 0 } });
    expect(mouse.controls.view.said).toEqual({ speed: "clean", side: "clean" });
  });

  it("throws three darts from one aim when the hand comes back each time", () => {
    const mouse = ready(REFUSED);
    // It stays on the screen: past its edge nobody knows how far the hand went.
    const push = { ms: 100, cm: 1.2 };
    for (let dart = 0; dart < 3; dart++) {
      mouse.pointer.push(pushPath(push, 400));
      expect(mouse.step(), `dart ${dart + 1}`).toMatchObject({ throw: true });
      // The way back doesn't move the aim.
      for (const y of [mouse.step().aim?.y ?? 0, ...comeBack(mouse, push, 400)]) {
        expect(y).toBeCloseTo(T20.y, 0);
      }
    }
  });

  it("lets a hand that never came back throw again once it does, even from the edge", () => {
    const mouse = ready(REFUSED);
    let thrown = 0;
    for (let dart = 0; dart < 4; dart++) {
      mouse.pointer.push(pushPath(PUSH, DPI));
      const hands = mouse.step();
      if (hands.throw) thrown++;
      expect(hands.aim?.y).toBeCloseTo(T20.y, 0);
    }
    // At the top edge there is no room left for a push.
    expect(mouse.pointer.at().y).toBe(0);
    expect(thrown).toBeLessThan(4);
    // The player hears why, since they did push.
    expect(mouse.controls.view.said).toBe("edge");
    comeBack(mouse, { ms: 100, cm: 1.2 }, 400);
    mouse.pointer.push(pushPath(PUSH, 400));
    expect(mouse.step()).toMatchObject({ throw: true });
    // And the whole screen is in reach of the aim again.
    mouse.pointer.move(0, 1080);
    mouse.pointer.move(0, -1080);
    expect(mouse.step().aim?.y).toBeCloseTo(170, 0);
  });
});
