import type {
  BossGlasses,
  BossHair,
  BossHat,
  BossOutfit,
  BossProp,
} from "../core/content/cast-bosses";
import {
  BRASS,
  type Face,
  FINE,
  flat,
  INK,
  inked,
  line,
  n,
  oval,
  type Part,
  WHITE,
} from "./portrait-ink";

/** The portrait parts of the bosses in `core/content/cast-bosses.ts`, as in `portrait.ts`. */

export const BOSS_HAIR: Readonly<
  Record<BossHair, (colour: string, f: Face) => { back: Part[]; front: Part[] }>
> = {
  // Set close to the head in three waves, with a kiss curl on each cheek.
  "finger-waves": (c, f) => ({
    back: [
      inked(
        `M${n(60 - f.half - 5)} 66Q${n(60 - f.half - 10)} 26 60 22T${n(60 + f.half + 5)} 66Q60 80 ${n(60 - f.half - 5)} 66Z`,
        c,
      ),
    ],
    front: [
      inked(
        `M${n(60 - f.half - 3)} 66Q${n(60 - f.half - 9)} 28 56 24Q88 18 ${n(60 + f.half + 3)} 66Q${n(60 + f.half - 6)} 66 ${n(60 + f.half - 3)} 57Q82 46 72 45Q62 44 54 37Q50 48 42 48Q${n(60 - f.half + 4)} 50 ${n(60 - f.half + 3)} 58Q${n(60 - f.half + 6)} 66 ${n(60 - f.half - 3)} 66Z`,
        c,
      ),
      line("M36 42Q44 42 47 33M57 30Q66 38 76 37Q84 38 87 46M62 26Q72 31 80 31", INK, FINE),
    ],
  }),
};

export const BOSS_HATS: Readonly<
  Record<BossHat, (colour: string, trim: string, f: Face) => Part[]>
> = {
  // Small and round, set forward and to one side, with a pin through it.
  pillbox: (c, t) => [
    inked("M37 17Q58 5 80 15L82 34Q60 26 39 37Z", c),
    inked(oval(58, 15.4, 21.4, 6), c, FINE),
    inked("M38.4 30Q60 20 81.6 28L82 34Q60 26 39 37Z", t, FINE),
    line("M70 25L99 10", INK, 2.4),
    inked(oval(101, 9, 4), t, FINE),
  ],
};

export const BOSS_GLASSES: Readonly<Record<BossGlasses, (f: Face) => Part[]>> = {
  // Winged, with a stone in each corner.
  "cat-eye": (f) => [
    line(
      `${[-1, 1]
        .map((s) => {
          const x = (v: number) => n(60 + s * v);
          return `M${x(f.eye - 7.5)} 54Q${x(f.eye + 2)} 52 ${x(f.eye + 13)} 46Q${x(f.eye + 12)} 66 ${x(f.eye)} 66T${x(f.eye - 7.5)} 54Z`;
        })
        .join("")}M${n(60 - f.eye + 7.5)} 55Q60 53 ${n(60 + f.eye - 7.5)} 55`,
      "#b8324a",
      3.2,
    ),
    flat(`${oval(60 - f.eye - 10, 50, 1.8)}${oval(60 + f.eye + 10, 50, 1.8)}`, WHITE),
  ],
  // On a ribbon that runs down to the lapel.
  monocle: (f) => [
    line(`M${n(60 + f.eye + 7)} 64Q${n(60 + f.half + 8)} 84 78 104`, INK, 1.8),
    line(oval(60 + f.eye, 57.5, 9.4), INK, 5),
    line(oval(60 + f.eye, 57.5, 9.4), BRASS, 2.8),
  ],
};

export const BOSS_OUTFITS: Readonly<Record<BossOutfit, (colour: string, trim: string) => Part[]>> =
  {
    // A bow at the neck, and sequins that catch the light.
    sequins: (_c, t) => [
      flat(
        [
          ...[24, 36, 84, 96].map((x) => oval(x, 104, 1.9)),
          ...[18, 30, 42, 78, 90, 102].map((x) => oval(x, 111, 1.9)),
          ...[24, 36, 48, 60, 72, 84, 96].map((x) => oval(x, 118, 1.9)),
        ].join(""),
        t,
      ),
      inked("M60 101L40 92Q36 102 41 111ZM60 101L80 92Q84 102 79 111Z", t, FINE),
      inked(oval(60, 101, 5), t, FINE),
    ],
    // A checked jacket, buttoned to the top, over a high white collar.
    tweed: (_c, t) => [
      line("M30 98V124M42 95V124M78 95V124M90 98V124M22 108H98M20 118H100", t, 2),
      inked("M48 88Q60 98 72 88L74 98Q60 107 46 98Z", WHITE, FINE),
      line("M60 104V124", INK, FINE),
      inked(oval(60, 103, 4.4, 3.6), "#8fb3a3", FINE),
      flat(oval(66, 115, 2.2), INK),
    ],
  };

export const BOSS_PROPS: Readonly<
  Record<BossProp, (f: Face) => { behind: Part[]; front: Part[] }>
> = {
  // Held up, waiting for the answer.
  microphone: () => ({
    behind: [],
    front: [
      inked("M95 88L105 86L112 122H102Z", INK, FINE),
      inked("M92 82L107 79L108 88L94 91Z", BRASS, FINE),
      inked(oval(97, 70, 11, 12.5), "#c3ccd0"),
      line(
        "M88 64L105 78M86 71L99 82M93 58L108 71M106 63L89 77M100 58L86 70M108 71L96 82",
        INK,
        1.2,
      ),
    ],
  }),
  // Open at page nine, one finger on the line.
  rulebook: () => ({
    behind: [],
    front: [
      inked("M1 84L25 91L48 84V119L25 126L1 119Z", "#7a2f45"),
      inked("M4 80Q16 79 25 87V121Q16 113 4 115Z", WHITE, FINE),
      inked("M46 80Q34 79 25 87V121Q34 113 46 115Z", WHITE, FINE),
      line("M8 88Q15 88 21 93M8 95Q15 95 21 100M8 102Q15 102 21 107", INK, 1.6),
      // The page number.
      line("M39 92A4 4 0 1 0 38.9 92.1V99", "#a13d31", 2.4),
      line("M30 107Q35 104 42 104", INK, 1.6),
    ],
  }),
};
