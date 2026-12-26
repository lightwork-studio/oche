import type { PlayerLook } from "../../core/career/types";
import type {
  Backdrop,
  Beard,
  Brows,
  Build,
  Eyes,
  Glasses,
  Hair,
  Head,
  Look,
  Mouth,
  Nose,
} from "../../core/content/cast";
import { createRng, type Rng } from "../../core/rng";

/**
 * Faces for the career, put together from the parts the cast's portraits use (`portrait.ts`). A `Face`
 * is one choice for each part, by name. The career saves it as a text (`faceText`), and any other text
 * gives a face as well (`faceFrom`), so parts can be added and taken away.
 */
export interface Face {
  readonly head: Head;
  readonly build: Build;
  readonly skin: Skin;
  readonly hair: Hair;
  readonly hairColour: HairColour;
  readonly brows: Brows;
  readonly eyes: Eyes;
  readonly nose: Nose;
  readonly mouth: Mouth;
  readonly beard: Beard | "none";
  readonly glasses: Glasses | "none";
}

/** Each part's choices, with what the page that makes a player calls them. */
export const HEADS = {
  round: "Round",
  long: "Long",
  square: "Square",
  wide: "Wide",
  pear: "Pear",
  pointed: "Pointed",
  jaw: "Strong jaw",
  heart: "Heart",
} as const satisfies Record<Head, string>;

export const BUILDS = {
  slim: "Slim",
  broad: "Broad",
  stout: "Stout",
} as const satisfies Record<Build, string>;

export const HAIRS = {
  crop: "Cropped",
  swept: "Swept back",
  quiff: "Quiff",
  mop: "Unruly",
  curls: "Curls",
  lank: "Long",
  bob: "Bob",
  bun: "Bun",
  braid: "Braid",
  beehive: "Beehive",
  buzz: "Clippered",
  parted: "Side parting",
  fringe: "Fringe",
  spikes: "Spikes",
  fade: "Short sides",
  afro: "Afro",
  mullet: "Mullet",
  wavy: "Wavy",
  topknot: "Topknot",
  receding: "Receding",
  ponytail: "Ponytail",
  pixie: "Pixie",
  long: "Over the shoulders",
  shoulder: "Waves",
  sides: "Sides only",
  bald: "None",
} as const satisfies Record<Hair, string>;

export const BROWS = {
  level: "Level",
  raised: "Raised",
  stern: "Stern",
  worried: "Worried",
  cocked: "Cocked",
  bushy: "Bushy",
  soft: "Soft",
  arched: "Arched",
} as const satisfies Record<Brows, string>;

/** Without the closed ones and the wink, which nobody has all day. */
export const EYES = {
  dots: "Plain",
  wide: "Wide",
  narrow: "Narrow",
  sleepy: "Sleepy",
  hooded: "Hooded",
  bright: "Bright",
  tired: "Tired",
  open: "Open",
} as const satisfies Partial<Record<Eyes, string>>;

export const NOSES = {
  button: "Button",
  long: "Long",
  bulb: "Round",
  hook: "Hooked",
  broad: "Broad",
  snub: "Snub",
  straight: "Straight",
  dainty: "Small",
} as const satisfies Record<Nose, string>;

export const MOUTHS = {
  flat: "Straight",
  smile: "Smile",
  smirk: "Smirk",
  wry: "Wry",
  grin: "Grin",
  gap: "Gap tooth",
  beam: "Beaming",
  hush: "Whistling",
  calm: "Calm",
  laugh: "Laughing",
  lips: "Full lips",
  dimples: "Dimples",
  chuckle: "Chuckle",
} as const satisfies Record<Mouth, string>;

export const BEARDS = {
  none: "None",
  trim: "Trimmed",
  full: "Full",
  walrus: "Moustache",
  great: "Great",
  wisp: "Wisp",
  stubble: "Stubble",
  goatee: "Goatee",
  strap: "Along the jaw",
  pencil: "Thin moustache",
} as const satisfies Record<Beard | "none", string>;

export const GLASSES = {
  none: "None",
  round: "Round",
  "half-moon": "Half-moon",
  square: "Square",
  thin: "Thin",
} as const satisfies Record<Glasses | "none", string>;

