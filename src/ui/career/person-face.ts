import { firstNameKind } from "../../core/career/world/names";
import type { CountryCode, Person } from "../../core/career/world/types";
import type { Beard, Glasses, Hair, Look } from "../../core/content/cast";
import type { Lines, Mark, TourOutfit } from "../../core/content/tour-parts";
import { createRng } from "../../core/rng";
import { type Face, type HairColour, lookOf, SHIRTS, type Shirt, type Skin } from "./face";

/**
 * The faces of the tour. Everybody's comes from their ID, name, country and age, and is the same wherever
 * they are seen.
 *
 * - Their **ID** decides seven parts, so that no two people of a draw are alike (`featuresOf`).
 * - Their **ID and name** decide the rest: hair, beard, glasses, build and the small things. The first
 *   name says whether they are a man or a woman. Somebody with a name of their own can have any hair.
 * - Their **country** only shifts how likely each colour of skin and hair is, and nothing else. No
 *   feature belongs to a country, and every country has all kinds of people.
 * - Their **age** decides how far they are on their own way to grey hair, less hair, a beard and lines.
 *   Where that way leads is drawn once, so a person gets older without becoming another one.
 */

type Weights<T extends string> = Readonly<Partial<Record<T, number>>>;

/** Seven kinds of each of the seven parts that tell people apart. */
const FEATURES = {
  head: ["round", "long", "square", "wide", "pear", "pointed", "jaw"],
  nose: ["button", "long", "bulb", "hook", "broad", "snub", "straight"],
  eyes: ["dots", "open", "narrow", "sleepy", "hooded", "bright", "tired"],
  mouth: ["flat", "smile", "smirk", "wry", "grin", "laugh", "calm"],
  brows: ["level", "raised", "stern", "worried", "cocked", "bushy", "soft"],
  outfit: ["polo", "sash", "yoke", "halves", "pinstripe", "chevrons", "panels"],
  shirt: ["claret", "brass", "bottle", "navy", "sky", "plum", "slate"],
} as const satisfies {
  readonly outfit: readonly TourOutfit[];
  readonly shirt: readonly Shirt[];
} & {
  readonly [P in "head" | "nose" | "eyes" | "mouth" | "brows"]: readonly Face[P][];
};
type Feature = keyof typeof FEATURES;
type Features = { readonly [F in Feature]: (typeof FEATURES)[F][number] };

const KINDS = 7;
/** After so many IDs the features come round again. A world gives about 40 new ones a year. */
export const DIFFERENT_IDS = KINDS ** 4;

/**
 * The seven features of an ID. Its four digits to the base of seven are the coefficients of a polynomial,
 * and feature `x` is its value at `x`, all modulo seven. Two such polynomials meet in three places at the
 * most, so any two of `DIFFERENT_IDS` people in a row differ in at least four of their seven features.
 */
export function featuresOf(id: number): Features {
  // Spread out, so that neighbours in the list don't look like a family.
  const n = (id * 1234 + 567) % DIFFERENT_IDS;
  const digits = [0, 1, 2, 3].map((place) => Math.floor(n / KINDS ** place) % KINDS);
  const names = Object.keys(FEATURES) as Feature[];
  return Object.fromEntries(
    names.map((name, x) => {
      const value = digits.reduceRight((sum, digit) => (sum * x + digit) % KINDS, 0);
      return [name, FEATURES[name][value]];
    }),
  ) as unknown as Features;
}

/**
 * What some of the features are on some people. Each stands in for one that nobody else then has it for,
 * so two people who differ in a feature still do.
 */
const RARE = { eyes: ["open", "wide"], mouth: ["laugh", "gap"] } as const;
const WOMEN = {
  head: ["jaw", "heart"],
  nose: ["bulb", "dainty"],
  mouth: ["flat", "lips"],
  brows: ["bushy", "arched"],
} as const;

