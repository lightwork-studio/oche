import { describe, expect, it } from "vitest";
import { checkoutSolver } from "../ai/checkout";
import { createBoardGeometry } from "../board/geometry";
import type { Vec2 } from "../vec2";
import {
  coverOver,
  darkOver,
  lightCentre,
  MOST_DARK,
  MOST_SMOKE,
  smokeCentre,
  smokeOver,
} from "./cover";

const STEP = 1000 / 60;
/** Long enough for the smoke and the light to have been everywhere they go. */
const LONG = 6 * 60_000;
const NUMBERS_AT = 195;

/** Every number round the board and the middle of every bed. */
const POINTS: Vec2[] = [
  ...Array.from({ length: 20 }, (_, i) => ({
    x: NUMBERS_AT * Math.sin((i * Math.PI) / 10),
    y: NUMBERS_AT * Math.cos((i * Math.PI) / 10),
  })),
  ...checkoutSolver(createBoardGeometry()).targets.map((t) => t.aim),
];

/** The longest that `point` is hidden by more than `limit` in one go, and the shortest it is not. */
function windows(cover: (timeMs: number) => number, limit: number) {
  let hidden = 0;
  let clear = 0;
  let [longest, shortest] = [0, Number.POSITIVE_INFINITY];
  let started = false;
  for (let t = 0; t < LONG; t += 50) {
    if (cover(t) > limit) {
      // The first stretch started before the clock did.
      if (clear > 0 && started) shortest = Math.min(shortest, clear);
      if (clear > 0) started = true;
      clear = 0;
      hidden += 50;
      longest = Math.max(longest, hidden);
    } else {
      hidden = 0;
      clear += 50;
    }
  }
  return { longest, shortest };
}

describe("the smoke", () => {
  it("never hides a number or a bed for long: at its thickest it is clear again within 3 s", () => {
    for (const point of POINTS) {
      const { longest, shortest } = windows((t) => smokeOver(point, 1, t), 0.3);
      const where = `${point.x.toFixed(0)},${point.y.toFixed(0)}`;
      expect(longest, where).toBeLessThanOrEqual(3000);
      // Clear for longer than the shortest visit there is.
      expect(shortest, where).toBeGreaterThan(5000);
    }
  });

  it("does hide what it drifts over, and only as thick as the hazard makes it", () => {
    const at = { x: 0, y: 103 };
    const thickest = (smoke: number) =>
      Math.max(...Array.from({ length: 180 }, (_, i) => smokeOver(at, smoke, i * 50)));
    expect(thickest(1)).toBeCloseTo(MOST_SMOKE, 3);
    expect(thickest(0.4)).toBeCloseTo(0.4 * MOST_SMOKE, 3);
    expect(thickest(0)).toBe(0);
  });

  it("starts and ends each pass clear of the numbers, so its jump back is never seen", () => {
    for (const t of [0, 9000 - STEP, 9000, 18_000]) {
      expect(Math.abs(smokeCentre(t).x)).toBeGreaterThan(375);
      for (const point of POINTS) expect(smokeOver(point, 1, t)).toBe(0);
    }
  });
});

describe("the dark round the spotlight", () => {
  it("takes less than half the light, and lights every number again and again", () => {
    for (const point of POINTS) {
      const { longest } = windows((t) => darkOver(point, 1, t), 0.1);
      const where = `${point.x.toFixed(0)},${point.y.toFixed(0)}`;
      expect(longest, where).toBeLessThan(45_000);
      for (let t = 0; t < LONG; t += 500) {
        expect(darkOver(point, 1, t)).toBeLessThanOrEqual(MOST_DARK);
      }
    }
  });

  it("leaves the middle of its pool in full light", () => {
    for (let t = 0; t < 60_000; t += 700) expect(darkOver(lightCentre(t), 1, t)).toBe(0);
  });
});

describe("the cover", () => {
  it("adds the smoke and the dark up without hiding anything whole", () => {
    let most = 0;
    for (const point of POINTS) {
      for (let t = 0; t < 60_000; t += 100) {
        const all = coverOver(point, { smoke: 1, dark: 1 }, t);
        const [smoke, dark] = [smokeOver(point, 1, t), darkOver(point, 1, t)];
        expect(all).toBeCloseTo(smoke + dark - smoke * dark, 12);
        expect(all).toBeGreaterThanOrEqual(Math.max(smoke, dark) - 1e-12);
        most = Math.max(most, all);
      }
    }
    expect(most).toBeLessThan(0.98);
    expect(coverOver({ x: 0, y: 0 }, { smoke: 0, dark: 0 }, 1234)).toBe(0);
  });

  it("comes and goes far too slowly to flash", () => {
    // A flash is a change of a tenth of full light and back. In no second is there more than one.
    for (const point of POINTS) {
      const light = (t: number) => 1 - coverOver(point, { smoke: 1, dark: 1 }, t);
      const turns: number[] = [];
      let [extreme, rising] = [light(0), false];
      for (let t = 0; t < 120_000; t += 50) {
        const now = light(t);
        if (rising ? now > extreme : now < extreme) extreme = now;
        else if (Math.abs(now - extreme) >= 0.1) {
          turns.push(t);
          rising = !rising;
          extreme = now;
        }
      }
      for (let i = 2; i < turns.length; i++) {
        expect((turns[i] ?? 0) - (turns[i - 2] ?? 0)).toBeGreaterThan(1000);
      }
    }
  });
});
