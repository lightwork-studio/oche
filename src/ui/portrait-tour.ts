import type {
  Lines,
  Mark,
  TourBeard,
  TourBrows,
  TourEyes,
  TourGlasses,
  TourHair,
  TourHead,
  TourMouth,
  TourNose,
  TourOutfit,
} from "../core/content/tour-parts";
import {
  BRASS,
  both,
  type Face,
  FINE,
  flat,
  INK,
  inked,
  LIPS,
  line,
  n,
  oval,
  type Part,
  STEEL,
  WHITE,
} from "./portrait-ink";
import { along, edgeOf, templeOf, topOf } from "./portrait-outline";

/**
 * The drawings of the parts the tour's people wear (`core/content/tour-parts.ts`), in the same ink and on
 * the same grid as the cast's (`portrait.ts`).
 */

/** Ink that lets the skin through, for what is drawn on it only lightly. */
export const PALE_INK = "#2b1d1277";

export const TOUR_HEADS: Readonly<Record<TourHead, Face>> = {
  // Broad at the brow and small at the chin.
  heart: {
    outline: "M37 50Q36 31 60 31T83 50Q83 68 70 82Q60 92 50 82Q37 68 37 50Z",
    shadow: "M60 31Q83 31 83 50Q83 68 70 82Q65 87 60 87Q76 70 75 50Q73 36 60 31Z",
    half: 22.6,
    eye: 9.6,
    chin: 87,
  },
  // Narrow at the temples, with a jaw to be reckoned with.
  jaw: {
    outline: "M40 46Q40 32 60 32T80 46L83 66Q84 79 75 86Q69 90 60 90T45 86Q36 79 37 66Z",
    shadow: "M60 32Q80 32 80 46L83 66Q84 79 75 86Q69 90 60 90Q72 85 75 68L73 46Q71 35 60 32Z",
    half: 22,
    eye: 9,
    chin: 90,
  },
};

/** Points `[from the middle, height]` as one closed outline, from left to right. */
type Hairstyle = (colour: string, f: Face) => { back: Part[]; front: Part[] };

