import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { UI_FONTS } from "./fonts";

/**
 * The UI kit (`kit.css`) against its contract in docs/art-direction.md: text meets WCAG AA over
 * the surface it is drawn on, every token and font is documented, the fonts ship with the game,
 * and the reference screenshots are there and small.
 */
const read = (path: string): string => readFileSync(new URL(path, import.meta.url), "utf8");
const KIT = read("./kit.css");
const CAST = read("./cast.css");
/** The stylesheets that use the kit: the HUD, and the cast, the record book, the styles, the nights and the
 * gamepad's focus in it. */
const HUD = `${read("./hud.css")}\n${CAST}\n${read("./progress.css")}\n${read("./lesson.css")}\n${read("./quirk.css")}\n${read("./style.css")}\n${read("./night.css")}\n${read("./focus.css")}\n${read("./settings.css")}\n${read("./daily.css")}\n${read("./text-size.css")}\n${read("./career/career.css")}`;
const DOC = read("../../docs/art-direction.md");
const ASSETS = read("../../docs/assets.md");

type Rgba = readonly [number, number, number, number];

/** The kit's tokens: every `--kit-*` declared in kit.css, with its value as written. */
const TOKENS = new Map<string, string>(
  [...KIT.matchAll(/(--kit-[a-z0-9-]+):\s*([^;]+);/g)].map((m) => [
    m[1] ?? "",
    (m[2] ?? "").trim(),
  ]),
);

/** The colours the colour-blind safe palette swaps, by token. */
const SAFE_COLOURS = new Map(
  [...read("./palette.css").matchAll(/(--kit-[a-z0-9-]+):\s*(#[0-9a-f]{6});/g)].map((m) => [
    m[1] ?? "",
    m[2] ?? "",
  ]),
);

/** The colour of a token, or of a colour as written in the CSS. */
function colour(token: string): Rgba {
  const value = token.startsWith("--") ? TOKENS.get(token) : token;
  if (value === undefined) throw new Error(`${token} isn't a token of the kit`);
  const hex = /^#([0-9a-f]{6})$/i.exec(value)?.[1];
  if (hex !== undefined) {
    return [0, 2, 4].map((i) => Number.parseInt(hex.slice(i, i + 2), 16)).concat(1) as never;
  }
  const rgba = /^rgba?\(([^)]+)\)$/.exec(value)?.[1];
  if (rgba !== undefined) {
    const [r = 0, g = 0, b = 0, a = 1] = rgba.split(",").map((n) => Number(n.trim()));
    return [r, g, b, a];
  }
  throw new Error(`${token} (${value}) isn't a colour`);
}

/** `top` drawn over the opaque `under`. */
function over(top: Rgba, under: Rgba): Rgba {
  const a = top[3];
  return [0, 1, 2].map((i) => (top[i] ?? 0) * a + (under[i] ?? 0) * (1 - a)).concat(1) as never;
}

