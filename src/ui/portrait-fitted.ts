import type { Hair } from "../core/content/cast";
import { both, type Face, FINE, INK, inked, line, n, oval, type Part } from "./portrait-ink";
import { halfAt, moved, templeOf, topOf } from "./portrait-outline";

/**
 * The cast's hair for people who are put together by chance (`Look.fitted`). Each of the cast's styles was
 * drawn for the one or two heads that wear it. These are the same styles for every head: nowhere is there
 * skin over the hair, and nothing hangs beside the temples.
 */
type Hairstyle = (colour: string, f: Face) => { back: Part[]; front: Part[] };

/** The head the cast's hair was drawn on: how far from the middle to its side, and how high its top is. */
const DRAWN = { half: 24, top: 33 };
/** Under this height hair keeps its place, and hangs. */
const BROW = 50;

/** A style of the cast, drawn on their usual head, as it sits on another one that is `half` wide. */
const worn =
  (
    paths: { back: readonly Part[]; front: readonly Part[] },
    wide: (f: Face) => number,
  ): Hairstyle =>
  (c, f) => {
    const [across, top] = [wide(f) / DRAWN.half, topOf(f)];
    const fit = (part: Part): Part => ({
      ...part,
      fill: part.fill === null ? null : c,
      d: moved(part.d, ([x, y]) => [
        60 + (x - 60) * across,
        // What stands over the head stands as far over it, and the hairline is as far down the forehead.
        y < DRAWN.top
          ? y - DRAWN.top + top
          : y < BROW
            ? BROW - ((BROW - y) * (BROW - top)) / (BROW - DRAWN.top)
            : y,
      ]),
    });
    return { back: paths.back.map(fit), front: paths.front.map(fit) };
  };

/** For what hangs beside the cheeks, with a little to spare. */
const cheeksOf = (f: Face): number => f.half + 1;

/** Hair close to the head from one temple over the top to the other, down to a hairline on the forehead. */
const cap = (f: Face, over: number, side: number, hairline: string): string => {
  const [h, t] = [templeOf(f), topOf(f)];
  return `M${n(60 - h - 1)} ${side}Q${n(60 - h - 2.6)} ${n(t - over)} 60 ${n(t - over)}Q${n(60 + h + 2.6)} ${n(t - over)} ${n(60 + h + 1)} ${side}${hairline}Z`;
};