export const TOUR_HAIR: Readonly<Record<TourHair, Hairstyle>> = {
  // Clippers all over: only a shade on the skin, up to the ink of the head itself.
  buzz: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    const edge = edgeOf(f, 53, t + 1.4);
    const hairline = `Q${n(60 + h - 6)} ${n(t + 9)} 60 ${n(t + 8)}Q${n(60 - h + 6)} ${n(t + 9)} ${n(60 - h + 4)} 46`;
    return {
      back: [],
      front: [
        flat(
          `M${along(edge, -1)}L${along([...edge].reverse(), 1)}L${n(60 + h - 4)} 46${hairline}Z`,
          `${c}b4`,
        ),
      ],
    };
  },
  // A side parting, combed over with water.
  parted: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    return {
      back: [],
      front: [
        inked(
          `M${n(60 - h - 1)} 55Q${n(60 - h - 4)} ${n(t)} ${n(60 - h * 0.5)} ${n(t - 5)}Q${n(60 + h * 0.4)} ${n(t - 13)} ${n(60 + h + 1)} ${n(t + 4)}Q${n(60 + h + 5)} ${n(t + 14)} ${n(60 + h + 1)} 55L${n(60 + h - 4)} 46Q${n(60 + h * 0.6)} ${n(t + 15)} ${n(60 - h * 0.4)} ${n(t + 6)}Q${n(60 - h + 5)} ${n(t + 11)} ${n(60 - h + 4)} 46Z`,
          c,
        ),
        line(
          `M${n(60 - h * 0.4)} ${n(t + 5)}Q${n(60 + h * 0.3)} ${n(t - 3)} ${n(60 + h * 0.8)} ${n(t + 5)}`,
          PALE_INK,
          1.8,
        ),
      ],
    };
  },
  // Brushed forward, in points.
  fringe: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    return {
      back: [],
      front: [
        inked(
          `M${n(60 - h - 1)} 57Q${n(60 - h - 5)} ${n(t - 3)} 60 ${n(t - 6)}Q${n(60 + h + 5)} ${n(t - 3)} ${n(60 + h + 1)} 57L${n(60 + h - 4)} 47L${n(60 + h * 0.6)} ${n(t + 14)}L${n(60 + h * 0.36)} ${n(t + 10)}L${n(60 + h * 0.12)} ${n(t + 15)}L${n(60 - h * 0.14)} ${n(t + 10)}L${n(60 - h * 0.4)} ${n(t + 15)}L${n(60 - h * 0.62)} ${n(t + 11)}L${n(60 - h + 4)} 47Z`,
          c,
        ),
      ],
    };
  },
  // Up, with a good deal of gel, and leaning the way the wind was.
  spikes: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    const tufts = [
      [-0.94, 1],
      [-0.6, -5],
      [-0.2, -7],
      [0.22, -7],
      [0.62, -3],
    ] as const;
    const up = tufts
      .map(
        ([x, y]) =>
          `Q${n(60 + h * x)} ${n(t + y + 1)} ${n(60 + h * (x + 0.3))} ${n(t + y - 3)}Q${n(60 + h * (x + 0.24))} ${n(t + y + 3)} ${n(60 + h * (x + 0.38))} ${n(t + y / 3 + 1)}`,
      )
      .join("");
    return {
      back: [],
      front: [
        inked(
          `M${n(60 - h - 0.6)} 54Q${n(60 - h - 2)} ${n(t + 10)} ${n(60 - h * 0.94)} ${n(t + 5)}${up}Q${n(60 + h + 2)} ${n(t + 8)} ${n(60 + h + 0.6)} 54L${n(60 + h - 4)} 45Q${n(60 + h * 0.6)} ${n(t + 10)} 60 ${n(t + 9)}Q${n(60 - h * 0.6)} ${n(t + 10)} ${n(60 - h + 4)} 45Z`,
          c,
          FINE,
        ),
      ],
    };
  },
  // Short at the sides, and brushed over to one side on top.
  fade: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    const edge = edgeOf(f, 56, t + 5);
    const [side = 0] = edge.find(([, y]) => y < 48) ?? [];
    return {
      back: [],
      front: [
        flat(
          `M${along(edge, -1)}L${n(60 - side + 4)} 47ZM${along(edge, 1)}L${n(60 + side - 4)} 47Z`,
          `${c}8c`,
        ),
        inked(
          `M${n(60 - h + 1.6)} ${n(t + 12)}Q${n(60 - h - 1)} ${n(t + 1)} ${n(60 - h * 0.55)} ${n(t - 3)}Q${n(60 - h * 0.1)} ${n(t - 9)} ${n(60 + h * 0.5)} ${n(t - 7)}Q${n(60 + h + 2)} ${n(t - 5)} ${n(60 + h - 1.6)} ${n(t + 10)}Q${n(60 + h * 0.6)} ${n(t + 5)} ${n(60 + h * 0.1)} ${n(t + 8)}Q${n(60 - h * 0.4)} ${n(t + 11)} ${n(60 - h + 1.6)} ${n(t + 12)}Z`,
          c,
        ),
        line(
          `M${n(60 - h * 0.3)} ${n(t + 4)}Q${n(60 + h * 0.1)} ${n(t - 3)} ${n(60 + h * 0.6)} ${n(t - 2)}`,
          PALE_INK,
          1.8,
        ),
      ],
    };
  },
  // Close round curls, all the way round.
  afro: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    const lobes = Array.from({ length: 11 }, (_, i) => {
      const a = ((i / 10) * 220 - 200) * (Math.PI / 180);
      return [60 + Math.cos(a) * (h + 6), 45 + Math.sin(a) * (53 - t)] as const;
    });
    const [start = [0, 0] as const, ...rest] = lobes;
    const round = rest.map(([x, y]) => `A6.5 6.5 0 0 1 ${n(x)} ${n(y)}`).join("");
    return {
      back: [inked(`M${n(start[0])} ${n(start[1])}${round}Z`, c)],
      front: [
        inked(
          `M${n(60 - h - 1)} 55Q${n(60 - h - 2)} ${n(t + 1)} 60 ${n(t)}Q${n(60 + h + 2)} ${n(t + 1)} ${n(60 + h + 1)} 55L${n(60 + h - 4)} 45Q${n(60 + h * 0.6)} ${n(t + 9)} 60 ${n(t + 10)}Q${n(60 - h * 0.6)} ${n(t + 9)} ${n(60 - h + 4)} 45Z`,
          c,
          1.4,
        ),
      ],
    };
  },
  // Business at the front.
  mullet: (c, f) => {
    const [h, t] = [f.half, topOf(f)];
    return {
      back: [
        inked(
          `M${n(60 - h - 1)} 52Q${n(60 - h - 7)} 82 ${n(60 - h - 5)} 97L${n(60 - h + 3)} 101L${n(60 - h * 0.4)} 98H${n(60 + h * 0.4)}L${n(60 + h - 3)} 101L${n(60 + h + 5)} 97Q${n(60 + h + 7)} 82 ${n(60 + h + 1)} 52Z`,
          c,
        ),
      ],
      front: [
        inked(
          `M${n(60 - h - 1)} 54Q${n(60 - h - 5)} ${n(t)} ${n(60 - h * 0.4)} ${n(t - 6)}Q${n(60 + h * 0.2)} ${n(t - 10)} ${n(60 + h * 0.7)} ${n(t - 3)}Q${n(60 + h + 5)} ${n(t + 3)} ${n(60 + h + 1)} 54L${n(60 + h - 4)} 46Q${n(60 + h * 0.5)} ${n(t + 9)} 60 ${n(t + 12)}Q${n(60 - h * 0.5)} ${n(t + 9)} ${n(60 - h + 4)} 46Z`,
          c,
        ),
      ],
    };
  },
  // Over the ears, and not cut since the summer.
  wavy: (c, f) => {
    const [h, t] = [f.half, topOf(f)];
    return {
      back: [
        inked(
          `M${n(60 - h - 2)} 74Q${n(60 - h - 9)} 60 ${n(60 - h - 4)} 48Q${n(60 - h - 5)} ${n(t - 5)} 60 ${n(t - 7)}Q${n(60 + h + 5)} ${n(t - 5)} ${n(60 + h + 4)} 48Q${n(60 + h + 9)} 60 ${n(60 + h + 2)} 74Z`,
          c,
        ),
      ],
      front: [
        inked(
          `M${n(60 - h - 3)} 66Q${n(60 - h - 7)} 54 ${n(60 - h - 2)} 47Q${n(60 - h - 3)} ${n(t - 3)} 58 ${n(t - 6)}Q${n(60 + h + 3)} ${n(t - 5)} ${n(60 + h + 2)} 47Q${n(60 + h + 7)} 54 ${n(60 + h + 3)} 66Q${n(60 + h - 5)} 58 ${n(60 + h - 3)} 48Q${n(60 + h * 0.4)} ${n(t + 17)} ${n(60 + h * 0.1)} ${n(t + 6)}Q${n(60 - h * 0.4)} ${n(t + 18)} ${n(60 - h + 3)} 48Q${n(60 - h + 5)} 58 ${n(60 - h - 3)} 66Z`,
          c,
        ),
      ],
    };
  },
  // Shaved at the sides, the rest tied up on top.
  topknot: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    return {
      back: [inked(oval(60, t - 8, 8, 7.4), c)],
      front: [
        inked(
          `M${n(60 - h + 2)} ${n(t + 13)}Q${n(60 - h * 0.8)} ${n(t - 3)} 60 ${n(t - 4)}Q${n(60 + h * 0.8)} ${n(t - 3)} ${n(60 + h - 2)} ${n(t + 13)}Q${n(60 + h * 0.5)} ${n(t + 7)} 60 ${n(t + 7)}Q${n(60 - h * 0.5)} ${n(t + 7)} ${n(60 - h + 2)} ${n(t + 13)}Z`,
          c,
          FINE,
        ),
        line(`M${n(60 - 7)} ${n(t - 3)}Q60 ${n(t - 0.5)} 67 ${n(t - 3)}`, INK, FINE),
      ],
    };
  },
  // Tied back, and swinging behind the shoulder.
  ponytail: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    return {
      back: [
        inked(
          `M${n(60 + h - 8)} ${n(t + 2)}Q${n(60 + h + 12)} ${n(t - 6)} ${n(60 + h + 15)} ${n(t + 16)}Q${n(60 + h + 18)} 66 ${n(60 + h + 9)} 90Q${n(60 + h + 3)} 82 ${n(60 + h + 5)} 68Q${n(60 + h + 6)} ${n(t + 18)} ${n(60 + h - 8)} ${n(t + 12)}Z`,
          c,
        ),
      ],
      front: [
        inked(
          `M${n(60 - h - 1)} 55Q${n(60 - h - 3)} ${n(t - 3)} 60 ${n(t - 4)}Q${n(60 + h + 3)} ${n(t - 3)} ${n(60 + h + 1)} 55Q${n(60 + h - 2)} ${n(t + 14)} ${n(60 + h * 0.2)} ${n(t + 8)}Q${n(60 - h * 0.5)} ${n(t + 12)} ${n(60 - h - 1)} 55Z`,
          c,
          FINE,
        ),
      ],
    };
  },
  // Short, and across the forehead.
  pixie: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    return {
      back: [],
      front: [
        inked(
          `M${n(60 - h + 1)} 66Q${n(60 - h - 6)} 56 ${n(60 - h - 3)} ${n(t + 12)}Q${n(60 - h)} ${n(t - 7)} 62 ${n(t - 7)}Q${n(60 + h + 3)} ${n(t - 6)} ${n(60 + h + 3)} ${n(t + 14)}Q${n(60 + h + 5)} 58 ${n(60 + h - 1)} 66L${n(60 + h - 3)} 50Q${n(60 + h * 0.6)} ${n(t + 14)} ${n(60 + h * 0.4)} ${n(t + 7)}Q${n(60 - h * 0.1)} ${n(t + 17)} ${n(60 - h + 4)} 49Z`,
          c,
        ),
        line(
          `M${n(60 + h * 0.4)} ${n(t + 6)}Q${n(60 + h * 0.1)} ${n(t)} ${n(60 - h * 0.3)} ${n(t)}`,
          PALE_INK,
          1.8,
        ),
      ],
    };
  },
  // Down over the shoulders, parted at the side.
  long: (c, f) => {
    const [h, t] = [f.half, topOf(f)];
    return {
      back: [
        inked(
          `M${n(60 - h - 8)} 102Q${n(60 - h - 7)} 80 ${n(60 - h - 5)} 52Q${n(60 - h - 4)} ${n(t - 5)} 60 ${n(t - 7)}Q${n(60 + h + 4)} ${n(t - 5)} ${n(60 + h + 5)} 52Q${n(60 + h + 7)} 80 ${n(60 + h + 8)} 102Q60 108 ${n(60 - h - 8)} 102Z`,
          c,
        ),
      ],
      front: [
        inked(
          `M${n(60 - h * 0.35)} ${n(t - 5)}Q${n(60 - h - 6)} ${n(t - 2)} ${n(60 - h - 5)} 56Q${n(60 - h - 4)} 80 ${n(60 - h - 8)} 102Q${n(60 - h + 3)} 100 ${n(60 - h + 2)} 78Q${n(60 - h - 1)} 60 ${n(60 - h + 4)} 50Q${n(60 - h * 0.4)} ${n(t + 12)} ${n(60 - h * 0.35)} ${n(t + 5)}Z`,
          c,
          FINE,
        ),
        inked(
          `M${n(60 - h * 0.35)} ${n(t - 5)}Q${n(60 + h + 5)} ${n(t - 8)} ${n(60 + h + 5)} 56Q${n(60 + h + 4)} 80 ${n(60 + h + 8)} 102Q${n(60 + h - 3)} 100 ${n(60 + h - 2)} 78Q${n(60 + h + 1)} 60 ${n(60 + h - 3)} 50Q${n(60 + h * 0.3)} ${n(t + 12)} ${n(60 - h * 0.35)} ${n(t + 5)}Z`,
          c,
          FINE,
        ),
      ],
    };
  },
  // In waves down to the shoulders.
  shoulder: (c, f) => {
    const [h, t] = [f.half, topOf(f)];
    return {
      back: [
        inked(
          `M${n(60 - h - 4)} 92Q${n(60 - h - 13)} 84 ${n(60 - h - 7)} 74Q${n(60 - h - 13)} 62 ${n(60 - h - 5)} 52Q${n(60 - h - 7)} ${n(t - 6)} 60 ${n(t - 7)}Q${n(60 + h + 7)} ${n(t - 6)} ${n(60 + h + 5)} 52Q${n(60 + h + 13)} 62 ${n(60 + h + 7)} 74Q${n(60 + h + 13)} 84 ${n(60 + h + 4)} 92Q60 96 ${n(60 - h - 4)} 92Z`,
          c,
        ),
      ],
      front: [
        inked(
          `M${n(60 - h - 2)} 62Q${n(60 - h - 6)} ${n(t + 2)} ${n(60 - h * 0.3)} ${n(t - 5)}Q${n(60 + h + 4)} ${n(t - 8)} ${n(60 + h + 2)} 62Q${n(60 + h - 1)} ${n(t + 18)} ${n(60 + h * 0.5)} ${n(t + 13)}Q${n(60 + h * 0.1)} ${n(t + 9)} ${n(60 - h * 0.1)} ${n(t + 3)}Q${n(60 - h * 0.3)} ${n(t + 12)} ${n(60 - h * 0.7)} ${n(t + 14)}Q${n(60 - h + 1)} ${n(t + 20)} ${n(60 - h - 2)} 62Z`,
          c,
          FINE,
        ),
      ],
    };
  },
  // On its way back from the temples.
  receding: (c, f) => {
    const [h, t] = [templeOf(f), topOf(f)];
    return {
      back: [],
      front: [
        inked(
          `M${n(60 - h - 1)} 57Q${n(60 - h - 3)} ${n(t)} 60 ${n(t - 2.6)}Q${n(60 + h + 3)} ${n(t)} ${n(60 + h + 1)} 57L${n(60 + h - 3)} 50Q${n(60 + h - 4)} ${n(t + 5)} ${n(60 + h * 0.42)} ${n(t + 3)}Q${n(60 + h * 0.16)} ${n(t + 10)} 60 ${n(t + 10)}Q${n(60 - h * 0.16)} ${n(t + 10)} ${n(60 - h * 0.42)} ${n(t + 3)}Q${n(60 - h + 4)} ${n(t + 5)} ${n(60 - h + 3)} 50Z`,
          c,
          FINE,
        ),
      ],
    };
  },
};

