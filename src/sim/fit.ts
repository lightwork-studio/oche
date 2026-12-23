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
 * whose darts land most like the log's, because a log of a few hundred darts can't tell it. So
 * `toleranceMm` stands for all that makes a person wait: someone who always watches for a second
 * before they click comes out as someone fussier.
 *
 * The log doesn't know which bed was meant, so a dart counts as thrown at the usual scoring bed
 * nearest to its aim. The simulated log is read the same way, so the mistake is the same on both
 * sides.
 *
 * **The search.** The look and the aim error each move their own reading nearly in proportion, so
 * they are scaled towards it. The tolerance doesn't: the time a throw takes hardly changes with a wide
 * one and shoots up with a narrow one. But it only ever falls as the tolerance grows, so the tolerance
 * is closed in on from both sides. The best round is kept, whichever it was.
 *
 * **When the log can't tell the tolerance.** Once a tolerance is wide enough for a steady hand, the
 * first moment it looks for one is good enough, and a wider one changes nothing. So the fit also looks
 * for the narrowest and the widest tolerance that match the log's watching (`Fit.tolerances`). When they
 * are far apart, any number between them would be made up, so it takes the nearest skill's own.
 *
 * **When it can't.** Some logs can't be matched: a hand that takes longer than the fussiest bot, or a
 * mouse that is never still, which hides when the look ended. Then `problems` says so, and the bot is
 * not to be used.
 */
export interface Fit {
  /** The skill whose darts land most like the log's. */
  readonly nearestSkill: number;
  /** The scoring darts it was fitted to. */
  readonly darts: number;
  readonly human: HumanThrow;
  /** The narrowest and the widest tolerance in millimetres that match the log. Null without a match. */
  readonly tolerances: readonly [number, number] | null;
  /** Whether the log tells the tolerance. If not, the bot's is the nearest skill's, kept within `tolerances`. */
  readonly toleranceTold: boolean;
  /** What the log reads and what the fitted bot's does. */
  readonly log: ThrowReading;
  readonly fitted: ThrowReading;
  /** Why the bot doesn't throw like the log, a sentence each. Empty for a fit that can be used. */
  readonly problems: readonly string[];
}

export interface ThrowReading {
  /** The median time before the aim moves, and the mean time from there to the click. */
  readonly stillMs: number;
  readonly watchMs: number;
  /** How far off the bed the darts land, per axis, as a standard deviation. */
  readonly missMm: number;
  /** The share of the darts where the aim moved almost at once (`LEAST_STILL_MS`). Not fitted. */
  readonly restless: number;
  /** The share of the log's darts that were lost to the visit timer. Not fitted. */
  readonly lost: number;
}

/** Fewer scoring darts than this say too little. */
export const MIN_FIT_DARTS = 100;

/** Above this score every dart is thrown for points. */
const SCORING_ABOVE = 180;
const FIT_DARTS = 5000;
/** Enough for the tolerance to close in from both ends. Most fits settle sooner. */
const ROUNDS = 14;
/** A bot whose every reading is within this share of the log's is as good as any. */
const SETTLED = 0.01;
/** The tolerances it tries, in millimetres. */
const TOLERANCES = [0.3, 60] as const;
/** Once the two ends are this close, another round finds nothing new. */
const PINNED = 1.01;
/** A reading further off than this share isn't matched. Chance alone stays well below it. */
export const MATCHED = 0.06;
/**
 * Hardly anyone looks at a bed for less than this. A dart with a shorter look is one with a mouse that
 * moves all the time, and more than `RESTLESS` of them hide when the looks ended.
 */
const LEAST_STILL_MS = 200;
const RESTLESS = 0.1;
/** The log can't tell the tolerance when the widest that fits it is over this many times the narrowest. */
const TOLD = 2;
/** The rounds that find each end of the tolerances that fit, to within a few percent. */
const RANGE_ROUNDS = 6;
/** How much further off, as a share, the pace may be when the tolerance was taken and not fitted. */
const EDGE = 0.02;

const SCORING_BEDS: readonly Vec2[] = boardTargets(createBoardGeometry())
  .filter((t) => ["T20", "T19", "T18", "Bull"].includes(t.label))
  .map((t) => t.aim);

