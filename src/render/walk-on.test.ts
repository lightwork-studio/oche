import { describe, expect, it } from "vitest";
import { chase, entranceAt, WALK_ON_CHEER_MS, WALK_ON_MS } from "./walk-on";

describe("a walk-on", () => {
  it("takes four to six seconds, and the lights come and go softly", () => {
    expect(WALK_ON_MS).toBeGreaterThanOrEqual(4000);
    expect(WALK_ON_MS).toBeLessThanOrEqual(6000);
    const share = (ms: number): number => entranceAt(ms, "#d49a35").share;
    expect(share(0)).toBe(0);
    expect(share(WALK_ON_MS)).toBe(0);
    expect(share(WALK_ON_MS / 2)).toBe(1);
    for (let ms = 0; ms < WALK_ON_MS; ms += 10) {
      expect(Math.abs(share(ms + 10) - share(ms))).toBeLessThan(0.03);
    }
    for (const ms of WALK_ON_CHEER_MS) expect(share(ms)).toBeGreaterThan(0);
  });

  it("has lamps that take turns and none that flashes", () => {
    for (let ms = 0; ms < WALK_ON_MS; ms += 10) {
      for (const lamp of [0, 1, 2, 3]) {
        const now = chase(ms, lamp, 4);
        expect(now).toBeGreaterThan(0.2);
        expect(now).toBeLessThanOrEqual(1);
        expect(Math.abs(chase(ms + 10, lamp, 4) - now)).toBeLessThan(0.03);
      }
    }
    expect(chase(0, 0, 4)).not.toBeCloseTo(chase(0, 1, 4), 1);
  });
});
