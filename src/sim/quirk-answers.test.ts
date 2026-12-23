import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { QUIRK_ANSWERS, quirkAnswerTest } from "./quirk-answers";

/** Legs out of 100 an answer has to win on top. */
const WORTH = 5;
const LEGS = 200;

/** Two players and the opponents that are about their match. */
const PAIRS = [
  { skill: 3, average: 62, checkoutRate: 0.27 },
  { skill: 4, average: 80, checkoutRate: 0.38 },
] as const;

describe("knowing a habit", { timeout: 120_000 }, () => {
  const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);

  it("has an answer for every habit there is", () => {
    expect(habits.length).toBeGreaterThanOrEqual(4);
    expect(Object.keys(QUIRK_ANSWERS).sort()).toEqual([...habits].sort());
  });

  it.each(habits)("wins at least 5 legs more in 100 against %s", (quirk) => {
    for (const pair of PAIRS) {
      const won = quirkAnswerTest({ quirk, ...pair }, "quirk-answers", LEGS);
      const more = ((won.answers - won.ignores) / LEGS) * 100;
      expect(more, `skill ${pair.skill}`).toBeGreaterThanOrEqual(WORTH);
    }
  });
});
