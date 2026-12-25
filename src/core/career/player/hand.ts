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
 *     starting hand    19.2  3%   25.3  5%   34.6  8%   39.4 10%   42.2 12%   60.6 18%
 *     all at 0         11.9  1%   18.7  3%   25.5  5%   31.6  8%   32.7  8%   44.3 13%
 *     all at 10        15.1  2%   18.9  3%   26.6  5%   33.8  8%   35.0  9%   51.7 15%
 *     all at 20        16.6  2%   23.3  4%   30.7  7%   37.8 10%   39.5 11%   54.7 15%
 *     all at 30        20.0  3%   28.1  6%   36.7  8%   40.6 11%   43.1 12%   64.3 19%
 *     all at 40        23.3  4%   34.0  7%   44.0 11%   46.3 14%   57.5 17%   78.4 30%
 *     all at 50        28.4  6%   40.8 11%   53.5 17%   63.4 21%   77.2 27%   88.0 34%
 *     all at 60        34.2  9%   48.5 15%   61.8 21%   83.0 33%   86.4 35%   94.5 42%
 *     all at 70        40.1 11%   57.8 21%   77.7 33%   91.4 41%   92.7 39%   96.1 44%
 *     all at 80        47.1 15%   70.8 30%   84.7 38%   95.6 46%   98.5 47%   98.5 43%
 *     all at 90        53.5 20%   75.4 31%   89.1 40%   98.8 47%  101.4 49%  100.2 46%
 *     all at 99        57.1 23%   79.4 36%   93.9 43%  101.2 46%  105.0 52%  102.9 50%
 *
 * Amateur:
 *
 *     starting hand    20.3  3%   28.6  6%   37.4  8%   42.6 12%   45.2 13%   66.7 23%
 *     all at 30        22.9  4%   30.9  6%   42.4 11%   43.5 12%   47.8 15%   70.3 24%
 *     all at 60        37.3 10%   56.0 19%   72.5 30%   92.8 39%   98.2 43%  102.2 48%
 *     all at 90        60.9 24%   87.7 44%   99.8 49%  109.6 54%  113.3 57%  112.9 58%
 *     all at 99        65.5 30%   90.1 43%  104.9 54%  113.1 57%  116.4 60%  113.5 57%
 *
 * Semi-pro:
 *
 *     starting hand    19.9  3%   26.1  5%   36.7  8%   39.8 10%   44.7 14%   65.6 22%
 *     all at 30        20.5  3%   28.9  6%   39.2 10%   43.9 14%   46.3 14%   67.9 23%
 *     all at 60        35.7  9%   52.8 18%   68.7 27%   89.5 37%   93.2 41%   99.3 46%
 *     all at 90        58.3 23%   82.2 38%   96.1 46%  106.8 52%  108.7 53%  107.8 54%
 *     all at 99        60.6 26%   85.3 38%   99.0 48%  108.9 53%  112.2 58%  109.9 55%
 *
 * World class:
 *
 *     starting hand    17.7  3%   23.4  4%   32.4  7%   37.7 10%   39.5 10%   56.5 16%
 *     all at 30        17.1  2%   24.6  5%   32.9  7%   37.6  9%   42.2 12%   59.3 18%
 *     all at 60        29.3  6%   43.2 12%   55.2 18%   72.0 27%   76.1 29%   81.8 33%
 *     all at 90        45.8 15%   63.9 24%   75.4 30%   82.1 33%   85.5 35%   85.2 35%
 *     all at 99        48.3 16%   65.6 24%   77.4 32%   85.6 37%   86.8 35%   85.1 35%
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
