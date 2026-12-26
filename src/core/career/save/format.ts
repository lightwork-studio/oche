import type { SaveFormat } from "../../save-file";
import { CAREER_VERSION } from "../types";

/**
 * The envelope of a career's save. It is on its own, as the title reads it before the rest of the career
 * is loaded (`ui/career/title-line.ts`). Its version has nothing to do with the versions of the run's save.
 *
 * Until the career is released, version 1 may still change: a build from before a change can refuse a
 * newer career as damaged. From the release on, every change to the career's shape or to the packed
 * world's needs a new version, and `migrations[v]` brings the data of version `v` up to the next.
 */
export const CAREER_FORMAT: SaveFormat = {
  format: "oche-career",
  version: CAREER_VERSION,
  migrations: {},
};
