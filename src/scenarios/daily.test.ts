import { describe, expect, it } from "vitest";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { dailyScore } from "../core/run/daily";
import { decodeDailySave, encodeDailySave } from "../core/run/daily-save";
import { lostDaily, unfinishedDaily } from "./daily";

describe("the daily scenarios", () => {
  it("are of runs the game loads, one still in play and one that is over", () => {
    const [unfinished, lost] = [unfinishedDaily(), lostDaily()];
    for (const run of [unfinished, lost]) {
      const text = encodeDailySave({ run, leg: null });
      expect(decodeDailySave(text, PLACEHOLDER_LADDER).run).toEqual(run);
    }
    expect(unfinished).toMatchObject({ status: "playing", leg: 3, daily: { day: "2026-12-23" } });
    expect(lost).toMatchObject({ status: "lost", leg: 4, daily: { day: "2026-12-24" } });
    expect(dailyScore(lost)).toMatchObject({ legs: 4, eased: true });
  });
});