export const TOUR_EYES: Readonly<Record<TourEyes, (f: Face, shade: string) => Part[]>> = {
  // Dark, with the light in them.
  bright: (f) => [
    flat(`${oval(60 - f.eye, 58, 3.6, 4.4)}${oval(60 + f.eye, 58, 3.6, 4.4)}`, INK),
    flat(`${oval(60 - f.eye + 1.2, 56.4, 1.3)}${oval(60 + f.eye + 1.2, 56.4, 1.3)}`, WHITE),
  ],
  // Plainly awake.
  open: (f) => [
    inked(`${oval(60 - f.eye, 58, 4.8, 3.9)}${oval(60 + f.eye, 58, 4.8, 3.9)}`, WHITE, FINE),
    flat(`${oval(60 - f.eye, 58, 2.5)}${oval(60 + f.eye, 58, 2.5)}`, INK),
  ],
  // The motorway, mostly at night.
  tired: (f) => [
    flat(`${oval(60 - f.eye, 57.6, 2.6, 3)}${oval(60 + f.eye, 57.6, 2.6, 3)}`, INK),
    line(
      both((x) => `M${x(f.eye - 5)} 55.6Q${x(f.eye)} 53 ${x(f.eye + 5.4)} 56.4`),
      INK,
      1.8,
    ),
    line(
      both((x) => `M${x(f.eye - 4)} 63Q${x(f.eye)} 65.6 ${x(f.eye + 4)} 63`),
      PALE_INK,
      1.8,
    ),
  ],
};

