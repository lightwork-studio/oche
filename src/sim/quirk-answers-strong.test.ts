import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { WORTH, worth } from "./quirk-answers";

/** The other half of `quirk-answers.test.ts`, for a better hand. */
describe("knowing a habit", { timeout: 300_000 }, () => {
  const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);
  it.each(habits)("wins at least 5 legs more in 100 against %s at skill 4", (quirk) => {
    expect(worth(quirk, 4, 1600)).toBeGreaterThanOrEqual(WORTH);
  });
});
