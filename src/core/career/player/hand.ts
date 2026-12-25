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
 * Chance moves a cell by about a point. The practised one points 4 mm off, reacts like skill 4 and
 * shares the breath out well: somebody who has played for a long time.
 *
 * Professional:
 *
 *     skill                   1          2          3          4          5  practised
 *     starting hand    22.0  4%   28.6  6%   37.8  9%   46.6 13%   54.3 16%   56.3 15%
 *     all at 0         13.1  2%   19.4  3%   27.5  5%   35.8  8%   41.5  9%   42.4  9%
 *     all at 10        17.2  2%   25.3  5%   33.1  7%   38.7  9%   46.2 12%   45.7 10%
 *     all at 20        18.7  3%   27.9  6%   35.2  8%   43.7 11%   52.6 16%   52.3 13%
 *     all at 30        22.9  4%   30.5  7%   40.1 11%   49.1 14%   55.3 16%   60.5 17%
 *     all at 40        24.7  5%   34.5  9%   43.7 12%   53.3 17%   60.9 21%   68.2 23%
 *     all at 50        25.6  5%   36.7 10%   48.7 16%   57.5 20%   65.0 22%   74.6 28%
 *     all at 60        27.1  6%   39.1 12%   50.6 17%   61.9 24%   69.5 27%   82.4 33%
 *     all at 70        28.3  7%   41.8 14%   53.4 20%   63.9 26%   72.0 30%   83.2 34%
 *     all at 80        29.0  7%   42.7 15%   56.5 22%   69.1 28%   77.1 33%   93.2 41%
 *     all at 90        29.4  8%   45.2 16%   60.2 25%   71.8 31%   80.1 34%   99.7 46%
 *     all at 99        31.6  9%   45.9 17%   61.5 26%   74.7 33%   83.4 39%  104.8 50%
 *
 * Amateur:
 *
 *     starting hand    24.1  5%   34.0  8%   45.4 13%   53.7 17%   60.4 20%   67.8 22%
 *     all at 30        25.1  5%   36.1 10%   46.3 14%   56.5 20%   63.8 22%   71.1 23%
 *     all at 60        29.0  7%   43.0 15%   57.7 23%   69.8 29%   76.3 30%   94.4 42%
 *     all at 90        33.5 10%   49.2 20%   66.6 29%   80.2 37%   90.3 43%  114.7 56%
 *     all at 99        33.7 10%   52.5 22%   68.9 32%   84.0 42%   92.7 46%  118.3 61%
 *
 * Semi-pro:
 *
 *     starting hand    21.5  4%   31.8  7%   40.9 11%   49.5 14%   58.4 20%   63.1 19%
 *     all at 30        23.3  4%   33.7  9%   42.9 12%   52.5 16%   59.3 19%   65.6 21%
 *     all at 60        28.9  7%   40.9 13%   54.1 21%   66.2 27%   74.1 30%   88.4 38%
 *     all at 90        31.8  9%   48.9 20%   63.5 28%   77.8 35%   86.0 40%  108.7 54%
 *     all at 99        32.2  9%   49.6 20%   65.8 31%   80.2 37%   88.9 43%  114.5 58%
 *
 * World class:
 *
 *     starting hand    19.4  3%   27.7  6%   35.2  8%   40.9 10%   48.5 13%   50.8 13%
 *     all at 30        20.1  3%   28.0  6%   37.0  9%   43.9 12%   50.1 14%   52.4 14%
 *     all at 60        25.4  5%   35.2  9%   45.2 14%   53.3 18%   61.0 21%   71.2 27%
 *     all at 90        26.1  6%   39.3 12%   50.7 17%   61.1 22%   68.1 27%   82.9 33%
 *     all at 99        27.2  6%   41.1 13%   52.2 19%   62.4 23%   70.6 28%   88.9 38%
 *
 * Two bounds shaped it. The starting hand gives an average player (skill 3) 35 to 45 on every
 * difficulty, and somebody practised must not average much above 105 at the top on professional. The
 * bots' own pointing decides the rest: they miss the reticle by 31 to 9 mm however still the hand is,
 * so the first skills level off early.
 */
export const HAND_TABLE = Object.freeze({
  /** How far the sway goes, in millimetres (`SwayParams.amplitudeMm`). */
  swayMm: { by: "steadiness", from: 73, to: 34, bend: 1.1 },
  /** Its tempo (`SwayParams.frequencyHz`). */
  swayHz: { by: "rhythm", from: 0.43, to: 0.3, bend: 1 },
  /** The scatter after the release, as a standard deviation in millimetres. */
  scatterMm: { by: "grouping", from: 8, to: 5.9, bend: 1.1 },
  /** The share of the difficulty's help a near miss gets (`match/gather.ts`). */
  gather: { by: "grouping", from: 0, to: 1, bend: 1 },
  /** How long the breath lasts in a visit, in milliseconds. */
  breathMs: { by: "breath", from: 700, to: 2400, bend: 1 },
  /** The share of the sway's size and of its tempo a settled breath takes away. */
  damping: { by: "breath", from: 0.5, to: 0.6, bend: 1 },
  slowing: { by: "breath", from: 0.25, to: 0.4, bend: 1 },
  /** How much wider the hand sways with a dart that can win the leg: 0.5 is half as wide again. */
  closing: { by: "finishing", from: 0.75, to: 0, bend: 1.2 },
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
  amateur: { opponents: 0.88, sway: 0.8, gather: 0.55 },
  "semi-pro": { opponents: 0.94, sway: 0.9, gather: 0.45 },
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
