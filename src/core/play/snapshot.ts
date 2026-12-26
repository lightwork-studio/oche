import type { Hit, Ring } from "../board/hit-test";
import { freezeState } from "../effects/effect";
import type { EffectStates } from "../effects/pipeline";
import { LEG_RULE_LIMITS, type MatchAction } from "../match/match";
import { assertHit } from "../match/rules";
import {
  DataError,
  readBoolean,
  readChoice,
  readList,
  readNullable,
  readNumber,
  readObject,
  readPoint,
} from "../plain";
import type { BasePay } from "../run/base-pay";
import { type EconomyState, WALLET_MAX } from "../run/economy";
import type { SwayWave } from "../throw/sway";
import type { ThrowerState } from "../throw/thrower";
import type { Vec2 } from "../vec2";
import { HEAVE_SHARE } from "./board-motion";
import type { PlayPhase, PlaySnapshot, ThrownDart } from "./play";

/**
 * Reading play back from a save: `readPlaySnapshot` checks data of unknown shape against
 * `PlaySnapshot`, field by field. Whether the snapshot fits a leg is `restorePlay`'s check.
 */

const PHASES: readonly PlayPhase[] = ["aiming", "flight", "visit-over", "leg-over"];
const RINGS: readonly Ring[] = ["miss", "single", "double", "treble", "outer-bull", "bull"];
const OUTCOMES = ["scored", "checkout", "bust"] as const;
/** More darts than any visit can hold, even with darts added. */
const MAX_VISIT_DARTS = 64;
/** More darts than a match would ever count. */
const MAX_ACTIONS = 20_000;
/**
 * Limits on the numbers the leg keeps on running with, far past anything play reaches, so a
 * crafted save can't feed the sway or the hit test numbers that overflow into NaN.
 */
export const SNAPSHOT_LIMITS = Object.freeze({
  /** Waves per sway axis. The game draws four. */
  waves: 16,
  /** A sway wave's frequency ratio. The game draws them under 8. */
  waveRatio: 20,
  /** A sway wave's phase, in radians: one turn. */
  wavePhase: 2 * Math.PI,
  /** Seconds the sway has run in a visit: a day. A visit times out after seconds. */
  swayTimeS: 86_400,
  /** A phase timer, the visit clock, the guard and the breath left, in milliseconds: a day. */
  timerMs: 86_400_000,
  /** The leg's clock, in milliseconds: a week. */
  legMs: 7 * 86_400_000,
  /** How far from the board's centre a point may be, in millimetres. Aim stops at 320. */
  pointMm: 10_000,
  /**
   * How far the board may have swung across when a dart stuck, in millimetres. The most a swell can.
   * Up and down it is `HEAVE_SHARE` of that.
   */
  shiftMm: 72,
  /** Gold and run score, far past anything a run earns: where the economy stops them. */
  wallet: WALLET_MAX,
  /** The crowd and the hot streak. `restorePlay` holds them to the economy table's own tops. */
  meter: 1_000_000,
  /**
   * What one dart scores: as much as the longest leg an effect may set. A dart scores a whole number
   * from 0 after every effect, so a save with half a point, which would leave a score nobody can
   * finish, was never played.
   */
  dartScore: LEG_RULE_LIMITS.startScore,
});

/**
 * Reads a `PlaySnapshot` from data of unknown shape, such as a parsed save. Checks the shape and
 * that every number is finite and in range, and throws a `DataError` naming the first problem.
 * Whether the snapshot fits a leg is `restorePlay`'s check.
 */
