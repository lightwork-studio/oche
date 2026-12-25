import { describe, expect, it } from "vitest";
import { characterOf } from "../core/content/cast";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { OLD_BUSINESS } from "../core/content/old-business";
import { legsWon } from "./quirk-answers";

/**
 * The last boss brings back the rules of the three bosses the run has met. Whichever they are, her leg is to be
 * harder than one with no rule, for a middling player and for the strongest, and never out of reach. Played
 * as in `boss-legs.test.ts`.
 */

/** With as many, a result is off by about 3 legs in 100. */
const LEGS = 300;

const VENUES = PLACEHOLDER_LADDER.legs.flatMap(({ waiting }) => (waiting ? [waiting] : []));
const WAYS = VENUES.slice(0, -1).reduce<readonly string[][]>(
  (all, waiting) => all.flatMap((met) => waiting.map((id) => [...met, id])),
  [[]],
);

describe("the last boss's rule", { timeout: 240_000 }, () => {
  it("can be made in eight ways", () => {
    expect(characterOf(VENUES.at(-1)?.[0] ?? "").quirk).toBe(OLD_BUSINESS);
    expect(WAYS).toHaveLength(8);
  });

  const plain = new Map<number, number>();
  const without = (skill: number): number => {
    const known = plain.get(skill) ?? legsWon(null, skill, LEGS, { met: WAYS[0] ?? [] });
    plain.set(skill, known);
    return known;
  };
  const cases = [3, 4, 5].flatMap((skill) =>
    WAYS.map((met) => ({ skill, met, who: met.join(", ") })),
  );

  it.each(cases)(
    "makes the leg harder, and not impossible: skill $skill, $who",
    ({ skill, met }) => {
      const harder = without(skill) - legsWon(OLD_BUSINESS, skill, LEGS, { met });
      expect(harder).toBeGreaterThanOrEqual(4);
      expect(harder).toBeLessThanOrEqual(25);
    },
  );
});
