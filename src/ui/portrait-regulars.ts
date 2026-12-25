import type {
  RegularsBackdrop,
  RegularsBeard,
  RegularsEyes,
  RegularsGlasses,
  RegularsHair,
  RegularsHat,
  RegularsMouth,
  RegularsOutfit,
  RegularsProp,
} from "../core/content/regulars/parts";
import {
  BRASS,
  both,
  type Face,
  FINE,
  flat,
  INK,
  inked,
  line,
  n,
  oval,
  type Part,
  STEEL,
  WHITE,
  WOOD,
} from "./portrait-ink";

/**
 * The drawings of the parts in `core/content/regulars/parts.ts`, which `portrait.ts` has among its
 * own: hats, hair, outfits and tools with a silhouette nobody had before.
 */
export const REGULARS_BACKDROPS: Readonly<Record<RegularsBackdrop, (mark: string) => Part[]>> = {
  // A harlequin's diamonds.
  checks: (mark) => [
    flat(
      [0, 1, 2, 3]
        .flatMap((row) =>
          [0, 1, 2, 3].map((col) => {
            const [x, y] = [15 + col * 30, row * 40];
            return `M${x} ${y - 20}L${x + 15} ${y}L${x} ${y + 20}L${x - 15} ${y}Z`;
          }),
        )
        .join(""),
      mark,
    ),
  ],
  // Rows of arches, like roof tiles.
  scales: (mark) => [
    line(
      [0, 1, 2, 3, 4]
        .flatMap((row) =>
          [0, 1, 2, 3, 4].map((col) => {
            const [x, y] = [col * 30 - (row % 2) * 15, 14 + row * 22];
            return `M${x - 15} ${y}Q${x - 13} ${y + 18} ${x} ${y + 18}T${x + 15} ${y}`;
          }),
        )
        .join(""),
      mark,
      4,
    ),
  ],
};

export const REGULARS_HAIR: Readonly<
  Record<RegularsHair, (colour: string, f: Face) => { back: Part[]; front: Part[] }>
