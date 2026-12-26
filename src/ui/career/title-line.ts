import { CAREER_FORMAT } from "../../core/career/save/format";
import { readNumber } from "../../core/plain";
import { decodeSaveFile, NewerSaveError } from "../../core/save-file";
import { CAREER_SLOT } from "../../platform/career-slot";
import { type SaveStorage, slotFiles } from "../../platform/save-slot";

/** What the title says of the career until its file has been read. */
export const CAREER_PLAIN = "Your own player";
const NO_CAREER = "Start a new one";
const NEWER = "From a newer version of the game";
const UNREADABLE = "It can't be read right now";

/**
 * Where the saved career stands, in a few words for the title. It only looks: nothing is written or kept, and
 * of the career itself it reads no more than the season and the week. A file that another program holds isn't
 * waited for. It never throws. What is wrong with a career is said in full where it is opened.
 */
export function careerLine(storage: SaveStorage | null): string {
  if (storage === null) return NO_CAREER;
  const files = slotFiles(CAREER_SLOT);
  let line = NO_CAREER;
  for (const file of [files.save, files.backup]) {
    try {
      const text = storage.read(file, "quick");
      if (text !== null) return decodeSaveFile(text, CAREER_FORMAT, whenOf);
    } catch (error) {
      if (error instanceof NewerSaveError) return NEWER;
      line = UNREADABLE;
    }
  }
  return line;
}

function whenOf(data: unknown): string {
  const { world } = data as { world?: { season?: unknown; week?: unknown } };
  const whole = { min: 1, integer: true };
  const season = readNumber(world?.season, "career.world.season", whole);
  const week = readNumber(world?.week, "career.world.week", whole);
  return `Season ${season}, week ${week}`;
}
