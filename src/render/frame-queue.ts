/** How many frames may wait for the graphics card at once. */
export const MAX_QUEUED_FRAMES = 2;

/**
 * Keeps the frames waiting for the graphics card down to a few.
 *
 * With VSync, the browser holds the page back until the screen has taken a frame. Without it, the
 * page is asked for the next frame at once, however far behind the card is. On a card slower than
 * the page, the frames pile up, and every click and movement shows seconds late. So the loop asks
 * for room before it draws, and leaves the frame out when there is none.
 */
export interface FrameQueue {
  /** Whether another frame may be drawn now. */
  hasRoom(): boolean;
  /** Counts the frame just drawn, until the card has finished it. */
  drawn(): void;
}

export function createFrameQueue(gl: WebGL2RenderingContext): FrameQueue {
  /** A mark after each frame the card hasn't finished, oldest first. */
  let waiting: WebGLSync[] = [];
  return {
    hasRoom() {
      // A lost context never finishes anything.
      if (gl.isContextLost()) waiting = [];
      waiting = waiting.filter((mark) => {
        if (gl.getSyncParameter(mark, gl.SYNC_STATUS) !== gl.SIGNALED) return true;
        gl.deleteSync(mark);
        return false;
      });
      return waiting.length < MAX_QUEUED_FRAMES;
    },
    drawn() {
      const mark = gl.fenceSync(gl.SYNC_GPU_COMMANDS_COMPLETE, 0);
      if (mark !== null) waiting.push(mark);
      gl.flush();
    },
  };
}
