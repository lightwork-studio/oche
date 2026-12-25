import type { ContentDef, EffectDef, Trait } from "./schema";
import { NO_RING_FACTOR, NO_RING_SCALE } from "./upgrade-factories";

/**
 * The set traits: the themes the upgrades belong to (`ContentDef.traits`), and what owning enough
 * upgrades of one gives. Every upgrade counts once for each trait it has, whatever its level, and
 * the bonuses add up: with four upgrades of a trait both of its bonuses are in force. A full set
 * takes as many slots as its last bonus's `count`, so with the shop's four slots a full set fills the
 * case, and an upgrade with two traits lets a case hold two half sets and more.
 *
 * A bonus is an effect like any other, built from content of the kind `bonus` (`BONUS_CONTENT`), so
 * it takes its place in the pipeline by its priority. It is slotless: it follows from the upgrades
 * owned (`run/sets.ts`), so no save holds it.
 */
export interface TraitDef {
  readonly id: Trait;
  /** The name players see. */
  readonly name: string;
  /** What owning `count` upgrades of the trait gives, by count, lowest first. */
  readonly bonuses: readonly SetBonusDef[];
}

export interface SetBonusDef {
  readonly count: number;
  /** What it does, as players read it. */
  readonly description: string;
  readonly effect: EffectDef;
}

export const TRAIT_DEFS: readonly TraitDef[] = Object.freeze([
  {
    id: "treble",
    name: "Treble Club",
    bonuses: [
      {
        count: 2,
        description: "Your treble ring is 10% wider.",
        effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, treble: 1.1 } },
      },
      {
        count: 4,
        description: "Your trebles score 15% more.",
        effect: { type: "ring-score", numbers: { ...NO_RING_FACTOR, treble: 1.15 } },
      },
    ],
  },
  {
    id: "double",
    name: "Double Act",
    bonuses: [
      {
        count: 2,
        description: "Your double ring is 20% wider.",
        effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, double: 1.2 } },
      },
      {
        count: 4,
        description: "With 100 or less left, the aim sways 30% less.",
        effect: { type: "closing-steady", numbers: { upTo: 100, factor: 0.7 } },
      },
    ],
  },
  {
    id: "bull",
    name: "Bull Pen",
    bonuses: [
      {
        count: 2,
        description: "Your bull and your outer bull are 20% wider.",
        effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, bull: 1.2, outerBull: 1.2 } },
      },
      {
        count: 4,
        description: "Your outer bull scores 50% more.",
        effect: { type: "ring-score", numbers: { ...NO_RING_FACTOR, outerBull: 1.5 } },
      },
    ],
  },
  {
    id: "nerves",
    name: "Cool Heads",
    bonuses: [
      {
        count: 2,
        description: "The aim sways 15% less.",
        effect: { type: "sway-scale", numbers: { factor: 0.85 } },
      },
      {
        count: 4,
        description: "The aim drifts 35% slower.",
        effect: { type: "sway-pace", numbers: { factor: 0.65 } },
      },
    ],
  },
  {
    id: "gold",
    name: "The Kitty",
    bonuses: [
      {
        count: 2,
        description: "Each dart that pays gold pays 1 more.",
        effect: {
          type: "ring-gold",
          numbers: { single: 1, double: 1, treble: 1, outerBull: 1, bull: 1 },
        },
      },
      {
        count: 4,
        description: "Checkouts pay 50% more gold.",
        effect: { type: "gold-scale", numbers: { dart: 1, maximum: 1, checkout: 1.5 } },
      },
    ],
  },
  // For what comes after what: one dart of a visit setting up the next.
  {
    id: "band",
    name: "House Band",
    bonuses: [
      {
        count: 2,
        description: "The aim sways 20% less from the second dart of each visit on.",
        effect: { type: "later-darts-steady", numbers: { factor: 0.8 } },
      },
      {
        count: 4,
        description: "With more than 170 left, the last dart of each visit scores 30% more.",
        effect: { type: "last-dart-score", numbers: { above: 170, factor: 1.3 } },
      },
    ],
  },
]);

/** The upgrades of a trait that make a full set, with all its bonuses. */
export const FULL_SET = Math.max(...TRAIT_DEFS.flatMap((t) => t.bonuses.map((b) => b.count)));

/** The content ID of the bonus `trait` gives at `count` upgrades. */
export function bonusId(trait: Trait, count: number): string {
  return `${trait}-set-${count}`;
}

/** The set bonuses as content, so they are checked and built as everything else is. */
export const BONUS_CONTENT: readonly ContentDef[] = Object.freeze(
  TRAIT_DEFS.flatMap((trait) =>
    trait.bonuses.map(
      ({ count, description, effect }): ContentDef => ({
        id: bonusId(trait.id, count),
        kind: "bonus",
        name: trait.name,
        description,
        rarity: "common",
        tags: ["set"],
        effect,
      }),
    ),
  ),
);
