import type { Rng } from "../core/rng";
import { createThrowBot, type ThrowBot } from "./bot";
import { createHumanBot, humanThrow } from "./human";
import { skillPolicy } from "./policy";

/**
 * The simulator's two players. `human` (`human.ts`) takes a person's time over a dart and feels the
 * clock, and is the one the balance is measured with. `quick` (`bot.ts`) throws after 0.3 to 1.5
 * seconds and never feels the clock. It is the simulator's first bot, kept to compare against.
 */
export const BOT_KINDS = ["human", "quick"] as const;
export type BotKind = (typeof BOT_KINDS)[number];

export const DEFAULT_BOT: BotKind = "human";

/** A bot of `kind` at `skill`, for one run. It draws only from `rng`. */
export function createBot(kind: BotKind, skill: number, rng: Rng): ThrowBot {
  const policy = skillPolicy(skill);
  return kind === "quick"
    ? createThrowBot(policy, rng)
    : createHumanBot(humanThrow(skill), policy, rng);
}
