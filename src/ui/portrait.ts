import type {
  Backdrop,
  Beard,
  Brows,
  Build,
  Eyes,
  Glasses,
  Hair,
  Hat,
  Head,
  Look,
  Mouth,
  Nose,
  Outfit,
  Prop,
} from "../core/content/cast";
import { FITTED_HAIR } from "./portrait-fitted";
import {
  BRASS,
  both,
  type Face,
  FINE,
  flat,
  INK,
  inked,
  type Layer,
  LIPS,
  line,
  n,
  oval,
  type Part,
  type PortraitShape,
  STEEL,
  WHITE,
  WOOD,
} from "./portrait-ink";
import { within } from "./portrait-outline";
import {
  aglow,
  LINES,
  MARKS,
  TOUR_BEARDS,
  TOUR_BROWS,
  TOUR_EYES,
  TOUR_GLASSES,
  TOUR_HAIR,
  TOUR_HEADS,
  TOUR_MOUTHS,
  TOUR_NOSES,
  TOUR_OUTFITS,
} from "./portrait-tour";

/**
 * The cast's portraits: flat, inked drawings of our own, like the picture cards that used to come
 * with things. Each is put together from the parts a character's `Look` names, on a 120 by 120
 * grid, as SVG paths. No file is loaded and nothing is random, so a portrait is the same picture on
 * every load and sharp at any size.
 *
 * `portraitShapes` gives the paths as plain data, back to front, and `portrait` makes the element.
 * Every part is keyed by its name in `core/content/cast.ts`, so a name without a drawing doesn't
 * compile. The colours are the character's own, plus the ink of the outlines; no text is drawn in
 * them, so they aren't tokens of the UI kit.
 */
export type { Layer, PortraitShape };

function ovalHead(rx: number, ry: number, cy: number, eye: number): Face {
  const [top, bottom] = [cy - ry, cy + ry];
  return {
    outline: oval(60, cy, rx, ry),
    shadow: `M60 ${n(top)}A${rx} ${ry} 0 0 1 60 ${n(bottom)}A${n(rx * 0.68)} ${ry} 0 0 0 60 ${n(top)}Z`,
    half: rx,
    eye,
    chin: bottom,
  };
}

const HEADS: Readonly<Record<Head, Face>> = {
  ...TOUR_HEADS,
  round: ovalHead(24, 27, 60, 9.5),
  long: ovalHead(19.5, 32, 60, 8),
  wide: ovalHead(29, 26.5, 61, 11),
  square: {
    outline: "M37 46Q37 33 60 33T83 46L82 72Q80 88 60 88T38 72Z",
    shadow: "M60 33Q83 33 83 46L82 72Q80 88 60 88Q74 85 75 70L76 46Q74 36 60 33Z",
    half: 23,
    eye: 10,
    chin: 88,
  },
  pear: {
    outline: "M41 48Q43 32 60 32T79 48Q88 62 87 71Q84 89 60 89T33 71Q32 62 41 48Z",
    shadow: "M60 32Q77 32 79 48Q88 62 87 71Q84 89 60 89Q77 85 78 71Q78 60 71 48Q69 36 60 32Z",
    half: 25,
    eye: 9.5,
    chin: 89,
  },
  pointed: {
    outline: "M37 48Q38 32 60 32T83 48Q83 66 72 80L60 91L48 80Q37 66 37 48Z",
    shadow: "M60 32Q82 32 83 48Q83 66 72 80L60 91L65 78Q76 64 76 48Q74 36 60 32Z",
    half: 22.5,
    eye: 9.5,
    chin: 91,
  },
};

const BUILDS: Readonly<Record<Build, string>> = {
  slim: "M24 124Q25 99 48 95L72 95Q95 99 96 124Z",
  broad: "M2 124Q4 95 44 92L76 92Q116 95 118 124Z",
  stout: "M11 124Q7 102 36 95Q60 90 84 95Q113 102 109 124Z",
};

const BACKDROPS: Readonly<Record<Backdrop, (mark: string) => Part[]>> = {
  rays: (mark) => [
    flat(
      "M60 58L-20 30L-20 4ZM60 58L8 -20L34 -20ZM60 58L86 -20L112 -20ZM60 58L140 4L140 30ZM60 58L140 62L140 90ZM60 58L-20 62L-20 90Z",
      mark,
    ),
  ],
  stripes: (mark) => [
    flat("M6 0H18V120H6ZM30 0H42V120H30ZM54 0H66V120H54ZM78 0H90V120H78ZM102 0H114V120H102Z", mark),
  ],
  waves: (mark) =>
    [14, 38, 62, 86].map((y) =>
      line(`M-6 ${y}Q6 ${y - 12} 18 ${y}T42 ${y}T66 ${y}T90 ${y}T114 ${y}T138 ${y}`, mark, 5),
    ),
  peaks: (mark) => [flat("M-6 92L22 34L36 58L46 44L66 84L84 30L126 92V124H-6Z", mark)],
  moon: (mark) => [
    flat(oval(92, 26, 15), mark),
    flat(`${oval(18, 22, 2)}${oval(34, 10, 1.6)}${oval(12, 52, 1.6)}${oval(108, 58, 2)}`, mark),
  ],
  dots: (mark) => [
    flat(
      [14, 42, 70]
        .flatMap((y) => [10, 34, 86, 110].map((x) => oval(x, y, 5)))
        .concat([0, 28, 56].flatMap((y) => [22, 98].map((x) => oval(x, y, 5))))
        .join(""),
      mark,
    ),
  ],
};

