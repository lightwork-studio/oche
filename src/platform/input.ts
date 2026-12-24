import { bindingOf, isKey, mouseCode } from "./bindings";
import { createPointerHold } from "./pointer-hold";

/** The player's input at one moment, in a form that is safe to copy and compare. */
export interface InputSnapshot {
  /**
   * The last pointer position over the game, from 0,0 at the top left to 1,1 at the bottom
   * right, or null before the pointer has moved over it.
   */
  readonly pointer: { readonly x: number; readonly y: number } | null;
  /** Mouse buttons held down, as `PointerEvent.button` values, sorted. 0 is the primary button. */
  readonly buttons: readonly number[];
  /** Keys held down, as `KeyboardEvent.code` values, sorted. */
  readonly keys: readonly string[];
}

export interface InputTracker {
  snapshot(): InputSnapshot;
  /**
   * How many times a key or a mouse button, by its name in the table (`bindings.ts`), has been pressed over
   * the game since the tracker started. A game that remembers the last count sees every press, even one
   * let go between two steps. A key held down counts once, and one pressed on a control is the control's.
   */
  presses(code: string): number;
  /** How often a mouse button or a key has been pressed. */
  readonly touches?: number;
  /** How often the mouse has been moved on purpose: a few pixels in a short time, not a nudge. */
  readonly moves?: number;
  /**
   * Calls `listener` for everything the pointer does over the game, and wherever it goes while a button
   * that was pressed there is held. Every place a fast mouse was between two frames comes on its own.
   * A key goes down and up where the pointer is, so it can hold on to something as a button does.
   */
  onPointer?(listener: (event: PointerSample) => void): () => void;
  /**
   * Holds the pointer where it is until `letGo`, for a push that begins with this press: its movement
   * goes on without an edge to stop it, and the pointer is back in its place afterwards. Where the
   * browser refuses, the pointer just moves. Escape, and whatever else takes the pointer away, comes
   * as a `cancel`, and that Escape does nothing else.
   */
  hold?(): void;
  letGo?(): void;
  dispose(): void;
}

/** One thing the pointer did. */
export interface PointerSample {
  readonly type: "move" | "down" | "up" | "cancel";
  /** The mouse button or key that went down or up, by its name in the table. Null for a move. */
  readonly code: string | null;
  /** How far the hand moved since the one before, in window heights with +y up, so both axes measure alike. */
  readonly dx: number;
  readonly dy: number;
  /** Whether the pointer was held (`hold`), so that no edge can have stopped it. */
  readonly free: boolean;
  /** Whether it was on a button or a switch of the page. */
  readonly control: boolean;
  /** When it happened, in the page's time, which may be a while before the game hears of it. */
  readonly atMs: number;
}

/** How far the mouse has to go within how long to count as moved, in pixels and milliseconds. */
export const NUDGE_PX = 6;
export const NUDGE_MS = 250;
/** How long an Escape that the browser took the pointer away for may still be on its way, in milliseconds. */
const ESCAPE_MS = 250;

/** Converts a position in client pixels to the 0..1 range over `rect`. */
export function normalizePointer(
  clientX: number,
  clientY: number,
  rect: { left: number; top: number; width: number; height: number },
): { x: number; y: number } {
  return {
    x: rect.width > 0 ? (clientX - rect.left) / rect.width : 0,
    y: rect.height > 0 ? (clientY - rect.top) / rect.height : 0,
  };
}

/** The bit of each mouse button, by its `PointerEvent.button` value, in `PointerEvent.buttons`. */
export const BUTTON_BITS: Readonly<Record<number, number>> = { 0: 1, 1: 4, 2: 2, 3: 8, 4: 16 };

/** Whether `button` is down as of `event`. */
function isDown(event: PointerEvent, button: number): boolean {
  return (event.buttons & (BUTTON_BITS[button] ?? 0)) !== 0;
}

