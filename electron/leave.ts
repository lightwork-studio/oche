/** The part of Electron's `app` that ending the game needs. */
export interface Leavable {
  whenReady(): Promise<void>;
  exit(code: number): void;
}

/**
 * Ends the game with `code`, once Chromium's main loop runs. Use it instead of `app.exit`, which is
 * only safe after that.
 *
 * Before the loop runs, `app.exit` ends the process on the spot, while other threads still start the
 * GPU process with what it has just torn down. On Windows some of those starts crash with 0xC0000005
 * (https://github.com/electron/electron/issues/55011). The loop starts right after the `ready` event,
 * so the event itself is too early as well. A timer set in it fires only from the running loop.
 */
export async function leave(app: Leavable, code: number): Promise<void> {
  await app.whenReady();
  setTimeout(() => app.exit(code), 0);
}