export const FITTED_HAIR: Readonly<Partial<Record<Hair, Hairstyle>>> = {
  // Short all over, with a straight edge at the front.
  crop: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    return {
      back: [],
      front: [
        inked(
          cap(f, 4.4, 52, `L${n(60 + h - 3.6)} 44Q60 ${n(t + 6)} ${n(60 - h + 3.6)} 44`),
          c,
          FINE,
        ),
      ],
    };
  },
  sides: (c, f) => {
    const [high, low] = [halfAt(f.outline, 46), halfAt(f.outline, 64)];
    return {
      back: [],
      front: [
        inked(
          both(
            (x) =>
              `M${x(high - 1.4)} 45Q${x(f.half + 6)} 43 ${x(f.half + 6)} 56Q${x(f.half + 6)} 64 ${x(low)} 65Q${x(halfAt(f.outline, 55) - 0.6)} 55 ${x(high - 1.4)} 45Z`,
          ),
          c,
          FINE,
        ),
      ],
    };
  },
  bun: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    const [x, y] = [60 + h + 3, t + 3];
    return {
      back: [
        inked(oval(x, y, 11), c),
        line(`M${n(x - 6)} ${n(y - 3)}Q${n(x)} ${n(y - 8)} ${n(x + 6)} ${n(y - 2)}`, INK, FINE),
      ],
      front: [
        inked(
          cap(
            f,
            3.4,
            53,
            `Q${n(60 + h - 4)} ${n(t + 9)} 60 ${n(t + 8)}Q${n(60 - h + 4)} ${n(t + 9)} ${n(60 - h - 1)} 53`,
          ),
          c,
          FINE,
        ),
      ],
    };
  },
  braid: (c, f) => {
    const [h, t, side] = [templeOf(f), topOf(f), f.half - DRAWN.half];
    const beside = (d: string): string => moved(d, ([x, y]) => [x + side, y]);
    return {
      back: [],
      front: [
        // From a parting in the middle to both sides, and together in the plait.
        inked(
          cap(
            f,
            4.4,
            58,
            `Q${n(60 + h - 1)} ${n(t + 14)} 60 ${n(t + 4)}Q${n(60 - h + 1)} ${n(t + 14)} ${n(60 - h - 1)} 58`,
          ),
          c,
        ),
        line(`M60 ${n(t - 4)}V${n(t + 4)}`, INK, FINE),
        inked(
          beside(
            "M86 66Q96 72 90 82Q98 90 90 98Q97 106 89 113L84 120L80 112Q75 104 81 97Q74 89 81 81Q76 72 82 64Z",
          ),
          c,
        ),
        line(beside("M81 81L90 82M81 97L90 98M80 112L89 113"), INK, FINE),
      ],
    };
  },
  // To the jaw and no further, with a fringe cut along a ruler.
  bob: (c, f) => {
    const [h, t, w] = [templeOf(f), topOf(f), f.half];
    return {
      back: [
        inked(
          `M${n(60 - w - 5)} 81Q${n(60 - w - 8)} ${n(t - 6)} 60 ${n(t - 6)}Q${n(60 + w + 8)} ${n(t - 6)} ${n(60 + w + 5)} 81Q${n(60 + w - 2)} 86 ${n(60 + w - 9)} 82H${n(60 - w + 9)}Q${n(60 - w + 2)} 86 ${n(60 - w - 5)} 81Z`,
          c,
        ),
      ],
      front: [
        inked(
          `M${n(60 - w - 5)} 81Q${n(60 - w - 8)} ${n(t - 6)} 60 ${n(t - 6)}Q${n(60 + w + 8)} ${n(t - 6)} ${n(60 + w + 5)} 81Q${n(60 + w)} 84 ${n(60 + w - 4)} 80Q${n(60 + w)} 60 ${n(60 + h - 3)} 45Q60 ${n(t + 10)} ${n(60 - h + 3)} 45Q${n(60 - w)} 60 ${n(60 - w + 4)} 80Q${n(60 - w)} 84 ${n(60 - w - 5)} 81Z`,
          c,
        ),
      ],
    };
  },
  swept: worn(
    {
      back: [inked("M34 60Q28 34 46 24Q66 12 84 26Q96 38 86 62Z", "")],
      front: [
        inked(
          "M35 54Q32 36 44 28Q58 14 80 22Q98 30 86 56Q84 44 74 40Q56 44 44 38Q38 44 35 54Z",
          "",
        ),
        line("M46 34Q60 24 80 30M54 36Q68 32 80 38", INK, FINE),
      ],
    },
    templeOf,
  ),
  quiff: worn(
    {
      back: [inked("M36 58Q30 36 44 26Q60 16 78 28Q90 38 84 58Z", "")],
      front: [
        inked(
          "M35 52Q32 24 52 14Q72 2 90 16Q100 28 86 36Q88 24 76 26Q84 36 70 40Q50 42 42 40Q38 44 35 52Z",
          "",
        ),
        line("M50 32Q58 20 74 18", "#6b5560", FINE),
      ],
    },
    templeOf,
  ),
  curls: (c, f) => ({
    back: [
      inked(
        "M60 14Q70 6 79 15Q92 12 94 26Q107 30 102 43Q113 52 104 62Q111 74 99 80Q97 93 84 90Q74 98 60 92Q46 98 36 90Q23 93 21 80Q9 74 16 62Q7 52 18 43Q13 30 26 26Q28 12 41 15Q50 6 60 14Z",
        c,
      ),
      line("M22 46Q30 44 30 52M98 46Q90 44 90 52M24 70Q32 66 34 74M96 70Q88 66 86 74", INK, FINE),
    ],
    front: worn(
      {
        back: [],
        front: [
          inked(
            "M35 52Q32 32 46 31Q54 23 62 28Q74 23 78 32Q88 34 85 52Q77 42 68 44Q60 38 52 44Q43 42 35 52Z",
            "",
            FINE,
          ),
        ],
      },
      templeOf,
    )(c, f).front,
  }),
  lank: worn(
    {
      back: [inked("M34 98Q28 50 38 34Q48 22 60 24T82 34Q92 50 86 98L76 92V60H44V92Z", "")],
      front: [
        inked("M60 26Q38 28 37 56L35 90Q44 86 43 66Q44 44 60 38Z", ""),
        inked("M60 26Q82 28 83 56L85 90Q76 86 77 66Q76 44 60 38Z", ""),
      ],
    },
    cheeksOf,
  ),
  // Piled as high as on anybody, whatever is under it.
  beehive: (c, f) => ({
    back: [inked("M34 74Q26 50 34 34Q34 2 60 2T86 34Q94 50 86 74Q78 82 60 82T34 74Z", c)],
    front: [
      ...worn(
        {
          back: [],
          front: [inked("M35 54Q34 28 60 28T85 54Q74 38 60 40T35 54Z", "")],
        },
        templeOf,
      )(c, f).front,
      line("M37 24Q60 12 83 24M41 14Q60 4 79 14", INK, FINE),
    ],
  }),
};
