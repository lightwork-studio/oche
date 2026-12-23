import { boardTargets } from "../core/ai/targets";
import { createBoardGeometry, NO_MODIFIERS } from "../core/board/geometry";
import { createRng } from "../core/rng";
import type { Vec2 } from "../core/vec2";
import { createHumanBot, HUMANS, type HumanThrow, humanThrow } from "./human";
import { skillPolicy } from "./policy";
import { practise, type ThrowRecord } from "./throw-log";

/**
 * Finds the human bot that throws like whoever made a throw log (`throw-log.ts`).
 *
 * It reads three things off the log's scoring darts, and changes the three numbers of the bot that
 * decide them until a simulated log reads the same:
 *
 * | From the log | The bot's number |
 * | --- | --- |
 * | the time before the mouse moves | `lookMs` |
 * | the time from there to the click | `toleranceMm` |
 * | how far the darts land from the bed | `aimErrorMm` |
 *
 * Everything else (the habits, the reactions, the nerves under the clock) is taken from the skill
 * whose darts land most like the log's, because a log of a few hundred darts can't tell it. The log
 * doesn't know which bed was meant, so a dart counts as thrown at the usual scoring bed nearest to
 * its aim. The simulated log is read the same way, so the mistake is the same on both sides.
 */
export interface Fit {
  /** The skill whose darts land most like the log's. */
  readonly nearestSkill: number;
  /** The scoring darts it was fitted to. */
  readonly darts: number;
  readonly human: HumanThrow;
  /** What the log reads and what the fitted bot's does. */
  readonly log: ThrowReading;
  readonly fitted: ThrowReading;
}

export interface ThrowReading {
  /** The median time before the aim moves, and the mean time from there to the click. */
  readonly stillMs: number;
  readonly watchMs: number;
  /** How far off the bed the darts land, per axis, as a standard deviation. */
  readonly missMm: number;
  /** The share of the log's darts that were lost to the visit timer. Not fitted. */
  readonly lost: number;
}

/** Fewer scoring darts than this say too little. */
export const MIN_FIT_DARTS = 100;

/** Above this score every dart is thrown for points. */
const SCORING_ABOVE = 180;
const FIT_DARTS = 5000;
const ROUNDS = 10;

const SCORING_BEDS: readonly Vec2[] = boardTargets(createBoardGeometry())
  .filter((t) => ["T20", "T19", "T18", "Bull"].includes(t.label))
  .map((t) => t.aim);

export function fitThrows(throws: readonly ThrowRecord[], seed: string): Fit {
  const scoring = scoringDarts(throws);
  if (scoring.length < MIN_FIT_DARTS) {
    throw new RangeError(
      `a fit needs ${MIN_FIT_DARTS} darts thrown with more than ${SCORING_ABOVE} left, and the log has ${scoring.length}`,
    );
  }
  const log = readingOf(throws);
  const visitTimeMs = median(scoring.map((t) => t.visitMs));
  const simulate = (human: HumanThrow): ThrowReading => {
    const bot = createHumanBot(human, skillPolicy(human.skill), createRng(`${seed}/fit/bot`));
    const { throws: made } = practise(bot, {
      seed: `${seed}/fit`,
      darts: FIT_DARTS,
      startScore: 501,
      visitTimeMs,
      board: NO_MODIFIERS,
    });
    return readingOf(made);
  };

  const off = (r: ThrowReading): number => Math.abs(Math.log(r.missMm / log.missMm));
  const nearestSkill = HUMANS.map((h) => ({ skill: h.skill, off: off(simulate(h)) })).reduce(
    (a, b) => (b.off < a.off ? b : a),
  ).skill;

  // Each number moves its own reading most, so stepping all three towards it settles quickly.
  let human = humanThrow(nearestSkill);
  let fitted = simulate(human);
  for (let i = 0; i < ROUNDS; i++) {
    human = {
      ...human,
      lookMs: within(human.lookMs * (log.stillMs / fitted.stillMs), 50, 20_000),
      toleranceMm: within(
        human.toleranceMm * Math.exp((fitted.watchMs - log.watchMs) / WATCH_STEP_MS),
        0.5,
        80,
      ),
      aimErrorMm: within(human.aimErrorMm * (log.missMm / fitted.missMm), 0.5, 100),
    };
    fitted = simulate(human);
  }
  return { nearestSkill, darts: scoring.length, human, log, fitted };
}

/** How much longer a watch asks for a tolerance about a third as wide: a cautious guess. */
const WATCH_STEP_MS = 900;

function scoringDarts(throws: readonly ThrowRecord[]): ThrowRecord[] {
  return throws.filter((t) => t.left > SCORING_ABOVE && !t.lost);
}

export function readingOf(throws: readonly ThrowRecord[]): ThrowReading {
  const darts = scoringDarts(throws);
  const misses = darts.map((t) => {
    const bed = SCORING_BEDS.reduce((a, b) => (gap(b, t.aim) < gap(a, t.aim) ? b : a));
    return gap(t.landing, bed);
  });
  return {
    stillMs: Math.max(1, median(darts.map((t) => t.stillMs))),
    watchMs: darts.reduce((s, t) => s + t.aimMs - t.stillMs, 0) / Math.max(1, darts.length),
    // Half of a round spread's points lie within 1.1774 σ, and a stray dart doesn't move the middle.
    missMm: Math.max(0.1, median(misses) / 1.1774),
    lost: throws.filter((t) => t.lost).length / Math.max(1, throws.length),
  };
}

export function formatFit(fit: Fit): string {
  const { human, log, fitted } = fit;
  const row = (what: string, a: number, b: number, digits = 0): string =>
    `  ${what.padEnd(34)} ${a.toFixed(digits).padStart(8)} ${b.toFixed(digits).padStart(8)}`;
  return [
    `Fitted to ${fit.darts} scoring darts. They land most like skill ${fit.nearestSkill}'s.`,
    "",
    `  ${"".padEnd(34)} ${"log".padStart(8)} ${"bot".padStart(8)}`,
    row("still before the mouse moves, ms", log.stillMs, fitted.stillMs),
    row("from there to the click, ms", log.watchMs, fitted.watchMs),
    row("off the bed per axis, mm", log.missMm, fitted.missMm, 1),
    row("darts lost to the clock, %", log.lost * 100, fitted.lost * 100, 1),
    "",
    `The bot's throw (HumanThrow in src/sim/human.ts), with lookMs, toleranceMm and aimErrorMm fitted:`,
    JSON.stringify(human, null, 2),
  ].join("\n");
}

function gap(a: Vec2, b: Vec2): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

function median(values: readonly number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  return sorted[Math.floor(sorted.length / 2)] ?? 0;
}

function within(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}