/** Skin, and the same in shadow. The darkest have a light for what is drawn on them (`Look.glow`). */
export const SKINS = {
  porcelain: { name: "Porcelain", skin: "#f4d0b8", shade: "#d8a98d" },
  fair: { name: "Fair", skin: "#f0c4a0", shade: "#d09c76" },
  warm: { name: "Warm", skin: "#e0a988", shade: "#c28766" },
  olive: { name: "Olive", skin: "#d9a47c", shade: "#bb845d" },
  tan: { name: "Tan", skin: "#c98f63", shade: "#a97148" },
  bronze: { name: "Bronze", skin: "#a86a45", shade: "#8a5233" },
  brown: { name: "Brown", skin: "#8a5a3c", shade: "#6f452c", glow: "#a06d4a" },
  deep: { name: "Deep", skin: "#653f2c", shade: "#4c2c1e", glow: "#875a42" },
} as const;
export type Skin = keyof typeof SKINS;
export const DARK_SKINS: readonly Skin[] = ["bronze", "brown", "deep"];

/**
 * What isn't dealt to dark skin, and what is instead: staring white eyes, a wide grin, gapped teeth and red
 * lips on it are how faces were drawn to make fun of people. An ordinary friendly smile with white teeth
 * stays. Whoever makes their own player still has every part.
 */
export function withoutCaricature<T extends Pick<Face, "eyes" | "nose" | "mouth">>(
  face: T,
  skin: Skin,
): T {
  // The eyes stare already on a tan.
  const eyes =
    face.eyes === "wide" && (skin === "tan" || DARK_SKINS.includes(skin)) ? "open" : face.eyes;
  if (!DARK_SKINS.includes(skin)) return { ...face, eyes };
  const dealt = NOT_ON_DARK_SKIN[face.mouth] ?? face.mouth;
  const mouth = dealt === "laugh" && WIDE_NOSES.includes(face.nose) ? "chuckle" : dealt;
  return { ...face, eyes, mouth };
}
/** With these not even a few teeth. */
const WIDE_NOSES: readonly Nose[] = ["broad", "bulb"];
const NOT_ON_DARK_SKIN: Readonly<Partial<Record<Mouth, Mouth>>> = {
  grin: "dimples",
  gap: "laugh",
  beam: "laugh",
  lips: "flat",
  hush: "calm",
};

export const HAIR_COLOURS = {
  black: { name: "Black", colour: "#241914" },
  dark: { name: "Dark brown", colour: "#35211a" },
  brown: { name: "Brown", colour: "#4a2c1b" },
  chestnut: { name: "Chestnut", colour: "#8a4526" },
  ginger: { name: "Ginger", colour: "#c4672c" },
  sandy: { name: "Sandy", colour: "#a98148" },
  blond: { name: "Blond", colour: "#e2c46b" },
  steel: { name: "Going grey", colour: "#5f5a55" },
  grey: { name: "Grey", colour: "#8d969c" },
  white: { name: "White", colour: "#dcd8d2" },
} as const;
export type HairColour = keyof typeof HAIR_COLOURS;

/** The shirt, and the trim on it. */
export const SHIRTS = {
  claret: { name: "Claret", colour: "#8f2f36", trim: "#f3e4c4" },
  brass: { name: "Brass", colour: "#d49a35", trim: "#2b1d12" },
  bottle: { name: "Bottle green", colour: "#2f6b56", trim: "#f3e4c4" },
  navy: { name: "Navy", colour: "#28455e", trim: "#e8ae47" },
  sky: { name: "Sky", colour: "#6d9fc4", trim: "#fbf6ea" },
  plum: { name: "Plum", colour: "#6a4170", trim: "#e9d6ec" },
  slate: { name: "Slate", colour: "#4b5552", trim: "#e8ae47" },
  cream: { name: "Cream", colour: "#ded0ac", trim: "#8f2f36" },
} as const;
export type Shirt = keyof typeof SHIRTS;

const keys = <T extends object>(of: T): readonly (keyof T)[] => Object.keys(of) as (keyof T)[];

const BACKDROPS: readonly { pattern: Backdrop; colour: string; mark: string }[] = [
  { pattern: "rays", colour: "#c98a3c", mark: "#dba457" },
  { pattern: "dots", colour: "#2f6b56", mark: "#3f8069" },
  { pattern: "stripes", colour: "#7a3b32", mark: "#8d4a3f" },
  { pattern: "waves", colour: "#35556d", mark: "#456a85" },
  { pattern: "peaks", colour: "#7d8f8a", mark: "#93a49f" },
  { pattern: "dots", colour: "#b08a4a", mark: "#c39d5d" },
];

