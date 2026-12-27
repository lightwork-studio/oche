import type { OpponentProfile } from "../../ai/opponent";
import {
  DataError,
  readChoice,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../../plain";
import { type Attributes, readAttributes } from "../player/attributes";
import { DIFFICULTIES, MAX_FORM, type Shape } from "../player/hand";
import type { MatchLength } from "../tour/types";
import { readLength } from "./format";
import { readStage, type Stage } from "./pressure";
import { PLAYER, type Side } from "./score";

/** Everything a career match starts from. It stays the same to the end. */
export interface MatchSetup {
  readonly length: MatchLength;
  readonly firstStarter: Side;
  readonly attributes: Attributes;
  readonly shape: Shape;
  /** Null for a player alone at the board. */
  readonly opponent: CareerOpponent | null;
  readonly stage: Stage;
  /** 501 when left out. */
  readonly startScore?: number;
}

export interface CareerOpponent {
  readonly name: string;
  /** How they throw, before the difficulty. */
  readonly profile: OpponentProfile;
  /** From 0 to 100. At 50 pressure changes nothing, below it widens their scatter, above it narrows. */
  readonly nerve: number;
}

/** The best average an opponent can have, on any difficulty. The opponent AI can't throw much better. */
export const MOST_AVERAGE = 175;

export const CAREER_START_SCORE = 501;

export function startScoreOf({ startScore = CAREER_START_SCORE }: MatchSetup): number {
  return startScore;
}

/** The setup with only the fields a save has, whatever else the objects it was made of carry. */
export function plainSetup({
  length: { legs, sets, clear, doubleIn },
  firstStarter,
  attributes: a,
  shape: { form, freshness, age, difficulty },
  opponent,
  stage: { crowd, television, stake },
  startScore,
}: MatchSetup): MatchSetup {
  return {
    length: {
      legs,
      ...(sets === undefined ? {} : { sets }),
      ...(clear === undefined ? {} : { clear }),
      ...(doubleIn === undefined ? {} : { doubleIn }),
    },
    firstStarter,
    attributes: {
      steadiness: a.steadiness,
      rhythm: a.rhythm,
      grouping: a.grouping,
      breath: a.breath,
      finishing: a.finishing,
      nerve: a.nerve,
    },
    shape: { form, freshness, age, difficulty },
    opponent:
      opponent === null
        ? null
        : {
            name: opponent.name,
            profile: {
              average: opponent.profile.average,
              checkoutRate: opponent.profile.checkoutRate,
            },
            nerve: opponent.nerve,
          },
    stage: { crowd, television, stake },
    ...(startScore === undefined ? {} : { startScore }),
  };
}

/**
 * Throws a `RangeError` for a setup nobody can play. The limits are those of a save, so a match that
 * starts can always be saved and loaded.
 */
export function assertSetup(setup: MatchSetup): void {
  readSetup(plainSetup(setup), "setup");
}

/** Reads a setup from a save. */
export function readSetup(value: unknown, path: string): MatchSetup {
  const o = readObject(
    value,
    path,
    ["length", "firstStarter", "attributes", "shape", "opponent", "stage"],
    ["startScore"],
  );
  const setup: MatchSetup = {
    length: readLength(o.length, `${path}.length`),
    firstStarter: readSide(o.firstStarter, `${path}.firstStarter`),
    attributes: readAttributes(o.attributes, `${path}.attributes`),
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
  if (setup.opponent === null && setup.firstStarter !== PLAYER) {
    throw new DataError(`${path}.firstStarter: a player alone at the board throws first`);
  }
  return setup;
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
    average: readNumber(p.average, `${path}.profile.average`, { min: 1, max: MOST_AVERAGE }),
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

export function readSide(value: unknown, path: string): Side {
  return readNumber(value, path, { min: 0, max: 1, integer: true }) as Side;
}
