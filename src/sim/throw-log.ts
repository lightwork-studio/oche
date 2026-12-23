import type { BoardModifiers } from "../core/board/geometry";
import type { Hit } from "../core/board/hit-test";
import type { EffectPipeline } from "../core/effects/pipeline";
import { currentLeg, currentPlayer } from "../core/match/match";
import { onBoard } from "../core/play/board-motion";
import {
  boardPose,
  conditionsOf,
  DEFAULT_PLAY_TIMING,
  HUMAN_SEAT,
  type PlayConfig,
  type PlayState,
  type PlayStep,
  poseOf,
  startPlay,
  stepPlay,
} from "../core/play/play";
import { createRngStream } from "../core/rng";
import { PLAYER } from "../core/run/run";
import { DEFAULT_THROW_PARAMS } from "../core/throw/thrower";
import type { Vec2 } from "../core/vec2";
import type { ThrowBot } from "./bot";

/**
 * A log of throws: one line of JSON for each dart, after a line that names the format. It holds what
 * a person's throw can be measured by and nothing about the person. The simulator writes it for its
 * bots, and `fit.ts` reads it to find the bot that throws like whoever made it. The game doesn't
 * record one yet. When it does, a `ThrowRecorder` fed with each step of play is all it needs.
 *
 * Points are in millimetres on the board at rest, from its centre, x to the right and y up. Times are
 * in milliseconds of aiming, so a dart in the air and the rival's visit don't count.
 */
export interface ThrowRecord {
  /** Which dart: the leg and the thrower's visit in it, and the dart in the visit, all from 0. */
  readonly leg: number;
  readonly visit: number;
  readonly dart: number;
  /** The score before the dart. */
  readonly left: number;
  /** The visit's whole time, and what was left of it when the aiming began. */
  readonly visitMs: number;
  readonly clockMs: number;
  /** From the start of the aiming until the aim first moved, or `aimMs` if it never did. */
  readonly stillMs: number;
  /** From the start of the aiming until the dart left the hand, or until the time ran out. */
  readonly aimMs: number;
  /** Breath used on the dart. */
  readonly breathMs: number;
  /** Where the mouse pointed, where the reticle was and where the dart stuck. */
  readonly aim: Vec2;
  readonly reticle: Vec2;
  readonly landing: Vec2;
  readonly ring: Hit["ring"];
  readonly segment: number | null;
  /** True for the dart in hand when the visit timer ran out. The visit's later darts have no line. */
  readonly lost: boolean;
}

export const THROW_LOG_FORMAT = "oche-throws";
export const THROW_LOG_VERSION = 1;

/**
 * The aim has moved once it is this far from where it was when the aiming began: more than a resting
 * hand trembles, less than nearly every move to a bed.
 */
const MOVED_MM = 6;

/** Watches play step by step and writes down the player's darts. */
export class ThrowRecorder {
  readonly throws: ThrowRecord[] = [];
  private start: { state: PlayState; still: number | null } | null = null;

  constructor(private readonly config: PlayConfig) {}

  /** Tells it about one step: play before it, and what it did. */
  observe(before: PlayState, step: PlayStep): void {
    if (before.phase !== "aiming" || currentPlayer(before.match) !== PLAYER) return;
    if (this.start === null || before.phaseMs === 0) this.start = { state: before, still: null };
    const { start } = this;
    const { state: after, events } = step;
    const from = start.state.aim;
    if (start.still === null && Math.hypot(after.aim.x - from.x, after.aim.y - from.y) > MOVED_MM) {
      start.still = before.phaseMs;
    }
    const released = events.find((e) => e.type === "released");
    const lost = events.some((e) => e.type === "timedOut");
    if (released === undefined && !lost) return;

    const leg = currentLeg(before.match);
    const visitMs = conditionsOf(before, this.config).visitTimeMs;
    const aimMs = after.visitClockMs - start.state.visitClockMs;
    const dart = released?.type === "released" ? released.dart : null;
    // Where a point in front of the board is on it, by where the board hangs when the dart sticks.
    const pose = dart === null ? boardPose(after, this.config) : poseOf(dart);
    const atRest = (p: Vec2): Vec2 => rounded(onBoard(p, pose));
    this.throws.push({
      leg: leg.index,
      visit: leg.visits.filter((v) => v.player === PLAYER).length,
      dart: leg.current?.darts.length ?? 0,
      left: leg.scores[PLAYER] ?? 0,
      visitMs,
      clockMs: Math.round(visitMs - start.state.visitClockMs),
      stillMs: Math.round(Math.min(start.still ?? aimMs, aimMs)),
      aimMs: Math.round(aimMs),
      breathMs: Math.round(start.state.thrower.breath.leftMs - after.thrower.breath.leftMs),
      aim: atRest(after.aim),
      reticle: atRest(dart?.reticle ?? after.aim),
      landing: atRest(dart?.landing ?? after.aim),
      ring: dart?.hit.ring ?? "miss",
      segment: dart?.hit.segment ?? null,
      lost,
    });
    this.start = null;
  }
}

