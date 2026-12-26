import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { legsWon } from "./quirk-answers";

/** A boss's rule beside another quirk, which the game never deals: nobody has two. It would still be a leg that can be won. */
describe("a boss's rule beside a habit or a strength", { timeout: 240_000 }, () => {
  const others = (["habit", "strength"] as const).flatMap((kind) => GAME_CONTENT.ofKind(kind));

  it.each(GAME_CONTENT.ofKind("rule").map((d) => d.id))(
    "leaves a leg that can be won beside each of them: %s",
    (rule) => {
      expect(others.length).toBeGreaterThanOrEqual(13);
      for (const { id } of others) {
        // One leg in ten at the least, by a player of middling strength.
        expect(legsWon(rule, 3, 20, { beside: id }), id).toBeGreaterThanOrEqual(10);
      }
    },
  );
});
