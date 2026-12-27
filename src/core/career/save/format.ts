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
 * People have played with every version below, so none of them changes any more, the newest included.
 * `fixtures/` holds careers of the versions before, as the games of that time wrote them, and they keep
 * loading. An older game says of a newer version that a newer game has the career, and leaves it alone.
 *
 * - 1: the first career there was online. No drill could be played.
 * - 2: a drill that waits at the board has its board (`DrillInPlay`).
 *
 * A new version, with a step in `migrations` that brings the data of the one before up to it, is needed for
 * every change to the career's shape or the packed world's, and also for a change to what a saved career is
 * checked against as it is read. Without one, the careers people have are refused as damaged, and a plain
 * change of balance is enough for that. `world/check.ts` and `read.ts` compare them with today's:
 *
 * - calendar (`tour/calendar.ts`): the events' IDs, weeks, days, order, sizes and rounds, how many get
 *   through a qualifier and to what, and the prize money of each event in total
 * - lengths (`tour/lengths.ts`): the legs of the School's and the invitational's matches, and of the group
 *   stage of The Group of Four, whose knockout draw is worked out again from its tables
 * - draws and results (`tour/draws.ts`, `tour/play.ts`): who meets whom after each round, which scores a
 *   match can have (`TOP_SCORE`, `SET_LEGS`, `MORE_LEGS`), which events are titles, how long results and
 *   draws are kept, and the invitational's points
 * - pub league (`tour/pub.ts`, `PUB_AUTUMN`): its teams, their players and its nights
 * - people (`world/people.ts`): `POPULATION`, `CARDS` and `OLDEST`
 * - IDs of what is chosen, worn or named, such as gear and its parts, drills, rooms, ways to travel,
 *   difficulties, countries, and the kinds of goals, money and messages
 * - limits: the slots of a week, and the least and the most of attributes, form and all else with a range
 * - match at the board: its seed (`matchSeed`), the rules its darts are played again by, and what is in
 *   `core/play/snapshot.ts`. The runs of the league share that, so a new field it can't do without needs a
 *   new version here, too. So does a lower `crowd.max` or `streak.cap` (`content/economy.ts`), also where
 *   only the balance of those runs was meant.
 * - drill that waits at the board (`restoreDrill` in `drills/drill.ts`): its seed (`drillSeed`), how long each
 *   drill is (`DRILL_LENGTH`), what its board counts down from (`FIRST_FINISH`, `CAREER_START_SCORE`), and what
 *   its notes can hold (`codeOf`, `DARTS_PER_VISIT`, `MOST_HELD_MS`). Its board is read like a match's.
 *   Goals aren't checked, so they can change without a new version, but the factor of a drill that is over is
 *   (`slotDone` in `read.ts`).
 */
export const CAREER_FORMAT: SaveFormat = {
  format: "oche-career",
  version: CAREER_VERSION,
  migrations: { 1: fromV1 },
};
