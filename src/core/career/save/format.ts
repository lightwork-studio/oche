import type { SaveFormat } from "../../save-file";
import { CAREER_VERSION } from "../types";

/**
 * The envelope of a career's save. It is on its own, as the title reads it before the rest of the career
 * is loaded (`ui/career/title-line.ts`). Its version has nothing to do with the versions of the run's save.
 *
 * People have played with version 1, so it doesn't change any more. `fixtures/` holds careers it wrote, and
 * they keep loading. A new version, with a step in `migrations` that brings the data of the one before up to
 * it, is needed for every change to the career's shape or the packed world's, and also for a change to what
 * a saved career is checked against as it is read. Without one, the careers people have are refused as
 * damaged, and a plain change of balance is enough for that. `world/check.ts` and `read.ts` compare them
 * with today's:
 *
 * - calendar (`tour/calendar.ts`): the events' IDs, weeks, days, order, sizes and rounds, the legs of the
 *   School's and the invitational's matches, how many get through a qualifier and to what, and the prize
 *   money of each event in total
 * - draws and results (`tour/draws.ts`, `tour/play.ts`): who meets whom after each round, the highest score
 *   of a match, which events are titles, how long results and draws are kept, and the invitational's points
 * - pub league (`tour/pub.ts`, `PUB_AUTUMN`): its teams, their players and its nights
 * - people (`world/people.ts`): `POPULATION`, `CARDS` and `OLDEST`
 * - IDs of what is chosen, worn or named, such as gear and its parts, drills, rooms, ways to travel,
 *   difficulties, countries, and the kinds of goals, money and messages
 * - limits: the slots of a week, and the least and the most of attributes, form and all else with a range
 * - match at the board: its seed (`matchSeed`), and the rules its darts are played again by
 */
export const CAREER_FORMAT: SaveFormat = {
  format: "oche-career",
  version: CAREER_VERSION,
  migrations: {},
};
