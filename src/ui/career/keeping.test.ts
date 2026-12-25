import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import type { Career } from "../../core/career/types";
import { CAREER_SLOT } from "../../platform/career-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { sampleCareer } from "../../scenarios/career/sample";
import { keepCareer } from "./keeping";

const FILES = slotFiles(CAREER_SLOT);
const first = sampleCareer("pub");
const second = CAREER.goOn(first);
/** A whole career that no game could read again. */
const broken = (career: Career): Career => ({ ...career, freshness: 500 });

describe("what the office and the board share of the save", () => {
  it("knows what is saved, and what would be left without the career in play", () => {
    const storage = memorySaveStorage();
    const keeping = keepCareer(storage);
    expect(keeping.open()).toMatchObject({ career: null, note: null, trouble: null });
    expect(keeping.behind(null)).toBeUndefined();
    expect(keeping.keep(first, { fresh: true })).toEqual({ saved: true, note: null });
    expect(keeping.behind(first)).toBeUndefined();
    expect(keeping.behind(second)).toBe(first);
    expect(keepCareer(storage).open().career).toEqual(first);
  });

  it("tells at once of a career that can't be read back, and keeps the one before", () => {
    const storage = memorySaveStorage();
    const keeping = keepCareer(storage);
    keeping.keep(first, { fresh: true });
    for (let i = 0; i < 12; i++) {
      const bad = { ...broken(second), step: second.step + i };
      const kept = keeping.keep(bad, { fresh: false });
      expect(kept.saved).toBe(false);
      expect(kept.note).toContain("can't be saved yet");
      expect(keeping.behind(bad)).toEqual(first);
    }
    expect(FILES.corrupt.filter((name) => storage.files.has(name))).toHaveLength(1);
    expect(keepCareer(storage).open().career).toEqual(first);
    // The next good one is saved again, and nothing is left to tell.
    expect(keeping.keep(second, { fresh: false })).toEqual({ saved: true, note: null });
    expect(keepCareer(storage).open()).toMatchObject({ career: { step: second.step }, note: null });
  });

  it("leaves reading back to a pause where nobody has the time, and tells of it there", () => {
    const keeping = keepCareer(memorySaveStorage());
    keeping.keep(first, { fresh: true });
    expect(keeping.keep(broken(second), { fresh: false, later: true }).saved).toBe(true);
    expect(keeping.prove()).toContain("can't be saved yet");
    expect(keeping.behind(broken(second))).toEqual(first);
    keeping.keep(second, { fresh: false, later: true });
    expect(keeping.prove()).toBeNull();
  });

  it("remembers that a career is new until it has been saved", () => {
    const files = memorySaveStorage();
    let full = false;
    const storage = {
      ...files,
      write(name: string, text: string) {
        if (full) throw new Error("the disk is full");
        files.write(name, text);
      },
    };
    keepCareer(storage).keep(second, { fresh: true });
    const keeping = keepCareer(storage);
    keeping.open();
    full = true;
    expect(keeping.keep(first, { fresh: true }).saved).toBe(false);
    // Nothing of it is saved, and what is there isn't what the player would come back to.
    expect(keeping.behind(first)).toBeNull();
    full = false;
    // Another window's career since then is asked about, though it is only a change to this one now.
    const other = keepCareer(files);
    other.open();
    const theirs = { ...second, step: second.step + 1 };
    other.keep(theirs, { fresh: false });
    expect(keeping.keep(first, { fresh: false })).toMatchObject({
      asks: true,
      career: { step: theirs.step },
    });
    expect(keeping.keep(first, { fresh: true })).toEqual({ saved: true, note: null });
    expect(keepCareer(files).open().career).toEqual(first);
  });
});
