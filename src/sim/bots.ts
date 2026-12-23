import type { Rng } from "../core/rng";
import { createThrowBot, type ThrowBot } from "./bot";
import { createHumanBot, humanThrow, hurriedBy } from "./human";
import { skillPolicy } from "./policy";

/**
 * The simulator's two players. `human` (`human.ts`) takes a person's time over a dart and feels the
 * clock, and is the one the balance is measured with. `quick` (`bot.ts`) throws after 0.3 to 1.5
 * seconds and never feels the clock. It is the simulator's first bot, kept to compare against.
 */
export const BOT_KINDS = ["human", "quick"] as const;
export type BotKind = (typeof BOT_KINDS)[number];

export const DEFAULT_BOT: BotKind = "human";

/**
 * A bot of `kind` at `skill`, for one run. It draws only from `rng`. With `hurry` a human bot minds
 * the clock that many times as much (`hurriedBy`), to see how far a result rests on that guess.
 */
export function createBot(kind: BotKind, skill: number, rng: Rng, hurry = 1): ThrowBot {
  const policy = skillPolicy(skill);
  return kind === "quick"
    ? createThrowBot(policy, rng)
    : createHumanBot(hurriedBy(humanThrow(skill), hurry), policy, rng);
}