function womens(parts: Pick<Features, keyof typeof WOMEN>) {
  const of = <T extends string>(now: T, [from, to]: readonly [T, string]) =>
    now === from ? to : now;
  return {
    head: of(parts.head, WOMEN.head),
    nose: of(parts.nose, WOMEN.nose),
    mouth: of(parts.mouth, WOMEN.mouth),
    brows: of(parts.brows, WOMEN.brows),
  } as Pick<Face, keyof typeof WOMEN>;
}

/** How likely each skin and each colour of hair is, in groups of countries. Only ever a shift. */
interface Mix {
  readonly skin: Weights<Skin>;
  readonly hair: Weights<HairColour>;
}

const skins = (...w: readonly number[]): Weights<Skin> => {
  const [porcelain, fair, warm, olive, tan, bronze, brown, deep] = w;
  return { porcelain, fair, warm, olive, tan, bronze, brown, deep } as Weights<Skin>;
};
const hairs = (...w: readonly number[]): Weights<HairColour> => {
  const [black, dark, brown, chestnut, ginger, sandy, blond] = w;
  return { black, dark, brown, chestnut, ginger, sandy, blond } as Weights<HairColour>;
};

const ISLES: Mix = {
  skin: skins(5, 9, 4, 1, 0.8, 0.8, 1.2, 1.2),
  hair: hairs(2, 5, 6, 3, 1.5, 3, 2),
};
const WEST: Mix = {
  skin: skins(4, 8, 5, 1.4, 1, 0.8, 1, 1),
  hair: hairs(2, 5, 6, 2.5, 0.7, 3.5, 3),
};
const NORTH: Mix = {
  skin: skins(6, 9, 4, 0.8, 0.6, 0.5, 0.7, 0.7),
  hair: hairs(1.5, 3, 5, 2, 0.8, 5, 5),
};
const SOUTH: Mix = {
  skin: skins(1.5, 5, 6, 5, 2.5, 0.8, 0.8, 0.8),
  hair: hairs(4, 7, 5, 2, 0.4, 1, 0.8),
};
const EAST: Mix = {
  skin: skins(4, 8, 6, 2, 0.8, 0.4, 0.4, 0.4),
  hair: hairs(2, 5, 6, 2.5, 0.6, 3, 2.5),
};
const AMERICAS: Mix = {
  skin: skins(3, 6, 5, 2.5, 2, 1.8, 2.2, 2),
  hair: hairs(3, 5, 5, 2.5, 0.8, 2, 2),
};
const FAR_EAST: Mix = {
  skin: skins(3, 5, 6, 4, 1.5, 0.4, 0.2, 0.2),
  hair: hairs(9, 5, 1, 0.4, 0, 0.2, 0.2),
};

const MIXES: Readonly<Record<string, Mix>> = {
  ENG: ISLES,
  SCO: ISLES,
  WAL: ISLES,
  IRL: ISLES,
  NIR: ISLES,
  SWE: NORTH,
  DEN: NORTH,
  NOR: NORTH,
  FIN: NORTH,
  ESP: SOUTH,
  POR: SOUTH,
  ITA: SOUTH,
  POL: EAST,
  CZE: EAST,
  CRO: EAST,
  HUN: EAST,
  USA: AMERICAS,
  CAN: AMERICAS,
  BRA: { skin: skins(1, 3, 4, 4, 4, 3, 3, 2), hair: hairs(6, 6, 4, 1.5, 0.3, 0.8, 0.8) },
  JPN: FAR_EAST,
  CHN: FAR_EAST,
  HKG: FAR_EAST,
  PHI: { skin: skins(0.4, 1.5, 4, 5, 5, 3, 0.8, 0.3), hair: hairs(9, 5, 1, 0.3, 0, 0.1, 0.1) },
  IND: { skin: skins(0.2, 1, 2, 3.5, 5, 5, 4, 1.5), hair: hairs(10, 4, 0.8, 0.2, 0, 0, 0) },
  AUS: { skin: skins(3, 8, 6, 2, 1.5, 1.2, 1, 0.7), hair: hairs(2, 4, 5, 2.5, 1, 3.5, 3) },
  NZL: { skin: skins(3, 7, 5, 2, 2, 2.2, 1.2, 0.5), hair: hairs(3, 5, 5, 2.5, 0.9, 2.5, 2) },
  RSA: { skin: skins(1.5, 5, 4, 1.5, 1.5, 2, 4, 5), hair: hairs(4, 5, 5, 2, 0.6, 2.5, 2) },
};