/** The hair behind the head, then the hair over it. A hat covers what is on top. */
const HAIR: Readonly<Record<Hair, (colour: string, f: Face) => { back: Part[]; front: Part[] }>> = {
  ...TOUR_HAIR,
  bald: () => ({ back: [], front: [] }),
  sides: (c, f) => ({
    back: [],
    front: [
      inked(
        both(
          (x) =>
            `M${x(f.half - 3)} 46Q${x(f.half + 7)} 44 ${x(f.half + 6)} 56Q${x(f.half + 6)} 64 ${x(f.half - 1)} 65Q${x(f.half + 1)} 55 ${x(f.half - 3)} 46Z`,
        ),
        c,
        FINE,
      ),
    ],
  }),
  // Swept up and forward, with a curl at the front.
  quiff: (c) => ({
    back: [inked("M36 58Q30 36 44 26Q60 16 78 28Q90 38 84 58Z", c)],
    front: [
      inked(
        "M36 50Q32 24 52 14Q72 2 90 16Q100 28 86 36Q88 24 76 26Q84 36 70 40Q50 42 42 40Q38 44 36 50Z",
        c,
      ),
      line("M50 32Q58 20 74 18", "#6b5560", FINE),
    ],
  }),
  // Piled high, in rolls.
  beehive: (c) => ({
    back: [inked("M34 74Q26 50 34 34Q34 2 60 2T86 34Q94 50 86 74Q78 82 60 82T34 74Z", c)],
    front: [
      inked("M36 52Q36 30 60 30T84 52Q74 38 60 40T36 52Z", c),
      line("M37 26Q60 14 83 26M41 14Q60 4 79 14", INK, FINE),
    ],
  }),
  crop: (c) => ({
    back: [],
    front: [inked("M37 50Q34 30 60 30T83 50L79 43Q60 38 41 43Z", c, FINE)],
  }),
  // Pulled back, with the bun showing at the side.
  bun: (c) => ({
    back: [inked(oval(88, 36, 11), c), line("M82 33Q88 28 94 34", INK, FINE)],
    front: [inked("M40 52Q40 32 60 32T80 52Q76 40 60 40T40 52Z", c, FINE)],
  }),
  // A long plait over the shoulder.
  braid: (c, f) => ({
    back: [
      inked(
        `M${n(60 - f.half - 2)} 66Q${n(60 - f.half - 6)} 32 60 30T${n(60 + f.half + 2)} 66Z`,
        c,
      ),
    ],
    front: [
      inked(
        "M86 66Q96 72 90 82Q98 90 90 98Q97 106 89 113L84 120L80 112Q75 104 81 97Q74 89 81 81Q76 72 82 64Z",
        c,
      ),
      line("M81 81L90 82M81 97L90 98M80 112L89 113", INK, FINE),
    ],
  }),
  // Long and flat, down past the jaw, parted in the middle.
  lank: (c) => ({
    back: [inked("M34 98Q28 50 38 34Q48 22 60 24T82 34Q92 50 86 98L76 92V60H44V92Z", c)],
    front: [
      inked("M60 26Q38 28 37 56L35 90Q44 86 43 66Q44 44 60 34Z", c),
      inked("M60 26Q82 28 83 56L85 90Q76 86 77 66Q76 44 60 34Z", c),
    ],
  }),
  // All over the place.
  mop: (c, f) => ({
    back: [],
    front: [
      inked(
        `M${n(60 - f.half - 3)} 62Q${n(60 - f.half - 9)} 44 ${n(60 - f.half - 1)} 40Q${n(60 - f.half)} 26 46 27Q52 16 63 23Q76 16 78 28Q${n(60 + f.half + 4)} 28 ${n(60 + f.half + 1)} 41Q${n(60 + f.half + 9)} 46 ${n(60 + f.half + 3)} 62L${n(60 + f.half - 4)} 50L74 43L66 48L58 41L50 48L44 43L${n(60 - f.half + 4)} 50Z`,
        c,
      ),
    ],
  }),
  // A cloud of curls, out past the shoulders.
  curls: (c) => ({
    back: [
      inked(
        "M60 14Q70 6 79 15Q92 12 94 26Q107 30 102 43Q113 52 104 62Q111 74 99 80Q97 93 84 90Q74 98 60 92Q46 98 36 90Q23 93 21 80Q9 74 16 62Q7 52 18 43Q13 30 26 26Q28 12 41 15Q50 6 60 14Z",
        c,
      ),
      line("M22 46Q30 44 30 52M98 46Q90 44 90 52M24 70Q32 66 34 74M96 70Q88 66 86 74", INK, FINE),
    ],
    front: [
      inked(
        "M38 50Q36 34 48 34Q54 26 62 32Q72 26 76 35Q86 36 82 50Q76 42 68 44Q60 38 52 44Q44 42 38 50Z",
        c,
        FINE,
      ),
    ],
  }),
  // Combed back in one perfect wave.
  swept: (c) => ({
    back: [inked("M34 60Q28 34 46 24Q66 12 84 26Q96 38 86 62Z", c)],
    front: [
      inked("M36 54Q32 36 44 28Q58 14 80 22Q98 30 86 56Q84 44 74 40Q56 44 44 38Q38 44 36 54Z", c),
      line("M46 34Q60 24 80 30M54 36Q68 32 80 38", INK, FINE),
    ],
  }),
  bob: (c) => ({
    back: [inked("M31 80Q26 40 44 32H76Q94 40 89 80Q82 86 74 82H46Q38 86 31 80Z", c)],
    front: [
      inked(
        both(
          (x) =>
            `M${x(14)} 34Q${x(28)} 38 ${x(27)} 62Q${x(29)} 78 ${x(20)} 80Q${x(20)} 58 ${x(14)} 34Z`,
        ),
        c,
        FINE,
      ),
    ],
  }),
};

