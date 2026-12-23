import { describe, expect, it } from "vitest";
import { placeAimPoints } from "./aim-points";

/** The number's box at most: up to 42 wide and 13 high, in 720ths of the window height. */
function boxAt(x: number, y: number, width: number, height: number) {
  const at = placeAimPoints(x, y, width, height);
  const u = height / 720;
  return {
    left: at.left ? at.x - 42 * u : at.x,
    right: at.left ? at.x : at.x + 42 * u,
    top: at.y - 13 * u,
    bottom: at.y,
  };
}

describe("the number beside the aim", () => {
  it("sits up and to the right of the aim, clear of the reticle at rest, at any window size", () => {
    for (const [width, height] of [
      [1280, 720],
      [2560, 1440],
    ] as const) {
      const u = height / 720;
      const box = boxAt(width / 2, height / 2, width, height);
      expect(box.left - width / 2).toBeCloseTo(24 * u);
      expect(height / 2 - box.bottom).toBeCloseTo(13 * u);
      // The reticle's breath arc ends about 24 from its centre.
      expect(Math.hypot(24, 13)).toBeGreaterThan(24);
    }
  });

  it("never leaves the window, wherever the aim is", () => {
    for (const [width, height] of [
      [1280, 720],
      [480, 720],
      [3440, 1440],
    ] as const) {
      for (let i = 0; i <= 20; i++) {
        for (let j = 0; j <= 20; j++) {
          const box = boxAt((width * i) / 20, (height * j) / 20, width, height);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          expect(box.top).toBeGreaterThanOrEqual(0);
          expect(box.bottom).toBeLessThanOrEqual(height);
        }
      }
    }
  });
});