export const mixOf = (country: CountryCode): Mix => MIXES[country] ?? WEST;

/** Which of `weights` the number `at` from 0 to 1 falls on. */
function weighed<T extends string>(weights: Weights<T>, at: number): T {
  const all = Object.entries(weights) as [T, number][];
  let left = at * all.reduce((sum, [, weight]) => sum + weight, 0);
  for (const [name, weight] of all) {
    left -= weight;
    if (left < 0) return name;
  }
  return (all.at(-1) as [T, number])[0];
}

const DARK: readonly Skin[] = ["bronze", "brown", "deep"];
const PALE: readonly Skin[] = ["porcelain", "fair"];

const HAIR: Weights<Hair> = {
  crop: 4,
  buzz: 3,
  parted: 4,
  fringe: 3,
  spikes: 2,
  fade: 4,
  swept: 3,
  quiff: 2.5,
  mop: 1.5,
  curls: 0.7,
  wavy: 1.5,
  mullet: 1,
  topknot: 0.8,
  lank: 0.6,
  bun: 0.3,
  afro: 0.3,
};
/** Dark skin goes with close curls more often than not. */
const CLOSE_HAIR: Weights<Hair> = {
  ...HAIR,
  buzz: 6,
  fade: 6,
  afro: 6,
  curls: 2,
  fringe: 0.6,
  spikes: 0.6,
  parted: 1.5,
  lank: 0.2,
  mullet: 0.3,
};
const WOMENS_HAIR: Weights<Hair> = {
  bob: 3,
  ponytail: 4,
  long: 4,
  shoulder: 4,
  pixie: 3,
  bun: 2,
  braid: 1.5,
  fringe: 1,
  curls: 1,
  lank: 1,
  topknot: 0.6,
};
const WOMENS_CLOSE_HAIR: Weights<Hair> = {
  afro: 4,
  braid: 3,
  bun: 3,
  curls: 3,
  buzz: 1.5,
  topknot: 2,
  ponytail: 2,
  shoulder: 1.5,
  bob: 1.5,
};
const HAIR_OF = {
  man: { light: HAIR, dark: CLOSE_HAIR },
  woman: { light: WOMENS_HAIR, dark: WOMENS_CLOSE_HAIR },
  either: {
    light: { ...HAIR, ...WOMENS_HAIR },
    dark: { ...CLOSE_HAIR, ...WOMENS_CLOSE_HAIR },
  },
} as const;
/** What is left when it has gone. */
const GONE: Weights<Hair> = { sides: 3, bald: 4, buzz: 1 };

const BEARDS: Weights<Beard> = {
  stubble: 5,
  trim: 4,
  goatee: 2.5,
  full: 2.5,
  walrus: 1.4,
  strap: 1,
  pencil: 0.8,
  wisp: 0.4,
  great: 0.3,
};
/** What somebody in their early twenties can grow. */
const EARLY_BEARDS: readonly Beard[] = ["stubble", "trim", "goatee", "strap", "pencil"];

const GLASSES: Weights<Glasses> = { square: 4, thin: 4, round: 2, "half-moon": 1 };

export interface PersonFace {
  readonly face: Face;
  readonly shirt: Shirt;
  readonly outfit: TourOutfit;
  readonly lines: Lines | null;
  readonly marks: readonly Mark[];
}

export type Somebody = Pick<Person, "id" | "first" | "last" | "country" | "age">;

