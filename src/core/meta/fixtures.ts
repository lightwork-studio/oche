import { GAME_CONTENT } from "../content/game";
import { PLACEHOLDER_LADDER } from "../content/ladder";
import { dealLeg } from "../run/deal";
import { ladderOf, type NewRun, type RunState, startRun } from "../run/run";
import type { LegRecord, LegTally } from "../run/tally";

/** Runs and legs for the profile's tests and scenes: only what a profile counts. */

/** A finished leg of 501 in 15 darts, on the double 16, with `changed` and `tally` different. */
export function legWon(changed: Partial<LegRecord> = {}, tally: Partial<LegTally> = {}): LegRecord {
  return {
    leg: 0,
    won: true,
    darts: 15,
    scored: 501,
    bestVisit: 140,
    checkout: 32,
    tally: {
      venue: "back-room",
      opponent: "regular",
      risk: null,
      bestVisit: 140,
      tons: 2,
      maximums: 0,
      trebles: 5,
      doubles: 1,
      bulls: 0,
      misses: 1,
      busts: 0,
      finish: "D16",
      gold: 60,
      basePay: 50,
      ...tally,
    },
    ...changed,
  };
}

/** A leg lost after 18 darts, 101 short. */
export function legLost(tally: Partial<LegTally> = {}): LegRecord {
  return legWon(
    { won: false, darts: 18, scored: 400, bestVisit: 100, checkout: null },
    { finish: null, doubles: 0, bestVisit: 100, tons: 1, gold: 30, basePay: 25, ...tally },
  );
}

/**
 * A run on `seed` that has finished `results`, given in order: each is of the leg after the last one won.
 * The run is lost with the first loss it has no spare leg for, or won with the ladder's last leg.
 */
export function runWith(
  played: readonly LegRecord[],
  start: NewRun = {},
  seed = "profile",
): RunState {
  const run = startRun(seed, PLACEHOLDER_LADDER, undefined, GAME_CONTENT, start);
  const legs = PLACEHOLDER_LADDER.legs.length;
  let won = 0;
  const results = played.map((r) => ({ ...r, leg: r.won ? won++ : won }));
  const lost = results.length - won > run.terms.spares;
  const status = lost ? "lost" : won === legs ? "won" : "playing";
  const leg = status === "won" ? won - 1 : won;
  return {
    ...run,
    ...dealLeg(ladderOf(run, PLACEHOLDER_LADDER), GAME_CONTENT, run.seed, leg, results),
    results,
    status,
    leg,
  };
}