const HATS: Readonly<Record<Hat, (colour: string, trim: string, f: Face) => Part[]>> = {
  "flat-cap": (c, t) => [
    inked("M29 44Q24 26 48 22Q78 14 92 34Q96 42 90 46Q60 34 29 44Z", c),
    inked("M28 45Q44 34 72 38Q62 48 40 49Q28 51 28 45Z", t),
    line("M62 20Q74 26 78 38M62 20Q56 28 54 36", t, FINE),
  ],
  beanie: (c, t) => [
    inked("M35 44Q32 12 60 11T85 44Z", c),
    line("M50 14Q46 26 47 36M60 12V36M70 14Q74 26 73 36", t, 3),
    inked("M32 36Q60 28 88 36L88 47Q60 39 32 47Z", t),
  ],
  // Tied under the chin.
  headscarf: (c, t, f) => [
    inked(
      `M60 20Q90 20 91 52Q94 74 ${n(74)} ${n(f.chin + 2)}L70 ${n(f.chin - 4)}Q86 72 80 50Q74 36 60 36T40 50Q34 72 50 ${n(f.chin - 4)}L46 ${n(f.chin + 2)}Q26 74 29 52Q30 20 60 20Z`,
      c,
    ),
    flat(
      `${oval(42, 34, 2.6)}${oval(54, 27, 2.6)}${oval(68, 27, 2.6)}${oval(80, 36, 2.6)}${oval(86, 52, 2.6)}${oval(34, 52, 2.6)}`,
      t,
    ),
    inked(`M60 ${n(f.chin + 1)}L46 ${n(f.chin - 3)}L42 ${n(f.chin + 12)}Z`, c, FINE),
    inked(`M60 ${n(f.chin + 1)}L74 ${n(f.chin - 3)}L78 ${n(f.chin + 12)}Z`, c, FINE),
  ],
  // A white-topped cap with a badge.
  captain: (c, t) => [
    inked("M34 34Q22 28 28 20Q42 8 60 9T92 20Q98 28 86 34Z", c),
    inked("M36 33Q60 26 84 33V44Q60 37 36 44Z", t),
    inked("M36 44Q60 36 84 44Q80 52 60 48Q40 52 36 44Z", INK, FINE),
    inked(oval(60, 27, 5.5), BRASS, FINE),
  ],
  // A sou'wester: a dome, and a brim that runs down at the back.
  souwester: (c, t) => [
    inked("M36 40Q36 12 60 12T84 40Z", c),
    line("M48 15Q44 26 45 36M72 15Q76 26 75 36", t, FINE),
    inked("M12 56Q24 34 60 34T108 56Q100 60 92 52Q60 40 28 52Q20 60 12 56Z", c),
  ],
  bobble: (c, t) => [
    inked(oval(60, 9, 8.5), t),
    inked("M34 44Q32 15 60 15T86 44Z", c),
    line("M38 30L45 24L52 30L60 24L68 30L75 24L82 30", t, 3),
    inked("M32 37Q60 30 88 37L88 47Q60 40 32 47Z", t),
  ],
  // Pushed up on the forehead.
  goggles: (c, t) => [
    line("M24 40Q60 26 96 40", c, 7),
    inked("M34 30Q48 24 60 27Q72 24 86 30Q90 44 78 45Q66 46 60 40Q54 46 42 45Q30 44 34 30Z", c),
    inked(
      "M39 33Q49 29 57 31Q58 40 46 41Q38 41 39 33ZM81 33Q71 29 63 31Q62 40 74 41Q82 41 81 33Z",
      t,
      FINE,
    ),
  ],
  // A felt hat with a feather.
  felt: (c, t) => [
    inked("M84 30Q88 6 104 2Q104 20 90 34Z", t, FINE),
    inked("M37 38Q36 12 50 13Q60 18 70 13Q84 12 83 38Z", c),
    inked("M37 30Q60 24 83 30V39Q60 33 37 39Z", t, FINE),
    inked("M14 42Q36 34 60 34T106 42Q100 50 84 45Q60 39 36 45Q20 50 14 42Z", c),
  ],
  // Flaps down over the ears, with a fleece edge.
  earflaps: (c, t) => [
    inked("M34 46Q30 12 60 12T86 46Z", c),
    inked(
      "M30 42Q22 62 28 80Q34 86 41 78Q36 60 40 44ZM90 42Q98 62 92 80Q86 86 79 78Q84 60 80 44Z",
      c,
    ),
    inked("M29 36Q60 26 91 36Q95 44 90 49Q60 39 30 49Q25 44 29 36Z", t),
  ],
  // Round and hard, with a band and a curled brim.
  bowler: (c, t) => [
    inked("M37 36Q34 6 60 6T83 36Z", c),
    inked("M36 29Q60 22 84 29V38Q60 32 36 38Z", t, FINE),
    inked("M22 36Q26 30 36 35Q60 29 84 35Q94 30 98 36Q96 45 84 43Q60 36 36 43Q24 45 22 36Z", c),
  ],
  // A kitchen cap: all puff, gathered by a ribbon.
  "mob-cap": (c, t) => [
    inked("M31 38Q14 36 21 24Q18 10 36 11Q44 -1 60 5Q76 -1 84 11Q102 10 99 24Q106 36 89 38Z", c),
    line("M42 16Q40 26 44 32M60 10V30M78 16Q80 26 76 32", t, FINE),
    inked("M31 33Q60 24 89 33V41Q60 33 31 41Z", t),
    inked(
      "M28 46Q30 37 38 40Q44 34 50 38Q56 33 60 37Q64 33 70 38Q76 34 82 40Q90 37 92 46Q60 38 28 46Z",
      c,
      FINE,
    ),
  ],
};

