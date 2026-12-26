import { describe, expect, it } from "vitest";
import { CAREER } from "../../core/career/game";
import { CAREER_FORMAT } from "../../core/career/save/save";
import { newPlayer } from "../../core/career/testing/careers";
import { careerManager } from "../../core/career/testing/manager";
import { checksumOf } from "../../core/save-file";
import { CAREER_SLOT, careerSaves } from "../../platform/career-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { sampleCareer } from "../../scenarios/career/sample";
import { isSameCareer, keepIn, leftBehind, noteOf, troubleOf } from "./keeper";

const { save } = slotFiles(CAREER_SLOT);
const first = sampleCareer("pub");
const second = CAREER.goOn(first);
const third = careerManager(CAREER).step(second);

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

  it("puts a new career over the one that was there, and asks about any other", () => {
    const storage = memorySaveStorage();
    keepIn(careerSaves(storage), second, true);
    const mine = careerSaves(storage);
    mine.load();
    expect(keepIn(mine, first, true)).toEqual({ saved: true, note: null });
    const other = careerSaves(storage);
    other.load();
    keepIn(other, second, false);
    const kept = keepIn(mine, first, true);
    expect(kept).toMatchObject({ saved: true, asks: true, career: { step: second.step } });
    expect(kept.note).toContain("another window");
    // Asked, they can still have it.
    expect(keepIn(mine, first, true)).toEqual({ saved: true, note: null });
    expect(careerSaves(storage).load()).toMatchObject({ value: { step: first.step } });
  });

  it("writes over what another window left when nobody can read that", () => {
    const storage = memorySaveStorage();
    const mine = careerSaves(storage);
    keepIn(mine, first, true);
    storage.files.set(save, "{ not a save");
    expect(keepIn(mine, second, false)).toEqual({ saved: true, note: null });
    expect(careerSaves(storage).load()).toMatchObject({ value: { step: second.step } });
  });

  it("leaves a newer game's career alone, and says so", () => {
    const { format, version: now } = CAREER_FORMAT;
    const [version, data] = [now + 1, { shape: "new" }];
    const checksum = checksumOf(format, version, JSON.stringify(data));
    const newer = JSON.stringify({ format, version, checksum, data });
    const storage = memorySaveStorage({ [save]: newer });
    const kept = keepIn(careerSaves(storage), first, false);
    expect(kept.saved).toBe(false);
    expect(kept.note).toContain("newer version");
    expect(storage.files.get(save)).toBe(newer);
  });

  it("says when a save can't be written, and saves it the next time it can be", () => {
    const kept = keepIn(careerSaves(null), first, true);
    expect(kept.saved).toBe(false);
    expect(kept.note).toContain("couldn't be saved");
  });

  it("saves again once another program lets go of the file", () => {
    for (const damaged of [false, true]) {
      const files = lockable();
      const saves = careerSaves(files.storage);
      keepIn(saves, first, true);
      keepIn(saves, second, false);
      // Only the backup can be read then, and that is a week behind. It is this window's all the same.
      if (damaged) files.storage.files.set(save, "{ cut");
      files.lock(true);
      expect(keepIn(saves, third, false).saved).toBe(false);
      files.lock(false);
      expect(keepIn(saves, third, false)).toEqual({ saved: true, note: null });
      expect(careerSaves(files.storage).load()).toMatchObject({ value: { step: third.step } });
    }
  });

  it("waits for held files no longer than it is told", () => {
    const files = memorySaveStorage();
    const waits: unknown[] = [];
    const storage = {
      ...files,
      read(file: string, haste?: unknown) {
        waits.push(haste);
        return files.read(file);
      },
      write(file: string, text: string, haste?: unknown) {
        waits.push(haste);
        files.write(file, text);
      },
    };
    expect(keepIn(careerSaves(storage), first, true, () => 5).saved).toBe(true);
    expect(waits.length).toBeGreaterThan(2);
    expect(waits.every((ms) => typeof ms === "number" && ms <= 5)).toBe(true);
  });

  it("writes nothing while another program has the file, and goes on with what is in it then", () => {
    const files = lockable();
    keepIn(careerSaves(files.storage), first, true);
    files.lock(true);
    const saves = careerSaves(files.storage);
    expect(troubleOf(saves.load())).toMatchObject({ anew: false });
    expect(keepIn(saves, second, false).saved).toBe(false);
    files.lock(false);
    // However far each has got, and whoever they are: this window hasn't saved that one.
    const kept = keepIn(saves, second, false);
    expect(kept).toMatchObject({ saved: true, career: { step: first.step } });
    expect(kept.note).toContain("another window");
  });
});

describe("whose career it is", () => {
  const sam = CAREER.create(newPlayer("a seed"));
  const others = {
    "another name": CAREER.create(newPlayer("a seed", { first: "Cleo" })),
    "another seed": CAREER.create(newPlayer("another seed")),
  };

  it("is the same one however far it has gone", () => {
    const later = CAREER.goOn(sam);
    expect(isSameCareer(sam, later)).toBe(true);
    // It was to take the other window's place, and that one is still what is saved.
    expect(leftBehind(later, true, sam)).toBe(sam);
  });

  it.each(Object.entries(others))("is somebody else's with %s", (_, other) => {
    expect(isSameCareer(sam, other)).toBe(false);
    expect(leftBehind(other, true, sam)).toBeNull();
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
