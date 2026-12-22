import { describe, expect, it } from "vitest";
import { assertEconomyTable, ECONOMY, type EconomyTable } from "./economy";

describe("the economy table", () => {
  it("passes its own checks, and can't be changed in place", () => {
    expect(() => assertEconomyTable(ECONOMY)).not.toThrow();
    expect(Object.isFrozen(ECONOMY.hit.gold)).toBe(true);
    expect(() => {
      (ECONOMY.crowd as { start: number }).start = 90;
    }).toThrow();
  });

  it("pays more for the harder beds", () => {
    const { gold } = ECONOMY.hit;
    expect(gold.miss).toBe(0);
    expect(gold.single).toBeLessThan(gold.double);
    expect(gold.double).toBeLessThan(gold.treble);
    expect(gold.treble).toBeLessThan(gold.bull);
    expect(gold["outer-bull"]).toBeLessThan(gold.bull);
  });

  it("lists every number out of range", () => {
    const broken: EconomyTable = {
      ...ECONOMY,
      hit: { ...ECONOMY.hit, gold: { ...ECONOMY.hit.gold, treble: -1 } },
      maximum: { ...ECONOMY.maximum, atLeast: 0 },
      checkout: { ...ECONOMY.checkout, goldPerPoint: Number.NaN },
      crowd: {
        ...ECONOMY.crowd,
        start: 120,
        full: 0.5,
        hit: { ...ECONOMY.crowd.hit, double: 2.5 },
      },
      streak: { ...ECONOMY.streak, cap: 1.5, step: Number.POSITIVE_INFINITY },
    };
    let message = "";
    try {
      assertEconomyTable(broken);
    } catch (error) {
      message = error instanceof Error ? error.message : String(error);
    }
    for (const problem of [
      "hit.gold.treble must be from 0",
      "maximum.atLeast must be from 1",
      "checkout.goldPerPoint must be a finite number",
      "crowd.start must be at most crowd.max",
      "crowd.full must be from 1",
      "crowd.hit.double must be a whole number",
      "streak.cap must be a whole number",
      "streak.step must be a finite number",
    ]) {
      expect(message).toContain(problem);
    }
  });
});