const BROWS: Readonly<Record<Brows, (colour: string, f: Face) => Part[]>> = {
  ...TOUR_BROWS,
  level: (c, f) => [
    line(
      both((x) => `M${x(f.eye - 5.5)} 49L${x(f.eye + 5.5)} 49`),
      c,
      3.4,
    ),
  ],
  raised: (c, f) => [
    line(
      both((x) => `M${x(f.eye - 5)} 46Q${x(f.eye)} 41 ${x(f.eye + 6)} 46`),
      c,
      3,
    ),
  ],
  stern: (c, f) => [
    line(
      both((x) => `M${x(f.eye - 5.5)} 52L${x(f.eye + 6)} 47`),
      c,
      3.4,
    ),
  ],
  worried: (c, f) => [
    line(
      both((x) => `M${x(f.eye - 5)} 45L${x(f.eye + 6)} 50`),
      c,
      3,
    ),
  ],
  // One up, one down.
  cocked: (c, f) => [
    line(
      `M${n(60 - f.eye - 6)} 50L${n(60 - f.eye + 5)} 51M${n(60 + f.eye - 5)} 46Q${n(60 + f.eye + 1)} 40 ${n(60 + f.eye + 7)} 45`,
      c,
      3.4,
    ),
  ],
  bushy: (c, f) => [
    inked(
      both(
        (x) =>
          `M${x(f.eye - 7)} 52Q${x(f.eye - 2)} 43 ${x(f.eye + 8)} 48Q${x(f.eye + 2)} 48 ${x(f.eye - 7)} 52Z`,
      ),
      c,
      FINE,
    ),
  ],
  soft: (c, f) => [
    line(
      both((x) => `M${x(f.eye - 5)} 49Q${x(f.eye + 1)} 46 ${x(f.eye + 6)} 50`),
      c,
      3,
    ),
  ],
};

/** An eye's white with a pupil, under a heavy lid. */
function liddedEye(cx: number, skin: string, lid: number): Part[] {
  return [
    inked(oval(cx, 58, 5, 4.6), WHITE, FINE),
    flat(oval(cx, 59.4, 2.4), INK),
    inked(`M${n(cx - 5.4)} ${n(58 + lid)}A5.4 5 0 0 1 ${n(cx + 5.4)} ${n(58 + lid)}Z`, skin, FINE),
  ];
}

const EYES: Readonly<Record<Eyes, (f: Face, shade: string) => Part[]>> = {
  ...TOUR_EYES,
  dots: (f) => [flat(`${oval(60 - f.eye, 58, 2.7, 3.5)}${oval(60 + f.eye, 58, 2.7, 3.5)}`, INK)],
  wide: (f) => [
    inked(`${oval(60 - f.eye, 57, 6)}${oval(60 + f.eye, 57, 6)}`, WHITE, FINE),
    flat(`${oval(60 - f.eye + 0.6, 57.6, 2.7)}${oval(60 + f.eye - 0.6, 57.6, 2.7)}`, INK),
  ],
  narrow: (f) => [
    line(
      both((x) => `M${x(f.eye - 5)} 57.5L${x(f.eye + 5)} 56.5`),
      INK,
      2.4,
    ),
    flat(`${oval(60 - f.eye, 59, 2.4, 2)}${oval(60 + f.eye, 59, 2.4, 2)}`, INK),
  ],
  closed: (f) => [
    line(
      both((x) => `M${x(f.eye - 5)} 57Q${x(f.eye)} 62.5 ${x(f.eye + 5)} 57`),
      INK,
      2.6,
    ),
  ],
  sleepy: (f, shade) => [
    ...liddedEye(60 - f.eye, shade, 1.6),
    ...liddedEye(60 + f.eye, shade, 1.6),
  ],
  wink: (f) => [
    line(`M${n(60 - f.eye - 5)} 59Q${n(60 - f.eye)} 54 ${n(60 - f.eye + 5)} 59`, INK, 2.8),
    inked(oval(60 + f.eye, 57.5, 4.8, 5), WHITE, FINE),
    flat(oval(60 + f.eye - 0.6, 58, 2.7), INK),
  ],
  hooded: (f, shade) => [
    ...liddedEye(60 - f.eye, shade, -0.6),
    ...liddedEye(60 + f.eye, shade, -0.6),
  ],
};

const NOSES: Readonly<Record<Nose, (shade: string) => Part[]>> = {
  ...TOUR_NOSES,
  button: () => [line("M57 67Q60 70 63 67", INK, 2.2)],
  long: (s) => [inked("M59 54L55 69Q59 73 64 69", s, 2.2)],
  bulb: (s) => [inked("M54 67Q54 61 60 61T66 67Q66 72 60 72T54 67Z", s, 2.2)],
  hook: (s) => [inked("M60 53Q52 62 53 69Q57 68 58 72Q62 72 64 68", s, 2.2)],
  broad: (s) => [inked("M58 60Q52 65 53 69Q56 72 60 70Q64 72 67 69Q68 65 62 60", s, 2.2)],
};

const MOUTHS: Readonly<Record<Mouth, Part[]>> = {
  ...TOUR_MOUTHS,
  smile: [line("M51 77Q60 84 69 77", INK, 2.6)],
  smirk: [line("M53 78Q61 81 67 74.5M65.5 72.5L68.5 75.5", INK, 2.6)],
  // All teeth.
  grin: [
    inked("M51 74Q60 77 69 74Q67 82.5 60 82.5T51 74Z", WHITE, 2.4),
    line("M56.4 76.4V81.4M60 76.8V82M63.6 76.4V81.4", "#b9b2a2", 1.2),
  ],
  // A grin with one tooth missing.
  gap: [
    inked("M48 75Q60 78 72 75Q70 86 60 86T48 75Z", WHITE, 2.4),
    flat("M59 77H64.5V82H59Z", INK),
  ],
  flat: [line("M52 78H68", INK, 2.6)],
  hush: [inked(oval(60, 78, 3.6, 4.2), LIPS, 2.4)],
  // Wide open, mid-shout.
  beam: [
    inked("M47 74Q60 77 73 74Q72 88 60 88T47 74Z", LIPS, 2.4),
    flat("M50 76Q60 78.4 70 76L69.4 79.4Q60 81 50.6 79.4Z", WHITE),
  ],
  wry: [line("M52 77Q58 80 68 76.5M52 77L50 75", INK, 2.6)],
};

