import { currentLeg } from "../../match/match";
import { DataError, readBoolean, readList, readNumber, readObject, readString } from "../../plain";
import { type PlaySnapshot, restorePlay, snapshotPlay } from "../../play/play";
import { readPlaySnapshot } from "../../play/snapshot";
import { createRngStream, MAX_STREAM_DRAWS, type RngStream } from "../../rng";
import { NewerSaveError } from "../../save-file";
import { MOST_LEGS } from "./format";
import {
  type CareerMatch,
  configFor,
  handFor,
  type LegRecord,
  scoreAfter,
  starterOf,
} from "./match";
import { type Heart, readHeart } from "./pressure";
import { PLAYER, type Side } from "./score";
import {
  assertSetup,
  type MatchSetup,
  plainSetup,
  readSetup,
  readSide,
  startScoreOf,
} from "./setup";
import { type LegTally, readTally, tallyOf } from "./tally";

/**
 * A career match as plain data, taken at any step, also in the middle of a visit or with a dart in the
 * air. It goes on from there exactly as it would have, chance included.
 *
 * The score isn't in it: it follows from who won each leg, so a save can't say one thing and hold
 * another.
 */
export const MATCH_VERSION = 2;
/** Without a start that a throw at the bull has settled, it is what the first version was, and says so. */
const PLAIN_VERSION = 1;

export interface MatchSnapshot {
  readonly version: typeof MATCH_VERSION | typeof PLAIN_VERSION;
  readonly setup: MatchSetup;
  readonly legs: readonly LegRecord[];
  readonly heart: Heart;
  readonly play: PlaySnapshot;
  /** Where the match's chance stands. */
  readonly rng: { readonly seed: string; readonly draws: number };
  /** There once a throw at the bull has settled who starts, also before the first step of the match. */
  readonly settled?: true;
}

export function snapshotMatch(match: CareerMatch, rng: RngStream, settled = false): MatchSnapshot {
  const { setup, legs, heart, play } = match;
  const known = { setup: plainSetup(setup), legs, heart };
  const plain = JSON.parse(JSON.stringify(known)) as Pick<
    MatchSnapshot,
    "setup" | "legs" | "heart"
  >;
  return {
    version: settled ? MATCH_VERSION : PLAIN_VERSION,
    ...plain,
    play: snapshotPlay(play),
    rng: { seed: rng.seed, draws: rng.draws },
    ...(settled ? { settled } : {}),
  };
}

/** Picks a match up again. Throws a `RangeError` for a snapshot whose parts don't fit together. */
export function restoreMatch(snapshot: MatchSnapshot): { match: CareerMatch; rng: RngStream } {
  const { setup, legs, heart, play: at } = snapshot;
  assertSetup(setup);
  const score = scoreAfter(setup, legs);
  // The leg on show: the last finished one once it is won, the next one before.
  const finished = legs.at(-1);
  const before = legs.slice(0, -1);
  const config = (starter: Side) => ({
    ...configFor(setup, starter, 1),
    throw: handFor(setup).throw,
  });
  const play = replayed(() => restorePlay(config(at.firstStarter === 1 ? 1 : 0), at));
  const { winner } = play.match;
  const expected = winner === null ? score : scoreAfter(setup, before);
  if (winner !== null && (finished?.winner !== winner || !finished.played)) {
    throw new RangeError("the leg on show isn't the last finished one");
  }
  if (winner === null && score.winner !== null) throw new RangeError("the match is over already");
  if (at.firstStarter !== starterOf(setup, expected)) {
    throw new RangeError(`player ${at.firstStarter} doesn't start this leg`);
  }
  legs.forEach((leg, i) => {
    const then = scoreAfter(setup, legs.slice(0, i));
    if (leg.set !== then.sets.length - 1 || leg.starter !== starterOf(setup, then)) {
      throw new RangeError(`leg ${i} doesn't fit the match`);
    }
    if (setup.opponent === null && leg.winner !== PLAYER) {
      throw new RangeError(`leg ${i} was won by an opponent who isn't there`);
    }
    leg.tallies.forEach((tally, side) => {
      const out = tally.points === startScoreOf(setup);
      if (out !== (side === leg.winner) || out !== (tally.checkout !== null)) {
        throw new RangeError(`leg ${i} wasn't won with these darts`);
      }
    });
    if (leg.thrown !== undefined && (leg.played || leg.thrown.darts > leg.tallies[0].darts)) {
      throw new RangeError(`leg ${i} has more of the player's darts than were thrown`);
    }
  });
  if (winner !== null && finished !== undefined) {
    const rules = { startScore: startScoreOf(setup), doubleIn: setup.length.doubleIn === true };
    finished.tallies.forEach((tally, side) => {
      if (!sameDarts(tally, tallyOf(currentLeg(play.match), side, rules))) {
        throw new RangeError("the leg on show was thrown with other darts");
      }
    });
  }
  return {
    match: { setup, score, legs, play, heart },
    rng: createRngStream(snapshot.rng.seed, snapshot.rng.draws),
  };
}

