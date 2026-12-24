import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { countRun, NEW_PROFILE } from "../core/meta/profile";
import { track } from "../core/meta/track";
import { decodeRunSave, encodeRunSave } from "../core/run/save";
import { EARNED_AT_ONCE } from "../render/earned";
import { earnedRun } from "./progress";

describe("the leg-earned scenario", () => {
  it("is a run the game loads, whose first leg earned enough to fill the notes", () => {
    const { run, start } = earnedRun();
    const text = encodeRunSave({ run, leg: null });
    expect(decodeRunSave(text, PLACEHOLDER_LADDER).run).toEqual(run);
    const profile = countRun(NEW_PROFILE, start, GAME_CONTENT);
    const { earned } = track(profile, run, null, GAME_CONTENT);
    expect(earned.length).toBeGreaterThanOrEqual(EARNED_AT_ONCE);
  });
});
