/** What `pnpm saves:ends` (`write.ts`) needs of today's game, in one file for it to bundle. */
export { changesIn, problemsIn } from "./expected";
export { endOf, playedWith } from "./record";

/** The fewest letters that say why a leg ends otherwise. */
export const SHORTEST_REASON = 20;
