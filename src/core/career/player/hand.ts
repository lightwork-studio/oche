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
 *     starting hand    18.9  3%   25.4  5%   33.8  7%   40.9 10%   42.1 10%   67.7 21%
 *     all at 0         11.9  1%   18.6  3%   25.6  5%   28.0  7%   28.7  7%   45.1 14%
 *     all at 10        15.2  2%   19.3  3%   26.3  5%   30.6  7%   32.8  8%   51.6 15%
 *     all at 20        16.6  2%   24.2  5%   30.6  7%   35.5  8%   37.7  9%   63.5 18%
 *     all at 30        20.0  3%   27.9  5%   37.1  9%   42.9 11%   44.7 12%   72.9 24%
 *     all at 40        23.7  4%   33.0  7%   45.7 13%   51.1 14%   55.2 15%   79.9 30%
 *     all at 50        28.8  6%   40.6 11%   53.2 16%   64.9 22%   72.5 25%   87.7 35%
 *     all at 60        33.7  8%   48.2 15%   62.8 22%   78.5 29%   82.5 32%   93.5 41%
 *     all at 70        40.0 11%   58.6 21%   77.3 31%   86.9 33%   89.1 37%   96.2 44%
 *     all at 80        47.4 15%   71.1 29%   85.2 39%   92.4 40%   95.1 42%   98.5 43%
 *     all at 90        53.0 20%   75.4 30%   88.9 40%   96.5 43%  100.5 48%  100.0 47%
 *     all at 99        57.1 23%   79.3 36%   93.9 43%  100.3 45%  103.0 51%  102.9 50%
 *
 * Amateur:
 *
 *     starting hand    20.7  3%   28.9  6%   38.8  9%   44.9 12%   47.7 12%   77.1 27%
 *     all at 30        23.0  4%   31.6  7%   41.4 10%   47.6 13%   51.0 14%   80.4 27%
 *     all at 60        38.2 10%   55.9 19%   71.6 28%   90.9 38%   92.6 40%  102.5 47%
 *     all at 90        60.8 24%   86.9 42%   99.6 49%  108.3 53%  112.9 58%  113.1 58%
 *     all at 99        65.5 30%   90.1 43%  104.9 54%  112.9 58%  116.3 59%  113.5 57%
 *
 * Semi-pro:
 *
 *     starting hand    19.7  3%   26.5  5%   35.6  8%   42.0 10%   45.5 12%   73.2 24%
 *     all at 30        20.0  3%   29.3  6%   39.7  9%   45.1 11%   47.2 12%   76.9 26%
 *     all at 60        36.4  9%   52.6 17%   68.2 26%   85.7 35%   87.7 35%   98.9 44%
 *     all at 90        58.4 23%   82.2 38%   96.1 46%  105.1 49%  108.4 55%  107.5 53%
 *     all at 99        61.2 26%   85.4 38%   99.1 48%  108.9 53%  111.1 55%  109.9 55%
 *
 * World class:
 *
 *     starting hand    17.0  2%   23.3  4%   33.4  8%   36.1  8%   38.5  9%   64.8 20%
 *     all at 30        17.5  3%   24.8  4%   32.6  7%   38.5  9%   40.4  9%   65.5 19%
 *     all at 60        29.4  6%   43.1 12%   54.5 17%   69.0 24%   72.3 26%   83.8 35%
 *     all at 90        46.1 15%   63.9 24%   75.5 30%   82.8 35%   84.2 34%   85.1 35%
 *     all at 99        48.3 17%   65.6 24%   77.4 32%   84.0 35%   85.9 37%   84.9 35%
 *
 * It is set for an average player (skill 3) on professional: about 35 at the start, 60 at 60 and 90 at
 * 90, while the best (skill 5) stays at about 105 at the top. A beginner is bad where they can see it: the
 * sway starts at 1.5 times the league run's and shrinks to a third of it. The scatter hardly shrinks,
 * because a smaller one lifts the best more than the others.
 */
export const HAND_TABLE = Object.freeze({
  /** How far the sway goes, in millimetres (`SwayParams.amplitudeMm`). */
  swayMm: { by: "steadiness", from: 96.5, to: 12, bend: 2.4 },
  /** Its tempo (`SwayParams.frequencyHz`). */
  swayHz: { by: "rhythm", from: 0.335, to: 0.2, bend: 0.55 },
  /** The scatter after the release, as a standard deviation in millimetres. */
  scatterMm: { by: "grouping", from: 7.9, to: 7.3, bend: 1 },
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
  amateur: { opponents: 0.85, sway: 0.85, gather: 0.5 },
  "semi-pro": { opponents: 0.96, sway: 1, gather: 0.35 },
  professional: { opponents: 1, sway: 1, gather: 0.3 },
  "world-class": { opponents: 1.03, sway: 1.1, gather: 0.25 },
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