export const TOUR_NOSES: Readonly<Record<TourNose, (shade: string) => Part[]>> = {
  snub: (s) => [
    inked("M55.6 67.4Q55.4 62.4 60 61.6T64.4 67.4Q62 70 60 68.6Q58 70 55.6 67.4Z", s, 2),
  ],
  straight: () => [line("M61.5 55.5V68.4H56", INK, 2.2)],
  dainty: () => [line("M61.4 63.4Q63.8 67.6 58.4 68", INK, 2.2)],
};

export const TOUR_MOUTHS: Readonly<Record<TourMouth, Part[]>> = {
  calm: [line("M54.5 77.4Q60 79.4 65.5 77.4", INK, 2.6), line("M57.4 82.4H62.6", PALE_INK, 1.8)],
  // A smile with the teeth in it, all of them there.
  laugh: [inked("M52.4 75.4Q60 77.4 67.6 75.4Q66 82 60 82T52.4 75.4Z", WHITE, 2.2)],
  // As glad as with all the teeth, and none of them shown.
  dimples: [line("M50.6 75.4Q60 85.4 69.4 75.4M48.4 77L52 73.6M68 73.6L71.6 77", INK, 2.6)],
  // To one side, with the mouth shut.
  chuckle: [
    line("M51 75.6Q59 84.6 69 76M48.8 77.2L52.4 73.8", INK, 2.6),
    line("M57 85H63", PALE_INK, 1.8),
  ],
  lips: [
    flat("M53 77.4Q57 73.8 60 75.6Q63 73.8 67 77.4Q60 83.6 53 77.4Z", LIPS),
    line("M52.6 77.2Q60 79.4 67.4 77.2", INK, 1.8),
  ],
};