/** `fitDarts` is how many darts each round of the search throws. */
export function fitThrows(throws: readonly ThrowRecord[], seed: string, fitDarts = FIT_DARTS): Fit {
  const scoring = scoringDarts(throws);
  if (scoring.length < MIN_FIT_DARTS) {
    throw new RangeError(
      `a fit needs ${MIN_FIT_DARTS} darts thrown with more than ${SCORING_ABOVE} left, and the log has ${scoring.length}`,
    );
  }
  const log = readingOf(throws);
  const visitTimeMs = median(scoring.map((t) => t.visitMs));
  const simulate = (human: HumanThrow, darts = fitDarts): ThrowReading => {
    const bot = createHumanBot(human, skillPolicy(human.skill), createRng(`${seed}/fit/bot`));
    const { throws: made } = practise(bot, {
      seed: `${seed}/fit`,
      darts,
      startScore: 501,
      visitTimeMs,
      board: NO_MODIFIERS,
    });
    return readingOf(made);
  };

  const off = (r: ThrowReading): number => Math.abs(Math.log(r.missMm / log.missMm));
  const nearestSkill = HUMANS.map((h) => ({
    skill: h.skill,
    off: off(simulate(h, fitDarts / 4)),
  })).reduce((a, b) => (b.off < a.off ? b : a)).skill;

  let human = humanThrow(nearestSkill);
  let best = { human, fitted: simulate(human) };
  // The tolerances known to take too long and not long enough, and the time from the look to the
  // click there, once it is known.
  let narrow: Tried = { toleranceMm: TOLERANCES[0], watchMs: null };
  let wide: Tried = { toleranceMm: TOLERANCES[1], watchMs: null };
  for (let i = 0, { fitted } = best; i < ROUNDS && misfit(best.fitted, log) > SETTLED; i++) {
    const tried = { toleranceMm: human.toleranceMm, watchMs: fitted.watchMs };
    if (fitted.watchMs > log.watchMs) narrow = tried;
    else wide = tried;
    if (wide.toleranceMm / narrow.toleranceMm < PINNED) break;
    human = {
      ...human,
      lookMs: within(human.lookMs * (log.stillMs / fitted.stillMs), 50, 20_000),
      toleranceMm: between(narrow, wide, log.watchMs),
      aimErrorMm: within(human.aimErrorMm * (log.missMm / fitted.missMm), 0.5, 100),
    };
    fitted = simulate(human);
    if (misfit(fitted, log) < misfit(best.fitted, log)) best = { human, fitted };
  }

  // What the log leaves open. A short one leaves open more than the limit for a match.
  const watchLimit = Math.max(MATCHED, 2 * watchErrorOf(scoring));
  const watchOff = (toleranceMm: number): number =>
    simulate({ ...best.human, toleranceMm }).watchMs / log.watchMs - 1;
  const matched = Math.abs(best.fitted.watchMs / log.watchMs - 1) <= watchLimit;
  const at = best.human.toleranceMm;
  const tolerances = matched
    ? ([
        lastWithin(at, TOLERANCES[0], (mm) => watchOff(mm) <= watchLimit),
        lastWithin(at, TOLERANCES[1], (mm) => watchOff(mm) >= -watchLimit),
      ] as const)
    : null;
  const toleranceTold = tolerances !== null && tolerances[1] <= TOLD * tolerances[0];
  if (tolerances !== null && !toleranceTold) {
    const toleranceMm = within(humanThrow(nearestSkill).toleranceMm, ...tolerances);
    const once = simulate({ ...best.human, toleranceMm });
    // The tolerance moves the misses a little too.
    const aimErrorMm = best.human.aimErrorMm * (log.missMm / once.missMm);
    const taken = { ...best.human, toleranceMm, aimErrorMm };
    best = { human: taken, fitted: simulate(taken) };
  }
  return {
    nearestSkill,
    darts: scoring.length,
    ...best,
    tolerances,
    toleranceTold,
    log,
    // A tolerance taken from the edge of the range matched before the aim error was set for it.
    problems: problemsOf(log, best.fitted, watchLimit + (tolerances && !toleranceTold ? EDGE : 0)),
  };
}

/** The value furthest from `from` towards `to` that `fits`, when everything nearer does too. */
function lastWithin(from: number, to: number, fits: (value: number) => boolean): number {
  if (fits(to)) return to;
  let [good, bad] = [from, to];
  for (let i = 0; i < RANGE_ROUNDS; i++) {
    const middle = Math.sqrt(good * bad);
    if (fits(middle)) good = middle;
    else bad = middle;
  }
  return good;
}

/** The standard error of the darts' mean time from the look to the click, as a share of it. */
function watchErrorOf(darts: readonly ThrowRecord[]): number {
  const times = darts.map((t) => t.aimMs - t.stillMs);
  const mean = times.reduce((a, b) => a + b, 0) / times.length;
  const variance = times.reduce((s, t) => s + (t - mean) ** 2, 0) / (times.length - 1);
  return Math.sqrt(variance / times.length) / Math.max(1, mean);
}