export function readPlaySnapshot(value: unknown, path: string): PlaySnapshot {
  const s = readObject(value, path, [
    "firstStarter",
    "actions",
    "effects",
    "economy",
    "basePay",
    "inForce",
    "thrower",
    "aim",
    "spinDeg",
    "darts",
    "turn",
    "phase",
    "phaseMs",
    "visitClockMs",
    "guardMs",
    "record",
    "timeMs",
  ]);
  const timer = (v: unknown, p: string): number =>
    readNumber(v, p, { min: 0, max: SNAPSHOT_LIMITS.timerMs });
  const whole = (v: unknown, p: string): number => readNumber(v, p, { min: 0, integer: true });
  return {
    firstStarter: whole(s.firstStarter, `${path}.firstStarter`),
    actions: readList(s.actions, `${path}.actions`, readAction, MAX_ACTIONS),
    effects: readEffectStates(s.effects, `${path}.effects`),
    economy: readEconomy(s.economy, `${path}.economy`),
    basePay: readBasePay(s.basePay, `${path}.basePay`),
    inForce: readEffectStates(s.inForce, `${path}.inForce`),
    thrower: readThrower(s.thrower, `${path}.thrower`),
    aim: readPoint(s.aim, `${path}.aim`, SNAPSHOT_LIMITS.pointMm),
    spinDeg: readTurn(s.spinDeg, `${path}.spinDeg`),
    darts: readList(s.darts, `${path}.darts`, readThrownDart, MAX_VISIT_DARTS),
    turn: whole(s.turn, `${path}.turn`),
    phase: readChoice(s.phase, `${path}.phase`, PHASES),
    phaseMs: timer(s.phaseMs, `${path}.phaseMs`),
    visitClockMs: timer(s.visitClockMs, `${path}.visitClockMs`),
    guardMs: timer(s.guardMs, `${path}.guardMs`),
    record: readList(s.record, `${path}.record`, whole, 64),
    timeMs: readNumber(s.timeMs, `${path}.timeMs`, { min: 0, max: SNAPSHOT_LIMITS.legMs }),
  };
}

/** The effects' state slots, by effect ID. Each slot must be plain JSON-safe data. */
export function readEffectStates(value: unknown, path: string): EffectStates {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DataError(`${path} must be an object`);
  }
  const record = readObject(value, path, Object.keys(value));
  const states: Record<string, EffectStates[string]> = {};
  for (const [id, state] of Object.entries(record)) {
    if (id === "" || id === "__proto__") throw new DataError(`${path} has a bad effect ID`);
    try {
      states[id] = freezeState(state, `${path}.${id}`);
    } catch (error) {
      throw new DataError(error instanceof Error ? error.message : String(error));
    }
  }
  return Object.freeze(states);
}

/** The leg's economy: whole numbers from 0. */
export function readEconomy(value: unknown, path: string): EconomyState {
  const e = readObject(value, path, ["gold", "score", "crowd", "streak"]);
  const whole = (v: unknown, p: string, max: number): number =>
    readNumber(v, p, { min: 0, max, integer: true });
  return {
    gold: whole(e.gold, `${path}.gold`, SNAPSHOT_LIMITS.wallet),
    score: whole(e.score, `${path}.score`, SNAPSHOT_LIMITS.wallet),
    crowd: whole(e.crowd, `${path}.crowd`, SNAPSHOT_LIMITS.meter),
    streak: whole(e.streak, `${path}.streak`, SNAPSHOT_LIMITS.meter),
  };
}

/** The leg's base pay: whole numbers from 0. */
function readBasePay(value: unknown, path: string): BasePay {
  const fields = readObject(value, path, ["gold", "crowd", "streak"]);
  const { gold, crowd, streak } = readEconomy({ ...fields, score: 0 }, path);
  return { gold, crowd, streak };
}

/** How far the board has turned: degrees from 0 up to 360. */
function readTurn(value: unknown, path: string): number {
  const deg = readNumber(value, path, { min: 0, max: 360 });
  if (deg === 360) throw new DataError(`${path} must be below 360`);
  return deg;
}

/** What a dart scored: a whole number from 0. */
function readPoints(value: unknown, path: string): number {
  return readNumber(value, path, { min: 0, max: SNAPSHOT_LIMITS.dartScore, integer: true });
}

/** How far the board had swung: as far as a swell can swing it, less up and down than across. */
function readShift(value: unknown, path: string): Vec2 {
  const across = SNAPSHOT_LIMITS.shiftMm;
  const shift = readPoint(value, path, across);
  const up = across * HEAVE_SHARE;
  readNumber(shift.y, `${path}.y`, { min: -up, max: up });
  return shift;
}

function readHit(value: unknown, path: string): Hit {
  const h = readObject(value, path, ["ring", "segment", "score"]);
  const hit: Hit = {
    ring: readChoice(h.ring, `${path}.ring`, RINGS),
    segment: readNullable(h.segment, `${path}.segment`, (v, p) =>
      readNumber(v, p, { min: 1, max: 20, integer: true }),
    ),
    score: readPoints(h.score, `${path}.score`),
  };
  assertHit(hit);
  return hit;
}

