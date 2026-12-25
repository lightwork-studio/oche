import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { CLOSE_CALLS, WORTH, worth } from "./quirk-answers";

/** The habits of `quirk-answers.test.ts` for better hands. */
describe("knowing a habit", { timeout: 300_000 }, () => {
  const habits = GAME_CONTENT.ofKind("habit").map((d) => d.id);
  it.each(habits.filter((id) => !CLOSE_CALLS.includes(id)))(
    "wins at least 5 legs more in 100 against %s at skill 4 and 5",
    (quirk) => {
      for (const skill of [4, 5]) {
        expect(worth(quirk, skill, 400), `skill ${skill}`).toBeGreaterThanOrEqual(WORTH);
      }
    },
  );
});
