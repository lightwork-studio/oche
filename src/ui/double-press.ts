/** How soon a second press is one of a double press, in milliseconds. It is as long as a screen's guard time. */
export const DOUBLE_PRESS_MS = 300;

/**
 * Says of every press on `what` whether it is the second of a double press: a double click, or a key or a
 * button pressed twice by accident. That one is to be ignored, and the next press counts again, however soon
 * it comes. So a player who presses on purpose is slowed down by one press at most.
 */
export function createDoublePress(now: () => number): (what: string) => boolean {
  let last: { readonly what: string; readonly at: number } | null = null;
  return (what) => {
    const at = now();
    const second = last !== null && last.what === what && at - last.at < DOUBLE_PRESS_MS;
    last = second ? null : { what, at };
    return second;
  };
}