/** The beards that go round the mouth, and the skin they leave for it. */
const ROUND_THE_MOUTH: readonly Beard[] = ["full", "great"];
const LIP_ROOM = "M46.6 77.4Q50 72.6 60 73.4Q70 72.6 73.4 77.4Q72.6 88.4 60 88.4T46.6 77.4Z";
/** The big moustache of somebody whose mouth can be seen under it: up at the nose, with the ends down. */
const OVER_THE_MOUTH =
  "M60 70.4Q52 66.4 45.6 70.6Q40.6 74.4 39.4 82.4Q44.6 82.4 48.2 77.2Q52 75.4 60 75Q68 75.4 71.8 77.2Q75.4 82.4 80.6 82.4Q79.4 74.4 74.4 70.6Q68 66.4 60 70.4Z";

/** How far a mouth stays from the side of the head, at the least. */
const MOUTH_ROOM = 3.4;

/** Under the mouth, and over it. */
const BEARDS: Readonly<
  Record<Beard, (colour: string, f: Face) => { under: Part[]; over: Part[] }>
> = {
  ...TOUR_BEARDS,
  // A moustache that has been in the family for years.
  walrus: (c) => ({
    under: [],
    over: [
      inked(
        "M60 71Q50 66 44 74Q38 82 43 88Q50 88 54 82Q58 84 60 80Q62 84 66 82Q70 88 77 88Q82 82 76 74Q70 66 60 71Z",
        c,
      ),
      line("M50 75Q48 80 47 84M70 75Q72 80 73 84", INK, 1.4),
    ],
  }),
  full: (c, f) => ({
    under: [
      inked(
        `M${n(60 - f.half + 1)} 58Q${n(60 - f.half - 4)} 84 44 95Q60 106 76 95Q${n(60 + f.half + 4)} 84 ${n(60 + f.half - 1)} 58Q${n(60 + f.half - 5)} 70 70 70Q60 66 50 70Q${n(60 - f.half + 5)} 70 ${n(60 - f.half + 1)} 58Z`,
        c,
      ),
      inked("M50 76Q60 72 70 76Q69 85 60 85T50 76Z", LIPS, 2),
      line("M48 90Q50 96 53 98M72 90Q70 96 67 98M60 90V97", INK, 1.6),
    ],
    over: [],
  }),
  trim: (c, f) => ({
    under: [],
    over: [
      inked("M60 72Q52 69 47 76Q54 76 60 75.4Q66 76 73 76Q68 69 60 72Z", c, 1.6),
      flat(oval(60, Math.min(f.chin - 3, 85), 4, 2.2), c),
    ],
  }),
  // Down over the chest, in waves.
  great: (c, f) => ({
    under: [
      inked(
        `M${n(60 - f.half)} 58Q${n(60 - f.half - 8)} 82 34 98Q44 102 46 112Q54 108 60 120Q66 108 74 112Q76 102 86 98Q${n(60 + f.half + 8)} 82 ${n(60 + f.half)} 58Q${n(60 + f.half - 5)} 71 70 70Q60 66 50 70Q${n(60 - f.half + 5)} 71 ${n(60 - f.half)} 58Z`,
        c,
      ),
      line("M44 88Q46 98 50 104M76 88Q74 98 70 104M60 94V110", INK, 1.8),
    ],
    over: [],
  }),
  wisp: (c, f) => ({
    under: [],
    over: [
      inked(
        `M55 ${n(f.chin - 5)}Q60 ${n(f.chin - 2)} 65 ${n(f.chin - 5)}Q64 ${n(f.chin + 5)} 60 ${n(f.chin + 11)}Q56 ${n(f.chin + 5)} 55 ${n(f.chin - 5)}Z`,
        c,
        2,
      ),
    ],
  }),
};

const GLASSES: Readonly<Record<Glasses, (f: Face) => Part[]>> = {
  ...TOUR_GLASSES,
  round: (f) => [
    line(
      `${oval(60 - f.eye, 58, 8.6)}${oval(60 + f.eye, 58, 8.6)}M${n(60 - f.eye + 8.6)} 57Q60 54.5 ${n(60 + f.eye - 8.6)} 57`,
      BRASS,
      2.6,
    ),
  ],
  // Worn low, to look at you over them.
  "half-moon": (f) => [
    line(
      `${both((x) => `M${x(f.eye - 6.5)} 62L${x(f.eye + 6.5)} 62Q${x(f.eye + 6)} 70 ${x(f.eye)} 70T${x(f.eye - 6.5)} 62Z`)}M${n(60 - f.eye + 6.5)} 62.5Q60 60 ${n(60 + f.eye - 6.5)} 62.5`,
      BRASS,
      2.4,
    ),
  ],
};