> = {
  // One great roll over the forehead, and sideboards down to the jaw.
  pompadour: (c, f) => ({
    back: [inked("M35 62Q28 40 40 28H84Q94 42 85 62Z", c)],
    front: [
      inked(
        both(
          (x) =>
            `M${x(f.half + 1)} 46L${x(f.half + 2)} 67L${x(f.half - 5)} 64L${x(f.half - 4)} 50Z`,
        ),
        c,
        FINE,
      ),
      inked(
        "M35 50Q22 32 26 18Q34 0 62 3Q94 4 97 22Q98 36 85 50Q82 40 74 37Q56 46 42 38Q36 42 35 50Z",
        c,
      ),
      line("M34 26Q38 14 56 14Q76 14 78 24Q76 32 66 29", "#8a8e9a", FINE),
    ],
  }),
  // Blown out to one side, with the sea still in it.
  windswept: (c) => ({
    back: [
      inked(
        "M34 72Q28 34 60 30Q86 32 91 50Q104 46 119 55Q108 58 104 64Q114 66 119 78Q104 73 95 78Q102 86 103 97Q86 92 81 78L42 84Q36 80 34 72Z",
        c,
      ),
      line("M90 58Q100 54 108 56M88 68Q98 66 108 71M86 76Q92 82 96 89", INK, FINE),
    ],
    front: [inked("M38 58Q36 40 50 38Q68 36 82 54Q70 46 56 48Q44 48 38 58Z", c, FINE)],
  }),
  // As level as a shelf.
  "flat-top": (c, f) => ({
    back: [],
    front: [
      inked(
        `M${n(60 - f.half - 1)} 57L${n(60 - f.half - 5)} 24Q${n(60 - f.half - 5)} 17 ${n(60 - f.half + 3)} 16Q60 13 ${n(60 + f.half - 3)} 16Q${n(60 + f.half + 5)} 17 ${n(60 + f.half + 5)} 24L${n(60 + f.half + 1)} 57L${n(60 + f.half - 3)} 43Q60 38 ${n(60 - f.half + 3)} 43Z`,
        c,
      ),
      line(
        "M46 23Q48 20 51 23M57 22Q60 19 63 22M69 23Q72 20 75 23M50 31Q53 28 56 31M64 31Q67 28 70 31",
        "#625c70",
        FINE,
      ),
    ],
  }),
  // Combed up smooth, into a plait wound round on top.
  "plaited-bun": (c, f) => ({
    back: [
      inked(
        "M60 4Q69 1 75 7Q85 9 85 18Q86 27 76 30Q69 36 60 33Q51 36 44 30Q34 27 35 18Q35 9 45 7Q51 1 60 4Z",
        c,
      ),
      // Strands from above and from below in turns, each tucked under the next one.
      line(
        "M38 11Q46 14 46 25M49 5Q58 11 59 26M62 4.5Q71 11 72 26M76 8Q81 12 82 21M39 28.5Q50 26 55 12M52 32Q63 26 68 12M65 32Q76 27 79 13",
        INK,
        FINE,
      ),
    ],
    front: [
      inked(
        `M${n(60 - f.half - 1)} 60Q${n(60 - f.half - 3)} 28 60 27T${n(60 + f.half + 1)} 60Q${n(60 + f.half - 5)} 43 60 39Q${n(60 - f.half + 5)} 43 ${n(60 - f.half - 1)} 60Z`,
        c,
      ),
      line("M60 29V37M49 30Q44 35 39 43M71 30Q76 35 81 43", INK, FINE),
    ],
  }),
  // Tied high, and not in the same direction.
  pigtails: (c, f) => ({
    back: [
      inked("M84 62Q98 50 112 58Q120 72 114 90Q108 82 104 86Q104 78 97 78Q90 76 84 72Z", c),
      inked("M36 62Q22 52 10 60Q2 74 8 92Q14 82 18 86Q18 78 24 78Q30 76 36 72Z", c),
      inked(`${oval(31, 65, 4.5)}${oval(89, 65, 4.5)}`, "#e0483e", FINE),
    ],
    front: [
      inked(
        `M${n(60 - f.half)} 58Q${n(60 - f.half - 2)} 34 60 32T${n(60 + f.half)} 58L78 49L72 45L66 50L59 45L52 50L46 45L41 50Z`,
        c,
        FINE,
      ),
    ],
  }),
};

export const REGULARS_HATS: Readonly<
  Record<RegularsHat, (colour: string, trim: string, f: Face) => Part[]>
