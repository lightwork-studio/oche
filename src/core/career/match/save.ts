import type { OpponentProfile } from "../../ai/opponent";
import {
  DataError,
  readBoolean,
  readChoice,
  readList,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../../plain";
import { type PlaySnapshot, restorePlay, snapshotPlay } from "../../play/play";
import { readPlaySnapshot } from "../../play/snapshot";
import { createRngStream, MAX_STREAM_DRAWS, type RngStream } from "../../rng";
import { type Attributes, readAttributes } from "../player/attributes";
import { DIFFICULTIES, MAX_FORM, type Shape } from "../player/hand";
import { readLength } from "./format";
import {
  assertSetup,
  type CareerMatch,
  type CareerOpponent,
  configFor,
  handFor,
  type LegRecord,
  type MatchSetup,
  scoreAfter,
  starterOf,
} from "./match";
import { type Heart, readHeart, readStage } from "./pressure";
import type { Side } from "./score";
import { readTally } from "./tally";

/**
 * A career match as plain data, taken at any step, also in the middle of a visit or with a dart in the
 * air. It goes on from there exactly as it would have, chance included.
 *
 * The score isn't in it: it follows from who won each leg, so a save can't say one thing and hold
 * another.
 */
export const MATCH_VERSION = 1;

export interface MatchSnapshot {
  readonly version: typeof MATCH_VERSION;
  readonly setup: MatchSetup;
  readonly legs: readonly LegRecord[];
  readonly heart: Heart;
  readonly play: PlaySnapshot;
  /** Where the match's chance stands. */
  readonly rng: { readonly seed: string; readonly draws: number };
}

export function snapshotMatch(match: CareerMatch, rng: RngStream): MatchSnapshot {
  const { setup, legs, heart, play } = match;
  const plain = JSON.parse(JSON.stringify({ setup, legs, heart })) as Pick<
    MatchSnapshot,
    "setup" | "legs" | "heart"
  >;
  return {
    version: MATCH_VERSION,
    ...plain,
    play: snapshotPlay(play),
    rng: { seed: rng.seed, draws: rng.draws },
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
  const play = restorePlay(config(at.firstStarter === 1 ? 1 : 0), at);
  const { winner } = play.match;
  const expected = winner === null ? score : scoreAfter(setup, before);
  if (winner !== null && finished?.winner !== winner) {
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
  });
  return {
    match: { setup, score, legs, play, heart },
    rng: createRngStream(snapshot.rng.seed, snapshot.rng.draws),
  };
}

/** More legs than any match has. */
const MOST_LEGS = 1000;

/** Reads a snapshot from data of unknown shape. Whether its parts fit is `restoreMatch`'s check. */
export function readMatchSnapshot(value: unknown, path: string): MatchSnapshot {
  const o = readObject(value, path, ["version", "setup", "legs", "heart", "play", "rng"]);
  if (o.version !== MATCH_VERSION) {
    throw new DataError(`${path}.version must be ${MATCH_VERSION}: ${String(o.version)}`);
  }
  const rng = readObject(o.rng, `${path}.rng`, ["seed", "draws"]);
  return {
    version: MATCH_VERSION,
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
  };
}

export function readSetup(value: unknown, path: string): MatchSetup {
  const o = readObject(
    value,
    path,
    ["length", "firstStarter", "attributes", "shape", "opponent", "stage"],
    ["startScore"],
  );
  const attributes: Attributes = readAttributes(o.attributes, `${path}.attributes`);
  return {
    length: readLength(o.length, `${path}.length`),
    firstStarter: readSide(o.firstStarter, `${path}.firstStarter`),
    attributes,
    shape: readShape(o.shape, `${path}.shape`),
    opponent: readNullable(o.opponent, `${path}.opponent`, readOpponent),
    stage: readStage(o.stage, `${path}.stage`),
    ...(o.startScore === undefined
      ? {}
      : {
          startScore: readNumber(o.startScore, `${path}.startScore`, {
            min: 2,
            max: 1001,
            integer: true,
          }),
        }),
  };
}

export function readShape(value: unknown, path: string): Shape {
  const o = readObject(value, path, ["form", "freshness", "age", "difficulty"]);
  return {
    form: readNumber(o.form, `${path}.form`, { min: -MAX_FORM, max: MAX_FORM }),
    freshness: readNumber(o.freshness, `${path}.freshness`, { min: 0, max: 100 }),
    age: readNumber(o.age, `${path}.age`, { min: 0, max: 150 }),
    difficulty: readChoice(o.difficulty, `${path}.difficulty`, DIFFICULTIES),
  };
}

function readOpponent(value: unknown, path: string): CareerOpponent {
  const o = readObject(value, path, ["name", "profile", "nerve"]);
  const p = readObject(o.profile, `${path}.profile`, ["average", "checkoutRate"]);
  const profile: OpponentProfile = {
    average: readNumber(p.average, `${path}.profile.average`, { min: 1, max: 175 }),
    checkoutRate: readNumber(p.checkoutRate, `${path}.profile.checkoutRate`, {
      min: 0.001,
      max: 0.99,
    }),
  };
  return {
    name: readString(o.name, `${path}.name`, { maxLength: 200 }),
    profile,
    nerve: readNumber(o.nerve, `${path}.nerve`, { min: 0, max: 100 }),
  };
}

export function readLeg(value: unknown, path: string): LegRecord {
  const o = readObject(value, path, ["set", "starter", "winner", "tallies", "played"]);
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
  };
}

function readSide(value: unknown, path: string): Side {
  return readNumber(value, path, { min: 0, max: 1, integer: true }) as Side;
}
