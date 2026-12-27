/** The fewest frames that may wait for the graphics card at once, however slow it is. */
export const MIN_QUEUED_FRAMES = 2;
/**
 * The most frames that may wait for the graphics card at once, however fast it is. When the card
 * suddenly gets slow, for example because another program needs it, the frames that wait already
 * all have to be drawn first, and a click shows after them. So it is no more than a fast card needs
 * to draw well over the 500 frames a second of the fastest screens.
 */
export const MAX_QUEUED_FRAMES = 8;

/**
 * How long the waiting frames may take the card in all, in milliseconds. It has to be longer than
 * the page takes to hear of a finished frame, up to about 16 ms: on a fast card most of the frames
 * counted as waiting are finished already, and a shorter time would hold that card back.
 */
export const QUEUE_BUDGET_MS = 40;

/** How much one frame counts for in the running average of the time a frame takes. */
const WEIGHT = 1 / 8;
/** The limit moves only once it is off by more than this factor, so a small change leaves it be. */
const SLACK = 1.25;
/** The longest a frame counts for in it, so one long stop is forgotten within a second of play. */
const LONGEST_FRAME_MS = 100;

/**
 * Keeps the frames waiting for the graphics card down to a few.
 *
 * With VSync, the browser holds the page back until the screen has taken a frame. Without it, the
 * page is asked for the next frame at once, however far behind the card is. On a card slower than
 * the page, the frames pile up, and every click and movement shows seconds late. So the loop asks
 * for room before it draws, and leaves the frame out when there is none.
 *
 * How many frames may wait follows the card: as many as it finishes in `QUEUE_BUDGET_MS`. A card
 * that needs 2 ms for a frame gets all 8, one that needs 20 ms or more gets 2. The number settles
 * instead of swinging: a card never gets slower by having more frames waiting, and the number stays
 * until it is clearly off (`SLACK`).
 */
export interface FrameQueue {
  /** Whether another frame may be drawn now. */
  hasRoom(): boolean;
  /** Counts the frame just drawn, until the card has finished it. */
  drawn(): void;
  /** How many frames may wait now. */
  readonly limit: number;
}

/** A frame the card hasn't finished: the mark behind it, and when it was drawn. */
interface WaitingFrame {
  readonly mark: WebGLSync;
  readonly drawnAt: number;
}

/** `now` is the time in milliseconds, for tests that keep their own. */
export function createFrameQueue(
  gl: WebGL2RenderingContext,
  now: () => number = () => performance.now(),
): FrameQueue {
  /** Oldest first, the order the card finishes them in. */
  let waiting: WaitingFrame[] = [];
  /** When the card was last seen to have finished a frame. */
  let finishedAt = Number.NEGATIVE_INFINITY;
  /** How long the card takes for a frame, on average. The first frames have to prove it fast. */
  let frameMs = QUEUE_BUDGET_MS / MIN_QUEUED_FRAMES;
  let limit = MIN_QUEUED_FRAMES;

  /** How long the card has been at the oldest waiting frame, at most. */
  const busyMs = (at: number): number => {
    const oldest = waiting[0];
    return oldest === undefined ? 0 : at - Math.max(finishedAt, oldest.drawnAt);
  };
  /** Takes the finished frames off the list and learns from them how fast the card is. */
  const collect = (at: number): void => {
    // The marks from before a lost context mean nothing after it, and never read as finished.
    waiting = waiting.filter(({ mark }) => gl.isSync(mark));
    const next = waiting.findIndex(
      ({ mark }) => gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED,
    );
    const count = next === -1 ? waiting.length : next;
    if (count === 0) return;
    // The page hears of several at once, so the time is shared out between them.
    const each = Math.min(busyMs(at) / count, LONGEST_FRAME_MS);
    frameMs += (each - frameMs) * (1 - (1 - WEIGHT) ** count);
    for (const { mark } of waiting.splice(0, count)) gl.deleteSync(mark);
    finishedAt = at;
    const fits = QUEUE_BUDGET_MS / frameMs;
    if (fits < limit / SLACK || fits > limit * SLACK) {
      limit = Math.min(MAX_QUEUED_FRAMES, Math.max(MIN_QUEUED_FRAMES, Math.floor(fits)));
    }
  };

  return {
    get limit() {
      return limit;
    },
    hasRoom() {
      const at = now();
      collect(at);
      // A frame that takes this long already says that the card has become slow.
      const allowed = busyMs(at) > QUEUE_BUDGET_MS ? MIN_QUEUED_FRAMES : limit;
      return waiting.length < allowed;
    },
    drawn() {
      const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (mark !== null) waiting.push({ mark, drawnAt: now() });
      gl.flush();
    },
  };
}

/**
 * The queue of whichever canvas is on `root` now. A scene that takes another's place brings a graphics
 * context of its own, and the marks of the one before say nothing about it. A page without a canvas, such
 * as the career's office, has nothing to wait for.
 */
export function queueOnShow(root: Pick<HTMLElement, "querySelector">): FrameQueue {
  let canvas: HTMLCanvasElement | null = null;
  let queue: FrameQueue | null = null;
  const current = (): FrameQueue | null => {
    const now = root.querySelector("canvas");
    if (now === canvas) return queue;
    canvas = now;
    const gl = now?.getContext("webgl2") ?? null;
    queue = gl === null ? null : createFrameQueue(gl);
    return queue;
  };
  return {
    get limit() {
      return current()?.limit ?? MAX_QUEUED_FRAMES;
    },
    hasRoom: () => current()?.hasRoom() ?? true,
    drawn: () => current()?.drawn(),
  };
}

/** How often `whenDrawn` looks, in milliseconds. */
const LOOK_EVERY_MS = 4;

/** Settles once the graphics card has drawn everything the page asked of it so far. */
export async function whenDrawn(gl: WebGL2RenderingContext): Promise<void> {
  const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
  gl.flush();
  // Once the context is lost there is nothing left to draw, and its marks never read as finished.
  while (mark !== null && gl.isSync(mark)) {
    if (gl.getSyncParameter(mark, gl.SYNC_STATUS) === gl.SIGNALED) break;
    await new Promise((resolve) => setTimeout(resolve, LOOK_EVERY_MS));
  }
  gl.deleteSync(mark);
}
