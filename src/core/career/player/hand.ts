import type { ThrowParams } from "../../throw/thrower";
import { type Attribute, type Attributes, attributesOf, MAX_ATTRIBUTE } from "./attributes";

/**
 * The career player's hand: how the six attributes, and the shape the player is in, set the numbers of
 * the throw. This is the one place that does it.
 *
 * Every number runs along a curve of its own from what it is at 0 to what it is at 99 (`HAND_TABLE`).
 * No curve ever turns back, so another point never makes a number worse. `bend` says where the way is
 * made: at 1 every point is worth the same, above 1 the first points are worth more than the last.
 */
interface Curve {
  readonly by: Attribute;
  /** The number at 0 and at 99. */
  readonly from: number;
  readonly to: number;
  readonly bend: number;
}

/**
 * What the test bots throw with it, from `pnpm sim:career 12000 all`: the three-dart average over whole
 * legs and the share of darts at a finishing double that hit, alone at the board and without pressure.
 * Chance moves a cell by about a point. How far off the bots point is an assumption
 * (`sim/career/pointing.ts`). The practised one always points 4 mm off, however much the hand sways.
 *
 * Professional:
 *
 *     skill                   1          2          3          4          5  practised
 *     starting hand    20.4  3%   24.4  4%   35.2  7%   40.7 10%   42.7 11%   62.8 18%
 *     all at 0         10.1  1%   13.6  1%   19.3  2%   27.0  4%   30.2  5%   40.2  6%
 *     all at 10        10.8  1%   16.1  2%   25.6  4%   31.5  5%   35.2  7%   50.4 10%
 *     all at 20        15.9  2%   22.4  3%   31.5  6%   35.7  8%   40.1 10%   56.2 14%
 *     all at 30        21.3  3%   26.8  5%   37.1  8%   41.9 11%   45.5 13%   66.6 21%
 *     all at 40        24.2  4%   34.5  7%   46.6 12%   46.4 13%   60.5 18%   78.9 30%
 *     all at 50        26.6  5%   41.1 11%   53.8 17%   64.0 21%   76.2 26%   86.1 33%
 *     all at 60        32.4  8%   48.6 15%   61.2 21%   80.9 32%   85.6 33%   92.5 41%
 *     all at 70        40.1 11%   56.8 19%   75.4 29%   90.2 39%   91.4 38%   95.4 42%
 *     all at 80        47.2 15%   69.7 28%   83.3 35%   94.1 42%   96.9 44%   97.6 45%
 *     all at 90        54.3 21%   75.4 33%   89.9 40%   99.2 46%  100.6 45%  101.1 47%
 *     all at 99        57.1 23%   79.4 36%   93.9 43%  101.2 46%  105.0 52%  102.9 50%
 *
 * Amateur:
 *
 *     starting hand    21.3  3%   29.4  6%   39.2  8%   43.9 12%   47.6 14%   71.2 25%
 *     all at 30        23.1  4%   33.2  7%   44.2 11%   46.8 14%   49.6 15%   74.2 27%
 *     all at 60        38.3 10%   55.1 19%   70.5 27%   91.0 37%   96.9 44%  102.0 49%
 *     all at 90        60.3 24%   86.7 42%   99.7 49%  109.8 54%  113.8 57%  111.8 57%
 *     all at 99        65.5 30%   90.1 43%  104.9 54%  113.1 57%  116.4 60%  113.5 57%
 *
 * Semi-pro:
 *
 *     starting hand    20.6  3%   26.8  5%   38.1  8%   41.7 10%   45.6 13%   66.1 19%
 *     all at 30        22.6  4%   29.6  6%   40.9  9%   43.7 12%   46.2 13%   70.0 23%
 *     all at 60        35.6  9%   52.8 18%   68.1 26%   87.3 36%   91.2 36%   98.2 44%
 *     all at 90        56.7 22%   81.5 37%   95.5 45%  106.6 53%  108.3 51%  106.8 50%
 *     all at 99        60.6 26%   85.3 38%   99.0 48%  108.9 53%  112.2 58%  109.9 55%
 *
 * World class:
 *
 *     starting hand    18.0  3%   24.3  4%   32.8  6%   38.4  9%   39.0  9%   57.5 15%
 *     all at 30        19.0  3%   25.7  5%   34.4  7%   37.7  9%   41.4 10%   59.9 17%
 *     all at 60        28.5  6%   42.5 12%   54.2 17%   72.4 27%   74.2 27%   82.6 34%
 *     all at 90        45.7 14%   63.3 23%   74.8 29%   85.1 38%   85.7 37%   86.2 37%
 *     all at 99        48.3 16%   65.6 24%   77.4 32%   85.6 37%   86.8 35%   85.1 35%
 *
 * It is set for an average player (skill 3) on professional: about 35 at the start, 60 at 60 and 90 at
 * 90, while the best (skill 5) stays at about 105 at the top. That is why the scatter hardly shrinks: a
 * smaller one lifts the best more than the others.
 */
