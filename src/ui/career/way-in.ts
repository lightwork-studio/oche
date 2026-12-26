import type { OnDemand } from "./on-demand";

/**
 * The way from the title into the career, whose code is a script of its own. It is loaded while the title
 * stands, so that a press mostly finds it there and goes in at once. A press that comes sooner waits for it,
 * unless the player does something else first. Then it still arrives, but takes nobody along.
 */
export interface WayIn {
  /** `failed` until the player tries again or leaves it. */
  readonly state: "ready" | "waiting" | "failed";
  /** Loads the career, if it isn't there yet. If that fails nobody hears of it until they want to go in. */
  ahead(): void;
  /** The player wants to go in. Pressing again while it waits changes nothing. */
  press(): void;
  /** The player does something else, or has read that it failed. Says whether there was anything to leave. */
  leave(): boolean;
}

export interface WayInOptions {
  /** The career's code. Left out, it is there already. */
  readonly code?: Pick<OnDemand<unknown>, "now" | "load"> | undefined;
  readonly go: () => void;
  readonly onChange: (state: WayIn["state"]) => void;
}

export function createWayIn({ code, go, onChange }: WayInOptions): WayIn {
  let state: WayIn["state"] = "ready";
  /** Counts the times somebody waited, so that what one of them waited for isn't taken for another's. */
  let waits = 0;
  const be = (next: WayIn["state"]): void => {
    if (next === state) return;
    state = next;
    onChange(state);
  };
  return {
    get state() {
      return state;
    },
    ahead() {
      if (code?.now === null) code.load().catch(() => {});
    },
    press() {
      if (state === "waiting") return;
      if (code === undefined || code.now !== null) {
        be("ready");
        go();
        return;
      }
      const wait = ++waits;
      const stillWaits = (): boolean => state === "waiting" && wait === waits;
      be("waiting");
      code.load().then(
        () => {
          if (!stillWaits()) return;
          be("ready");
          go();
        },
        (error: unknown) => {
          if (!stillWaits()) return;
          // The player is told what to do, and whoever looks into it what it was.
          console.error("oche: the career couldn't be loaded", error);
          be("failed");
        },
      );
    },
    leave() {
      const left = state !== "ready";
      be("ready");
      return left;
    },
  };
}
