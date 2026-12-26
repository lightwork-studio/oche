import { describe, expect, it } from "vitest";
import { BOSS_RULE_CONTENT } from "../core/content/boss-rules";
import { GAME_CONTENT } from "../core/content/game";
import { legsWon } from "./quirk-answers";

/**
 * A boss's rule is there to make their leg harder, also for somebody who knows its answer. Each is played
 * by the human bot with the answer, against somebody as strong, on the same seeds as a leg with no rule.
 * The last boss's, which is made of others, is in `last-boss-legs.test.ts`.
 */

/**
 * With as many, a result is off by about 1.5 legs in 100, and the difference of two by about 2. With 300 it was
 * twice that, and other hazards on the same seeds made a rule look 6 legs easier than none.
 */
const LEGS = 1200;
const RULES = GAME_CONTENT.ofKind("rule").map((d) => d.id);

describe("a boss's rule", { timeout: 240_000 }, () => {
  const plain = new Map<number, number>();
  const without = (skill: number): number => {
    const known = plain.get(skill) ?? legsWon(null, skill, LEGS);
    plain.set(skill, known);
    return known;
  };

  it.each([3, 5].flatMap((skill) => RULES.map((rule) => ({ skill, rule }))))(
    "makes no leg easier: $rule at skill $skill",
    ({ skill, rule }) => {
      // The clock of Last Orders costs the bot next to nothing. The second bosses' rules all cost legs.
      const least = BOSS_RULE_CONTENT.some((d) => d.id === rule) ? 3 : -3;
      expect(without(skill) - legsWon(rule, skill, LEGS)).toBeGreaterThanOrEqual(least);
    },
  );
});
