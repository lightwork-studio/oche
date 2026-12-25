import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { WORTH, worth } from "./quirk-answers";

describe("knowing a habit or a house rule", { timeout: 300_000 }, () => {
  // At skill 4 the same is asked in `quirk-answers-strong.test.ts`, so that both can run at once.
  const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);
  /**
   * The copycat copies with two darts of three, because with all of them one cheap dart won a strong hand 19 legs
   * in 100. That leaves the answer less to win for a middling one, whose rival is hurt by any poor number as it
   * is: 1.9, 2.4, 1.8 and 4.8 in 100 on four sets of 1,600 legs, the first of them these. Each is off by about
   * one, so 1 is what it has to win. At skill 4 (`quirk-answers-strong.test.ts`) and 5 it is worth 8 to 11.
   */
  const LEAST: Readonly<Record<string, number>> = { copycat: 1 };
  it.each(habits.map((id) => [id, LEAST[id] ?? WORTH] as const))(
    "against %s wins at least %i legs more in 100 at skill 3",
    (quirk, least) => {
      expect(worth(quirk, 3, 1600)).toBeGreaterThanOrEqual(least);
    },
  );

  // The clock of Last Orders asks for nothing but trebles, which the bot goes for anyway.
  const rules = GAME_CONTENT.ofKind("rule").map((d) => d.id);
  it.each(rules.filter((id) => id !== "last-orders"))("wins as many under %s", (quirk) => {
    expect(worth(quirk, 4, 400)).toBeGreaterThanOrEqual(WORTH);
  });
});