/** One brow each, up in a fine bow. */
export const TOUR_BROWS: Readonly<Record<TourBrows, (colour: string, f: Face) => Part[]>> = {
  arched: (c, f) => [
    line(
      both((x) => `M${x(f.eye - 5)} 48.6Q${x(f.eye + 2)} 42.4 ${x(f.eye + 7)} 48.4`),
      c,
      2.4,
    ),
  ],
};

export const TOUR_BEARDS: Readonly<
  Record<TourBeard, (colour: string, f: Face) => { under: Part[]; over: Part[] }>
> = {
  // Two days of it.
  stubble: (c, f) => {
    const jaw = edgeOf(f, 65, f.chin - 1.3);
    const [wide = 0] = jaw[0] ?? [];
    return {
      under: [
        flat(
          `M${along(jaw, -1)}L${along([...jaw].reverse(), 1)}Q${n(60 + wide * 0.62)} 72 60 71.4Q${n(60 - wide * 0.62)} 72 ${n(60 - wide)} 65Z`,
          `${c}5c`,
        ),
      ],
      over: [],
    };
  },
  goatee: (c, f) => ({
    under: [
      inked(
        `M52.4 81.6Q60 85.4 67.6 81.6Q68.6 ${n(f.chin - 1)} 60 ${n(f.chin + 3)}Q51.4 ${n(f.chin - 1)} 52.4 81.6Z`,
        c,
        FINE,
      ),
    ],
    over: [inked("M60 73Q53 70 48.6 75.4Q54 76.4 60 75.2Q66 76.4 71.4 75.4Q67 70 60 73Z", c, 1.6)],
  }),
  // Along the jaw, and nowhere else.
  strap: (c, f) => {
    const outer = edgeOf(f, 57, f.chin, 0);
    const inner = edgeOf(f, 60, f.chin - 5, 5);
    return {
      under: [
        inked(
          `M${along(outer, 1)}L${along([...outer].reverse(), -1)}L${along(inner, -1)}L${along([...inner].reverse(), 1)}Z`,
          c,
          FINE,
        ),
      ],
      over: [],
    };
  },
  pencil: (c) => ({
    under: [],
    over: [line("M50.6 74.8Q55 71.8 60 73.6Q65 71.8 69.4 74.8", c, 3)],
  }),
};

