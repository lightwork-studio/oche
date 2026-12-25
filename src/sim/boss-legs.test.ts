import { describe, expect, it } from "vitest";
import { BOSS_RULE_CONTENT } from "../core/content/boss-rules";
import { characterOf } from "../core/content/cast";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { OLD_BUSINESS } from "../core/content/old-business";
import { EVEN_RIVALS } from "./dealt";
import { playQuirkLeg } from "./quirk-answers";

/**
 * A boss's rule is there to make their leg harder, also for somebody who knows its answer. Each is played
 * by the human bot with the answer, against somebody as strong, on the same seeds as a leg with no rule.
 */

const LEGS = 300;

/** Legs won in 100 at `skill` under `quirk`, by a run that has met `met`. */
function won(quirk: string | null, skill: number, met: readonly string[] = []): number {
  const rival = EVEN_RIVALS[skill];
  if (rival === undefined) throw new Error(`no even rival for skill ${skill}`);
  let legs = 0;
  for (let i = 0; i < LEGS; i++) {
    const leg = { quirk, met, skill, ...rival, seed: `boss-legs/${i}` };
    if (playQuirkLeg(leg, "answers").won) legs++;
  }
  return (100 * legs) / LEGS;
}

describe("a boss's rule", { timeout: 240_000 }, () => {
  const plain = new Map([3, 5].map((skill) => [skill, won(null, skill)]));
  const rules = GAME_CONTENT.ofKind("rule").map((d) => d.id);

  it.each(rules)("makes no leg easier: %s", (rule) => {
    // The clock of Last Orders costs the bot next to nothing. The second bosses' rules all cost legs.
    const least = BOSS_RULE_CONTENT.some((d) => d.id === rule) ? 3 : -3;
    for (const [skill, without] of plain) {
      expect(without - won(rule, skill), `skill ${skill}`).toBeGreaterThanOrEqual(least);
    }
  });

  it("makes the last leg harder whichever bosses the run has met, and none impossible", () => {
    const venues = PLACEHOLDER_LADDER.legs.flatMap(({ waiting }) => (waiting ? [waiting] : []));
    expect(characterOf(venues.at(-1)?.[0] ?? "").quirk).toBe(OLD_BUSINESS);
    const ways = venues
      .slice(0, -1)
      .reduce<readonly string[][]>(
        (all, waiting) => all.flatMap((met) => waiting.map((id) => [...met, id])),
        [[]],
      );
    expect(ways).toHaveLength(8);
    const without = won(null, 4, ways[0]);
    for (const met of ways) {
      const harder = without - won(OLD_BUSINESS, 4, met);
      expect(harder, met.join(" ")).toBeGreaterThanOrEqual(2);
      expect(harder, met.join(" ")).toBeLessThanOrEqual(25);
    }
  });
});
