import { describe, expect, it } from "vitest";
import { evenAttributes, overallOf } from "../player/attributes";
import { expectedOf } from "../player/form";
import { GEAR_PARTS } from "../types";
import { taxOn } from "./money";
import { FIRST_BELONGINGS, GEAR, withGear } from "./shop";

describe("the darts in hand", () => {
  it("are a trade, never plainly better: what one part gives, it takes elsewhere", () => {
    for (const gear of GEAR) {
      const { brings } = gear;
      const values = Object.values(brings);
      if (gear.price === 0) expect(values).toEqual([]);
      else {
        expect(Math.max(...values)).toBeGreaterThan(0);
        expect(Math.min(...values)).toBeLessThan(0);
        // In the average it comes out within a tenth of a point.
        const even = evenAttributes(50);
        const worn = { ...FIRST_BELONGINGS.gear, [gear.part]: gear.id };
        const now = expectedOf(withGear(even, { gear: worn })).average;
        expect(Math.abs(now - expectedOf(even).average)).toBeLessThan(0.1);
      }
    }
  });

  it("start plain, with one of each part for nothing", () => {
    const even = evenAttributes(50);
    expect(overallOf(withGear(even, FIRST_BELONGINGS))).toBeCloseTo(50);
    for (const part of GEAR_PARTS) {
      const first = GEAR.find((g) => g.id === FIRST_BELONGINGS.gear[part]);
      expect(first).toMatchObject({ part, price: 0 });
    }
  });
});

describe("tax", () => {
  it("takes nothing from a little, and never as much as was earned on top", () => {
    expect(taxOn(12_000)).toBe(0);
    expect(taxOn(22_000)).toBe(2000);
    expect(taxOn(150_000)).toBe(47_600);
    for (let n = 0; n < 200_000; n += 7_000) {
      expect(taxOn(n + 1000) - taxOn(n)).toBeLessThanOrEqual(400);
    }
  });
});