export const TOUR_GLASSES: Readonly<Record<TourGlasses, (f: Face) => Part[]>> = {
  square: (f) => [
    line(
      `${both((x) => `M${x(f.eye - 7.4)} 51.6H${x(f.eye + 8.2)}V61Q${x(f.eye + 8)} 65 ${x(f.eye + 4)} 65H${x(f.eye - 4)}Q${x(f.eye - 7)} 65 ${x(f.eye - 7.4)} 61Z`)}M${n(60 - f.eye + 7.4)} 55Q60 53 ${n(60 + f.eye - 7.4)} 55`,
      INK,
      2.8,
    ),
  ],
  // Steel, and hardly there.
  thin: (f) => [
    line(
      `${oval(60 - f.eye, 58.6, 8, 6.2)}${oval(60 + f.eye, 58.6, 8, 6.2)}M${n(60 - f.eye + 8)} 57.4Q60 55 ${n(60 + f.eye - 8)} 57.4`,
      INK,
      2.6,
    ),
    line(
      `${oval(60 - f.eye, 58.6, 8, 6.2)}${oval(60 + f.eye, 58.6, 8, 6.2)}M${n(60 - f.eye + 8)} 57.4Q60 55 ${n(60 + f.eye - 8)} 57.4`,
      STEEL,
      1.3,
    ),
  ],
};

/** The collar of a shirt to play in. */
const collar = (trim: string): Part =>
  inked("M47 92Q60 102 73 92L77 98L64 109L60 104L56 109L43 98Z", trim, FINE);

