import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { smokeOver } from "../core/play/cover";
import { TEXT_SIZES, type TextSize } from "../platform/settings";
import { aimPointsScale, aimPointsShown, GROWN, placeAimPoints } from "./aim-points";

/** The number's box at most: up to 42 wide and 13 high, in units of its scale. */
function boxAt(x: number, y: number, width: number, height: number, size: TextSize = "normal") {
  const at = placeAimPoints(x, y, width, height, size);
  const u = aimPointsScale(height, size);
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

  it.each(TEXT_SIZES)("never leaves the window, wherever the aim is, in %s text", (size) => {
    for (const [width, height] of [
      [1280, 720],
      [480, 720],
      [800, 600],
      [320, 240],
      [3440, 1440],
    ] as const) {
      for (let i = 0; i <= 20; i++) {
        for (let j = 0; j <= 20; j++) {
          const box = boxAt((width * i) / 20, (height * j) / 20, width, height, size);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(width);
          expect(box.top).toBeGreaterThanOrEqual(0);
          expect(box.bottom).toBeLessThanOrEqual(height);
        }
      }
    }
  });

  it("has text of 12 pixels or more in any window, and grows with it from 1280 by 720", () => {
    // The font is 13 units.
    for (const height of [240, 480, 600, 664]) expect(13 * aimPointsScale(height)).toBeCloseTo(12);
    expect(aimPointsScale(720)).toBe(1);
    expect(aimPointsScale(1440)).toBe(2);
    // The room to the aim grows with the text, so it stays clear of the reticle.
    const box = boxAt(400, 300, 800, 600);
    expect(box.left - 400).toBeCloseTo((24 * 12) / 13);
    expect(300 - box.bottom).toBeCloseTo(12);
  });

  it("grows with the player's text size like the kit's writing, away from the aim too", () => {
    const css = (file: string) => readFileSync(new URL(`../ui/${file}`, import.meta.url), "utf8");
    const xs = (text: string) => Number(/--kit-text-xs: calc\((\d+) \*/.exec(text)?.[1]);
    const larger = css("text-size.css");
    const kit = xs(css("kit.css"));
    expect(GROWN.normal).toBe(1);
    for (const size of ["large", "largest"] as const) {
      const from = larger.indexOf(`[data-text-size="${size}"] .hud {`);
      expect(GROWN[size]).toBeCloseTo(xs(larger.slice(from)) / kit);
      expect(aimPointsScale(720, size)).toBeCloseTo(GROWN[size]);
      const box = boxAt(640, 360, 1280, 720, size);
      expect(box.left - 640).toBeCloseTo(24 * GROWN[size]);
      expect(360 - box.bottom).toBeCloseTo(13 * GROWN[size]);
    }
  });

  it("fades as the smoke hides the aimed field, all through a pass over the board", () => {
    const aim = { x: 0, y: 103 };
    const strengths: number[] = [];
    for (let timeMs = 0; timeMs < 9000; timeMs += 50) {
      for (const smoke of [0.4, 1]) {
        const left = 1 - smokeOver(aim, smoke, timeMs);
        expect(aimPointsShown({ aim, timeMs }, { smoke }, 1)).toBeCloseTo(left);
        expect(aimPointsShown({ aim, timeMs }, { smoke }, 0.5)).toBeCloseTo(left / 2);
      }
      strengths.push(aimPointsShown({ aim, timeMs }, { smoke: 1 }, 1));
      expect(aimPointsShown({ aim, timeMs }, { smoke: 0 }, 1)).toBe(1);
    }
    expect(Math.max(...strengths), "clear while the smoke is away").toBe(1);
    expect(Math.min(...strengths), "gone in the thick of it").toBeLessThan(0.1);
  });
});