interface Tried {
  readonly toleranceMm: number;
  readonly watchMs: number | null;
}

/**
 * The tolerance to try next: where a straight line between the two says `watchMs` is, on a
 * logarithmic scale, but well inside them, or the middle while an end is unknown.
 */
function between(narrow: Tried, wide: Tried, watchMs: number): number {
  const share =
    narrow.watchMs === null || wide.watchMs === null
      ? 0.5
      : within((narrow.watchMs - watchMs) / Math.max(1, narrow.watchMs - wide.watchMs), 0.15, 0.85);
  return narrow.toleranceMm * (wide.toleranceMm / narrow.toleranceMm) ** share;
}

const READINGS = [
  ["stillMs", "the time before the mouse moves"],
  ["watchMs", "the time from there to the click"],
  ["missMm", "how far the darts land from the bed"],
] as const;

/** How far `fitted` is from `log`, as a share, in the reading where it is furthest. */
function misfit(fitted: ThrowReading, log: ThrowReading): number {
  return Math.max(...READINGS.map(([key]) => Math.abs(fitted[key] / log[key] - 1)));
}

function problemsOf(log: ThrowReading, fitted: ThrowReading, watchLimit: number): string[] {
  const restless = log.restless > RESTLESS;
  const off = READINGS.flatMap(([key, what]) => {
    const share = fitted[key] / log[key] - 1;
    const limit = key === "watchMs" ? watchLimit : MATCHED;
    if (Math.abs(share) <= limit || (restless && key === "stillMs")) return [];
    return `No bot matches ${what}: the nearest is ${Math.abs(share * 100).toFixed(1)}% ${share > 0 ? "above" : "below"} the log.`;
  });
  return [
    ...(restless
      ? [
          `In ${(log.restless * 100).toFixed(0)}% of the darts the mouse is never still, so the log can't tell looking from watching.`,
        ]
      : []),
    ...off,
  ];
}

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
    restless: darts.filter((t) => t.stillMs < LEAST_STILL_MS).length / Math.max(1, darts.length),
    lost: throws.filter((t) => t.lost).length / Math.max(1, throws.length),
  };
}

export function formatFit(fit: Fit): string {
  const { human, log, fitted } = fit;
  const row = (what: string, a: number, b: number, digits = 0): string =>
    `  ${what.padEnd(34)} ${a.toFixed(digits).padStart(8)} ${b.toFixed(digits).padStart(8)}`;
  return [
    ...(fit.problems.length === 0
      ? []
      : [
          "DON'T USE THIS FIT. It doesn't throw like the log:",
          ...fit.problems.map((p) => `- ${p}`),
          "",
        ]),
    `Fitted to ${fit.darts} scoring darts. They land most like skill ${fit.nearestSkill}'s.`,
    ...toleranceNote(fit),
    "",
    `  ${"".padEnd(34)} ${"log".padStart(8)} ${"bot".padStart(8)}`,
    row("still before the mouse moves, ms", log.stillMs, fitted.stillMs),
    row("from there to the click, ms", log.watchMs, fitted.watchMs),
    row("off the bed per axis, mm", log.missMm, fitted.missMm, 1),
    row("darts lost to the clock, %", log.lost * 100, fitted.lost * 100, 1),
    "",
    `The bot's throw (HumanThrow in src/sim/human.ts), with ${fit.toleranceTold ? "lookMs, toleranceMm and aimErrorMm" : "lookMs and aimErrorMm"} fitted:`,
    JSON.stringify(human, null, 2),
  ].join("\n");
}

function toleranceNote({ human, nearestSkill, tolerances, toleranceTold }: Fit): string[] {
  if (tolerances === null) return [];
  const [from, to] = tolerances;
  const range =
    to < TOLERANCES[1]
      ? `${from.toFixed(1)} to ${to.toFixed(1)} mm`
      : `${from.toFixed(1)} mm and anything wider`;
  if (toleranceTold) return [`Tolerances that match the log: ${range}.`];
  const own = humanThrow(nearestSkill).toleranceMm;
  const taken =
    human.toleranceMm === own
      ? `It is skill ${nearestSkill}'s own ${own} mm`
      : `It is the ${human.toleranceMm.toFixed(1)} mm nearest to skill ${nearestSkill}'s own ${own} mm`;
  return [`THE LOG CAN'T TELL THE TOLERANCE: ${range} match it. ${taken}, not a fit.`];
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
