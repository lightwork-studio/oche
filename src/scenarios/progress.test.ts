import { describe, expect, it } from "vitest";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { countRun, NEW_PROFILE } from "../core/meta/profile";
import { track } from "../core/meta/track";
import { decodeRunSave, encodeRunSave } from "../core/run/save";
import { EARNED_AT_ONCE } from "../render/earned";
import { earnedRun, regular } from "./progress";

describe("the profile of a regular", () => {
  it("has every run they played, and the style that comes with that many darts", () => {
    const profile = regular();
    expect(profile.totals).toMatchObject({ runs: 7, runsLost: 6 });
    expect(profile.unlocks.map((u) => u.id)).toContain("handful");
  });
});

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
