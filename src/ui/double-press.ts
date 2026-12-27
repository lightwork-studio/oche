/** How soon a second press is one of a double press, in milliseconds. It is as long as a screen's guard time. */
export const DOUBLE_PRESS_MS = 300;

/** How far the pointer moves between two clicks at the same place, in pixels: a hand is never quite still. */
export const SAME_PLACE_PX = 12;

/** A click of the mouse. */
export interface Click {
  /** The `detail` of the event: how many clicks in a row the system takes it to be. */
  readonly count: number;
  readonly x: number;
  readonly y: number;
}

/**
 * Says of every press on `what` whether it is the second of a double press: a double click, or a key or a
 * button pressed twice by accident. That one is to be ignored, and the next press counts again, however soon
 * it comes. So a player who presses on purpose is slowed down by one press at most.
 *
 * **Clicks in a row belong to what the first of them was on.** What a press does can put something else under
 * the pointer: a card that goes lets the next one move up. No click at the same place counts on that, however
 * many there are, until the player has stopped for a moment or moved the pointer.
 */
export interface DoublePress {
  /**
   * For a press that says itself what it is on: with the mouse, or on a key of the thing's own. A key's press is
   * a second one only on the same thing. A `click` is one by the system's own double click too, which may be
   * slower, and on anything else at the same place.
   */
  again(what: string, click?: Click): boolean;
  /**
   * For a press of whatever has the focus. The first press may have moved that on, for example off an item that
   * is sold out now, so the second is one on anything.
   */
  againOnFocus(what: string): boolean;
  /**
   * Notes a press on `what` where each one counts, such as on a button that raises one thing step by step, and
   * says whether it is a second one of a press on something else, which doesn't.
   */
  strays(what: string, click: Click | "focus"): boolean;
  /**
   * Forgets the last press, so the next one is a first: the player has moved the focus since, so they mean what
   * they press, or the last one did nothing.
   */
  forget(): void;
}

export function createDoublePress(now: () => number): DoublePress {
  interface Press {
    readonly what: string;
    readonly at: number;
    readonly click?: Click | undefined;
    /** Whether it was a second one, so the next on the same thing counts. */
    readonly spent: boolean;
  }
  let last: Press | null = null;
  const soonAfter = (first: Press, at: number): boolean => at - first.at < DOUBLE_PRESS_MS;
  /** Whether `click` is on something else that has come to where `first` was clicked. */
  const slippedIn = (first: Press, what: string, at: number, click: Click | undefined): boolean =>
    first.what !== what &&
    click !== undefined &&
    first.click !== undefined &&
    Math.hypot(click.x - first.click.x, click.y - first.click.y) <= SAME_PLACE_PX &&
    (soonAfter(first, at) || click.count > 1);
  const again = (what: string, click?: Click): boolean => {
    const at = now();
    if (last !== null && slippedIn(last, what, at, click)) {
      // The clicks are still those on the first thing.
      last = { ...last, at };
      return true;
    }
    const second =
      last !== null &&
      last.what === what &&
      !last.spent &&
      (soonAfter(last, at) || click?.count === 2);
    last = { what, at, click, spent: second };
    return second;
  };
  const againOnFocus = (what: string): boolean => {
    const at = now();
    const second = last !== null && !last.spent && soonAfter(last, at);
    last = { what, at, spent: second };
    return second;
  };
  return {
    again,
    againOnFocus,
    strays(what, click) {
      // One on the same thing before it is no reason to ignore this one.
      if (last?.what === what) last = { ...last, spent: true };
      return click === "focus" ? againOnFocus(what) : again(what, click);
    },
    forget() {
      last = null;
    },
  };
}
