import { readBoolean, readNumber, readObject } from "../../plain";

/**
 * Pressure: what the moment does to a hand. It comes from where the match stands and who is watching,
 * goes through the player's nerve, and ends in a heart that beats faster and pushes the sway with every
 * beat. The player sees and hears the heart, and a held breath calms it.
 */

/** Where the match is played. */
export interface Stage {
  /** How many are watching and how loud they are, from 0 (nobody) to 1 (the biggest hall there is). */
  readonly crowd: number;
  readonly television: boolean;
  /** How much hangs on the match, from 0 (a pub league night) to 1 (the World Championship final). */
  readonly stake: number;
}

/** A back room with nobody in it, as for a practice match. */
export const QUIET_STAGE: Stage = Object.freeze({ crowd: 0, television: false, stake: 0 });

/** The moment of the match, for whoever's pressure it is. */
export interface Moment {
  readonly stage: Stage;
  /** This leg wins the match for either player. */
  readonly decidingLeg: boolean;
  /** This is the last possible set, in a match with more than one. */
  readonly decidingSet: boolean;
  /** The dart in hand can win the leg. */
  readonly legDart: boolean;
  /** The dart in hand can win the match. */
  readonly matchDart: boolean;
  /** The other one wins the match if they win this leg. */
  readonly mustHold: boolean;
}

/** What each part of a moment adds to the pressure. They add up to a little over 1. */
export const PRESSURE_TABLE = Object.freeze({
  crowd: 0.2,
  television: 0.08,
  stake: 0.15,
  decidingLeg: 0.22,
  decidingSet: 0.06,
  mustHold: 0.08,
  legDart: 0.08,
  matchDart: 0.26,
});

/** The pressure of a moment, from 0 to 1, before anybody's nerve. */
export function pressureOf(moment: Moment): number {
  const t = PRESSURE_TABLE;
  const sum =
    t.crowd * moment.stage.crowd +
    t.stake * moment.stage.stake +
    (moment.stage.television ? t.television : 0) +
    (moment.decidingLeg ? t.decidingLeg : 0) +
    (moment.decidingSet ? t.decidingSet : 0) +
    (moment.mustHold ? t.mustHold : 0) +
    (moment.legDart ? t.legDart : 0) +
    (moment.matchDart ? t.matchDart : 0);
  return Math.min(1, sum);
}

/** The player's heart, stepped with the match. */
export interface Heart {
  /** Where it is in its beat, from 0 up to 1. A beat starts at 0. */
  readonly phase: number;
  /** How hard it is going, from 0 (at rest) to 1. */
  readonly level: number;
  /** How far the hand has tightened for a dart that can win the leg, from 0 to 1 (`Hand.closing`). */
  readonly closing: number;
}

export const CALM_HEART: Heart = Object.freeze({ phase: 0, level: 0, closing: 0 });

const REST_BPM = 64;
const RACING_BPM = 148;
/** How long the heart takes to follow the moment, and the hand a finish: time constants. */
const FOLLOW_MS = 700;
const TIGHTEN_MS = 250;
/** The share of the heart's level a fully settled breath takes away. */
export const BREATH_CALMS = 0.55;
/** What a racing heart adds to the sway's size: all the time, and at the top of a beat. */
const STEADY_SWAY = 0.2;
const BEAT_SWAY = 0.55;

/**
 * Moves the heart on. `felt` is the pressure that gets through (`pressureOf` times `Hand.feels`),
 * `closing` whether the dart in hand can win the leg, and `steadiness` how settled the breath is.
 */
export function stepHeart(
  heart: Heart,
  felt: number,
  closing: boolean,
  steadiness: number,
  dtMs: number,
): Heart {
  const target = felt * (1 - BREATH_CALMS * steadiness);
  const phase = heart.phase + ((heartRate(heart) / 60) * dtMs) / 1000;
  return {
    phase: phase - Math.floor(phase),
    level: towards(heart.level, target, FOLLOW_MS, dtMs),
    closing: towards(heart.closing, closing ? 1 : 0, TIGHTEN_MS, dtMs),
  };
}

/** Beats a minute. */
export function heartRate({ level }: Pick<Heart, "level">): number {
  return REST_BPM + (RACING_BPM - REST_BPM) * level;
}

/**
 * The beat as it is felt, from 0 to 1: a strong bump and a weaker one after it. It is smooth all the
 * way round, so the sway it moves never jumps.
 */
export function heartBeat(phase: number): number {
  return Math.max(bump(phase, 0.12, 0.12), 0.6 * bump(phase, 0.4, 0.14));
}

/** How much wider the heart makes the sway at this moment of its beat: 1 at rest. */
export function heartSway({ level, phase }: Pick<Heart, "level" | "phase">): number {
  return 1 + level * (STEADY_SWAY + BEAT_SWAY * heartBeat(phase));
}

/** Reads a stage from a save. */
export function readStage(value: unknown, path: string): Stage {
  const o = readObject(value, path, ["crowd", "television", "stake"]);
  const share = { min: 0, max: 1 };
  return {
    crowd: readNumber(o.crowd, `${path}.crowd`, share),
    television: readBoolean(o.television, `${path}.television`),
    stake: readNumber(o.stake, `${path}.stake`, share),
  };
}

/** Reads a heart from a save. */
export function readHeart(value: unknown, path: string): Heart {
  const o = readObject(value, path, ["phase", "level", "closing"]);
  const share = { min: 0, max: 1 };
  return {
    phase: readNumber(o.phase, `${path}.phase`, share),
    level: readNumber(o.level, `${path}.level`, share),
    closing: readNumber(o.closing, `${path}.closing`, share),
  };
}

/** A raised cosine around `middle`, `half` wide to either side, and nothing outside it. */
function bump(phase: number, middle: number, half: number): number {
  const off = Math.abs(phase - middle);
  return off >= half ? 0 : (1 + Math.cos((Math.PI * off) / half)) / 2;
}

function towards(from: number, to: number, constantMs: number, dtMs: number): number {
  return to + (from - to) * Math.exp(-dtMs / constantMs);
}
