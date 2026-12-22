/** The messages between the page's preload script and the main process. */
export const CHANNELS = {
  storageRead: "oche:storage-read",
  storageWrite: "oche:storage-write",
  displayGet: "oche:display-get",
  displaySet: "oche:display-set",
  /** Main to page: the display state after a change. */
  displayChanged: "oche:display-changed",
  quit: "oche:quit",
  /** The graphics driver crashed, and the picture didn't come back. */
  pictureGone: "oche:picture-gone",
} as const;

/** The answer to a message the page waits for. An error can't cross as one, so it goes as text. */
export type Reply<T> =
  { readonly ok: true; readonly value: T } | { readonly ok: false; readonly message: string };
