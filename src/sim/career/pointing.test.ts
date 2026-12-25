import { describe, expect, it } from "vitest";
import { NO_MODIFIERS } from "../../core/board/geometry";
import { createRng } from "../../core/rng";
import type { ThrowBot } from "../bot";
import { createHumanBot, HUMANS, humanThrow } from "../human";
import { skillPolicy } from "../policy";
import { practise } from "../throw-log";
import { createPointingBot, pointingOf } from "./pointing";

/** The average of `bot` with the league run's starting hand. */
function averageOf(bot: ThrowBot): number {
  const { legDarts } = practise(bot, {
    seed: "pointing",
    darts: 5000,
    startScore: 501,
    board: NO_MODIFIERS,
  });
  return (legDarts.length * 501 * 3) / legDarts.reduce((n, d) => n + d, 0);
}

describe("how a career's bots point", () => {
  it("makes them about as good as the league's with the league's hand", () => {
    for (const human of HUMANS) {
      const { skill } = human;
      const policy = skillPolicy(skill);
      const league = averageOf(createHumanBot(human, policy, createRng("bot")));
      const career = averageOf(
        createPointingBot(human, pointingOf(skill), policy, createRng("bot")),
      );
      expect(Math.abs(career - league), `skill ${skill}`).toBeLessThan(skill === 5 ? 13 : 6);
    }
  }, 90_000);

  it("knows the five skills and no others", () => {
    expect(() => pointingOf(6)).toThrow(RangeError);
    expect(() => humanThrow(6)).toThrow(RangeError);
  });
});