/** What is drawn on the torso, which is already filled in the outfit's colour. */
const OUTFITS: Readonly<Record<Outfit, (colour: string, trim: string) => Part[]>> = {
  ...TOUR_OUTFITS,
  waistcoat: (_c, t) => [
    inked("M46 93L60 124L74 93L66 90H54Z", t),
    inked("M60 99L52 94V104ZM60 99L68 94V104Z", "#3d5a4c", FINE),
    line("M30 100Q34 112 34 122M90 100Q86 112 86 122", INK, FINE),
  ],
  bowling: (_c, t) => [
    inked("M48 94L60 108L72 94L82 98L68 116L60 109L52 116L38 98Z", t),
    line("M40 108V122M80 108V122", t, 4),
  ],
  blouse: (_c, t) => [
    inked("M46 92Q44 104 58 106L60 98L62 106Q76 104 74 92L60 97Z", t),
    flat(`${oval(28, 110, 2.6)}${oval(40, 116, 2.6)}${oval(92, 110, 2.6)}${oval(80, 116, 2.6)}`, t),
  ],
  jumper: (_c, t) => [
    line("M6 112Q60 100 114 112", t, 6),
    inked("M44 88Q60 96 76 88L78 98Q60 107 42 98Z", "#fbf4e4"),
    line("M51 94V100M60 95V102M69 94V100", INK, 1.4),
  ],
  shawl: (_c, t) => [
    inked("M20 102Q44 92 60 118Q76 92 100 102L108 124H12Z", t),
    line("M28 110L40 122M44 104L56 120M92 110L80 122M76 104L64 120", INK, 1.6),
  ],
  uniform: (_c, t) => [
    inked("M48 95L60 116L72 95L64 92H56Z", WHITE, FINE),
    inked("M57 100H63L65 118L60 123L55 118Z", INK, 1),
    inked("M27 104L43 97L45 102L29 109ZM93 104L77 97L75 102L91 109Z", t, FINE),
    flat(`${oval(46, 114, 2.4)}${oval(74, 114, 2.4)}`, t),
  ],
  oilskin: (_c, t) => [
    line("M60 100V124", t, 3),
    inked("M36 94L52 90L58 112L30 108ZM84 94L68 90L62 112L90 108Z", "#f2c94f"),
  ],
  blazer: (_c, t) => [
    inked("M46 94L60 124L74 94L64 91H56Z", t),
    inked("M56 98H64L66 118L60 124L54 118Z", "#a13d31", FINE),
    inked("M46 93L36 104L46 107L56 124H60ZM74 93L84 104L74 107L64 124H60Z", "#23493e", FINE),
  ],
  greatcoat: (_c, t) => [
    inked("M46 90L32 84Q26 98 40 108L60 124L80 108Q94 98 88 84L74 90L60 102Z", "#3b4841"),
    flat(`${oval(46, 118, 2.8)}${oval(74, 118, 2.8)}`, t),
  ],
  puffer: (_c, t) => [
    line("M27 106Q60 114 93 106M24 117Q60 125 96 117", t, 3),
    inked("M44 87Q60 95 76 87L80 100Q60 108 40 100Z", "#f08a4b"),
    line("M60 101V124", INK, FINE),
  ],
  overalls: (_c, t) => [
    // The shirt under the straps shows at the shoulders.
    inked(
      "M2 124Q4 95 44 92L48 93Q34 104 36 124ZM118 124Q116 95 76 92L72 93Q86 104 84 124Z",
      "#c9553f",
    ),
    inked("M46 93H74L70 100Q60 106 50 100Z", "#c9553f", FINE),
    inked("M44 110H76V124H44Z", "#4a62a5", FINE),
    flat(`${oval(43, 108, 3)}${oval(77, 108, 3)}`, t),
  ],
  racer: (_c, t) => [
    inked("M44 90Q60 97 76 90L78 99Q60 106 42 99Z", t),
    inked("M6 112L40 98L48 100L16 124H4ZM114 112L80 98L72 100L104 124H116Z", t, FINE),
    line("M60 103V124", INK, FINE),
  ],
  rope: (_c, t) => [
    inked("M46 93L60 108L74 93L82 97L62 120H58L38 97Z", "#efe3c7", FINE),
    line("M84 95Q74 112 44 124M91 98Q82 116 58 126", INK, 7.6),
    line("M84 95Q74 112 44 124M91 98Q82 116 58 126", t, 4.4),
  ],
  cardigan: (_c, t) => [
    inked("M44 93L60 122L76 93L66 91H54Z", t),
    line("M42 94L59 124M78 94L61 124", INK, FINE),
    flat(`${oval(46, 112, 2.6)}${oval(52, 121, 2.6)}`, "#7a4a28"),
    line("M14 116L22 108L30 116L38 108M106 116L98 108L90 116L82 108", t, 3),
  ],
  // A bright vest with reflective bands, over a dark coat.
  vest: (_c, t) => [
    inked("M11 124Q7 102 34 95.6Q28 108 30 124ZM109 124Q113 102 86 95.6Q92 108 90 124Z", "#39415c"),
    line("M44 95V124M76 95V124", t, 6),
    line("M44 95V124M76 95V124", WHITE, 2),
    inked("M46 90Q60 96 74 90L76 99Q60 106 44 99Z", "#39415c", FINE),
  ],
  // The chain of office, link by link, over a high collar.
  chain: (_c, t) => [
    inked("M44 86Q60 95 76 86L79 97Q60 106 41 97Z", "#f3e8d2", FINE),
    inked(
      [
        [31, 100],
        [37, 107],
        [44, 113],
        [76, 113],
        [83, 107],
        [89, 100],
      ]
        .map(([x = 0, y = 0]) => oval(x, y, 4.4))
        .join(""),
      t,
      FINE,
    ),
    inked(oval(60, 115, 8), t),
    flat(oval(60, 115, 3.6), "#a13d31"),
  ],
};

