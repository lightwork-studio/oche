/**
 * How long the picture may stay gone while the window is on show, in milliseconds. After a crash of
 * the graphics driver Chromium tries once a second to bring it back.
 */
export const PICTURE_WAIT_MS = 8_000;

/**
 * Watches the game's picture, and calls `gone` once it was lost and didn't come back in
 * `PICTURE_WAIT_MS`. The game draws again by itself when it does. But after the third crash within
 * a few minutes Chromium gives up on WebGL, and the last picture would stay on show for good.
 *
 * Only time on show counts, because Chromium may leave a hidden page without its picture.
 */
export function watchPicture(page: Window, gone: () => void): void {
  let lost: Element | null = null;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const wait = (): void => {
    clearTimeout(timer);
    if (lost === null || page.document.visibilityState === "hidden") return;
    timer = setTimeout(() => {
      // A canvas that was taken off the page has nothing to show.
      if (lost?.isConnected) gone();
    }, PICTURE_WAIT_MS);
  };
  // These events don't bubble, but the window sees them on their way down.
  const capture = { capture: true };
  page.addEventListener(
    "webglcontextlost",
    (event) => {
      lost = event.target as Element;
      wait();
    },
    capture,
  );
  page.addEventListener(
    "webglcontextrestored",
    () => {
      lost = null;
      wait();
    },
    capture,
  );
  page.document.addEventListener("visibilitychange", wait);
}
