/**
 * Holds the mouse pointer in place while a dart is gripped for a flick, with the browser's pointer lock. The
 * hand's movement still comes in, in the events' `movementX` and `movementY`, but no edge of the screen
 * stops it, and once the pointer is let go it is where it was before.
 *
 * The lock arrives a moment after it was asked for, and it may be refused, or taken away by the browser: by
 * Escape, or as the window loses the focus. Without it the pointer moves on as ever.
 */
export interface PointerHold {
  /** Asks for the pointer. Only works from a press, as the browser wants it. */
  take(): void;
  /** Lets the pointer go, or takes the wish for it back if it hasn't come yet. */
  leave(): void;
  readonly held: boolean;
  dispose(): void;
}

/** `onLost` is called when the pointer was held and somebody else than `leave` let it go. */
export function createPointerHold(element: HTMLElement, onLost: () => void): PointerHold {
  const doc: Document | undefined = element.ownerDocument;
  let wanted = false;
  let was = false;
  const isHeld = (): boolean => doc !== undefined && doc.pointerLockElement === element;
  const leave = (): void => {
    wanted = false;
    if (isHeld()) doc?.exitPointerLock();
  };
  const onChange = (): void => {
    const lost = was && !isHeld() && wanted;
    was = isHeld();
    // It came too late: the button is up again.
    if (was && !wanted) leave();
    if (!lost) return;
    wanted = false;
    onLost();
  };
  doc?.addEventListener("pointerlockchange", onChange);
  return {
    take() {
      wanted = true;
      try {
        // Refused, it says so in both ways, and the push goes on without it.
        const asked: Promise<void> | undefined = element.requestPointerLock?.();
        asked?.catch?.(() => {});
      } catch {}
    },
    leave,
    get held() {
      return isHeld();
    },
    dispose() {
      leave();
      doc?.removeEventListener("pointerlockchange", onChange);
    },
  };
}