/** Behind the person, and in front of them. */
const PROPS: Readonly<Record<Prop, (f: Face) => { behind: Part[]; front: Part[] }>> = {
  // Over the shoulder, tip up.
  cue: () => ({
    behind: [
      line("M106 122L20 8", INK, 7),
      line("M106 122L20 8", "#d9a868", 3.6),
      line("M23 12L20 8", "#7fb3c9", 4),
    ],
    front: [],
  }),
  // Behind the ear.
  pencil: (f) => ({
    behind: [],
    front: [
      inked(
        `M${n(60 + f.half - 6)} 50L${n(60 + f.half + 15)} 37L${n(60 + f.half + 18)} 41.5L${n(60 + f.half - 3)} 54.5Z`,
        "#f0b53a",
        FINE,
      ),
      inked(
        `M${n(60 + f.half - 6)} 50L${n(60 + f.half - 10)} 55.6L${n(60 + f.half - 3)} 54.5Z`,
        "#f3dcb4",
        1.6,
      ),
    ],
  }),
  // A netting needle: a long flat blade with a point, an eye with its tongue, and the twine wound
  // round the foot, where its loose end runs down. The eye runs the other way round, so it is a hole.
  needle: () => ({
    behind: [],
    front: [
      inked(
        "M15 26Q24 36 24 50V122H6V50Q6 36 15 26ZM15 43Q11 47 11 53V76H19V53Q19 47 15 43Z",
        WOOD,
        FINE,
      ),
      line("M15 76V56", INK, 2.4),
      line("M5 88L25 84M5 94L25 90M5 100L25 96", INK, 5),
      line("M5 88L25 84M5 94L25 90M5 100L25 96", "#f1e3c0", 2.6),
      line("M25 96Q33 102 29 110T32 122", INK, 4.8),
      line("M25 96Q33 102 29 110T32 122", "#f1e3c0", 2.4),
    ],
  }),
  lantern: () => ({
    behind: [],
    front: [
      flat(oval(24, 94, 24), "#f6c65455"),
      line("M15 82Q24 66 33 82", INK, 2.6),
      inked("M14 82H34L36 112H12Z", "#ffe08a"),
      inked("M12 80H36V85H12ZM10 110H38V117H10Z", BRASS, FINE),
      flat("M24 90Q31 100 24 107Q17 100 24 90Z", "#e8702f"),
    ],
  }),
  headphones: (f) => ({
    behind: [],
    front: [
      line(
        `M${n(60 - f.half - 5)} 58Q${n(60 - f.half - 10)} 18 60 17T${n(60 + f.half + 5)} 58`,
        INK,
        6.4,
      ),
      line(
        `M${n(60 - f.half - 5)} 58Q${n(60 - f.half - 10)} 18 60 17T${n(60 + f.half + 5)} 58`,
        STEEL,
        2.6,
      ),
      inked(
        both(
          (x) =>
            `M${x(f.half - 1)} 50Q${x(f.half + 11)} 48 ${x(f.half + 11)} 60T${x(f.half - 1)} 71Z`,
        ),
        "#3d3a4a",
      ),
    ],
  }),
  // On a cord round the neck.
  whistle: () => ({
    behind: [],
    front: [
      line("M47 94Q50 108 60 111Q70 108 73 94", "#2d3a44", 2.4),
      inked("M54 109H72V114H68A6.4 6.4 0 1 1 54 114Z", BRASS, FINE),
      flat(oval(61, 116, 2), INK),
    ],
  }),
  pearls: (f) => ({
    behind: [],
    front: [
      inked(
        [44, 49.5, 55.5, 62, 68, 73.5]
          .map((x, i) => oval(x + 1, 99 + Math.min(6.4, 4 * Math.min(i, 5 - i)), 3.2))
          .join(""),
        WHITE,
        1.6,
      ),
      inked(`${oval(60 - f.half - 1, 71, 3)}${oval(60 + f.half + 1, 71, 3)}`, WHITE, 1.6),
    ],
  }),
  ladle: () => ({
    behind: [],
    front: [
      line("M104 120L98 60Q97 50 104 50", INK, 7),
      line("M104 120L98 60Q97 50 104 50", STEEL, 3.4),
      inked("M84 104Q84 122 98 122T112 104Z", STEEL),
    ],
  }),
  spanner: () => ({
    behind: [
      inked("M14 120L20 60Q8 54 10 40L20 46L28 42L28 30Q40 36 38 50Q36 60 30 61L26 122Z", STEEL),
    ],
    front: [],
  }),
  // A strip torn off the roll, held up high.
  tickets: () => ({
    behind: [],
    front: [
      inked("M6 30L26 26L30 58L22 90L26 122H4L2 92L10 60Z", "#f2a7a0", FINE),
      line("M8 45L28 42M10 60L30 58M6 75L26 74M2 92L22 90M3 107L24 106", INK, 1.8),
      flat(
        `${oval(17, 36, 2.4)}${oval(19, 51, 2.4)}${oval(18, 67, 2.4)}${oval(14, 83, 2.4)}`,
        "#a13d31",
      ),
    ],
  }),
  // The questions, fanned out in the hand.
  cards: () => ({
    behind: [],
    front: [
      inked("M88 74L104 66L118 100L102 108Z", "#e8d9b0", FINE),
      inked("M80 78L98 74L106 110L88 114Z", WHITE, FINE),
      line("M85 84L97 81.4M86.6 91L98.6 88.4M88.2 98L96 96.4", INK, 1.8),
    ],
  }),
  // The accounts, under the arm.
  ledger: () => ({
    behind: [],
    front: [
      inked("M2 78L30 72L38 116L10 122Z", "#7a2f2a"),
      inked("M30 72L35 74L43 114L38 116Z", WHITE, FINE),
      line("M9 88L27 84M11 97L29 93", BRASS, 3),
    ],
  }),
  // A plate of sandwiches, cut in triangles, held up on one hand.
  tray: () => ({
    behind: [],
    front: [
      inked("M4 88L14 70L24 88ZM20 88L30 68L40 88Z", "#f3dfae", FINE),
      line("M8 82H20M24 81H36", "#6f9a4e", 3),
      inked("M0 87H46Q44 96 34 96H12Q2 96 0 87Z", STEEL),
      line("M23 97V122", INK, 9),
      line("M23 97V122", "#f4ead0", 5),
    ],
  }),
  // The trophy itself.
  cup: () => ({
    behind: [],
    front: [
      line("M80 74Q70 74 74 86T86 94M108 74Q118 74 114 86T102 94", INK, 6),
      line("M80 74Q70 74 74 86T86 94M108 74Q118 74 114 86T102 94", BRASS, 2.6),
      inked("M78 68H110Q110 96 98 100V108H106V118H82V108H90V100Q78 96 78 68Z", BRASS),
      line("M85 75Q85 86 89 92", WHITE, 3),
    ],
  }),
  // An acceptance speech, unrolled as far as it goes.
  speech: () => ({
    behind: [],
    front: [
      inked("M92 42H114V108H92Z", WHITE),
      line("M97 52H109M97 60H106M97 68H109M97 76H107M97 84H109M97 92H104", INK, 1.8),
      inked("M87 34H119V44H87Z", "#e8d9b0", FINE),
      inked("M87 104H119V114H87Z", "#e8d9b0", FINE),
    ],
  }),
  // A gavel, raised.
  gavel: () => ({
    behind: [
      line("M104 122L98 58", INK, 8),
      line("M104 122L98 58", WOOD, 4.4),
      inked("M82 42L112 36L116 56L86 62Z", WOOD),
      inked("M80 40L87 39L91 63L84 64ZM108 34L115 33L119 57L112 58Z", "#b07b3f", FINE),
    ],
    front: [],
  }),
};

