import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { WORTH, worth } from "./quirk-answers";

describe("knowing a habit or a house rule", { timeout: 300_000 }, () => {
  // At skill 4 the same is asked in `quirk-answers-strong.test.ts`, so that both can run at once.
  const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);
  it.each(habits)("wins at least 5 legs more in 100 against %s at skill 3", (quirk) => {
    expect(worth(quirk, 3, 1600)).toBeGreaterThanOrEqual(WORTH);
  });

  // The clock of Last Orders asks for nothing but trebles, which the bot goes for anyway.
  const rules = GAME_CONTENT.ofKind("rule").map((d) => d.id);
  it.each(rules.filter((id) => id !== "last-orders"))("wins as many under %s", (quirk) => {
    expect(worth(quirk, 4, 400)).toBeGreaterThanOrEqual(WORTH);
  });
});