> = {
  // Soft, with a brim all round and a band that shines in headlights.
  bucket: (c, t) => [
    inked("M38 36L43 13Q60 7 77 13L82 36Z", c),
    inked("M40 27Q60 21 80 27L82 36Q60 30 38 36Z", t, FINE),
    inked("M20 50L38 34Q60 28 82 34L100 50Q92 55 84 48Q60 40 36 48Q28 55 20 50Z", c),
    line("M33 44Q60 34 87 44", INK, 1.4),
  ],
  // Wider than its owner, with a ribbon that has caught the wind.
  sunhat: (c, t) => [
    inked("M82 32Q100 26 116 34L106 39L117 46Q98 46 84 40Z", t, FINE),
    inked("M37 38Q36 9 60 9T83 38Z", c),
    inked("M37 29Q60 22 83 29V39Q60 32 37 39Z", t, FINE),
    inked("M3 47Q18 32 60 33T117 53Q112 63 97 54Q60 40 24 53Q8 59 3 47Z", c),
    line("M16 47Q34 38 60 38M72 39Q90 41 104 50", INK, 1.4),
  ],
  // Straw, flat on top and flat all round.
  boater: (c, t) => [
    inked("M35 36V12Q60 6 85 12V36Z", c),
    inked("M35 24Q60 18 85 24V37Q60 31 35 37Z", t, FINE),
    inked("M14 38Q60 27 106 38V44Q60 34 14 44Z", c),
    line("M43 15V21M52 13V20M68 13V20M77 15V21", "#b89a55", FINE),
  ],
  // Not a hat. It thinks it is on a post.
  gull: (c, t) => [
    line("M55 29V37M66 29V37M50 38H58M61 38H69", INK, 6),
    line("M55 29V37M66 29V37M50 38H58M61 38H69", "#ee9a2e", 2.6),
    inked("M80 17L107 14L101 21L108 26L84 28Z", INK, FINE),
    inked("M29 8Q32 1 41 2Q50 4 51 13Q70 10 90 20Q82 32 62 31Q42 31 38 19Q30 17 29 8Z", c),
    inked("M56 16Q76 12 96 22Q78 30 64 26Q56 23 56 16Z", t, FINE),
    inked("M30 7L15 10L31 13.5Z", "#f0b53a", FINE),
    flat(oval(38, 8, 1.8), INK),
  ],
  // Drawn up tight, with fur all the way round.
  hood: (c, t, f) => [
    inked(
      `M60 5Q106 6 108 52Q110 84 84 101L74 ${n(f.chin + 3)}Q88 76 86 54Q83 33 60 33T34 54Q32 76 46 ${n(f.chin + 3)}L36 101Q10 84 12 52Q14 6 60 5Z`,
      c,
    ),
    inked(
      `M60 19Q70 14 76 23Q87 22 88 33Q98 38 94 48Q102 56 95 64Q98 74 89 79Q88 89 78 ${n(f.chin + 3)}L71 ${n(f.chin - 4)}Q84 72 82 54Q78 38 60 38T38 54Q36 72 49 ${n(f.chin - 4)}L42 ${n(f.chin + 3)}Q32 89 31 79Q22 74 25 64Q18 56 26 48Q22 38 32 33Q33 22 44 23Q50 14 60 19Z`,
      t,
    ),
  ],
  // Pulled well over one ear.
  beret: (c, t) => [
    line("M61 9L64 1", INK, 5),
    inked("M35 42Q4 44 8 28Q18 8 58 7Q94 6 92 26Q91 36 84 42Q60 30 35 42Z", c),
    inked("M34 41Q60 29 86 41L86 47Q60 37 34 47Z", t, FINE),
    line("M20 30Q30 18 48 15", WHITE, FINE),
  ],
  // Tall once. It has been a long night.
  toque: (c, t) => [
    inked("M37 32Q28 6 50 4Q62 -2 76 4Q88 0 98 10Q118 16 114 32Q110 46 96 40Q86 42 83 32Z", c),
    line("M50 12Q47 20 50 28M64 9Q64 18 66 26M80 10Q88 16 96 30", "#b9ad95", FINE),
    inked("M36 28Q60 21 84 28V43Q60 35 36 43Z", t),
  ],
};

export const REGULARS_EYES: Readonly<Record<RegularsEyes, (f: Face, shade: string) => Part[]>> = {
  // Wide open, and on something up there.
  side: (f) => [
    inked(`${oval(60 - f.eye, 57, 6)}${oval(60 + f.eye, 57, 6)}`, WHITE, FINE),
    flat(`${oval(60 - f.eye - 2, 54.4, 2.6)}${oval(60 + f.eye - 2, 54.4, 2.6)}`, INK),
  ],
  // Shut from smiling.
  happy: (f) => [
    line(
      both((x) => `M${x(f.eye - 5)} 60Q${x(f.eye)} 52.5 ${x(f.eye + 5)} 60`),
      INK,
      2.8,
    ),
  ],
};

export const REGULARS_MOUTHS: Readonly<Record<RegularsMouth, Part[]>> = {
  // The tip of the tongue out: hard at work.
  tongue: [
    inked("M62 78.6Q61 86 66 86T69.4 76.4Z", "#d9706a", FINE),
    line("M51 77Q61 81.5 70 75.6", INK, 2.6),
  ],
};

export const REGULARS_BEARDS: Readonly<
  Record<RegularsBeard, (colour: string, f: Face) => { under: Part[]; over: Part[] }>
