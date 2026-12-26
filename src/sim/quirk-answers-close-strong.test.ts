import { describe, expect, it } from "vitest";
import { CLOSE_CALLS, WORTH, worth } from "./quirk-answers";

/** The habits of `quirk-answers-close.test.ts` for better hands. */
describe("knowing a habit whose answer is worth little", { timeout: 300_000 }, () => {
  it.each(CLOSE_CALLS)("wins at least 5 legs more in 100 against %s at skill 4", (quirk) => {
    expect(worth(quirk, 4, 1600)).toBeGreaterThanOrEqual(WORTH);
  });

  it.each(CLOSE_CALLS)("and at skill 5: %s", (quirk) => {
    expect(worth(quirk, 5, 400)).toBeGreaterThanOrEqual(WORTH);
  });
});