/** The colours written out in a CSS value. Black shades are left out: they only darken. */
function literals(value: string): string[] {
  return (value.match(/#[0-9a-f]{3,8}\b|\b(?:rgb|hsl)a?\([^)]*\)/gi) ?? []).filter(
    (c) => !/^rgba?\(0, 0, 0\b/.test(c),
  );
}

interface Declaration {
  readonly selector: string;
  readonly property: string;
  readonly value: string;
}

/** Every declaration of a stylesheet, also those inside `@media`, with its rule's selector. */
function declarationsOf(css: string): Declaration[] {
  const rules = css.replace(/\/\*[\s\S]*?\*\//g, "").matchAll(/([^{};]+)\{([^{}]*)\}/g);
  return [...rules].flatMap((m) =>
    [...(m[2] ?? "").matchAll(/([\w-]+)\s*:\s*((?:"[^"]*"|[^;"])+)/g)].map((d) => ({
      selector: (m[1] ?? "").trim().replace(/\s+/g, " "),
      property: d[1] ?? "",
      value: (d[2] ?? "").trim(),
    })),
  );
}

/** The properties that colour text, what is behind it, or an edge. Shadows aren't checked. */
const COLOURED =
  /^(color|fill|stroke|background(-color|-image)?|(caret|accent|text-emphasis)-color|text-decoration(-color)?|-webkit-text-(fill|stroke)(-color)?|(border|outline|column-rule)(-(top|right|bottom|left|block|inline|start|end|color|image|source))*)$/;

/**
 * What a colour's value may say besides `var(--…)`: no colour, and the words of a gradient or edge.
 * If the check below rejects a word that isn't a colour, add it here.
 */
const NO_COLOUR = new Set(
  `transparent none inherit currentcolor
   unset linear-gradient radial-gradient repeating-linear-gradient calc min circle ellipse at to
   center top right bottom left no-repeat repeat-x repeat-y cover contain padding-box border-box
   solid dashed dotted line-through`.split(/\s+/),
);

const BLACK_SHADE = /^rgba\(0, 0, 0, [\d.]+\)$/;

/**
 * Everything in a CSS value that is, or could be, a colour written out: a hex value, a colour
 * function, or any word that isn't in `NO_COLOUR`, so named colours don't have to be listed. A
 * `var()` with a fallback counts too.
 */
function writtenOut(value: string): string[] {
  const rest = value.replace(/var\(\s*--[\w-]+\s*\)/g, " ");
  const words = rest.match(/rgba?\([^)]*\)|#\w+|(?<![\w.%-])[a-z][a-z-]*/gi) ?? [];
  return words.filter((word) => !NO_COLOUR.has(word.toLowerCase()));
}

/**
 * The declarations that write a colour out instead of taking a token's, as `selector { property }`:
 * those that only lay a black shade, and the rest. A custom property is checked when a colour is
 * drawn from it, directly or through others. The kit's own tokens are where colours belong, so
 * they are left out, but only in the kit.
 */
function coloursWrittenOut(kit: string, hud: string): { shades: string[]; others: string[] } {
  const all = [
    ...declarationsOf(kit).filter(({ property }) => !property.startsWith("--kit-")),
    ...declarationsOf(hud),
  ];
  const feeding = new Set<string>();
  let checked: Declaration[] = [];
  for (let size = -1; size !== feeding.size; ) {
    size = feeding.size;
    checked = all.filter(({ property }) => COLOURED.test(property) || feeding.has(property));
    for (const { value } of checked) {
      for (const [, name = ""] of value.matchAll(/var\(\s*(--[\w-]+)/g)) feeding.add(name);
    }
  }
  const shades = new Set<string>();
  const others = new Set<string>();
  for (const { selector, property, value } of checked) {
    const colours = writtenOut(value);
    if (colours.length === 0) continue;
    const list = colours.every((c) => BLACK_SHADE.test(c)) ? shades : others;
    list.add(`${selector} { ${property} }`);
  }
  return { shades: [...shades].sort(), others: [...others].sort() };
}

function luminance(c: Rgba): number {
  const [r, g, b] = [0, 1, 2].map((i) => {
    const s = (c[i] ?? 0) / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * (r ?? 0) + 0.7152 * (g ?? 0) + 0.0722 * (b ?? 0);
}

function ratio(a: Rgba, b: Rgba): number {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return ((hi ?? 0) + 0.05) / ((lo ?? 0) + 0.05);
}

/** A surface text sits on: a token, or several laid over each other, the lowest first. */
type Surface = string | readonly string[];

const layersOf = (surface: Surface): readonly string[] =>
  typeof surface === "string" ? [surface] : surface;

/**
 * The lowest contrast of `text` on `surface`. A see-through surface sits over the 3D scene, which
 * can be any colour, so it is tried over black and over white and the worse one counts.
 */
function worstContrast(text: string, surface: Surface): number {
  return Math.min(
    ...[
      [0, 0, 0, 1],
      [255, 255, 255, 1],
    ].map((scene) => {
      const ground = layersOf(surface).reduce<Rgba>(
        (under, layer) => over(colour(layer), under),
        scene as unknown as Rgba,
      );
      return ratio(over(colour(text), ground), ground);
    }),
  );
}

/** WCAG 2.2 AA: 4.5:1 for text, 3:1 for the parts of a control and the marks that carry state. */
const TEXT = 4.5;
const MARK = 3;

/** The light streaks of the wood's grain, all at once. */
const GRAIN = literals(TOKENS.get("--kit-grain") ?? "");
/** The wooden panels at their lightest: lit from above, with grain in them. */
const WOOD: readonly Surface[] = [
  ["--kit-panel", "--kit-lamp", ...GRAIN],
  ["--kit-panel-strong", "--kit-lamp", ...GRAIN],
];
/** The chalkboard at its lightest, where both patches of chalk haze meet. */
const SLATE: readonly Surface[] = [
  ["--kit-slate", "--kit-haze", "--kit-haze"],
  ["--kit-slate-deep", "--kit-haze", "--kit-haze"],
];
const BIG_CARD = WOOD.slice(1);

/** Which ink goes on which surface, as docs/art-direction.md lists them. */
const PAIRS: readonly { inks: string[]; on: readonly Surface[]; min: number }[] = [
  {
    // The wooden panels: the visit's economy, the turn, the hazards, the cards and the menus.
    inks: [
      "--kit-ink",
      "--kit-ink-soft",
      "--kit-ink-dim",
      "--kit-brass",
      "--kit-brass-light",
      "--kit-gold",
      "--kit-rival",
      "--kit-alarm",
      "--kit-good",
    ],
    on: ["--kit-panel", "--kit-panel-strong", ...WOOD],
    min: TEXT,
  },
  {
    // The chalkboard: the scores, the names, the visit and the checkout route.
    inks: [
      "--kit-chalk",
      "--kit-chalk-dim",
      "--kit-brass",
      "--kit-brass-light",
      "--kit-rival",
      "--kit-alarm",
      "--kit-good",
    ],
    on: ["--kit-slate", "--kit-slate-deep", ...SLATE],
    min: TEXT,
  },
  {
    // Card stock: the beer mats and the opponent cards.
    inks: [
      "--kit-card-ink",
      "--kit-card-ink-soft",
      "--kit-claret",
      "--kit-common-ink",
      "--kit-uncommon-ink",
      "--kit-rare-ink",
      "--kit-legendary-ink",
    ],
    on: [
      "--kit-card",
      "--kit-card-shade",
      ["--kit-card", "--kit-card-light"],
      ["--kit-card", "--kit-card-stain"],
    ],
    min: TEXT,
  },
  {
    // The career's calendar: a flat bar on a weekend of this week.
    inks: ["--kit-card-ink", "--kit-card-ink-soft"],
    on: [["--kit-card", "--kit-tint-brass", "--kit-card-stain", "--kit-card-stain"]],
    min: TEXT,
  },
  // Its bars, which have the ink of the board's enamel or an outline of it, and its months.
  { inks: ["--kit-navy"], on: ["--kit-card"], min: TEXT },
  {
    inks: ["--kit-card-ink"],
    on: ["--kit-card-shade", ["--kit-card-shade", "--kit-card-stain", "--kit-card-stain"]],
    min: TEXT,
  },
  // Buttons, badges and key caps, at rest and lit under the pointer or the focus.
  {
    inks: ["--kit-brass-ink"],
    on: [
      "--kit-brass",
      "--kit-brass-light",
      "--kit-brass-low",
      "--kit-brass-glint",
      ["--kit-brass", "--kit-shine"],
    ],
    min: TEXT,
  },
  {
    inks: ["--kit-on-enamel"],
    on: [
      "--kit-claret",
      "--kit-claret-light",
      "--kit-claret-glint",
      "--kit-navy",
      ["--kit-navy", "--kit-shine"],
    ],
    min: TEXT,
  },
  { inks: ["--kit-brass-light"], on: ["--kit-navy", ["--kit-navy", "--kit-shine"]], min: TEXT },
  // A quiet button, and an upgrade's row in the shop, are a tint over the card.
  {
    inks: ["--kit-ink", "--kit-ink-dim"],
    on: BIG_CARD.map((wood) => [...layersOf(wood), "--kit-tint"]),
    min: TEXT,
  },
  {
    inks: ["--kit-brass-light"],
    on: BIG_CARD.map((wood) => [...layersOf(wood), "--kit-tint-brass"]),
    min: TEXT,
  },
  {
    // The callout's banner, in the tone of the moment.
    inks: ["--kit-ink", "--kit-brass", "--kit-rival", "--kit-gold", "--kit-alarm", "--kit-good"],
    on: ["--kit-banner"],
    min: TEXT,
  },
  { inks: ["--kit-card-ink"], on: ["--kit-key", "--kit-key-shade"], min: TEXT },
  // Marks that carry state: rarity edges, hazard pips, the crowd meter.
  {
    inks: [
      "--kit-common",
      "--kit-uncommon",
      "--kit-rare",
      "--kit-legendary",
      "--kit-alarm",
      "--kit-crowd",
      "--kit-brass",
    ],
    on: ["--kit-panel", "--kit-panel-strong", ...WOOD],
    min: MARK,
  },
];

describe("the UI kit's colours", () => {
  for (const { inks, on, min } of PAIRS) {
    for (const ink of inks) {
      for (const surface of on) {
        it(`${ink} on ${layersOf(surface).join(" + ")} reaches ${min}:1`, () => {
          expect(worstContrast(ink, surface)).toBeGreaterThanOrEqual(min);
        });
      }
    }
  }

  it("keeps every one of these pairs in the colour-blind safe palette", () => {
    const checked = PAIRS.flatMap(({ inks, on, min }) =>
      inks.flatMap((ink) => on.map((surface) => ({ ink, surface, min }))),
    ).filter(({ ink }) => SAFE_COLOURS.has(ink));
    expect(new Set(checked.map(({ ink }) => ink)).size).toBe(SAFE_COLOURS.size);
    for (const { ink, surface, min } of checked) {
      const contrast = worstContrast(SAFE_COLOURS.get(ink) ?? "", surface);
      expect(contrast, `${ink} on ${layersOf(surface).join(" + ")}`).toBeGreaterThanOrEqual(min);
    }
  });

  /** The ring of `--kit-glow-focus` as `selector` sets it: its gap, then the ring round that. */
  const focusRing = (selector: string): [gap: string, ring: string] => {
    const glow =
      declarationsOf(KIT).find((d) => d.selector === selector && d.property === "--kit-glow-focus")
        ?.value ?? "";
    const [gap = "", ring = ""] = [...glow.matchAll(/var\((--kit-[a-z-]+)\)/g)].map((m) => m[1]);
    return [gap, ring];
  };

  for (const { where, selector, on } of [
    { where: "wood", selector: ".hud", on: ["--kit-panel", "--kit-panel-strong", ...WOOD] },
    {
      where: "card stock",
      selector: ".hud-cardstock",
      on: ["--kit-card", "--kit-card-shade", ["--kit-card", "--kit-card-stain"]],
    },
  ]) {
    it(`rings the focus in a colour that reaches ${MARK}:1 on ${where}, and round its gap`, () => {
      const [gap, ring] = focusRing(selector);
      for (const surface of on) {
        expect(worstContrast(ring, surface), `${ring} on ${surface}`).toBeGreaterThanOrEqual(MARK);
      }
      expect(worstContrast(ring, gap)).toBeGreaterThanOrEqual(MARK);
    });
  }

  it("has no nested rules, which the checks here can't read", () => {
    const nested = /\{[^{}]*;\s*&|\{\s*&/;
    expect(nested.test(".x { color: tan; &:hover { color: tan; } }")).toBe(true);
    for (const css of [KIT, HUD]) expect(css.replace(/\/\*[\s\S]*?\*\//g, "")).not.toMatch(nested);
  });

  /** Marks, textures and edges without text on them, so their own shading may be written in place. */
  const TEXTLESS = [
    // Marks and textures.
    ".hud-player::before { background }", // the chalk mark by the player whose visit it is
    ".hud-player + .hud-player { background }", // the chalk line between two rows
    ".hud-pips .hud-pip { background }", // a thrown dart
    ".hud-checkout { background }", // the chalk line over the route
    ".hud-econ-value.hud-gold::before, .hud-opponent-reward::before, .hud-coin { background }", // a coin
    ".hud-crowd-fill { background }",
    ".hud-timer-fill { background }",
    ".hud-gear { background }",
    ".hud-volume::-webkit-slider-thumb { background }",
    ".hud-card { --tack }", // the brass tacks in the corners
    ".hud-result { background }", // the dark behind the cards
    ".hud-screen, .hud-veil { background }",
    // Edges.
    ".hud-panel { border }",
    ".hud-badge { border }",
    ".hud-slot { border }",
    ".hud-switch { border }",
    ".hud-action-quiet { border-color }",
    ".hud-action-danger { border-color }",
    '.hud-action:disabled, .hud-action:disabled:hover, .hud-menu-button[aria-disabled="true"] { border }',
    '.hud-offer[data-state="sold"] { border }',
    ".hud-owned-free { border-left }",
    ".hud-setting + .hud-setting { border-top }",
    ".hud-stats td { border-top }",
  ];
  /** Black under light text, which only gains contrast from it. Never behind the cards' dark ink. */
  const SHADES = [
    ".hud-slot { background }", // chalk on the slate
    '.hud-offer[data-state="sold"] { background }', // the empty ring on the wooden counter
    '.hud-timer[data-urgent="true"] .hud-timer-fill { background }', // the stripes of a timer running out
    '.hud-opponent[data-risk="riskier"] { --band }', // the stripes in the claret enamel
  ];

  it("writes no colour out in text, behind it or on an edge, but takes a token's", () => {
    const { shades, others } = coloursWrittenOut(KIT, HUD);
    expect(others).toEqual([...TEXTLESS].sort());
    expect(shades).toEqual([...SHADES].sort());
  });

  for (const { what, css, list, found } of [
    { what: "a named colour", css: ".x { color: tan; }", list: "others", found: ".x { color }" },
    {
      what: "a named colour as the last word of a rule",
      css: ".x { background: tan }",
      list: "others",
      found: ".x { background }",
    },
    {
      what: "a hex value in the rarity's ink",
      css: ".x { --rarity-ink: #a0d0a0; }",
      list: "others",
      found: ".x { --rarity-ink }",
    },
    {
      what: "a hex value in a player's colour",
      css: ".x { --side: #223344; }",
      list: "others",
      found: ".x { --side }",
    },
    {
      what: "a colour that gets there through two properties",
      css: ".x { --a: var(--b2); color: var(--a); } .y { --b2: oklch(70% 0.1 80); }",
      list: "others",
      found: ".y { --b2 }",
    },
    {
      what: "a token's fallback",
      css: ".x { color: var(--kit-ink, tan); }",
      list: "others",
      found: ".x { color }",
    },
    {
      what: "a token made up outside the kit",
      css: ".x { --kit-mine: #223344; color: var(--kit-mine); }",
      list: "others",
      found: ".x { --kit-mine }",
    },
    {
      what: "a named colour on an edge",
      css: ".x { border-left: 1px solid tan; }",
      list: "others",
      found: ".x { border-left }",
    },
    {
      what: "a black shade behind the dark ink of card stock",
      css: ".hud-cardstock { background: rgba(0, 0, 0, 0.4); }",
      list: "shades",
      found: ".hud-cardstock { background }",
    },
  ] as const) {
    it(`would reject ${what}`, () => {
      expect([...TEXTLESS, ...SHADES]).not.toContain(found);
      expect(coloursWrittenOut(KIT, `${HUD}\n${css}`)[list]).toContain(found);
    });
  }

  it("tells the player's colour from the rival's by lightness too, not by hue alone", () => {
    // Brass and blue sit on the yellow-blue axis most colour-blind players still see, and they
    // also differ in lightness, so the turn and the scoreboard read in greyscale.
    expect(ratio(colour("--kit-brass"), colour("--kit-rival"))).toBeGreaterThanOrEqual(1.2);
  });

  it("checks a pair that fails, so the checks above can fail", () => {
    expect(worstContrast("--kit-ink-faint", "--kit-panel")).toBeLessThan(TEXT);
  });
});

describe("the panel shadow", () => {
  // The scenario check in e2e catches the two pixels a hard edge moved, but only in about one paint
  // in a hundred.
  it("is blurred in every layer, so its corners draw the same each time", () => {
    const layers = (TOKENS.get("--kit-shadow-panel") ?? "").split(/,\s*(?![^()]*\))/);
    const lengths = layers.map((layer) => layer.match(/calc\([\d.]+ \* var\(--u\)\)|\b0\b/g) ?? []);
    expect(layers.length).toBeGreaterThan(0);
    for (const [, y, blur] of lengths) {
      expect(y).toMatch(/^calc/);
      expect(blur).toMatch(/^calc/);
    }
  });
});

describe("the panels' layers", () => {
  // Two loads of a scenario only differ now and then without them, so the check in e2e may miss it.
  it.each([
    ["hud-panel", KIT],
    ["hud-chalkboard", KIT],
    ["hud-portrait", CAST],
    ["hud-timer-fill", HUD],
    ["hud-menu-resume", HUD],
  ])("draw .%s apart from the rest of the HUD", (name, css) => {
    const rule = css.match(new RegExp(`^\\.${name} \\{([^}]*)\\}`, "m"))?.[1];
    expect(rule).toMatch(/^\s*will-change: transform;$/m);
  });

  it("keep the light on the round gear's edge soft, which a layer of its own doesn't help", () => {
    const rule = HUD.match(/^\.hud-gear \{([^}]*)\}/m)?.[1];
    expect(rule).toMatch(/^\s*inset 0 1px 1px rgba/m);
  });

  it("keep the shop's many icons out of its panel's layer", () => {
    const rule = HUD.match(/^\.hud-trait svg,\n\.hud-set-head svg \{([^}]*)\}/m)?.[1];
    expect(rule).toMatch(/^\s*will-change: transform;$/m);
  });
});

describe("docs/art-direction.md", () => {
  it("documents every token of the kit", () => {
    expect(TOKENS.size).toBeGreaterThan(40);
    const missing = [...TOKENS.keys()].filter((token) => !DOC.includes(`\`${token}\``));
    expect(missing).toEqual([]);
  });

  it("documents every component of the kit", () => {
    const namesIn = (css: string): string[] =>
      [...css.matchAll(/^\.(hud-[a-z-]+)\s*[{,]/gm)].map((m) => m[1] ?? "");
    const components = namesIn(KIT);
    expect(components).toEqual(expect.arrayContaining(["hud-panel", "hud-chalk", "hud-key"]));
    // The cast's own: the framed portrait, the opponent's plate and what they say.
    const cast = ["hud-portrait", "hud-rival", "hud-banter", "hud-last-word"];
    expect(namesIn(CAST)).toEqual(expect.arrayContaining(cast));
    components.push(...cast);
    const missing = components.filter((name) => !DOC.includes(`\`.${name}\``));
    expect(missing).toEqual([]);
  });

  it("shows reference screenshots that exist and stay small", () => {
    const images = [...DOC.matchAll(/!\[[^\]]*\]\((art-direction\/[^)]+)\)/g)].map((m) => m[1]);
    expect(images.length).toBeGreaterThanOrEqual(7);
    for (const image of images) {
      const url = new URL(`../../docs/${image}`, import.meta.url);
      expect(existsSync(url), `${image} exists`).toBe(true);
      const png = readFileSync(url);
      expect(png.subarray(1, 4).toString("latin1"), `${image} is a PNG`).toBe("PNG");
      expect([png.readUInt32BE(16), png.readUInt32BE(20)], `${image} is 1280×720`).toEqual([
        1280, 720,
      ]);
      expect(statSync(url).size, `${image} is compressed`).toBeLessThan(400_000);
    }
  });
});

describe("the kit's fonts", () => {
  const faces = [...KIT.matchAll(/@font-face\s*\{([^}]+)\}/g)].map((m) => {
    const body = m[1] ?? "";
    return {
      family: /font-family:\s*"([^"]+)"/.exec(body)?.[1] ?? "",
      weight: /font-weight:\s*(\d+)/.exec(body)?.[1] ?? "",
      file: /url\("\.\/fonts\/([^"]+)"\)/.exec(body)?.[1] ?? "",
    };
  });

  it("ship with the game: every face is a file in src/ui/fonts, none from the network", () => {
    expect(faces.length).toBeGreaterThanOrEqual(3);
    expect(KIT).not.toMatch(/url\(\s*["']?(https?:)?\/\//);
    for (const face of faces) {
      expect(face.file, `${face.family} ${face.weight}`).toMatch(/\.woff2$/);
      expect(existsSync(new URL(`./fonts/${face.file}`, import.meta.url))).toBe(true);
    }
  });

  it("each have a row in docs/assets.md that names their own licence, shipped with the game", () => {
    const files = readdirSync(new URL("./fonts/", import.meta.url));
    expect(files.length).toBeGreaterThanOrEqual(faces.length);
    const named = new Set<string>();
    // Every file in the folder, whatever its format, so none ships without a licence.
    for (const file of files) {
      const rows = ASSETS.split("\n").filter((line) =>
        line.startsWith(`| \`src/ui/fonts/${file}\``),
      );
      expect(rows, `rows for ${file}`).toHaveLength(1);
      // Vite copies public/ next to the game, so the licence ships with the build.
      const licence = /`(public\/licenses\/fonts\/[^`]+)`/.exec(rows[0] ?? "")?.[1] ?? "";
      expect(licence, `the licence named for ${file}`).not.toBe("");
      expect(existsSync(new URL(`../../${licence}`, import.meta.url)), licence).toBe(true);
      const text = read(`../../${licence}`);
      expect(text).toContain("SIL OPEN FONT LICENSE");
      // The files are subsets, which may not carry a name the copyright line reserves.
      const [notice = ""] = text.split("SIL OPEN FONT LICENSE");
      expect(notice).not.toMatch(/reserved font name/i);
      // The licence is this font's: it opens with the copyright of the holder in the font's row.
      const author = rows[0]?.split("|")[3]?.trim() ?? "";
      const holder = /\((?:© \d{4} )?([^)]+)\)$/.exec(author)?.[1] ?? "";
      expect(holder, `the copyright holder in the row for ${file}`).not.toBe("");
      expect(notice, `${licence} is the licence of ${file}`).toMatch(
        new RegExp(`^Copyright \\d{4} ${holder.replaceAll(".", "\\.")}(?= \\(https| All Rights)`),
      );
      named.add(licence.replace("public/licenses/fonts/", ""));
    }
    // And no licence is left over from a font that is gone.
    expect(readdirSync(new URL("../../public/licenses/fonts/", import.meta.url)).sort()).toEqual(
      [...named].sort(),
    );
  });

  it("are all loaded up front, so no screen draws in a fallback font", () => {
    for (const face of faces) {
      expect(UI_FONTS).toContain(`${face.weight} 16px "${face.family}"`);
    }
    expect(UI_FONTS).toHaveLength(faces.length);
  });
});