> = {
  // Waxed, with the ends turned up.
  handlebar: (c) => ({
    under: [],
    over: [
      inked(
        "M60 72Q52 67 46 74Q41 79 36 75Q32 71 36 67Q28 67 28 76Q30 86 44 85Q55 84 60 77Q65 84 76 85Q90 86 92 76Q92 67 84 67Q88 71 84 75Q79 79 74 74Q68 67 60 72Z",
        c,
      ),
    ],
  }),
  // Down both cheeks and no further.
  chops: (c, f) => ({
    under: [
      inked(
        both(
          (x) =>
            `M${x(f.half - 2)} 52Q${x(f.half + 9)} 62 ${x(f.half + 7)} 76Q${x(f.half + 9)} 88 ${x(f.half - 3)} 92Q${x(12)} 95 ${x(11)} 84Q${x(17)} 82 ${x(15)} 73Q${x(f.half - 5)} 70 ${x(f.half - 2)} 52Z`,
        ),
        c,
      ),
    ],
    over: [],
  }),
  // Frozen stiff by the second hour of the shift.
  icicles: (c, f) => ({
    under: [
      inked(
        `M${n(60 - f.half + 1)} 62Q${n(60 - f.half)} 80 42 88L44 104L51 95L55 114L61 97L67 111L70 94L77 102L78 88Q${n(60 + f.half)} 80 ${n(60 + f.half - 1)} 62Q${n(60 + f.half - 6)} 71 70 70Q60 66 50 70Q${n(60 - f.half + 6)} 71 ${n(60 - f.half + 1)} 62Z`,
        c,
      ),
    ],
    over: [],
  }),
};

export const REGULARS_GLASSES: Readonly<Record<RegularsGlasses, (f: Face) => Part[]>> = {
  // Indoors, at night. It's a look.
  shades: (f) => [
    line(`M${n(60 - f.half)} 54H${n(60 + f.half)}`, INK, 3.4),
    inked(
      both(
        (x) =>
          `M${x(f.eye - 8)} 52L${x(f.eye + 9.5)} 50.5Q${x(f.eye + 10)} 65 ${x(f.eye + 1)} 65.5Q${x(f.eye - 8)} 65 ${x(f.eye - 8)} 52Z`,
      ),
      "#2b2733",
      FINE,
    ),
    line(
      `M${n(60 - f.eye - 5)} 60L${n(60 - f.eye + 1)} 54M${n(60 + f.eye - 3)} 60L${n(60 + f.eye + 3)} 54`,
      "#8c86a3",
      FINE,
    ),
  ],
  // The clockmaker's glass, screwed into one eye.
  loupe: (f) => [
    line(`M${n(60 + f.eye + 8)} 54L${n(60 + f.half + 1)} 49`, INK, 3),
    inked(oval(60 + f.eye, 58, 9.6), "#3b343d"),
    inked(oval(60 + f.eye, 58, 5.8), "#a9d6d8", FINE),
    line(`M${n(60 + f.eye - 2.6)} 59L${n(60 + f.eye + 1.4)} 55`, WHITE, FINE),
  ],
};

export const REGULARS_OUTFITS: Readonly<
  Record<RegularsOutfit, (colour: string, trim: string) => Part[]>
