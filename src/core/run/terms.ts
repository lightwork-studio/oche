import { hasTier, LEVEL_TIER, tierOf } from "../content/tiers";
import { DataError, readBoolean, readNumber, readObject, readString } from "../plain";
import type { LegRecord } from "./tally";

/**
 * The terms a run is played on: the difficulty tier (`content/tiers.ts`), whether the hints are
 * on, and the numbers both give it. They are fixed as the run starts. The run keeps the numbers and
 * not only the tier (`RunState.terms`), so a balance pass changes no run in play.
 *
 * **The score.** A run adds up its score at the plain values (`RunState.score`), and the factors apply
 * once, to the whole of it, wherever the run is told: its summary and the player's best
 * (`finalScore`). So what a dart is worth at the oche is the same on every tier.
 *
 * **Spare legs.** Each leg lost while a spare is left uses one up, and the leg is played again
 * (`finishLeg`). How many are left follows from the run's results (`sparesLeft`), so there is nothing
 * to keep in step.
 */
export interface RunTerms {
  /** The tier's ID. */
  readonly tier: string;
  /** Whether the hints are on: the checkout route, and the points of the aimed field. */
  readonly hints: boolean;
  /** Legs the player can lose without losing the run. */
  readonly spares: number;
  /** What the run score is multiplied by for the tier, and for playing without hints. */
  readonly tierScore: number;
  readonly hintsScore: number;
  /** What the run's wage is multiplied by, once there is one. */
  readonly wage: number;
}

/** What playing without the hints multiplies the run score by. */
export const NO_HINTS_SCORE = 1.25;

/** What each number of a run's terms may be, with room to grow. */
export const TERM_LIMITS = Object.freeze({
  spares: Object.freeze({ min: 0, max: 9 }),
  factor: Object.freeze({ min: 0.1, max: 10 }),
});

/** The most times one leg is played: at first, and once for each spare leg. */
export const MAX_ATTEMPTS = TERM_LIMITS.spares.max + 1;

/**
 * The terms every run was played on before there were tiers: the ladder as it is written, the first
 * loss the last, the hints on and the score as it is. A run started without a tier has them too.
 */
export const PLAIN_TERMS: RunTerms = Object.freeze({
  tier: LEVEL_TIER,
  hints: true,
  spares: 0,
  tierScore: 1,
  hintsScore: 1,
  wage: 1,
});

/** The terms of a new run on the tier `id`. Throws a `RangeError` for a tier there isn't. */
export function termsOf(id: string, hints = true): RunTerms {
  const { spares, score, wage } = tierOf(id);
  return {
    tier: id,
    hints,
    spares,
    tierScore: score,
    hintsScore: hints ? 1 : NO_HINTS_SCORE,
    wage,
  };
}

/** What the run score is multiplied by. */
export function scoreFactor({ tierScore, hintsScore }: RunTerms): number {
  return tierScore * hintsScore;
}

/** The run score with its factors, a whole number: what the run is worth. */
export function finalScore(run: { readonly score: number; readonly terms: RunTerms }): number {
  return Math.round(run.score * scoreFactor(run.terms));
}

/** What of a run says how its legs went. */
interface Played {
  readonly terms: RunTerms;
  readonly results: readonly LegRecord[];
}

/** The spare legs the run has left. 0 once it has lost with none. */
export function sparesLeft({ terms, results }: Played): number {
  return Math.max(0, terms.spares - results.filter((r) => !r.won).length);
}

/** How often the run has played leg `index` and lost it: which attempt at it comes next, from 0. */
export function attemptAt({ results }: Pick<Played, "results">, index: number): number {
  return results.filter((r) => r.leg === index && !r.won).length;
}

/** Reads a run's terms: the tier must be one the game has, and every number within its limits. */
export function readTerms(value: unknown, path: string): RunTerms {
  const t = readObject(value, path, ["tier", "hints", "spares", "tierScore", "hintsScore", "wage"]);
  const tier = readString(t.tier, `${path}.tier`);
  if (!hasTier(tier)) throw new DataError(`${path}.tier: the game has no tier ${tier}`);
  return {
    tier,
    hints: readBoolean(t.hints, `${path}.hints`),
    spares: readNumber(t.spares, `${path}.spares`, { ...TERM_LIMITS.spares, integer: true }),
    tierScore: readNumber(t.tierScore, `${path}.tierScore`, TERM_LIMITS.factor),
    hintsScore: readNumber(t.hintsScore, `${path}.hintsScore`, TERM_LIMITS.factor),
    wage: readNumber(t.wage, `${path}.wage`, TERM_LIMITS.factor),
  };
}