/** The keys that open a search in some browsers. */
const SEARCHES: ReadonlySet<string> = new Set(["Slash", "Quote"]);

/** Whether the player has something at the oche on a key or a mouse button. */
function inPlay(code: string): boolean {
  return bindingOf("throw").keys.includes(code) || bindingOf("breathe").keys.includes(code);
}

/**
 * Tracks pointer and keyboard state from DOM events: pointer events over `root`, keys on
 * `target`. Releasing focus clears held keys and buttons, so nothing sticks after an alt-tab.
 */
export function createInputTracker(root: HTMLElement, target: Window = window): InputTracker {
  let pointer: { x: number; y: number } | null = null;
  const buttons = new Set<number>();
  const keys = new Set<string>();
  const pressCounts = new Map<string, number>();
  const count = (code: string): void => {
    pressCounts.set(code, (pressCounts.get(code) ?? 0) + 1);
  };

  const listeners = new Set<(event: PointerSample) => void>();
  let touches = 0;
  let moves = 0;
  let nudge = { x: 0, y: 0, fromMs: Number.NEGATIVE_INFINITY };
  /** From `hold` to `letGo`, whether the browser gave the pointer or not. */
  let holding = false;
  let lostAtMs = Number.NEGATIVE_INFINITY;

  const tell = (type: PointerSample["type"], e: PointerEvent, code: string | null): void => {
    if (listeners.size === 0) return;
    // What went down or up within a move comes after it, in the same place.
    const still = type !== "move" && e.type === "pointermove";
    const { height } = root.getBoundingClientRect();
    const unit = height > 0 ? height : 1;
    const target = e.target as Element | null;
    const sample = {
      type,
      code,
      dx: still ? 0 : e.movementX / unit,
      dy: still ? 0 : (0 - e.movementY) / unit,
      free: held.held,
      control: target?.closest?.("button, input") != null,
      atMs: e.timeStamp,
    };
    for (const listener of [...listeners]) listener(sample);
  };
  const tellKey = (type: "down" | "up", e: KeyboardEvent): void => {
    const still = { dx: 0, dy: 0, free: held.held, control: false } as const;
    const sample = { type, code: e.code, ...still, atMs: e.timeStamp };
    for (const listener of [...listeners]) listener(sample);
  };
  /** Ends a push that can't go on. */
  const cancel = (): void => {
    holding = false;
    held.leave();
    const cancelled = { type: "cancel", code: null, dx: 0, dy: 0, atMs: 0 } as const;
    for (const listener of [...listeners]) listener({ ...cancelled, free: false, control: false });
  };
  const held = createPointerHold(root, () => {
    lostAtMs = performance.now();
    cancel();
  });

  const place = (e: PointerEvent): void => {
    // Held, the pointer stays in its place.
    if (held.held) return;
    pointer = normalizePointer(e.clientX, e.clientY, root.getBoundingClientRect());
  };
  const onPointerMove = (e: PointerEvent): void => {
    place(e);
    if (e.timeStamp - nudge.fromMs > NUDGE_MS) nudge = { x: 0, y: 0, fromMs: e.timeStamp };
    nudge = { ...nudge, x: nudge.x + e.movementX, y: nudge.y + e.movementY };
    if (Math.hypot(nudge.x, nudge.y) >= NUDGE_PX) {
      moves++;
      nudge = { x: 0, y: 0, fromMs: e.timeStamp };
    }
    const all = e.getCoalescedEvents?.() ?? [];
    // The parts of a move come to the whole, or they can't be told from each other.
    const off = (field: "movementX" | "movementY"): number =>
      Math.abs(all.reduce((sum, one) => sum + one[field], 0) - e[field]);
    const parts = all.length > 1 && off("movementX") < 1 && off("movementY") < 1 ? all : [e];
    for (const one of parts) tell("move", one, null);
    // While one button is down, the others go down and up in moves. One that goes down over a page's control
    // is the control's, as a first one is.
    release(e);
    const target = e.target as Element | null;
    const onGame = target === root || target?.tagName === "CANVAS";
    if (e.button >= 0 && isDown(e, e.button) && !buttons.has(e.button) && onGame) press(e);
  };
  const press = (e: PointerEvent): void => {
    touches++;
    buttons.add(e.button);
    count(mouseCode(e.button));
    tell("down", e, mouseCode(e.button));
  };
  /** Lets go of every button that isn't down any more. */
  const release = (e: PointerEvent): void => {
    for (const button of [...buttons]) {
      if (isDown(e, button)) continue;
      buttons.delete(button);
      tell("up", e, mouseCode(button));
    }
  };
  const onPointerDown = (e: PointerEvent): void => {
    place(e);
    release(e);
    // So a push out of the window is seen to its end. A control keeps its own way with the pointer: a
    // press that leaves a button before it is let go must not count. A made-up pointer can't be held.
    const target = e.target as Element | null;
    if (!target?.closest?.("button, input")) {
      try {
        target?.setPointerCapture?.(e.pointerId);
      } catch {}
    }
    press(e);
  };
  const onPointerCancel = (): void => {
    buttons.clear();
    cancel();
  };
  // On the way down, before anything else in the page hears of it: it takes the push back, and that's all.
  const onEscape = (e: KeyboardEvent): void => {
    if (!isKey(e, "pause")) return;
    if (!holding && performance.now() - lostAtMs > ESCAPE_MS) return;
    lostAtMs = Number.NEGATIVE_INFINITY;
    e.preventDefault();
    e.stopImmediatePropagation();
    if (holding) cancel();
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    touches++;
    keys.add(e.code);
    const target = e.target as Partial<Element> | null;
    const taken = e.defaultPrevented || target?.closest?.("button, input, select") != null;
    if (e.repeat || taken) return;
    if (SEARCHES.has(e.code) && inPlay(e.code)) e.preventDefault();
    count(e.code);
    tellKey("down", e);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys.delete(e.code);
    tellKey("up", e);
  };
  const onBlur = (): void => {
    keys.clear();
    buttons.clear();
    cancel();
  };

  // The browser has its own uses for the other mouse buttons: a menu, scrolling, a page back. Over the game
  // they are the player's to throw or breathe with.
  const onOtherButton = (e: MouseEvent): void => {
    if (e.button > 0 && inPlay(mouseCode(e.button))) e.preventDefault();
  };
  const otherButtons = ["mousedown", "mouseup", "auxclick", "contextmenu"] as const;
  for (const type of otherButtons) root.addEventListener(type, onOtherButton);

  root.addEventListener("pointermove", onPointerMove);
  root.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointerup", release);
  target.addEventListener("pointercancel", onPointerCancel);
  target.addEventListener("keydown", onEscape, { capture: true });
  target.addEventListener("keydown", onKeyDown);
  target.addEventListener("keyup", onKeyUp);
  target.addEventListener("blur", onBlur);

  return {
    snapshot() {
      return {
        pointer: pointer ? { ...pointer } : null,
        buttons: [...buttons].sort((a, b) => a - b),
        keys: [...keys].sort(),
      };
    },
    presses: (code) => pressCounts.get(code) ?? 0,
    get touches() {
      return touches;
    },
    get moves() {
      return moves;
    },
    hold() {
      holding = true;
      held.take();
    },
    letGo() {
      holding = false;
      held.leave();
    },
    onPointer(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      for (const type of otherButtons) root.removeEventListener(type, onOtherButton);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerdown", onPointerDown);
      target.removeEventListener("pointerup", release);
      target.removeEventListener("pointercancel", onPointerCancel);
      listeners.clear();
      held.dispose();
      target.removeEventListener("keydown", onEscape, { capture: true });
      target.removeEventListener("keydown", onKeyDown);
      target.removeEventListener("keyup", onKeyUp);
      target.removeEventListener("blur", onBlur);
    },
  };
}
