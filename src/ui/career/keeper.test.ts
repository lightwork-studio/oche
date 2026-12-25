import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { CAREER_SLOT, careerSaves } from "../../platform/career-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { sampleCareer } from "../../scenarios/career/sample";
import { keepIn, noteOf } from "./keeper";

const { save } = slotFiles(CAREER_SLOT);
const first = sampleCareer("pub");
const second = CAREER.goOn(first);

describe("keeping a career", () => {
  it("saves it and says nothing, and it is there the next time", () => {
    const storage = memorySaveStorage();
    expect(keepIn(careerSaves(storage), first, true)).toEqual({ note: null });
    const found = careerSaves(storage).load();
    expect(found).toMatchObject({ status: "loaded", value: { step: first.step } });
    expect(noteOf(found)).toBeNull();
    expect(noteOf(careerSaves(memorySaveStorage()).load())).toBeNull();
  });

  it("goes on with what another window has played, and says so", () => {
    const storage = memorySaveStorage();
    const mine = careerSaves(storage);
    keepIn(mine, first, true);
    const other = careerSaves(storage);
    other.load();
    keepIn(other, second, false);
    const kept = keepIn(mine, first, false);
    expect(kept.career?.step).toBe(second.step);
    expect(kept.note).toContain("another window");
    expect(keepIn(mine, second, false)).toEqual({ note: null });
  });

  it("puts a new career over the old one only when it is a new one", () => {
    const storage = memorySaveStorage();
    keepIn(careerSaves(storage), second, true);
    expect(keepIn(careerSaves(storage), first, true)).toEqual({ note: null });
    expect(careerSaves(storage).load()).toMatchObject({ value: { step: first.step } });
  });

  it("says when a save can't be read or written", () => {
    expect(keepIn(careerSaves(null), first, true).note).toContain("couldn't be saved");
    const found = careerSaves(memorySaveStorage({ [save]: "{ not a save" })).load();
    expect(noteOf(found)).toContain("couldn't be read");
  });
});