function rounded(p: Vec2): Vec2 {
  return { x: Math.round(p.x * 100) / 100, y: Math.round(p.y * 100) / 100 };
}

export function writeThrowLog(throws: readonly ThrowRecord[]): string {
  const head = { format: THROW_LOG_FORMAT, version: THROW_LOG_VERSION };
  return `${[head, ...throws].map((line) => JSON.stringify(line)).join("\n")}\n`;
}

/** Reads a throw log. Throws a `RangeError` naming the line that isn't one. */
export function readThrowLog(text: string): ThrowRecord[] {
  const lines = text.split(/\r?\n/).filter((l) => l.trim() !== "");
  const parse = (line: string, i: number): Record<string, unknown> => {
    let value: unknown;
    try {
      value = JSON.parse(line);
    } catch {
      throw new RangeError(`line ${i + 1} isn't JSON`);
    }
    if (typeof value !== "object" || value === null || Array.isArray(value)) {
      throw new RangeError(`line ${i + 1} isn't an object`);
    }
    return value as Record<string, unknown>;
  };
  const head = parse(lines[0] ?? "null", 0);
  if (head.format !== THROW_LOG_FORMAT || head.version !== THROW_LOG_VERSION) {
    throw new RangeError(`not a throw log of version ${THROW_LOG_VERSION}`);
  }
  return lines.slice(1).map((line, i) => readThrow(parse(line, i + 1), i + 2));
}

const NUMBERS = [
  "leg",
  "visit",
  "dart",
  "left",
  "visitMs",
  "clockMs",
  "stillMs",
  "aimMs",
  "breathMs",
] as const;
const RINGS: readonly unknown[] = ["bull", "outer-bull", "single", "treble", "double", "miss"];

function readThrow(o: Record<string, unknown>, line: number): ThrowRecord {
  const bad = (what: string): never => {
    throw new RangeError(`line ${line} has a bad ${what}`);
  };
  for (const key of NUMBERS) if (!isAmount(o[key])) bad(key);
  for (const key of ["aim", "reticle", "landing"]) {
    const p = o[key] as Partial<Vec2> | null | undefined;
    if (typeof p !== "object" || p === null || !Number.isFinite(p.x) || !Number.isFinite(p.y)) {
      bad(key);
    }
  }
  if (!RINGS.includes(o.ring)) bad("ring");
  if (o.segment !== null && !isAmount(o.segment)) bad("segment");
  if (typeof o.lost !== "boolean") bad("lost");
  return o as unknown as ThrowRecord;
}

function isAmount(value: unknown): boolean {
  return typeof value === "number" && Number.isFinite(value) && value >= 0;
}

/** How a bot practises alone. */
export interface Practice {
  readonly seed: string;
  /** It throws until it has thrown this many darts, leg after leg. */
  readonly darts: number;
  readonly startScore: number;
  readonly visitTimeMs?: number;
  readonly board: BoardModifiers;
  readonly effects?: EffectPipeline;
}

/** One dart of a practice, and what the match made of it. */
export interface PracticeResult {
  readonly throws: readonly ThrowRecord[];
  /** The darts of each finished leg. */
  readonly legDarts: readonly number[];
}

/**
 * A bot on its own at the board, with no rival, no run and the plain hand: what it throws like, away
 * from anything a leg does to it. The leg in progress when the darts are thrown isn't in `legDarts`.
 */
export function practise(bot: ThrowBot, practice: Practice): PracticeResult {
  const config: PlayConfig = {
    board: practice.board,
    throw: DEFAULT_THROW_PARAMS,
    seats: [HUMAN_SEAT],
    match: { startScore: practice.startScore },
    ...DEFAULT_PLAY_TIMING,
    ...(practice.visitTimeMs === undefined ? {} : { visitTimeMs: practice.visitTimeMs }),
    ...(practice.effects === undefined ? {} : { effects: practice.effects }),
  };
  const throws: ThrowRecord[] = [];
  const legDarts: number[] = [];
  for (let leg = 0; throws.length < practice.darts; leg++) {
    const rng = createRngStream(`${practice.seed}/practice-${leg}`);
    const recorder = new ThrowRecorder(config);
    let state = startPlay(config, rng);
    while (state.phase !== "leg-over" && throws.length + recorder.throws.length < practice.darts) {
      const input = bot.input(state, config);
      const wait =
        state.phase === "flight"
          ? config.flightMs - state.phaseMs
          : state.phase === "visit-over"
            ? config.visitPauseMs - state.phaseMs
            : (input.forMs ?? 1000 / 60);
      const step = stepPlay(state, config, input, Math.max(0, wait) + 1e-6, rng);
      recorder.observe(state, step);
      state = step.state;
    }
    const thrown = recorder.throws.map((t) => ({ ...t, leg }));
    throws.push(...thrown);
    if (state.phase === "leg-over") {
      legDarts.push(state.match.legs[0]?.visits.reduce((n, v) => n + v.darts.length, 0) ?? 0);
    }
  }
  return { throws, legDarts };
}
