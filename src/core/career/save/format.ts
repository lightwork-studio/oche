import { DataError } from "../../plain";
import type { Migration, SaveFormat } from "../../save-file";
import { CAREER_VERSION } from "../types";

/** Nothing else of the career has changed. A drill that waits is something no game of version 1 could save. */
const fromV1: Migration = (data) => {
  if (typeof data !== "object" || data === null) return data;
  if ("drill" in data && data.drill !== null) {
    throw new DataError("career.drill can't be there in version 1, which had no drills to play");
  }
  return { ...data, version: 2 };
};

/**
 * The envelope of a career's save. It is on its own, as the title reads it before the rest of the career
 * is loaded (`ui/career/title-line.ts`). Its version has nothing to do with the versions of the run's save.
 *
 * People have played with every version below, so none of them changes any more, the newest included:
 * whatever changes the career's shape or the packed world's makes a new version, and `migrations[v]`
 * brings the data of version `v` up to the next. An older game then says that a newer one has the career
 * and leaves it alone, where it would take it for damaged otherwise. `fixtures/` holds files of the
 * versions before, as the games of that time wrote them, and they keep loading.
 *
 * - 1: the career people tried out first. No drill could be played.
 * - 2: a drill that waits at the board has its board (`DrillInPlay`).
 */
export const CAREER_FORMAT: SaveFormat = {
  format: "oche-career",
  version: CAREER_VERSION,
  migrations: { 1: fromV1 },
};
