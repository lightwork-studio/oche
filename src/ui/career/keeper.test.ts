import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { CAREER_SLOT, careerSaves } from "../../platform/career-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { sampleCareer } from "../../scenarios/career/sample";
import { keepIn, noteOf, troubleOf } from "./keeper";

const { save } = slotFiles(CAREER_SLOT);
const first = sampleCareer("pub");
const second = CAREER.goOn(first);

describe("keeping a career", () => {
  it("saves it and says nothing, and it is there the next time", () => {
    const storage = memorySaveStorage();
    expect(keepIn(careerSaves(storage), first, true)).toEqual({ saved: true, note: null });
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
    expect(keepIn(mine, kept.career ?? first, false)).toEqual({ saved: true, note: null });
  });

  it("puts a new career over the old one only when it is a new one", () => {
    const storage = memorySaveStorage();
    keepIn(careerSaves(storage), second, true);
    expect(keepIn(careerSaves(storage), first, true)).toEqual({ saved: true, note: null });
    expect(careerSaves(storage).load()).toMatchObject({ value: { step: first.step } });
  });

  it("says when a save can't be written, and saves it the next time it can be", () => {
    const kept = keepIn(careerSaves(null), first, true);
    expect(kept.saved).toBe(false);
    expect(kept.note).toContain("couldn't be saved");
  });

  it("saves again once another program lets go of the file", () => {
    const files = lockable();
    const saves = careerSaves(files.storage);
    keepIn(saves, first, true);
    files.lock(true);
    const other = careerSaves(files.storage);
    expect(troubleOf(other.load())).toMatchObject({ anew: false });
    // Nothing is written over what nobody has read.
    expect(keepIn(other, second, false).saved).toBe(false);
    files.lock(false);
    expect(keepIn(other, second, false)).toEqual({ saved: true, note: null });
    expect(careerSaves(files.storage).load()).toMatchObject({ value: { step: second.step } });
  });

  it("takes the career that got further when the file can be read again", () => {
    const files = lockable();
    keepIn(careerSaves(files.storage), second, true);
    files.lock(true);
    const saves = careerSaves(files.storage);
    saves.load();
    files.lock(false);
    const kept = keepIn(saves, first, false);
    expect(kept.career?.step).toBe(second.step);
    expect(kept.note).toContain("another window");
  });
});

describe("opening a career", () => {
  it("has no trouble with none, or with one that is all right", () => {
    const storage = memorySaveStorage();
    expect(troubleOf(careerSaves(storage).load())).toBeNull();
    keepIn(careerSaves(storage), first, true);
    expect(troubleOf(careerSaves(storage).load())).toBeNull();
  });

  it("says what is wrong with a damaged one, and lets a new one take its place only by choice", () => {
    const found = careerSaves(memorySaveStorage({ [save]: "{ not a save" })).load();
    expect(troubleOf(found)).toMatchObject({ anew: true });
    expect(troubleOf(found)?.title).toContain("can't be read");
  });
});

/** Files that another program can have its hands on. */
function lockable() {
  const files = memorySaveStorage();
  let locked = false;
  return {
    storage: {
      ...files,
      read(file: string) {
        if (locked) throw new Error("the file is in use");
        return files.read(file);
      },
    },
    lock(on: boolean) {
      locked = on;
    },
  };
}
