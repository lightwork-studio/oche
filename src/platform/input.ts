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
   * How many times `button` has been pressed over the game since the tracker started. A game that
   * remembers the last count sees every click, even one pressed and let go between two steps.
   */
  presses(button: number): number;
  dispose(): void;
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

/**
 * Tracks pointer and keyboard state from DOM events: pointer events over `root`, keys on
 * `target`. Releasing focus clears held keys and buttons, so nothing sticks after an alt-tab.
 */
export function createInputTracker(root: HTMLElement, target: Window = window): InputTracker {
  let pointer: { x: number; y: number } | null = null;
  const buttons = new Set<number>();
  const keys = new Set<string>();
  const pressCounts = new Map<number, number>();

  const onPointerMove = (e: PointerEvent): void => {
    pointer = normalizePointer(e.clientX, e.clientY, root.getBoundingClientRect());
  };
  const onPointerDown = (e: PointerEvent): void => {
    onPointerMove(e);
    buttons.add(e.button);
    pressCounts.set(e.button, (pressCounts.get(e.button) ?? 0) + 1);
  };
  const onPointerUp = (e: PointerEvent): void => {
    buttons.delete(e.button);
  };
  const onKeyDown = (e: KeyboardEvent): void => {
    keys.add(e.code);
  };
  const onKeyUp = (e: KeyboardEvent): void => {
    keys.delete(e.code);
  };
  const onBlur = (): void => {
    keys.clear();
    buttons.clear();
  };

  root.addEventListener("pointermove", onPointerMove);
  root.addEventListener("pointerdown", onPointerDown);
  target.addEventListener("pointerup", onPointerUp);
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
    presses(button) {
      return pressCounts.get(button) ?? 0;
    },
    dispose() {
      root.removeEventListener("pointermove", onPointerMove);
      root.removeEventListener("pointerdown", onPointerDown);
      target.removeEventListener("pointerup", onPointerUp);
      target.removeEventListener("keydown", onKeyDown);
      target.removeEventListener("keyup", onKeyUp);
      target.removeEventListener("blur", onBlur);
    },
  };
}