export function faceOfPerson({ id, first, last, country, age }: Somebody): PersonFace {
  // Each thing has a stream of its own, so that one more of them changes none of the others.
  const draw = (what: string) => createRng(`face:${id}:${last}:${what}`);
  const kind = firstNameKind(first) ?? "either";
  const woman = kind === "woman";
  const { outfit, shirt, ...parts } = featuresOf(id);
  const odd = draw("odd");
  const [stares, gapped] = [odd.next() < 0.35, odd.next() < 0.35];
  const features = {
    ...parts,
    ...(stares && parts.eyes === RARE.eyes[0] ? { eyes: RARE.eyes[1] } : {}),
    ...(gapped && parts.mouth === RARE.mouth[0] ? { mouth: RARE.mouth[1] } : {}),
    ...(woman ? womens(parts) : {}),
  };
  const mix = mixOf(country);
  const skin = weighed(mix.skin, draw("skin").next());
  const dark = DARK.includes(skin);

  const locks = draw("hair");
  const young = weighed<Hair>(HAIR_OF[kind][dark ? "dark" : "light"], locks.next());
  const thins = locks.next() < 0.55 && !woman;
  const thinAt = locks.int(26, 58);
  const goneAt = thinAt + locks.int(6, 16);
  const gone = weighed(GONE, locks.next());
  const hair = !thins || age < thinAt ? young : age < goneAt ? "receding" : gone;

  const tint = draw("colour");
  const own = weighed(
    dark ? { black: 7, dark: 3 } : skin === "tan" ? { black: 5, dark: 4, brown: 2 } : mix.hair,
    tint.next(),
  );
  const steelAt = tint.int(36, 52);
  const greyAt = steelAt + tint.int(5, 11);
  const whiteAt = greyAt + tint.int(8, 18);
  const hairColour: HairColour =
    age >= whiteAt ? "white" : age >= greyAt ? "grey" : age >= steelAt ? "steel" : own;

  const chin = draw("beard");
  const grows = chin.next() < 0.56 && !woman;
  const later = weighed(BEARDS, chin.next());
  const firstAt = chin.int(18, 24);
  const beard =
    !grows || age < firstAt
      ? "none"
      : age < 22
        ? "stubble"
        : age < 28 && !EARLY_BEARDS.includes(later)
          ? "stubble"
          : later;

  const sight = draw("glasses");
  const always = sight.next() < 0.14;
  const needsAt = sight.next() < 0.4 ? sight.int(42, 64) : Number.POSITIVE_INFINITY;
  const pair = weighed(GLASSES, sight.next());
  const glasses =
    !always && age < needsAt ? "none" : pair === "half-moon" && age < 50 ? "thin" : pair;

  const years = draw("lines");
  const fewAt = years.int(36, 46);
  const manyAt = years.int(53, 63);

  const small = draw("marks");
  const freckled = small.next() < (own === "ginger" ? 0.6 : PALE.includes(skin) ? 0.16 : 0.03);
  const ring = small.next() < (woman ? 0.45 : 0.08);
  const mole = small.next() < 0.07;

  return {
    face: {
      ...features,
      build: weighed(
        woman ? { slim: 6, broad: 1, stout: 2 } : { slim: 4, broad: 4, stout: 3 },
        draw("build").next(),
      ),
      skin,
      hair,
      hairColour,
      beard,
      glasses,
    },
    shirt,
    outfit,
    lines: age >= manyAt ? "many" : age >= fewAt ? "few" : null,
    marks: [
      ...(woman ? (["lashes"] as const) : []),
      ...(freckled ? (["freckles"] as const) : []),
      ...(ring ? (["earring"] as const) : []),
      ...(mole ? (["mole"] as const) : []),
    ],
  };
}

/** How anybody on the tour looks: always the same for the same person at the same age. */
export function lookOfPerson(person: Somebody): Look {
  const { face, shirt, outfit, lines, marks } = faceOfPerson(person);
  const { colour, trim } = SHIRTS[shirt];
  return {
    ...lookOf(face, person.country, colour),
    ...(lines === null ? {} : { lines }),
    ...(marks.length === 0 ? {} : { marks }),
    outfit: { style: outfit, colour, trim },
  };
}
