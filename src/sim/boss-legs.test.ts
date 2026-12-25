import { describe, expect, it } from "vitest";
import { BOSS_RULE_CONTENT } from "../core/content/boss-rules";
import { GAME_CONTENT } from "../core/content/game";
import { legsWon } from "./quirk-answers";

/**
 * A boss's rule is there to make their leg harder, also for somebody who knows its answer. Each is played
 * by the human bot with the answer, against somebody as strong, on the same seeds as a leg with no rule.
 * The last boss's, which is made of others, is in `last-boss-legs.test.ts`.
 */

const LEGS = 300;
const RULES = GAME_CONTENT.ofKind("rule").map((d) => d.id);

describe("a boss's rule", { timeout: 240_000 }, () => {
  const plain = new Map([3, 5].map((skill) => [skill, legsWon(null, skill, LEGS)]));

  it.each(RULES)("makes no leg easier: %s", (rule) => {
    // The clock of Last Orders costs the bot next to nothing. The second bosses' rules all cost legs.
    const least = BOSS_RULE_CONTENT.some((d) => d.id === rule) ? 3 : -3;
    for (const [skill, without] of plain) {
      const harder = without - legsWon(rule, skill, LEGS);
      expect(harder, `skill ${skill}`).toBeGreaterThanOrEqual(least);
    }
  });

  // Nobody has two quirks, so the game never deals such a leg. It would still be one that can be won.
  it.each(RULES)("leaves a leg that can be won beside every habit and strength: %s", (rule) => {
    const others = (["habit", "strength"] as const).flatMap((kind) => GAME_CONTENT.ofKind(kind));
    expect(others.length).toBeGreaterThanOrEqual(13);
    for (const { id } of others) {
      // One leg in ten at the least, by a player of middling strength.
      expect(legsWon(rule, 3, 20, { beside: id }), id).toBeGreaterThanOrEqual(10);
    }
  });
});