export const HAND_TABLE = Object.freeze({
  /** How far the sway goes, in millimetres (`SwayParams.amplitudeMm`). */
  swayMm: { by: "steadiness", from: 54, to: 12, bend: 1.6 },
  /** Its tempo (`SwayParams.frequencyHz`). */
  swayHz: { by: "rhythm", from: 0.4, to: 0.2, bend: 1 },
  /** The scatter after the release, as a standard deviation in millimetres. */
  scatterMm: { by: "grouping", from: 8.2, to: 7.3, bend: 1 },
  /** The share of the difficulty's help a near miss gets (`match/gather.ts`). */
  gather: { by: "grouping", from: 0, to: 1, bend: 1 },
  /** How long the breath lasts in a visit, in milliseconds. */
  breathMs: { by: "breath", from: 900, to: 2700, bend: 1 },
  /** The share of the sway's size and of its tempo a settled breath takes away. */
  damping: { by: "breath", from: 0.6, to: 0.75, bend: 1 },
  slowing: { by: "breath", from: 0.35, to: 0.5, bend: 1 },
  /** How much wider the hand sways with a dart that can win the leg: 1 is twice as wide. */
  closing: { by: "finishing", from: 2, to: 0, bend: 1.2 },
  /** The share of the pressure that gets through to the hand. */
  feels: { by: "nerve", from: 1, to: 0.08, bend: 1 },
} as const satisfies Record<string, Curve>);

/** How long a breath takes to settle in and out, in milliseconds: the same for everybody. */
const SETTLE_MS = 220;

/** The shape the player is in, on top of the attributes. */
export interface Shape {
  /** From −5 to 5: every attribute counts as that many points more or less. */
  readonly form: number;
  /** From 0 to 100. From 50 down the hand sways a little more, from 25 down clearly. */
  readonly freshness: number;
  /** In years. From 45 on the steadiness and the breath slowly go. The attributes stay as trained. */
  readonly age: number;
  readonly difficulty: Difficulty;
}

export const DIFFICULTIES = ["amateur", "semi-pro", "professional", "world-class"] as const;
export type Difficulty = (typeof DIFFICULTIES)[number];

/**
 * What a difficulty does: to the opponents' averages and finishing rates, to the player's sway, and how
 * much a near miss is helped at 99 Grouping (`match/gather.ts`).
 */
export const DIFFICULTY_TABLE: Readonly<
  Record<Difficulty, { readonly opponents: number; readonly sway: number; readonly gather: number }>
> = Object.freeze({
  amateur: { opponents: 0.82, sway: 0.8, gather: 0.55 },
  "semi-pro": { opponents: 0.91, sway: 0.9, gather: 0.45 },
  professional: { opponents: 1, sway: 1, gather: 0.3 },
  "world-class": { opponents: 1.03, sway: 1.1, gather: 0 },
});

export const MAX_FORM = 5;

/** Fresh, in neither good nor bad form, young, on the difficulty the game is balanced for. */
export const FRESH: Shape = Object.freeze({
  form: 0,
  freshness: 100,
  age: 25,
  difficulty: "professional",
});

/** A career player's hand for a match. */
export interface Hand {
  /** The throw before what the leg does to it: the finish, and the heart. */
  readonly throw: ThrowParams;
  /** How much a near miss is helped, and `HAND_TABLE.closing` and `feels` as this player has them. */
  readonly gather: number;
  readonly closing: number;
  readonly feels: number;
}

/** The hand `attributes` make in `shape`. */
export function handOf(attributes: Attributes, shape: Shape = FRESH): Hand {
  const now = inShape(attributes, shape);
  const at = (name: keyof typeof HAND_TABLE): number => alongCurve(HAND_TABLE[name], now);
  const sway = DIFFICULTY_TABLE[shape.difficulty].sway * tiredness(shape.freshness);
  return {
    throw: {
      sway: { amplitudeMm: at("swayMm") * sway, frequencyHz: at("swayHz") },
      breathe: {
        damping: at("damping"),
        slowing: at("slowing"),
        budgetMs: at("breathMs"),
        settleMs: SETTLE_MS,
      },
      scatterMm: at("scatterMm"),
    },
    gather: at("gather") * DIFFICULTY_TABLE[shape.difficulty].gather,
    closing: at("closing"),
    feels: at("feels"),
  };
}

/** The attributes as they count today: with the form, and with what age has taken. */
export function inShape(attributes: Attributes, shape: Shape): Attributes {
  assertShape(shape);
  const years = Math.max(0, shape.age - AGE.from);
  const lost = AGE.perYear * years;
  return attributesOf(
    (a) => attributes[a] + shape.form - (a === "steadiness" || a === "breath" ? lost : 0),
  );
}

/** From this age on, steadiness and breath count this many points less with every year. */
const AGE = { from: 45, perYear: 0.8 } as const;

/** How much wider a tired hand sways: 1 from 50 up, about 1.08 at 25 and 1.4 with nothing left. */
export function tiredness(freshness: number): number {
  const under = Math.max(0, 50 - freshness) / 50;
  return 1 + 0.4 * under ** 2.3;
}

function alongCurve(curve: Curve, attributes: Attributes): number {
  const left = 1 - attributes[curve.by] / MAX_ATTRIBUTE;
  return curve.to + (curve.from - curve.to) * left ** curve.bend;
}

function assertShape({ form, freshness, age, difficulty }: Shape): void {
  if (!(Math.abs(form) <= MAX_FORM)) {
    throw new RangeError(`form must be from -${MAX_FORM} to ${MAX_FORM}: ${form}`);
  }
  if (!(freshness >= 0 && freshness <= 100)) {
    throw new RangeError(`freshness must be from 0 to 100: ${freshness}`);
  }
  if (!(age >= 0 && age <= 150)) throw new RangeError(`age must be from 0 to 150: ${age}`);
  if (!Object.hasOwn(DIFFICULTY_TABLE, difficulty)) {
    throw new RangeError(`unknown difficulty: ${String(difficulty)}`);
  }
}
