import { expect, test } from "vitest";
import { CAREER } from "../../core/career/game";
import { restoreMatch } from "../../core/career/match/save";
import { careerSaves } from "../../platform/career-save";
import { memorySaveStorage } from "../../platform/save-slot";
import { atFloorEvent } from "./board";

test("the scenarios' career is a sound one, which a page finds again after a reload", () => {
  const saves = careerSaves(memorySaveStorage());
  const due = atFloorEvent("career");
  for (const career of [due, CAREER.takeOn(due, "play")]) {
    expect(saves.save(career).ok).toBe(true);
    const found = saves.load();
    expect(found.status === "loaded" && found.value).toEqual(career);
  }
});

test("the seed the browser check joins with goes to a deciding leg", () => {
  const { match } = CAREER.takeOn(atFloorEvent("simulated"), "join");
  expect(match === null ? null : restoreMatch(match.snapshot).match.score.sets).toEqual([[2, 2]]);
});