export const TOUR_OUTFITS: Readonly<Record<TourOutfit, (colour: string, trim: string) => Part[]>> =
  {
    polo: (_c, t) => [
      collar(t),
      line("M60 106V124", INK, FINE),
      flat(`${oval(63.6, 113, 1.6)}${oval(63.6, 120, 1.6)}`, INK),
    ],
    sash: (_c, t) => [inked("M71 95L86 98.6L56 124H37Z", t, FINE), collar(t)],
    // Another colour over the shoulders.
    yoke: (_c, t) => [
      inked("M44 94.4L36 98.6Q40 113 60 114Q80 113 84 98.6L76 94.4L60 104Z", t, FINE),
      collar(t),
    ],
    halves: (_c, t) => [inked("M60 102L74 94.6Q92 99 94 112L95 125H60Z", t, FINE), collar(t)],
    pinstripe: (_c, t) => [
      line("M34 104V124M43 101V124M52 108V124M68 108V124M77 101V124M86 104V124", t, 2.2),
      collar(t),
    ],
    chevrons: (_c, t) => [
      line("M31 104L60 121L89 104", INK, 8),
      line("M31 104L60 121L89 104", t, 4.6),
      collar(t),
    ],
    panels: (_c, t) => [
      inked("M36 99Q46 110 43 125H28Q28 108 36 99ZM84 99Q74 110 77 125H92Q92 108 84 99Z", t, FINE),
      collar(t),
    ],
  };

/** What the years have drawn into a face. */
export const LINES: Readonly<Record<Lines, (f: Face) => Part[]>> = {
  few: (f) => [
    line(
      `${both((x) => `M${x(f.eye + 6.6)} 57L${x(f.eye + 9.6)} 55.4M${x(f.eye + 6.6)} 59.6L${x(f.eye + 9.6)} 60.6`)}${both((x) => `M${x(6.4)} 69.6Q${x(10)} 72 ${x(11)} 75.6`)}`,
      PALE_INK,
      1.7,
    ),
  ],
  many: (f) => [
    line(
      `${both((x) => `M${x(f.eye + 6.6)} 56.6L${x(f.eye + 9.8)} 54.6M${x(f.eye + 6.6)} 59.6L${x(f.eye + 10)} 60.8M${x(f.eye - 4)} 64.4Q${x(f.eye)} 66.6 ${x(f.eye + 4)} 64.4`)}${both((x) => `M${x(6.4)} 69Q${x(11)} 72 ${x(12)} 77.6`)}M50 41.6Q60 39.6 70 41.6M52.6 45.2Q60 43.6 67.4 45.2`,
      PALE_INK,
      1.8,
    ),
  ],
};

export const MARKS: Readonly<Record<Mark, (f: Face, shade: string) => Part[]>> = {
  freckles: (f, s) => [
    flat(
      both((x) =>
        [
          [f.eye - 3, 66],
          [f.eye + 1, 68],
          [f.eye + 4.6, 65.6],
          [f.eye + 1.6, 64.4],
        ]
          .map(([across = 0, y = 0]) => oval(x(across), y, 1.1))
          .join(""),
      ),
      s,
    ),
  ],
  earring: (f) => [inked(oval(60 - f.half - 1.6, 69, 2.6), BRASS, 1.6)],
  lashes: (f) => [
    line(
      both(
        (x) =>
          `M${x(f.eye + 4)} 55.4L${x(f.eye + 7.4)} 52.8M${x(f.eye + 5)} 57.6L${x(f.eye + 8.8)} 56`,
      ),
      INK,
      1.9,
    ),
  ],
  mole: (f) => [flat(oval(60 + f.eye + 3, 69, 1.6), INK)],
};

/**
 * One feature of a face with a light round what is in ink, and light lines for the faint ones: on the
 * darkest skins the ink alone would be lost. What has white of its own needs none inside it, and the thin
 * lines between teeth stay as they are.
 */
export function aglow(parts: readonly Part[], glow: string): Part[] {
  const white = parts.some(({ fill }) => fill === WHITE);
  return parts.flatMap((part): Part[] => {
    if (part.stroke === PALE_INK) return [{ ...part, stroke: glow }];
    const lost = part.stroke === null ? part.fill === INK && !white : part.width >= 1.6;
    if (!lost || part.fill === WHITE || part.fill === BRASS) return [part];
    return [{ d: part.d, fill: null, stroke: glow, width: part.width + 1.4 }, part];
  });
}
