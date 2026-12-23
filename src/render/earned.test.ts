import { describe, expect, it } from "vitest";
import type { EarnedNow } from "../core/meta/track";
import { createEarnedQueue, EARNED_AT_ONCE, EARNED_GAP_MS, EARNED_MS } from "./earned";

const feat = (id: string): EarnedNow => ({ kind: "achievement", id });
const STEP = 1000 / 60;

describe("the notes of what was just earned", () => {
  it("come one by one, a few at a time, each for its moment, and lose none", () => {
    const queue = createEarnedQueue();
    const all = ["a", "b", "c", "d", "e"];
    queue.add(all.map(feat));
    expect(queue.list).toEqual([]);
    const onShow = new Map<string, { from: number; to: number }>();
    let most = 0;
    for (let t = 0; t < 4 * EARNED_MS; t += STEP) {
      queue.step(STEP);
      most = Math.max(most, queue.list.length);
      for (const { id } of queue.list) {
        onShow.set(id, { from: onShow.get(id)?.from ?? t, to: t });
      }
    }
    expect([...onShow.keys()]).toEqual(all);
    expect(most).toBe(EARNED_AT_ONCE);
    expect(queue).toMatchObject({ list: [], shown: all.length });
    const times = [...onShow.values()];
    for (const { from, to } of times) {
      expect(to - from).toBeGreaterThan(EARNED_MS - 3 * STEP);
      expect(to - from).toBeLessThan(EARNED_MS + STEP);
    }
    // Each has its own moment to come up, and its own sound.
    times.slice(1).forEach(({ from }, i) => {
      expect(from - (times[i]?.from ?? 0)).toBeGreaterThanOrEqual(EARNED_GAP_MS - STEP);
    });
  });

  it("wait while no time passes, such as in the shop", () => {
    const queue = createEarnedQueue();
    queue.add([feat("a")]);
    queue.step(STEP);
    const before = queue.list;
    expect(before).toEqual([{ kind: "achievement", id: "a", key: 1 }]);
    // The same list until something changes, so the HUD has nothing to draw again.
    queue.step(STEP);
    expect(queue.list).toBe(before);
    queue.add([feat("b")]);
    expect(queue.list).toBe(before);
  });

  it("can be cleared, the ones that wait too, and go on counting", () => {
    const queue = createEarnedQueue();
    queue.add([feat("a"), feat("b")]);
    queue.step(STEP);
    queue.clear();
    queue.step(EARNED_GAP_MS);
    expect(queue).toMatchObject({ list: [], shown: 1 });
    queue.add([{ kind: "unlock", id: "a" }]);
    queue.step(EARNED_GAP_MS);
    expect(queue.list).toEqual([{ kind: "unlock", id: "a", key: 2 }]);
  });
});
