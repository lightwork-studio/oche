import { describe, expect, it } from "vitest";
import { CLOSE_CALLS, WORTH, worth } from "./quirk-answers";

describe("knowing a habit whose answer is worth little", { timeout: 300_000 }, () => {
  /**
   * The copycat copies with two darts of three, because with all of them one cheap dart won a strong hand 19 legs
   * in 100. That leaves the answer less to win for a middling one, whose rival is hurt by any poor number as it
   * is: 1.9, 2.4, 1.8 and 4.8 in 100 on four sets of 1,600 legs, the first of them these. Each is off by about
   * one, so 1 is what it has to win. At skill 4 (`quirk-answers-close-strong.test.ts`) and 5 it is worth 8 to 11.
   */
  const LEAST: Readonly<Record<string, number>> = { copycat: 1 };
  it.each(CLOSE_CALLS.map((id) => [id, LEAST[id] ?? WORTH] as const))(
    "against %s wins at least %i legs more in 100 at skill 3",
    (quirk, least) => {
      expect(worth(quirk, 3, 1600)).toBeGreaterThanOrEqual(least);
    },
  );
});
