import { bindingOf, mouseCode } from "./bindings";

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
  /** How often the mouse or the keyboard has been used: moved, or a button or key pressed. */
  readonly touches?: number;
  /**
   * Calls `listener` for everything the pointer does over the game, and wherever it goes while a button
   * that was pressed there is held. Every place a fast mouse was between two frames comes on its own.
   * A key goes down and up where the pointer is, so it can hold on to something as a button does.
   */
  onPointer?(listener: (event: PointerSample) => void): () => void;
  dispose(): void;
}

/** One thing the pointer did. */
export interface PointerSample {
  readonly type: "move" | "down" | "up" | "cancel";
  /** The mouse button or key that went down or up, by its name in the table. Null for a move. */
  readonly code: string | null;
  /** The place in window heights from the top left of the game, with +y up, so both axes measure alike. */
  readonly x: number;
  readonly y: number;
  /** When it happened, in the page's time, which may be a while before the game hears of it. */
  readonly atMs: number;
}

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
  /** Where the pointer was last, as the listeners measure it, for the keys. */
  let lastPlace = { x: 0, y: 0 };
  const tell = (type: PointerSample["type"], e: PointerEvent, code: string | null): void => {
    const { left, top, height } = root.getBoundingClientRect();
    const unit = height > 0 ? height : 1;
    lastPlace = { x: (e.clientX - left) / unit, y: -(e.clientY - top) / unit };
    const sample = { type, code, ...lastPlace, atMs: e.timeStamp };
    for (const listener of [...listeners]) listener(sample);
  };
  const tellKey = (type: "down" | "up", e: KeyboardEvent): void => {
    const sample = { type, code: e.code, ...lastPlace, atMs: e.timeStamp };
    for (const listener of [...listeners]) listener(sample);
  };

  const place = (e: PointerEvent): void => {
    const next = normalizePointer(e.clientX, e.clientY, root.getBoundingClientRect());
    // The browser also reports a move when only the page under a still pointer has changed.
    if (pointer === null || next.x !== pointer.x || next.y !== pointer.y) touches++;
    pointer = next;
  };
  const onPointerMove = (e: PointerEvent): void => {
    place(e);
    const all = e.getCoalescedEvents?.() ?? [];
    for (const one of all.length > 0 ? all : [e]) tell("move", one, null);
  };
  const onPointerDown = (e: PointerEvent): void => {
    place(e);
    touches++;
    buttons.add(e.button);
    count(mouseCode(e.button));
    // So a push out of the window is seen to its end. A control keeps its own way with the pointer: a
    // press that leaves a button before it is let go must not count. A made-up pointer can't be held.
    const target = e.target as Element | null;
    if (!target?.closest?.("button, input")) {
      try {
        target?.setPointerCapture?.(e.pointerId);
      } catch {}
    }
    tell("down", e, mouseCode(e.button));
  };
  const onPointerUp = (e: PointerEvent): void => {
    buttons.delete(e.button);
    tell("up", e, mouseCode(e.button));
  };
  const onPointerCancel = (e: PointerEvent): void => {
    buttons.clear();
    tell("cancel", e, null);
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
    const cancelled = { type: "cancel", code: null, x: 0, y: 0, atMs: 0 } as const;
    for (const listener of [...listeners]) listener(cancelled);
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
  target.addEventListener("pointerup", onPointerUp);
  target.addEventListener("pointercancel", onPointerCancel);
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
    onPointer(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    dispose() {
      for (const type of otherButtons) root.removeEventListener(type, onOtherButton);
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerdown", onPointerDown);
      target.removeEventListener("pointerup", onPointerUp);
      target.removeEventListener("pointercancel", onPointerCancel);
      listeners.clear();
      target.removeEventListener("keydown", onKeyDown);
      target.removeEventListener("keyup", onKeyUp);
      target.removeEventListener("blur", onBlur);
    },
  };
}
