/** How soon a second press is one of a double press, in milliseconds. It is as long as a screen's guard time. */
export const DOUBLE_PRESS_MS = 300;

/**
 * Says of every press on `what` whether it is the second of a double press: a double click, or a key or a
 * button pressed twice by accident. That one is to be ignored, and the next press counts again, however soon
 * it comes. So a player who presses on purpose is slowed down by one press at most.
 */
export interface DoublePress {
  /**
   * For a press that says itself what it is on: with the mouse, or on a key of the thing's own. Only one on the
   * same thing is a second. `clicks` is a click's `detail`, by which the system's own double click counts too,
   * which may be slower.
   */
  again(what: string, clicks?: number): boolean;
  /**
   * For a press of whatever has the focus. The first press may have moved that on, for example off an item that
   * is sold out now, so the second is one on anything.
   */
  againOnFocus(what: string): boolean;
  /**
   * Forgets the last press, so the next one is a first: the player has moved the focus since, so they mean what
   * they press, or the last one did nothing.
   */
  forget(): void;
}

export function createDoublePress(now: () => number): DoublePress {
  let last: { readonly what: string; readonly at: number } | null = null;
  const press = (what: string, isSecond: (last: { what: string; soon: boolean }) => boolean) => {
    const at = now();
    const second =
      last !== null && isSecond({ what: last.what, soon: at - last.at < DOUBLE_PRESS_MS });
    last = second ? null : { what, at };
    return second;
  };
  return {
    again: (what, clicks = 0) =>
      press(what, (first) => first.what === what && (first.soon || clicks === 2)),
    againOnFocus: (what) => press(what, (first) => first.soon),
    forget() {
      last = null;
    },
  };
}
