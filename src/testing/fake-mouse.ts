import { type Controls, createControls, type Scheme, type ThrowInput } from "../platform/controls";
import type { Sample } from "../platform/flick";
import { createPadTracker, type PadState } from "../platform/gamepad";
import { BUTTON_BITS, createInputTracker } from "../platform/input";

/**
 * A mouse on a screen, for tests outside a browser: the pointer stops at the screen's edges, and the page can
 * hold it as a browser's pointer lock does. The controls behind it are the game's own. The window fills the
 * screen, and a window height is 340 mm of the board, about as in the game.
 */
export interface FakeScreen {
  /** In pixels. */
  readonly width: number;
  readonly height: number;
  /** How long the pointer lock takes to come, or null for a browser that refuses it. */
  readonly lockAfterMs: number | null;
}

/** Board millimetres in a window height. */
export const MM_PER_HEIGHT = 340;
const STEP = 1000 / 60;

/** With `pad` a gamepad lies beside the mouse, and the controls go by whichever the test uses. */
export function fakeMouse(screen: FakeScreen, scheme: Scheme, pad: PadState | null = null) {
  const { width, height, lockAfterMs } = screen;
  let nowMs = 1000;
  let at = { x: width / 2, y: height / 2 };
  let lockAtMs: number | null = null;
  const doc = Object.assign(new EventTarget(), {
    pointerLockElement: null as unknown,
    exitPointerLock: () => {
      doc.pointerLockElement = null;
      lockAtMs = null;
      doc.dispatchEvent(new Event("pointerlockchange"));
    },
  });
  const root = Object.assign(new EventTarget(), {
    ownerDocument: doc,
    getBoundingClientRect: () => ({ left: 0, top: 0, width, height }),
    requestPointerLock: () => {
      if (lockAfterMs === null) return Promise.reject(new Error("refused"));
      lockAtMs = nowMs + lockAfterMs;
      return Promise.resolve();
    },
  });
  const win = new EventTarget();
  const input = createInputTracker(root as unknown as HTMLElement, win as unknown as Window);
  const pads = createPadTracker({ pads: () => [pad], active: () => true });
  const controls: Controls = createControls({
    input,
    pads,
    scheme: () => scheme,
    now: () => nowMs,
  });

  /** The mouse buttons held, as `PointerEvent.buttons` has them. */
  let held = 0;
  const send = (type: string, movementX = 0, movementY = 0, button = -1): void => {
    const event = Object.assign(new Event(type), {
      button,
      buttons: held,
      ...{ clientX: at.x, clientY: at.y, movementX, movementY },
    });
    Object.defineProperty(event, "timeStamp", { value: nowMs });
    (type === "pointerup" ? win : root).dispatchEvent(event);
  };
  const pointer = {
    /** Where the pointer is, in pixels. */
    at: () => at,
    locked: () => doc.pointerLockElement !== null,
    /** Presses a button. A browser says "down" for the first one only: the next are moves. */
    down(button = 0): void {
      const first = held === 0;
      held |= BUTTON_BITS[button] ?? 0;
      send(first ? "pointerdown" : "pointermove", 0, 0, button);
    },
    /** Lets a button go. A browser says "up" for the last one only. */
    up(button = 0): void {
      held &= ~(BUTTON_BITS[button] ?? 0);
      send(held === 0 ? "pointerup" : "pointermove", 0, 0, button);
    },
    /** Moves the hand by so many pixels, at `atMs`. */
    move(dx: number, dy: number, atMs = nowMs): void {
      nowMs = Math.max(nowMs, atMs);
      if (lockAtMs !== null && nowMs >= lockAtMs && !pointer.locked()) {
        doc.pointerLockElement = root;
        doc.dispatchEvent(new Event("pointerlockchange"));
      }
      if (pointer.locked()) {
        send("pointermove", dx, dy);
        return;
      }
      const before = at;
      at = {
        x: Math.min(width - 1, Math.max(0, at.x + dx)),
        y: Math.min(height - 1, Math.max(0, at.y + dy)),
      };
      send("pointermove", at.x - before.x, at.y - before.y);
    },
    /** Moves the pointer to a board point, as far as the pointer goes there. */
    point(x: number, y: number): void {
      const scale = height / MM_PER_HEIGHT;
      pointer.move(width / 2 + x * scale - at.x, height / 2 - y * scale - at.y);
    },
    /**
     * Grips, waits for `restMs`, pushes as `path` says, in pixels with +y up and milliseconds from its start,
     * and lets go.
     */
    push(path: readonly Sample[], restMs = 120): void {
      pointer.down();
      const from = nowMs + restMs;
      let last = { x: 0, y: 0 };
      for (const { x, y, atMs } of path) {
        pointer.move(x - last.x, last.y - y, from + atMs);
        last = { x, y };
      }
      pointer.up();
    },
  };
  let aim = { x: 0, y: 0 };
  /** Moves the hand by as much as the aim is off a board point, as a player who watches the aim does. */
  const aimAt = (x: number, y: number): void => {
    const scale = height / MM_PER_HEIGHT;
    const [dx, dy] = [Math.round((x - aim.x) * scale), Math.round((aim.y - y) * scale)];
    if (dx !== 0 || dy !== 0) pointer.move(dx, dy);
  };
  /** A step of the game, which takes whatever is thrown in it. */
  const step = (taken = true): ThrowInput => {
    nowMs += STEP;
    controls.poll();
    const hands = controls.step(STEP, {
      open: true,
      aim,
      toBoard: (p) => ({
        x: ((p.x - 0.5) * width * MM_PER_HEIGHT) / height,
        y: (0.5 - p.y) * MM_PER_HEIGHT,
      }),
    });
    if (taken) controls.answered();
    aim = hands.aim ?? aim;
    return hands;
  };
  return { controls, pointer, aimAt, step, doc, win, input, now: () => nowMs };
}

export interface HandPush {
  /** How long the whole push takes, in milliseconds. */
  readonly ms: number;
  readonly leanDeg?: number;
  /** How far the hand goes, in centimetres. */
  readonly cm: number;
}

/** The push of a hand, as a mouse of `dpi` says it every `everyMs`, in whole pixels with +y up. */
export function pushPath(push: HandPush, dpi: number, everyMs = 1): Sample[] {
  const lean = ((push.leanDeg ?? 0) * Math.PI) / 180;
  const length = (push.cm / 2.54) * dpi;
  const samples: Sample[] = [];
  for (let ms = everyMs; ms < push.ms + everyMs; ms += everyMs) {
    const t = Math.min(1, ms / push.ms);
    const far = length * t * t * (3 - 2 * t);
    samples.push({
      x: Math.round(far * Math.sin(lean)),
      y: Math.round(far * Math.cos(lean)),
      atMs: ms,
    });
  }
  return samples;
}