> = {
  // Orange, with a band no driver can miss.
  "hi-vis": (_c, t) => [
    inked("M46 93L60 114L74 93L66 90H54Z", "#3f4a57", FINE),
    line("M4 114Q60 124 116 114", t, 8),
    line("M4 114Q60 124 116 114", WHITE, 2.6),
    line("M34 97V115M86 97V115", t, 6),
  ],
  // The collar is up. It has been up for decades.
  leather: (c, t) => [
    inked("M47 93L60 124L73 93L65 91H55Z", t),
    inked(
      both((x) => `M${x(12)} 95L${x(27)} 77L${x(37)} 98L${x(23)} 106L${x(3)} 124Z`),
      c,
    ),
    line("M35 108L44 104M85 108L76 104", BRASS, FINE),
  ],
  // A sailor's smock, and a scarf with its ends blown the hair's way.
  smock: (_c, t) => [
    line("M28 106Q60 118 92 106M25 116Q60 128 95 116", t, 4),
    inked("M42 91Q60 101 78 91L80 100Q60 111 40 100Z", "#e9604a"),
    inked("M74 98L92 92L90 101L98 108L76 105Z", "#e9604a", FINE),
  ],
  // White sleeves, and an apron with the shop's stripes.
  "striped-apron": (_c, t) => [
    line("M42 94L38 108M78 94L82 108", t, 5),
    inked("M34 104H86L92 124H28Z", t),
    line("M44 106L42 123M54 106L53 123M66 106L67 123M76 106L78 123", "#f1ead8", 3.4),
    inked("M49 91L60 100L71 91L77 97L68 106L60 101L52 106L43 97Z", WHITE, FINE),
  ],
  // Wool, a hood down the back and wooden toggles.
  duffel: (_c, t) => [
    inked("M40 91Q24 94 28 106Q44 112 60 104Q76 112 92 106Q96 94 80 91Q60 104 40 91Z", t),
    line("M60 106V124", INK, FINE),
    line("M51 114H69", INK, 7),
    line("M51 114H69", "#f0dfb8", 3.4),
  ],
  // Puffed sleeves and laces.
  bodice: (_c, t) => [
    inked("M40 97Q60 110 80 97L84 124H36Z", t),
    line("M53 108L67 115M67 108L53 115M53 117L67 123", WHITE, FINE),
    inked("M46 91Q46 101 60 101T74 91L70 100Q60 108 50 100Z", WHITE, FINE),
    line("M28 104Q32 110 28 118M92 104Q88 110 92 118", INK, FINE),
  ],
  // One zip from the boots to the chin.
  snowsuit: (_c, t) => [
    line("M10 112L42 102M110 112L78 102", t, 7),
    line("M60 98V124", INK, 4.6),
    line("M60 98V124", t, FINE),
  ],
  // It was white in the spring.
  splashed: (_c, t) => [
    inked("M45 91L60 100L75 91L80 97L64 107H56L40 97Z", t, FINE),
    flat(`${oval(36, 108, 5, 4)}${oval(43, 114, 2)}${oval(76, 120, 4)}`, "#dc463c"),
    flat(`${oval(82, 106, 4.4, 3.4)}${oval(54, 119, 3)}`, "#3a6fb0"),
    flat(`${oval(32, 120, 4)}${oval(70, 112, 2.4)}`, "#eebb35"),
  ],
  // Double-breasted, with a red neckerchief.
  whites: (_c, t) => [
    line("M46 100L50 124M76 98L80 124", INK, FINE),
    flat(
      `${oval(55, 112, 2.2)}${oval(71, 112, 2.2)}${oval(56, 120, 2.2)}${oval(72, 120, 2.2)}`,
      INK,
    ),
    inked("M43 91Q60 101 77 91L78 98Q60 109 42 98Z", t),
    inked("M56 102L48 112L58 110L62 114L66 103Z", t, FINE),
  ],
  // The company's jumper over the company's tie.
  pullover: (_c, t) => [
    inked("M44 92L60 118L76 92L66 90H54Z", "#dfe6ea"),
    inked("M56.6 98H63.4L65 110L60 117L55 110Z", "#2f3f73", FINE),
    line("M42 95L60 122L78 95", t, 3.6),
    inked("M82 104H96V111H82Z", BRASS, FINE),
  ],
};

export const REGULARS_PROPS: Readonly<
  Record<RegularsProp, (f: Face) => { behind: Part[]; front: Part[] }>
