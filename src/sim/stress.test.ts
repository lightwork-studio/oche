import { describe, expect, it } from "vitest";
import { STYLES, styleOf } from "../core/content/styles";
import { stressLegs } from "./stress";

describe("legs with random sets of upgrades and every starting style", { timeout: 60_000 }, () => {
  it("all end, with no runaway score, visit or gold", () => {
    const legs = stressLegs(90, "stress-test", [2, 4, 5]);
    expect(legs).toHaveLength(90);
    expect(legs.some((l) => Object.keys(l.levels).length > 0)).toBe(true);
    // Each style plays its share of them, with the case it has.
    for (const { id } of STYLES) {
      expect(legs.filter((l) => l.style === id).length, id).toBeGreaterThanOrEqual(22);
    }
    for (const { log, ...set } of legs) {
      const what = JSON.stringify(set);
      const { gear } = styleOf(set.style);
      expect(set.upgrades, what).toHaveLength(gear.slots);
      // A leg is over within 60 visits each, and scores no more than it started on.
      expect(log.darts[0], what).toBeLessThan((200 * gear.darts) / 3);
      expect(log.scored[0], what).toBeLessThanOrEqual(log.startScore);
      // A rich leg without upgrades pays about 100 gold.
      expect(log.earned, what).toBeGreaterThanOrEqual(0);
      expect(log.earned, what).toBeLessThan(600);
      expect(log.levels, what).toEqual(set.levels);
    }
  });

  it("play the same from the same seed", () => {
    expect(stressLegs(3, "again", [4])).toEqual(stressLegs(3, "again", [4]));
  });
});