/** What the portrait draws, with a shirt of `colour`. The backdrop is their country's colour, as far as a card has one. */
export function lookOf(face: Face, country: string, colour: string): Look {
  const skin = SKINS[face.skin];
  const hair = HAIR_COLOURS[face.hairColour].colour;
  const shirt = Object.values(SHIRTS).find((s) => s.colour === colour);
  const at = [...country].reduce((sum, letter) => sum + letter.charCodeAt(0), 0);
  const backdrop = BACKDROPS[at % BACKDROPS.length] ?? {
    pattern: "rays",
    colour: "#c98a3c",
    mark: "#dba457",
  };
  return {
    backdrop,
    build: face.build,
    head: face.head,
    skin: skin.skin,
    shade: skin.shade,
    ...("glow" in skin ? { glow: skin.glow } : {}),
    hair: { style: face.hair, colour: hair },
    brows: face.brows,
    eyes: face.eyes,
    nose: face.nose,
    mouth: face.mouth,
    fitted: true,
    ...(face.beard === "none" ? {} : { beard: { style: face.beard, colour: hair } }),
    ...(face.glasses === "none" ? {} : { glasses: face.glasses }),
    outfit: { style: "bowling", colour, trim: shirt?.trim ?? "#f3e4c4" },
  };
}

const GREY = ["steel", "grey", "white"] as const satisfies readonly HairColour[];
const YOUNG_COLOURS = keys(HAIR_COLOURS).filter(
  (c) => !(GREY as readonly HairColour[]).includes(c),
);
const FULL_HAIR = keys(HAIRS).filter((h) => !["sides", "bald", "receding", "beehive"].includes(h));
const SHORT_HAIR: readonly Hair[] = [
  "crop",
  "swept",
  "quiff",
  "mop",
  "buzz",
  "parted",
  "fringe",
  "spikes",
  "fade",
];

/**
 * A face at random that goes with `age`. When somebody goes grey, or loses their hair, is drawn with the
 * rest of the face, so the same person gets older without becoming another one.
 */
export function anyFace(rng: Rng, age: number): Face {
  const one = <T>(from: readonly T[]): T => from[rng.int(0, from.length - 1)] as T;
  const young = one(FULL_HAIR);
  const short = SHORT_HAIR.includes(young);
  const colour = one(YOUNG_COLOURS);
  const [greyAt, whiteAfter] = [rng.int(36, 62), rng.int(8, 20)];
  const thinAt = rng.int(30, 80);
  const gone: Hair = rng.next() < 0.5 ? "sides" : "bald";
  const beard = rng.next() < 0.45 ? one(keys(BEARDS)) : "none";
  const glasses = rng.next() < 0.2 ? one(keys(GLASSES)) : "none";
  const thin = short && age >= thinAt;
  const face: Face = {
    head: one(keys(HEADS)),
    build: one(keys(BUILDS)),
    skin: one(keys(SKINS)),
    hair: thin ? gone : young,
    hairColour: age >= greyAt + whiteAfter ? "white" : age >= greyAt ? "grey" : colour,
    brows: one(keys(BROWS)),
    eyes: one(keys(EYES)),
    nose: one(keys(NOSES)),
    mouth: one(keys(MOUTHS)),
    // Beards go with the short styles, so the parts don't fight over the face, and the young ones are short.
    beard: !short || beard === "none" ? "none" : age >= 28 ? beard : age >= 20 ? "trim" : "none",
    glasses: glasses === "half-moon" && age < 45 ? "round" : glasses,
  };
  return withoutCaricature(face, face.skin);
}

/** The parts of a face, in the order `faceText` writes them. */
const PARTS = {
  head: HEADS,
  build: BUILDS,
  skin: SKINS,
  hair: HAIRS,
  hairColour: HAIR_COLOURS,
  brows: BROWS,
  eyes: EYES,
  nose: NOSES,
  mouth: MOUTHS,
  beard: BEARDS,
  glasses: GLASSES,
} as const satisfies Record<keyof Face, object>;

/** A face as the career saves it: `head=round build=slim ...`. */
export function faceText(face: Face): string {
  return keys(PARTS)
    .map((part) => `${part}=${face[part]}`)
    .join(" ");
}

/** The face of any text: the one it spells out, or for any other text always the same one at that age. */
export function faceFrom(text: string, age = 30): Face {
  const said = new Map(
    text.split(" ").map((word) => {
      const [part = "", value = ""] = word.split("=");
      return [part, value] as const;
    }),
  );
  const face = anyFace(createRng(`face:${text}`), age);
  return Object.fromEntries(
    keys(PARTS).map((part) => {
      const value = said.get(part);
      return [part, value !== undefined && Object.hasOwn(PARTS[part], value) ? value : face[part]];
    }),
  ) as unknown as Face;
}

/** How the player looks. */
export function lookOfPlayer(look: PlayerLook, country: string): Look {
  return lookOf(faceFrom(look.face), country, look.shirt);
}