/** The shapes of a character's portrait, back to front. */
export function portraitShapes(look: Look): readonly PortraitShape[] {
  const f = HEADS[look.head];
  const fitted = look.fitted === true;
  const style = (fitted ? FITTED_HAIR[look.hair.style] : undefined) ?? HAIR[look.hair.style];
  const hair = style(look.hair.colour, f);
  const beard = look.beard === undefined ? null : BEARDS[look.beard.style](look.beard.colour, f);
  const prop = look.prop === undefined ? null : PROPS[look.prop](f);
  const { glow } = look;
  const makesRoom =
    fitted && look.beard !== undefined && ROUND_THE_MOUTH.includes(look.beard.style);
  const drawnMouth = MOUTHS[look.mouth];
  const inside = (parts: readonly Part[]): Part[] => {
    const paths = within(
      parts.map(({ d }) => d),
      f,
      74,
      MOUTH_ROOM,
    );
    return parts.map((part, i) => ({ ...part, d: paths[i] ?? part.d }));
  };
  const mouth = fitted ? inside(drawnMouth) : drawnMouth;
  const lit = (parts: readonly Part[]) => (glow === undefined ? parts : aglow(parts, glow));
  const on = (layer: Layer, parts: readonly Part[]): PortraitShape[] =>
    parts.map((part) => ({ ...part, layer }));
  return [
    ...on("backdrop", [
      flat("M0 0H120V120H0Z", look.backdrop.colour),
      ...BACKDROPS[look.backdrop.pattern](look.backdrop.mark),
    ]),
    ...on("body", [
      ...(prop?.behind ?? []),
      ...hair.back,
      inked("M50 78H70V98Q60 106 50 98Z", look.shade),
      inked(BUILDS[look.build], look.outfit.colour),
      ...OUTFITS[look.outfit.style](look.outfit.colour, look.outfit.trim),
      inked(`${oval(60 - f.half, 62, 5, 6.5)}${oval(60 + f.half, 62, 5, 6.5)}`, look.skin),
      flat(f.outline, look.skin),
      flat(f.shadow, look.shade),
      line(f.outline),
      // The mouth a beard brings goes when the look has its own.
      ...(beard?.under ?? []).filter(({ fill }) => !makesRoom || fill !== LIPS),
      ...(makesRoom ? [flat(LIP_ROOM, look.skin)] : []),
    ]),
    ...on("face", [
      ...lit(look.lines === undefined ? [] : LINES[look.lines](f)),
      ...lit((look.marks ?? []).flatMap((mark) => MARKS[mark](f, look.shade))),
      ...lit(EYES[look.eyes](f, look.shade)),
      ...lit(BROWS[look.brows](look.beard?.colour ?? look.hair.colour, f)),
      // A full beard brings its own mouth, unless the look says otherwise.
      ...lit(look.beard?.style === "full" && !makesRoom ? [] : mouth),
      ...lit(NOSES[look.nose](look.shade)),
    ]),
    ...on("body", [
      ...(fitted && look.beard?.style === "walrus"
        ? [inked(OVER_THE_MOUTH, look.beard.colour, FINE)]
        : (beard?.over ?? [])),
      ...hair.front,
      ...(look.hat === undefined ? [] : HATS[look.hat.style](look.hat.colour, look.hat.trim, f)),
    ]),
    ...on("face", look.glasses === undefined ? [] : GLASSES[look.glasses](f)),
    ...on("body", prop?.front ?? []),
  ];
}

const SVG = "http://www.w3.org/2000/svg";

/**
 * The portrait of the character `id` with `look`, as an SVG element. It is a picture of somebody
 * named right beside it, so screen readers skip it.
 */
export function portrait(id: string, look: Look): SVGSVGElement {
  const svg = document.createElementNS(SVG, "svg");
  svg.setAttribute("viewBox", "0 0 120 120");
  svg.setAttribute("aria-hidden", "true");
  svg.setAttribute("stroke-linecap", "round");
  svg.setAttribute("stroke-linejoin", "round");
  svg.dataset.portrait = id;
  for (const shape of portraitShapes(look)) {
    const path = document.createElementNS(SVG, "path");
    path.setAttribute("d", shape.d);
    path.setAttribute("fill", shape.fill ?? "none");
    if (shape.stroke !== null) {
      path.setAttribute("stroke", shape.stroke);
      path.setAttribute("stroke-width", String(shape.width));
    }
    path.dataset.layer = shape.layer;
    svg.append(path);
  }
  return svg;
}