> = {
  // Bristles up, like a flag.
  broom: () => ({
    behind: [
      line("M104 122L101 34", INK, 8),
      line("M104 122L101 34", WOOD, 4.4),
      inked("M84 28L80 3Q90 7 98 2Q108 6 119 2L117 28Z", "#d8b24a"),
      line("M90 9L91 25M98 8V25M107 9L106 25M113 8L112 25", "#8f6f22", FINE),
      inked("M82 27H119V36H82Z", "#a8402f", FINE),
    ],
    front: [],
  }),
  // The song.
  record: () => ({
    behind: [],
    front: [
      inked(oval(96, 94, 23), "#28242f"),
      line(`${oval(96, 94, 18)}${oval(96, 94, 13.4)}`, "#585166", 1.4),
      line("M83 84Q87 79 92 77", "#a49cb8", FINE),
      inked(oval(96, 94, 8.4), "#e2574c", FINE),
      flat(oval(96, 94, 1.8), INK),
    ],
  }),
  // There is a letter in it. She hasn't opened it.
  bottle: () => ({
    behind: [],
    front: [
      inked("M12 48H24V60H12Z", "#c59a5f", FINE),
      inked("M11 58H25V72Q34 77 34 88V122H2V88Q2 77 11 72Z", "#8cc7b2"),
      inked("M10 90L25 86L28 112L13 116Z", WHITE, FINE),
      line("M14 97L23 95M15 104L24 102", INK, 1.4),
      line("M7 90V108", WHITE, FINE),
    ],
  }),
  // Caught this morning, and still surprised.
  fish: () => ({
    behind: [],
    front: [
      inked(
        "M18 34Q36 50 34 72Q32 88 25 98L38 114Q28 116 20 110Q12 118 1 115L14 98Q4 86 3 70Q3 48 18 34Z",
        "#8fb4c4",
      ),
      flat("M18 40Q8 52 8 70Q9 84 16 93Q18 66 18 40Z", "#d9e6e6"),
      line("M6 62Q18 70 32 60M22 74Q26 78 30 75M20 84Q24 88 28 84", INK, FINE),
      inked(oval(21, 51, 4.4), WHITE, FINE),
      flat(oval(21, 51, 1.8), INK),
    ],
  }),
  // On a strap round the neck.
  binoculars: () => ({
    behind: [],
    front: [
      line("M44 94L50 104M76 94L70 104", INK, 3),
      inked("M45 99H57L59 119H39ZM63 99H75L81 119H61Z", "#3a3844"),
      line("M42 113H58M62 113H78", STEEL, FINE),
    ],
  }),
  // It's never the hour it says.
  "cuckoo-clock": () => ({
    behind: [],
    front: [
      line("M12 112V123M30 112V123", INK, 3),
      inked("M5 82L21 68L37 82V114H5Z", "#a8672f"),
      inked("M21 60L43 80L38 87L21 72L4 87L-1 80Z", "#6d3f22"),
      inked(oval(21, 98, 10.4), "#f7eed8", FINE),
      line("M21 98V91M21 98L26 101", INK, FINE),
      inked(oval(21, 80, 4.6), "#3b231a", FINE),
      inked("M18 80Q20 75 25 78L32 80L25 83Q19 84 18 80Z", "#f0b53a", 1.6),
    ],
  }),
  // The lance, making snow.
  "snow-lance": () => ({
    behind: [
      inked(
        "M100 66L84 30Q76 26 82 18Q80 8 90 8Q94 -2 103 4Q113 0 116 9Q126 12 121 22Q125 30 117 33Z",
        WHITE,
      ),
      flat(
        `${oval(93, 18, 2.6)}${oval(106, 14, 3)}${oval(101, 30, 2.4)}${oval(113, 25, 2.2)}`,
        "#a9cfdc",
      ),
    ],
    front: [
      line("M104 124L102 78", INK, 10),
      line("M104 124L102 78", "#e0a92e", 5.6),
      inked("M94 80L97 62H107L111 80Z", STEEL),
    ],
  }),
  // Wide, flat and full of red.
  paintbrush: () => ({
    behind: [],
    front: [
      inked("M11 124L10 82H22L21 124Z", WOOD),
      inked("M2 68H30V83H2Z", STEEL),
      inked("M2 69L1 38Q9 42 14 35Q22 41 31 36L30 69Z", "#dc463c"),
      line("M9 50V63M16 48V63M23 50V63", "#8f2a24", FINE),
    ],
  }),
  // Two long ones, still warm, under the arm.
  loaves: () => ({
    behind: [],
    front: [
      inked("M98 122L100 56Q104 44 113 48Q120 54 118 64L113 122Z", "#c98438"),
      inked("M82 122L91 66Q96 54 105 58Q111 64 108 74L98 122Z", "#dd9c4b"),
      line("M94 78L103 75M92 90L101 87M90 102L99 99M106 66L114 63", "#fbe3ae", 3),
    ],
  }),
  // He brought the wheel. Nobody knows why.
  "steering-wheel": () => ({
    behind: [],
    front: [
      line("M60 104V124M60 122L24 114M60 122L96 114", INK, 9),
      line(oval(60, 126, 42, 30), INK, 10),
      line(oval(60, 126, 42, 30), "#5a5564", 5),
    ],
  }),
};
