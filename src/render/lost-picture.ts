/** How long the picture may be gone before the player is told to reload the page, in milliseconds. */
export const RELOAD_ADVICE_MS = 10_000;

/** The graphics card has lost the picture: `gone`, and `still-gone` after `RELOAD_ADVICE_MS`. */
export type LostPicture = "gone" | "still-gone";

export interface PictureWatch {
  /** Whether there is no picture now, or null while there is one. */
  lost(): LostPicture | null;
  dispose(): void;
}

/**
 * Watches whether the canvas has its picture, from the window (`events`): the canvas's events don't bubble,
 * but the window sees them on their way down. Without a picture nobody can play, so what listens holds the
 * game's pause meanwhile. It is real time that counts, since the game's stands still. A page that can't be
 * reloaded (`reloads`), the desktop game's, is only ever `gone`: its window ends the game by itself.
 */
export function watchPicture(
  events: EventTarget,
  reloads = true,
  now: () => number = () => performance.now(),
): PictureWatch {
  let lostAt: number | null = null;
  const onLost = (): void => {
    lostAt ??= now();
  };
  const onBack = (): void => {
    lostAt = null;
  };
  events.addEventListener("webglcontextlost", onLost, { capture: true });
  events.addEventListener("webglcontextrestored", onBack, { capture: true });
  return {
    lost() {
      if (lostAt === null) return null;
      return reloads && now() - lostAt >= RELOAD_ADVICE_MS ? "still-gone" : "gone";
    },
    dispose() {
      events.removeEventListener("webglcontextlost", onLost, { capture: true });
      events.removeEventListener("webglcontextrestored", onBack, { capture: true });
    },
  };
}
