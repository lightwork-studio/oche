import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { newPlayer } from "../../core/career/testing/careers";
import { careerManager } from "../../core/career/testing/manager";
import type { Career } from "../../core/career/types";
import { encodeSaveFile } from "../../core/save-file";
import { CAREER_SLOT } from "../../platform/career-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { sampleCareer } from "../../scenarios/career/sample";
import { boardKeeping, keepCareer } from "./keeping";

const FILES = slotFiles(CAREER_SLOT);
const first = sampleCareer("pub");
const second = CAREER.goOn(first);
const third = careerManager(CAREER).step(second);
/** Somebody else's career. */
const newcomer = CAREER.create(newPlayer("somebody else"));
/** A whole career that no game could read again. */
const broken = (career: Career): Career => ({ ...career, freshness: 500 });

/** Files on a disk that can be full. */
function disk() {
  const files = memorySaveStorage();
  const now = { full: false };
  const storage = {
    ...files,
    write(name: string, text: string) {
      if (now.full) throw new Error("the disk is full");
      files.write(name, text);
    },
  };
  return { files, now, storage };
}

/** Another window goes on with the career that is saved. */
function elsewhere(files: ReturnType<typeof memorySaveStorage>): Career {
  const other = keepCareer(files);
  const { career } = other.open();
  if (career === null) throw new Error("no career is saved");
  const next = { ...career, step: career.step + 1 };
  expect(other.keep(next, { fresh: false }).saved).toBe(true);
  return next;
}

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

  it("says that a newer game's career is there, also where the last save can't be read back", () => {
    const storage = memorySaveStorage();
    const keeping = keepCareer(storage);
    keeping.keep(first, { fresh: true });
    keeping.keep(broken(second), { fresh: false, later: true });
    storage.files.set(FILES.save, encodeSaveFile({ format: "oche-career", version: 99 }, {}));
    // Not that all before it is safe.
    expect(keeping.prove()).toContain("A newer version of the game has a career here.");
    const kept = keeping.keep(second, { fresh: false });
    expect(kept).toMatchObject({ saved: false, ahead: true });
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
    // It is the same career, so the player would come back to what is saved of it.
    expect(keeping.behind(first)).toEqual(second);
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

  it("knows that nothing of somebody new is saved, whatever they have done and why it wasn't", () => {
    const { now, storage } = disk();
    keepCareer(storage).keep(second, { fresh: true });
    const keeping = keepCareer(storage);
    keeping.open();
    now.full = true;
    keeping.keep(newcomer, { fresh: true });
    const later = CAREER.goOn(newcomer);
    expect(keeping.keep(later, { fresh: false }).saved).toBe(false);
    expect(keeping.behind(later)).toBeNull();
    now.full = false;
    expect(keeping.keep(broken(later), { fresh: false }).saved).toBe(false);
    expect(keeping.behind(broken(later))).toBeNull();
    expect(keeping.keep(later, { fresh: false }).saved).toBe(true);
    expect(keeping.behind(later)).toBeUndefined();
  });

  it("begins anew with what it opens, whatever couldn't be saved before", () => {
    const { files, now, storage } = disk();
    const keeping = keepCareer(storage);
    keeping.keep(first, { fresh: true });
    now.full = true;
    expect(keeping.keep(second, { fresh: false }).saved).toBe(false);
    now.full = false;
    keeping.open();
    elsewhere(files);
    // No more than the next change is lost by then, so there is nothing to choose.
    expect(keeping.keep(second, { fresh: false }).asks).toBeUndefined();
  });

  it("lets the player choose between what couldn't be saved and what another window has played", () => {
    const { files, now, storage } = disk();
    const keeping = keepCareer(storage);
    keeping.keep(first, { fresh: true });
    now.full = true;
    expect(keeping.keep(second, { fresh: false }).saved).toBe(false);
    now.full = false;
    const theirs = elsewhere(files);
    expect(keeping.keep(third, { fresh: false })).toMatchObject({ asks: true, career: theirs });
    expect(keepCareer(files).open().career).toEqual(theirs);
    // Chosen, it is this one's career again.
    expect(keeping.keep(third, { fresh: true })).toEqual({ saved: true, note: null });
    expect(keepCareer(files).open().career).toEqual(third);
    // Where all but the last change was saved there is nothing to choose.
    const later = elsewhere(files);
    const kept = keeping.keep(careerManager(CAREER).step(third), { fresh: false });
    expect(kept.career).toMatchObject(later);
    expect(kept.asks).toBeUndefined();
  });

  it("asks as well when what it saved can't be read back and another window went on without it", () => {
    for (const proves of [true, false]) {
      const files = memorySaveStorage();
      const keeping = keepCareer(files);
      keeping.keep(first, { fresh: true });
      expect(keeping.keep(broken(second), { fresh: false, later: true }).saved).toBe(true);
      const theirs = elsewhere(files);
      expect(theirs.step).toBe(first.step + 1);
      if (proves) {
        expect(keeping.prove()).toContain("can't be saved yet");
        expect(keeping.behind(broken(second))).toEqual(theirs);
      }
      expect(keeping.keep(third, { fresh: false })).toMatchObject({ asks: true, career: theirs });
      expect(keepCareer(files).open().career).toEqual(theirs);
    }
  });
});

describe("what a match at the board gets of it", () => {
  it("says whether the career is saved, and reads it back", () => {
    const { now, storage } = disk();
    const keeping = keepCareer(storage);
    keeping.keep(first, { fresh: true });
    expect(boardKeeping(keeping, first).unsaved).toBe(false);
    now.full = true;
    keeping.keep(second, { fresh: false });
    expect(boardKeeping(keeping, second).unsaved).toBe(true);
    now.full = false;
    const board = boardKeeping(keeping, second);
    // Nobody waits at the board for a save to be read back, until a pause does.
    expect(board.keep(broken(second))).toEqual({ saved: true, note: null });
    expect(board.prove()).toContain("can't be saved yet");
    expect(board.keep(second)).toEqual({ saved: true, note: null });
    expect(board.prove()).toBeNull();
    expect(board.refused()).toBeNull();
  });

  it("remembers the career the player has to choose about", () => {
    const { files, now, storage } = disk();
    const keeping = keepCareer(storage);
    keeping.keep(first, { fresh: true });
    now.full = true;
    keeping.keep(second, { fresh: false });
    now.full = false;
    const theirs = elsewhere(files);
    const board = boardKeeping(keeping, second);
    expect(board.keep(third).career).toMatchObject(theirs);
    expect(board.refused()).toBe(third);
  });

  it("hands on how long the page has left to save in", () => {
    const files = memorySaveStorage();
    const waits: unknown[] = [];
    const keeping = keepCareer({
      ...files,
      write(file: string, text: string, haste?: unknown) {
        waits.push(haste);
        files.write(file, text);
      },
    });
    keeping.keep(first, { fresh: true });
    waits.length = 0;
    expect(boardKeeping(keeping, first).keep(second, () => 5).saved).toBe(true);
    expect(waits.length).toBeGreaterThan(0);
    expect(waits.every((ms) => typeof ms === "number" && ms <= 5)).toBe(true);
  });
});
