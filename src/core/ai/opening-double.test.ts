import { describe, expect, it } from "vitest";
import { createBoardGeometry } from "../board/geometry";
import { isFinishingRing, scoredHit } from "../match/rules";
import { chooseAim, opponentScatter } from "./opponent";

const BOARD = createBoardGeometry();

describe("a leg that starts on a double", () => {
  it("has the AI throw at the best double, with its finishing scatter, whatever its average", () => {
    for (const average of [30, 60, 100]) {
      const scatter = opponentScatter({ average, checkoutRate: 0.3 });
      const aim = chooseAim(501, 3, BOARD, scatter, (hit) =>
        isFinishingRing(hit.ring) ? scoredHit(hit) : scoredHit({ ...hit, score: 0 }),
      );
      expect(aim.target.label).toBe("D20");
      expect(aim.sigma).toBe(scatter.finishing);
      expect(chooseAim(501, 3, BOARD, scatter).target.bed).toBe("treble");
    }
  });
});
