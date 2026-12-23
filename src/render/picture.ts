/**
 * What the canvas shows now, so a frame that would only draw the same picture again can be left out.
 * The browser keeps the last picture on screen until the next one.
 *
 * The game moves in fixed steps (`loop.ts`), so nothing new is there to draw while it is paused, and
 * on most frames of a display faster than 60 Hz. The loop can still ask for the same picture again.
 */
export interface Picture {
  /**
   * Whether the picture made from `parts` has to be drawn: when any of them is another value than
   * the last time, or the picture was lost. It then counts as drawn. Always ask with the same parts
   * in the same order.
   */
  needs(...parts: readonly unknown[]): boolean;
  /** Says that what was drawn is gone or no longer fits: the canvas has another size, say. */
  lose(): void;
}

export function createPicture(): Picture {
  let shown: readonly unknown[] | null = null;
  return {
    needs(...parts) {
      const last = shown;
      if (last !== null && parts.every((part, i) => Object.is(part, last[i]))) return false;
      shown = parts;
      return true;
    },
    lose() {
      shown = null;
    },
  };
}
