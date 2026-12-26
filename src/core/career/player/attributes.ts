import { readNumber, readObject } from "../../plain";

/**
 * What a career player is made of: six attributes from 0 to 99. They set the numbers of the throw
 * (`hand.ts`) and nothing else. A fraction is fine: training adds up in fractions, and the hand
 * follows them.
 */
export const ATTRIBUTES = [
  "steadiness",
  "rhythm",
  "grouping",
  "breath",
  "finishing",
  "nerve",
] as const;

export type Attribute = (typeof ATTRIBUTES)[number];
export type Attributes = Readonly<Record<Attribute, number>>;

export const MIN_ATTRIBUTE = 0;
export const MAX_ATTRIBUTE = 99;

/** What each attribute is called and what it does, for the screens. */
export const ATTRIBUTE_TEXTS: Readonly<
  Record<Attribute, { readonly name: string; readonly effect: string }>
> = Object.freeze({
  steadiness: { name: "Steadiness", effect: "How far your hand sways." },
  rhythm: { name: "Rhythm", effect: "How fast it sways." },
  grouping: {
    name: "Grouping",
    effect:
      "How little your darts scatter. Those that land close find the bed a little more often.",
  },
  breath: { name: "Breath", effect: "How long you can hold it, and how much it calms your hand." },
  finishing: { name: "Finishing", effect: "How calm your hand stays with a dart to win the leg." },
  nerve: {
    name: "Nerve",
    effect: "How little a deciding leg, a match dart or a crowd gets to you.",
  },
});

/**
 * How much each counts towards the overall: about as much as it is worth to the test bots (`HAND_TABLE`
 * in `hand.ts`).
 */
export const OVERALL_WEIGHTS: Attributes = Object.freeze({
  steadiness: 0.35,
  rhythm: 0.1,
  grouping: 0.2,
  breath: 0.15,
  finishing: 0.1,
  nerve: 0.1,
});

/** Every attribute at `value`. */
export function evenAttributes(value: number): Attributes {
  return attributesOf(() => value);
}

/** Attributes made one by one, each kept from 0 to 99. */
export function attributesOf(value: (attribute: Attribute) => number): Attributes {
  const of = (a: Attribute): number => {
    const v = value(a);
    if (!Number.isFinite(v)) throw new RangeError(`${a} must be a finite number: ${v}`);
    return Math.min(MAX_ATTRIBUTE, Math.max(MIN_ATTRIBUTE, v));
  };
  return {
    steadiness: of("steadiness"),
    rhythm: of("rhythm"),
    grouping: of("grouping"),
    breath: of("breath"),
    finishing: of("finishing"),
    nerve: of("nerve"),
  };
}

/**
 * The hand a career starts with: 18 years old, a few years of pub darts, and a lot of sway. An average
 * player wins about a third of the first ten matches with it on semi-pro, and somebody weaker about a
 * fifth of them on amateur.
 */
export const STARTING_ATTRIBUTES: Attributes = Object.freeze({
  steadiness: 25,
  rhythm: 30,
  grouping: 15,
  breath: 20,
  finishing: 15,
  nerve: 30,
});

/** The weighted mean of the six, from 0 to 99, not rounded. */
export function overallOf(attributes: Attributes): number {
  return ATTRIBUTES.reduce((sum, a) => sum + attributes[a] * OVERALL_WEIGHTS[a], 0);
}

/** Reads attributes from a save. */
export function readAttributes(value: unknown, path: string): Attributes {
  const o = readObject(value, path, ATTRIBUTES);
  return attributesOf((a) =>
    readNumber(o[a], `${path}.${a}`, { min: MIN_ATTRIBUTE, max: MAX_ATTRIBUTE }),
  );
}
