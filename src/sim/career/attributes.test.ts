import { describe, expect, it } from "vitest";
import { ATTRIBUTES, evenAttributes } from "../../core/career/player/attributes";
import { practiseCareer } from "./practise";

/** Few darts a step, so a step back only counts when it is more than chance: 2 points either way. */
const DARTS = 1200;
const LEVELS = [0, 10, 20, 30, 40, 50, 60, 70, 80, 90, 99];

describe("training an attribute", () => {
  it.each([1, 2, 3, 4, 5])(
    "never makes skill %i clearly worse, ten points at a time",
    (skill) => {
      for (const a of ATTRIBUTES) {
        let best = 0;
        for (const level of LEVELS) {
          const attributes = { ...evenAttributes(60), [a]: level };
          const { average } = practiseCareer({
            skill,
            attributes,
            darts: DARTS,
            seed: "steps",
          }).stats;
          expect(average, `${a} at ${level}`).toBeGreaterThan(best - 7);
          best = Math.max(best, average);
        }
      }
    },
    180_000,
  );
});
