import { type Ladder, venueOf } from "../content/ladder";
import { ID_PATTERN } from "../content/schema";
import { currentLeg, type Dart, type MatchState, visitDartsOf } from "../match/match";
import { plainVisit, wonOutright } from "../match/plain-score";
import { legStats } from "../match/stats";
import {
  DataError,
  readBoolean,
  readChoice,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../plain";
import { type Against, facing, RISKS, type Risk } from "./choice";
import type { Wallet } from "./economy";

/**
 * What the run keeps of each finished leg: how the player did, and the rest of what the profile
 * (`meta/profile.ts`) counts. It is in the run, not only in the profile, because the two are saved in
 * files of their own: when the game stops between the two saves, the profile catches up from here.
 */

/** How the player did in one finished leg. */
export interface LegRecord {
  /**
   * The ladder index of the leg. A leg lost with a spare leg left is played again (`terms.ts`), so one
   * leg can have more than one record, each lost but the last.
   */
  readonly leg: number;
  readonly won: boolean;
  /**
   * Darts the player threw, including darts the visit timer counted as misses. In a leg in play, those
   * of the finished visits, as with everything here but the gold: that is paid dart by dart, and a bust
   * takes none of it back.
   */
  readonly darts: number;
  /** Points the player took off the start score. */
  readonly scored: number;
  /** The player's highest-scoring visit, 0 when every visit scored nothing. */
  readonly bestVisit: number;
  /** The score the player checked out from, or null for a lost leg. */
  readonly checkout: number | null;
  /** The rest of the leg, or null for one finished before version 10 of the save, which kept none. */
  readonly tally: LegTally | null;
}

/**
 * What the player's darts did in a leg, and where and against whom.
 *
 * `bestVisit`, `tons` and `maximums` count a visit as a board without upgrades would (`plainVisit`),
 * unlike `LegRecord.bestVisit`: a 180 is three treble 20s, however much a build makes a dart worth.
 * They go by its first three darts (`TALLY_DARTS`), so a style that throws four doesn't come by them
 * more easily than the rest, and one that throws two has no 180.
 */
export interface LegTally {
  readonly venue: string;
  /** The opponent, by ID. */
  readonly opponent: string;
  /** Which card the player picked, or null on a leg without a choice. */
  readonly risk: Risk | null;
  /** The best visit, 0 when none scored. At most 180, whatever darts a style gives. */
  readonly bestVisit: number;
  /** Visits of 100 or more, those of 180 included. */
  readonly tons: number;
  /** Visits of 180. */
  readonly maximums: number;
  readonly trebles: number;
  readonly doubles: number;
  /** Darts in the bull or the outer bull. */
  readonly bulls: number;
  readonly misses: number;
  /** Visits that bust. */
  readonly busts: number;
  /** The bed the player won the leg on (`bedOf`), or null for a lost leg. */
  readonly finish: string | null;
  /** Gold the leg paid: its darts', and for a win the picked card's or the leg's purse. */
  readonly gold: number;
  /**
   * The base pay: what `gold` would have been without the player's upgrades and set bonuses
   * (`base-pay.ts`), the picked card's gold or the leg's purse included.
   */
  readonly basePay: number;
}

/** What the player holds as a leg ends: the run's wallet, and the leg's base pay. */
export interface LegWallet extends Wallet {
  readonly basePay: number;
}

/** The darts of a visit that count towards a ton, a maximum and the best visit: what a 180 takes. */
export const TALLY_DARTS = 3;

/** The visits that count as a ton and as a maximum, in points. */
export const TON = 100;
export const MAXIMUM = 180;

/** A bed's short name: `D16`, `T20`, `S5`, `BULL` or `25`. A miss has none. */
export function bedOf({ ring, segment }: Dart["hit"]): string | null {
  switch (ring) {
    case "single":
      return `S${segment}`;
    case "double":
      return `D${segment}`;
    case "treble":
      return `T${segment}`;
    case "outer-bull":
      return "25";
    case "bull":
      return "BULL";
    case "miss":
      return null;
  }
}

/** The beds `bedOf` names. */
export const BED_PATTERN = /^(?:[SDT](?:[1-9]|1\d|20)|25|BULL)$/;

/**
 * The record of the leg `match` plays, for `player`: of the whole leg once it is over, and before
 * that of the visits finished so far. `wallet` is the gold the player holds in the leg, and the
 * leg's base pay.
 */
export function recordLeg(
  run: Against & { readonly leg: number; readonly gold: number },
  match: MatchState,
  player: number,
  ladder: Ladder,
  wallet: Omit<LegWallet, "score">,
): LegRecord {
  const won = match.winner === player;
  const stats = legStats(match)[player];
  if (stats === undefined) throw new Error("the leg has no player");
  const visits = currentLeg(match).visits.filter((v) => v.player === player);
  const darts = visits.flatMap((v) => v.darts);
  const own = Math.min(TALLY_DARTS, visitDartsOf(match.config, player));
  const plain = visits.map((v) => plainVisit(v, own));
  const hits = (...rings: Dart["hit"]["ring"][]): number =>
    darts.filter((d) => rings.includes(d.hit.ring)).length;
  const foe = facing(run);
  if (foe === null) throw new Error("the leg's opponent was never picked");
  const prize = won ? foe.gold : 0;
  const last = darts[darts.length - 1];
  return {
    leg: run.leg,
    won,
    // Not `legStats`' numbers, which have the visit being thrown in them. A bust can take its points back.
    darts: darts.length,
    scored: visits.reduce((points, v) => points + v.scored, 0),
    // A Shanghai takes off all there was, so it counts for what its darts are worth on the board.
    bestVisit: visits.reduce(
      (best, v) => Math.max(best, wonOutright(v) ? plainVisit(v, v.darts.length) : v.scored),
      0,
    ),
    checkout: won ? stats.checkout : null,
    tally: {
      venue: venueOf(ladder, run.leg).id,
      opponent: foe.opponent,
      risk: run.choice?.picked ?? null,
      bestVisit: Math.max(0, ...plain),
      tons: plain.filter((points) => points >= TON).length,
      maximums: plain.filter((points) => points >= MAXIMUM).length,
      trebles: hits("treble"),
      doubles: hits("double"),
      bulls: hits("bull", "outer-bull"),
      misses: hits("miss"),
      busts: visits.filter((v) => v.bust !== null).length,
      finish: won && last !== undefined ? bedOf(last.hit) : null,
      gold: Math.max(0, wallet.gold - run.gold) + prize,
      basePay: wallet.basePay + prize,
    },
  };
}

/** Reads a `LegRecord` from data of unknown shape. Throws a `DataError` naming the problem. */
export function readLegRecord(value: unknown, path: string): LegRecord {
  const r = readObject(value, path, [
    "leg",
    "won",
    "darts",
    "scored",
    "bestVisit",
    "checkout",
    "tally",
  ]);
  const record: LegRecord = {
    leg: readNumber(r.leg, `${path}.leg`, { min: 0, integer: true }),
    won: readBoolean(r.won, `${path}.won`),
    darts: readNumber(r.darts, `${path}.darts`, { min: 0, integer: true }),
    scored: readNumber(r.scored, `${path}.scored`),
    bestVisit: readNumber(r.bestVisit, `${path}.bestVisit`),
    checkout: readNullable(r.checkout, `${path}.checkout`, readNumber),
    tally: readNullable(r.tally, `${path}.tally`, readTally),
  };
  if (record.won !== (record.checkout !== null)) {
    throw new DataError(`${path}: a won leg has a checkout, and a lost one doesn't`);
  }
  if (!record.won && record.tally !== null && record.tally.finish !== null) {
    throw new DataError(`${path}.tally: a lost leg has no finish`);
  }
  return record;
}

const COUNTS = [
  "bestVisit",
  "tons",
  "maximums",
  "trebles",
  "doubles",
  "bulls",
  "misses",
  "busts",
  "gold",
  "basePay",
];

function readTally(value: unknown, path: string): LegTally {
  const t = readObject(value, path, ["venue", "opponent", "risk", "finish", ...COUNTS]);
  const count = (field: string): number =>
    readNumber(t[field], `${path}.${field}`, { min: 0, integer: true });
  return {
    venue: readString(t.venue, `${path}.venue`, { pattern: ID_PATTERN }),
    opponent: readString(t.opponent, `${path}.opponent`, { pattern: ID_PATTERN }),
    risk: readNullable(t.risk, `${path}.risk`, (v, p) => readChoice(v, p, RISKS)),
    bestVisit: count("bestVisit"),
    tons: count("tons"),
    maximums: count("maximums"),
    trebles: count("trebles"),
    doubles: count("doubles"),
    bulls: count("bulls"),
    misses: count("misses"),
    busts: count("busts"),
    finish: readNullable(t.finish, `${path}.finish`, (v, p) =>
      readString(v, p, { pattern: BED_PATTERN }),
    ),
    gold: count("gold"),
    basePay: count("basePay"),
  };
}