/** What `restore` gives. Play that can't have happened is an error in the data, whatever finds it. */
function replayed<T>(restore: () => T): T {
  try {
    return restore();
  } catch (cause) {
    if (cause instanceof RangeError) throw cause;
    const why = cause instanceof Error ? cause.message : String(cause);
    throw new RangeError(`the leg can't have been played: ${why}`, { cause });
  }
}

/**
 * Whether both are the same darts. Only what no rule of counting can change is compared, so a save
 * still loads when a later game counts attempts at a double, say, in another way.
 */
function sameDarts(a: LegTally, b: LegTally): boolean {
  return a.darts === b.darts && a.points === b.points && a.checkout === b.checkout;
}

/**
 * Reads a snapshot from data of unknown shape. Whether its parts fit is `restoreMatch`'s check. Throws a
 * `NewerSaveError` for one from a newer game, whatever fields that has.
 */
export function readMatchSnapshot(value: unknown, path: string): MatchSnapshot {
  const version = versionOf(value);
  if (version !== null && version > MATCH_VERSION) {
    throw new NewerSaveError(version, MATCH_VERSION);
  }
  const o = readObject(
    value,
    path,
    ["version", "setup", "legs", "heart", "play", "rng"],
    ["settled"],
  );
  if (o.version !== MATCH_VERSION && o.version !== PLAIN_VERSION) {
    throw new DataError(`${path}.version must be 1 or ${MATCH_VERSION}: ${String(o.version)}`);
  }
  const rng = readObject(o.rng, `${path}.rng`, ["seed", "draws"]);
  if (o.settled !== undefined && o.settled !== true) {
    throw new DataError(`${path}.settled can only be true`);
  }
  if (o.version === MATCH_VERSION && o.settled === undefined) {
    throw new DataError(`${path}.settled must be there in version ${MATCH_VERSION}`);
  }
  return {
    // The first builds with a throw at the bull wrote `settled` into version 1.
    version: o.settled === true ? MATCH_VERSION : PLAIN_VERSION,
    setup: readSetup(o.setup, `${path}.setup`),
    legs: readList(o.legs, `${path}.legs`, readLeg, MOST_LEGS),
    heart: readHeart(o.heart, `${path}.heart`),
    play: readPlaySnapshot(o.play, `${path}.play`),
    rng: {
      seed: readString(rng.seed, `${path}.rng.seed`, { maxLength: 500 }),
      draws: readNumber(rng.draws, `${path}.rng.draws`, {
        min: 0,
        max: MAX_STREAM_DRAWS,
        integer: true,
      }),
    },
    ...(o.settled === true ? { settled: true } : {}),
  };
}

function versionOf(value: unknown): number | null {
  if (typeof value !== "object" || value === null || !("version" in value)) return null;
  return Number.isSafeInteger(value.version) ? (value.version as number) : null;
}

export function readLeg(value: unknown, path: string): LegRecord {
  const o = readObject(value, path, ["set", "starter", "winner", "tallies", "played"], ["thrown"]);
  const tallies = readList(o.tallies, `${path}.tallies`, readTally, 2);
  const [own, theirs] = tallies;
  if (own === undefined || theirs === undefined) {
    throw new DataError(`${path}.tallies must have two`);
  }
  return {
    set: readNumber(o.set, `${path}.set`, { min: 0, max: MOST_LEGS, integer: true }),
    starter: readSide(o.starter, `${path}.starter`),
    winner: readSide(o.winner, `${path}.winner`),
    tallies: [own, theirs],
    played: readBoolean(o.played, `${path}.played`),
    ...(o.thrown === undefined ? {} : { thrown: readTally(o.thrown, `${path}.thrown`) }),
  };
}
