import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { EVEN_RIVALS } from "./dealt";
import { quirkAnswerTest } from "./quirk-answers";

/** Legs out of 100 an answer has to win on top. */
const WORTH = 5;
const LEGS = 400;

/** Legs in 100 the answer to `quirk` wins on top at `skill`, against somebody as strong. */
function worth(quirk: string, skill: number, legs = LEGS): number {
  const rival = EVEN_RIVALS[skill];
  if (rival === undefined) throw new Error(`no even rival for skill ${skill}`);
  const won = quirkAnswerTest({ quirk, skill, ...rival }, "quirk-answers", legs);
  return ((won.answers - won.ignores) / legs) * 100;
}

describe("knowing a habit or a house rule", { timeout: 120_000 }, () => {
  const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);

  it.each(habits)("wins at least 5 legs more in 100 against %s", (quirk) => {
    // Over both skills, and twice the legs: 400 at one skill are off by two or three in 100 either way.
    const [middling, good] = [worth(quirk, 3, 2 * LEGS), worth(quirk, 4, 2 * LEGS)];
    expect((middling + good) / 2, `${middling} and ${good}`).toBeGreaterThanOrEqual(WORTH);
  });

  // The clock of Last Orders asks for nothing but trebles, which the bot goes for anyway.
  const rules = GAME_CONTENT.ofKind("rule").map((d) => d.id);
  it.each(rules.filter((id) => id !== "last-orders"))("wins as many under %s", (quirk) => {
    expect(worth(quirk, 4)).toBeGreaterThanOrEqual(WORTH);
  });
});
