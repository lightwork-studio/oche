import { waitBudget } from "./storage";

/**
 * How long everything stored as the page is left may wait for held files, in milliseconds.
 * Chromium gives a closing page 500 ms in all, and the writing itself takes some of it.
 */
export const LEAVE_WAIT_MS = 400;

/** What is stored as the page is left, the most important first. */
const ORDER = ["run", "profile", "settings"] as const;
export type LeaveKind = (typeof ORDER)[number];

/** Stores something. `leftMs` says how long it may still wait for held files. */
export type LeaveSave = (leftMs: () => number) => void;

interface LeaveEntry {
  readonly kind: LeaveKind;
  readonly save: LeaveSave;
}

interface LeavePage {
  entries: readonly LeaveEntry[];
  readonly listener: () => void;
}

const pages = new WeakMap<EventTarget, LeavePage>();

/**
 * Calls `save` as `page` is left (`pagehide`), until the returned function is called. It is the
 * last chance to store anything. The run goes first, then the profile and then the settings,
 * whichever asked first, and they share one budget of `LEAVE_WAIT_MS`.
 */
export function onLeave(page: EventTarget, kind: LeaveKind, save: LeaveSave): () => void {
  let known = pages.get(page);
  if (known === undefined) {
    const created: LeavePage = {
      entries: [],
      listener() {
        const leftMs = waitBudget(LEAVE_WAIT_MS);
        for (const now of ORDER) {
          for (const entry of created.entries) if (entry.kind === now) attempt(entry.save, leftMs);
        }
      },
    };
    known = created;
    pages.set(page, created);
    page.addEventListener("pagehide", created.listener);
  }
  const all = known;
  const entry: LeaveEntry = { kind, save };
  all.entries = [...all.entries, entry];
  return () => {
    all.entries = all.entries.filter((other) => other !== entry);
    if (all.entries.length > 0) return;
    page.removeEventListener("pagehide", all.listener);
    if (pages.get(page) === all) pages.delete(page);
  };
}

/** One that throws doesn't keep the rest from being stored. */
function attempt(save: LeaveSave, leftMs: () => number): void {
  try {
    save(leftMs);
  } catch (error) {
    console.error(error);
  }
}
