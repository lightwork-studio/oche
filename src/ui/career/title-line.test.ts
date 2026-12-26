import { describe, expect, it } from "vitest";
import { encodeCareer } from "../../core/career/save/save";
import { encodeSaveFile } from "../../core/save-file";
import { CAREER_SLOT } from "../../platform/career-save";
import { memorySaveStorage, slotFiles } from "../../platform/save-slot";
import { sampleCareer } from "../../scenarios/career/sample";
import { careerLine } from "./title-line";

const { save, backup } = slotFiles(CAREER_SLOT);
const career = sampleCareer("tour");
const good = encodeCareer(career);
const stands = `Season ${career.world.season}, week ${career.world.week}`;

describe("the career's line on the title", () => {
  it("says where the career stands, or that there is none", () => {
    expect(careerLine(memorySaveStorage({ [save]: good }))).toBe(stands);
    expect(careerLine(memorySaveStorage())).toBe("Start a new one");
    expect(careerLine(null)).toBe("Start a new one");
  });

  it("goes by the backup where the career would be opened from it", () => {
    expect(careerLine(memorySaveStorage({ [save]: "{ torn", [backup]: good }))).toBe(stands);
    expect(careerLine(memorySaveStorage({ [backup]: good }))).toBe(stands);
  });

  it("says so when it can't be read, and leaves the files alone", () => {
    const storage = memorySaveStorage({ [save]: "{ torn", [backup]: "null" });
    const before = new Map(storage.files);
    expect(careerLine(storage)).toBe("It can't be read right now");
    expect(storage.files).toEqual(before);
    const empty = encodeSaveFile({ format: "oche-career", version: 1 }, null);
    expect(careerLine(memorySaveStorage({ [save]: empty }))).toBe("It can't be read right now");
    const newer = encodeSaveFile({ format: "oche-career", version: 99 }, {});
    expect(careerLine(memorySaveStorage({ [save]: newer, [backup]: good }))).toBe(
      "From a newer version of the game",
    );
  });

  it("doesn't wait for a file that another program holds", () => {
    const asked: unknown[] = [];
    const held = {
      ...memorySaveStorage(),
      read(_: string, haste?: unknown): string {
        asked.push(haste);
        throw new Error("the file is in use");
      },
    };
    expect(careerLine(held)).toBe("It can't be read right now");
    expect(new Set(asked)).toEqual(new Set(["quick"]));
  });
});
