import { describe, expect, it } from "vitest";
import {
  CALM_HEART,
  heartBeat,
  heartRate,
  heartSway,
  type Moment,
  PRESSURE_TABLE,
  pressureOf,
  QUIET_STAGE,
  stepHeart,
} from "./pressure";

const QUIET: Moment = {
  stage: QUIET_STAGE,
  decidingLeg: false,
  decidingSet: false,
  legDart: false,
  matchDart: false,
  mustHold: false,
};

describe("pressure", () => {
  it("is nothing in a back room, more with everything that is at stake, and 1 at most", () => {
    expect(pressureOf(QUIET)).toBe(0);
    for (const key of ["decidingLeg", "decidingSet", "legDart", "matchDart", "mustHold"] as const) {
      expect(pressureOf({ ...QUIET, [key]: true })).toBeCloseTo(PRESSURE_TABLE[key]);
    }
    const all: Moment = {
      stage: { crowd: 1, television: true, stake: 1 },
      decidingLeg: true,
      decidingSet: true,
      legDart: true,
      matchDart: true,
      mustHold: true,
    };
    expect(pressureOf(all)).toBe(1);
  });
});

describe("the heart", () => {
  it("follows the pressure, races, and settles again", () => {
    let heart = CALM_HEART;
    for (let i = 0; i < 60; i++) heart = stepHeart(heart, 0.9, true, 0, 50);
    expect(heart.level).toBeGreaterThan(0.85);
    expect(heart.closing).toBeGreaterThan(0.99);
    expect(heartRate(heart)).toBeGreaterThan(130);
    for (let i = 0; i < 120; i++) heart = stepHeart(heart, 0, false, 0, 50);
    expect(heartRate(heart)).toBeLessThan(66);
    expect(heartSway(CALM_HEART)).toBe(1);
  });

  it("beats without a jump, also from one beat to the next", () => {
    let before = heartBeat(0);
    let top = 0;
    for (let phase = 0.005; phase <= 1; phase += 0.005) {
      const now = heartBeat(phase % 1);
      expect(Math.abs(now - before)).toBeLessThan(0.08);
      expect(now).toBeGreaterThanOrEqual(0);
      top = Math.max(top, now);
      before = now;
    }
    expect(top).toBeGreaterThan(0.99);
    expect(Math.abs(heartBeat(0.9999) - heartBeat(0))).toBeLessThan(0.01);
  });

  it("keeps its phase within a beat however long the step", () => {
    const heart = stepHeart({ phase: 0.9, level: 1, closing: 0 }, 1, false, 0, 9000);
    expect(heart.phase).toBeGreaterThanOrEqual(0);
    expect(heart.phase).toBeLessThan(1);
  });
});
