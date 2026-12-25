/** How long the game has to run well for a crash of its page to be forgotten, in milliseconds. */
export const FORGET_CRASH_MS = 10 * 60_000;

/**
 * Says of each crash of the page whether the page may start over. It may once. After another crash soon
 * after that, it would most likely crash again and again, so the game ends instead. A crash that the game has
 * run on from for `FORGET_CRASH_MS` says nothing about the next one. `now` is the time in milliseconds.
 */
export function createCrashes(now: () => number = () => performance.now()): () => boolean {
  let last: number | null = null;
  return () => {
    const at = now();
    const again = last === null || at - last >= FORGET_CRASH_MS;
    last = at;
    return again;
  };
}
