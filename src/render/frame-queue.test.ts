import { describe, expect, it } from "vitest";
import { createFrameQueue, MAX_QUEUED_FRAMES } from "./frame-queue";

/** A graphics card that finishes frames when the test says so. */
function card() {
  const made: { done: boolean }[] = [];
  const live = new Set<unknown>();
  const state = { lost: false };
  const gl = {
    SYNC_STATUS: 1,
    SIGNALED: 2,
    SYNC_GPU_COMMANDS_COMPLETE: 3,
    isContextLost: () => state.lost,
    fenceSync: () => {
      const mark = { done: false };
      made.push(mark);
      live.add(mark);
      return mark;
    },
    getSyncParameter: (mark: { done: boolean }) => (mark.done ? 2 : 0),
    deleteSync: (mark: unknown) => live.delete(mark),
    flush: () => {},
  };
  const finish = (): void => {
    const next = made.find((mark) => !mark.done);
    if (next !== undefined) next.done = true;
  };
  return { gl: gl as unknown as WebGL2RenderingContext, live, state, finish };
}

describe("the frame queue", () => {
  it("has room for a few frames, and for another each time the card finishes one", () => {
    const { gl, live, finish } = card();
    const queue = createFrameQueue(gl);
    for (let i = 0; i < MAX_QUEUED_FRAMES; i++) {
      expect(queue.hasRoom()).toBe(true);
      queue.drawn();
    }
    expect(queue.hasRoom()).toBe(false);
    finish();
    expect(queue.hasRoom()).toBe(true);
    queue.drawn();
    expect(queue.hasRoom()).toBe(false);
    // It keeps no marks of finished frames.
    expect(live.size).toBe(MAX_QUEUED_FRAMES);
  });

  it("doesn't wait for frames a lost card will never finish", () => {
    const { gl, state } = card();
    const queue = createFrameQueue(gl);
    for (let i = 0; i < MAX_QUEUED_FRAMES; i++) queue.drawn();
    state.lost = true;
    expect(queue.hasRoom()).toBe(true);
  });
});
