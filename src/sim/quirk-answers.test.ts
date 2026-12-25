import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { CLOSE_CALLS, WORTH, worth } from "./quirk-answers";

// In four files, so that they can run at once: this one, `-strong` and the two of the close calls.
describe("knowing a habit or a house rule", { timeout: 300_000 }, () => {
  const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);
  it.each(habits.filter((id) => !CLOSE_CALLS.includes(id)))(
    "wins at least 5 legs more in 100 against %s at skill 3",
    (quirk) => {
      expect(worth(quirk, 3, 400)).toBeGreaterThanOrEqual(WORTH);
    },
  );

  // The clock of Last Orders asks for nothing but trebles, which the bot goes for anyway.
  const rules = GAME_CONTENT.ofKind("rule").map((d) => d.id);
  it.each(rules.filter((id) => id !== "last-orders"))("wins as many under %s", (quirk) => {
    expect(worth(quirk, 4, 400)).toBeGreaterThanOrEqual(WORTH);
  });
});