/** A field that is true or left out. */
function readTrue(value: unknown, path: string): true {
  if (value !== true) throw new DataError(`${path} must be true or left out`);
  return value;
}

function readAction(value: unknown, path: string): MatchAction {
  const a = readObject(value, path, ["type", "hit"], ["rules"]);
  readChoice(a.type, `${path}.type`, ["throw"] as const);
  const hit = readHit(a.hit, `${path}.hit`);
  if (a.rules === undefined) return { type: "throw", hit };
  const r = readObject(
    a.rules,
    `${path}.rules`,
    [],
    // Only a dart that won the leg outright has the last.
    ["canFinish", "canLeaveOne", "forgiveBust", "extraDarts", "outright"],
  );
  return {
    type: "throw",
    hit,
    rules: {
      ...(r.canFinish === undefined
        ? {}
        : { canFinish: readBoolean(r.canFinish, `${path}.rules.canFinish`) }),
      ...(r.canLeaveOne === undefined
        ? {}
        : { canLeaveOne: readBoolean(r.canLeaveOne, `${path}.rules.canLeaveOne`) }),
      ...(r.forgiveBust === undefined
        ? {}
        : { forgiveBust: readBoolean(r.forgiveBust, `${path}.rules.forgiveBust`) }),
      ...(r.extraDarts === undefined
        ? {}
        : {
            extraDarts: readNumber(r.extraDarts, `${path}.rules.extraDarts`, {
              min: 0,
              max: MAX_VISIT_DARTS,
              integer: true,
            }),
          }),
      ...(r.outright === undefined
        ? {}
        : { outright: readTrue(r.outright, `${path}.rules.outright`) }),
    },
  };
}

function readWave(value: unknown, path: string): SwayWave {
  const w = readObject(value, path, ["ratio", "weight", "phase"]);
  return {
    ratio: readNumber(w.ratio, `${path}.ratio`, { min: 0, max: SNAPSHOT_LIMITS.waveRatio }),
    weight: readNumber(w.weight, `${path}.weight`, { min: 0, max: 1 }),
    phase: readNumber(w.phase, `${path}.phase`, { min: 0, max: SNAPSHOT_LIMITS.wavePhase }),
  };
}

function readThrower(value: unknown, path: string): ThrowerState {
  const t = readObject(value, path, ["pattern", "swayTimeS", "breath"]);
  const pattern = readObject(t.pattern, `${path}.pattern`, ["x", "y"]);
  const breath = readObject(t.breath, `${path}.breath`, ["steadiness", "leftMs"]);
  return {
    pattern: {
      x: readList(pattern.x, `${path}.pattern.x`, readWave, SNAPSHOT_LIMITS.waves),
      y: readList(pattern.y, `${path}.pattern.y`, readWave, SNAPSHOT_LIMITS.waves),
    },
    swayTimeS: readNumber(t.swayTimeS, `${path}.swayTimeS`, {
      min: 0,
      max: SNAPSHOT_LIMITS.swayTimeS,
    }),
    breath: {
      steadiness: readNumber(breath.steadiness, `${path}.breath.steadiness`, { min: 0, max: 1 }),
      leftMs: readNumber(breath.leftMs, `${path}.breath.leftMs`, {
        min: 0,
        max: SNAPSHOT_LIMITS.timerMs,
      }),
    },
  };
}

function readThrownDart(value: unknown, path: string): ThrownDart {
  const d = readObject(
    value,
    path,
    ["reticle", "landing", "turnDeg", "hit", "points", "stuck", "outcome", "timedOut"],
    // Only a dart thrown at a swinging board has it.
    ["shift"],
  );
  return {
    reticle: readPoint(d.reticle, `${path}.reticle`, SNAPSHOT_LIMITS.pointMm),
    landing: readPoint(d.landing, `${path}.landing`, SNAPSHOT_LIMITS.pointMm),
    turnDeg: readTurn(d.turnDeg, `${path}.turnDeg`),
    ...(d.shift === undefined ? {} : { shift: readShift(d.shift, `${path}.shift`) }),
    hit: readHit(d.hit, `${path}.hit`),
    points: readNullable(d.points, `${path}.points`, readPoints),
    stuck: readBoolean(d.stuck, `${path}.stuck`),
    outcome: readNullable(d.outcome, `${path}.outcome`, (v, p) => readChoice(v, p, OUTCOMES)),
    timedOut: readBoolean(d.timedOut, `${path}.timedOut`),
  };
}
