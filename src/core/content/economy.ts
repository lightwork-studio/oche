import type { Ring } from "../board/hit-test";

/**
 * The economy's numbers: what the player's darts pay in gold and run score, and how the crowd and
 * the hot streak move. All of it is data in one table, so tuning changes numbers here and
 * no code. The rules that read it are in `run/economy.ts`.
 *
 * Only the player earns. The opponent's darts pay nothing and move neither meter.
 */
export interface EconomyTable {
  /** What a dart that scores pays, before the hot streak. A dart that scores nothing pays nothing. */
  readonly hit: {
    /** Gold by the ring the dart landed in. */
    readonly gold: Readonly<Record<Ring, number>>;
    /** Run score per point the dart scored, before the hot streak and the crowd. */
    readonly scorePerPoint: number;
  };
  /** The bonus for a visit of `atLeast` points or more (a 180), before the crowd. */
  readonly maximum: BonusTable & { readonly atLeast: number };
  /** The bonus for a checkout, where the points are the score checked out from, before the crowd. */
  readonly checkout: BonusTable;
  /**
   * The crowd meter: a whole number from 0 to `max`. It starts each leg at `start`, moves with
   * every dart the player throws, and is clamped to its range. It scales the bonuses, from ×1 when
   * the room is empty to ×`full` when it is full.
   */
  readonly crowd: {
    readonly start: number;
    readonly max: number;
    /** The change for a dart by the ring it landed in. A miss is a dart off the board. */
    readonly hit: Readonly<Record<Ring, number>>;
    /** The change for a dart that busts, in place of its ring's. */
    readonly bust: number;
    /** The change after a visit that earns the maximum bonus, after the bonus is paid. */
    readonly maximum: number;
    /** The bonus multiplier at a full crowd. */
    readonly full: number;
  };
  /**
   * The hot streak: the player's scoring visits in a row, from 0 to `cap`. A visit scores when it
   * makes `minVisit` points or more with no dart off the board and no bust. Each one adds a level,
   * and anything else puts it back to 0: a miss at once, a bust or a low visit when the visit
   * ends. The streak starts each leg at 0 and multiplies what each dart pays by
   * `1 + step × level`.
   */
  readonly streak: {
    readonly minVisit: number;
    readonly cap: number;
    readonly step: number;
  };
}

/** A bonus: `gold + goldPerPoint × points` gold and `score + scorePerPoint × points` run score. */
export interface BonusTable {
  readonly gold: number;
  readonly goldPerPoint: number;
  readonly score: number;
  readonly scorePerPoint: number;
}

/**
 * The economy, checked with the balance simulator (`docs/balance/`).
 *
 * A single pays 1 gold, a treble 4 and the bull 6, so a visit at the treble 20 pays about three
 * times a visit of singles. A 180 pays 20 gold, and a checkout 10 gold plus a fifth of the score
 * checked out, so a 170 finish pays 44, both before the crowd doubles them at its loudest. The
 * crowd warms to trebles, the bull and doubles, sulks at a miss and turns on a bust. Four scoring
 * visits in a row double what each dart pays.
 */
export const ECONOMY: EconomyTable = deepFreeze({
  hit: {
    gold: { miss: 0, single: 1, double: 3, treble: 4, "outer-bull": 3, bull: 6 },
    scorePerPoint: 1,
  },
  maximum: { atLeast: 180, gold: 20, goldPerPoint: 0, score: 0, scorePerPoint: 1 },
  checkout: { gold: 10, goldPerPoint: 0.2, score: 0, scorePerPoint: 1 },
  crowd: {
    start: 30,
    // A career's match at the board is checked against it as it loads: `career/save/format.ts` first.
    max: 100,
    hit: { miss: -10, single: 1, double: 5, treble: 6, "outer-bull": 4, bull: 8 },
    bust: -25,
    maximum: 30,
    full: 2,
  },
  // The same goes for its cap.
  streak: { minVisit: 40, cap: 4, step: 0.25 },
});

const RINGS: readonly Ring[] = ["miss", "single", "double", "treble", "outer-bull", "bull"];

/** Gold, multipliers and run score stay under this, far past anything a run reaches. */
const LIMIT = 1_000_000;

/**
 * Throws a `RangeError` listing every number in `table` that is out of range: every number must
 * be finite, gold and run score from 0, the crowd's numbers whole with its start within its range,
 * multipliers from 1 and the streak's cap a whole number.
 */
export function assertEconomyTable(table: EconomyTable): void {
  const problems: string[] = [];
  const check = (value: unknown, path: string, min: number, integer = false): void => {
    if (typeof value !== "number" || !Number.isFinite(value)) {
      problems.push(`${path} must be a finite number: ${String(value)}`);
    } else if (value < min || value > LIMIT) {
      problems.push(`${path} must be from ${min} to ${LIMIT}: ${value}`);
    } else if (integer && !Number.isInteger(value)) {
      problems.push(`${path} must be a whole number: ${value}`);
    }
  };
  const bonus = (b: BonusTable, path: string): void => {
    check(b.gold, `${path}.gold`, 0);
    check(b.goldPerPoint, `${path}.goldPerPoint`, 0);
    check(b.score, `${path}.score`, 0);
    check(b.scorePerPoint, `${path}.scorePerPoint`, 0);
  };
  for (const ring of RINGS) {
    check(table.hit.gold[ring], `hit.gold.${ring}`, 0);
    check(table.crowd.hit[ring], `crowd.hit.${ring}`, -LIMIT, true);
  }
  check(table.hit.scorePerPoint, "hit.scorePerPoint", 0);
  bonus(table.maximum, "maximum");
  check(table.maximum.atLeast, "maximum.atLeast", 1);
  bonus(table.checkout, "checkout");
  check(table.crowd.max, "crowd.max", 1, true);
  check(table.crowd.start, "crowd.start", 0, true);
  if (table.crowd.start > table.crowd.max) problems.push("crowd.start must be at most crowd.max");
  check(table.crowd.bust, "crowd.bust", -LIMIT, true);
  check(table.crowd.maximum, "crowd.maximum", -LIMIT, true);
  check(table.crowd.full, "crowd.full", 1);
  check(table.streak.minVisit, "streak.minVisit", 0);
  check(table.streak.cap, "streak.cap", 0, true);
  check(table.streak.step, "streak.step", 0);
  if (problems.length > 0) {
    throw new RangeError(`the economy table has problems:\n- ${problems.join("\n- ")}`);
  }
}

function deepFreeze<T>(value: T): T {
  if (typeof value === "object" && value !== null) {
    for (const v of Object.values(value)) deepFreeze(v);
    Object.freeze(value);
  }
  return value;
}
