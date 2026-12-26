import type { Effect, EffectScope } from "../effects/effect";

/**
 * The content schema: upgrades, hazards, rule twists, set bonuses and the opponents'
 * habits, strengths and house rules (`content/quirks.ts`) as data.
 *
 * Every piece of content is a `ContentDef`: what players see (name, description, rarity, tags)
 * plus an `EffectDef`, which names an effect factory by `type` and gives it its numbers. Factories
 * are code (`EffectFactory`): each one declares the numbers it takes, with their ranges, and
 * builds the `Effect` from them. So content stays plain data (TypeScript objects or JSON) that can
 * be checked before the game uses it, and one factory serves many pieces of content: "treble ring
 * ×1.2" and "treble ring ×1.5" are the same factory with different numbers.
 *
 * `loadContent` (`registry.ts`) checks a content set when it loads, and reports every problem.
 */

export const CONTENT_KINDS = Object.freeze([
  "upgrade",
  "hazard",
  "twist",
  "bonus",
  "habit",
  "strength",
  "rule",
] as const);
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const RARITIES = Object.freeze(["common", "uncommon", "rare", "legendary"] as const);
export type Rarity = (typeof RARITIES)[number];

/**
 * The set traits: the themes upgrades belong to. Owning enough upgrades of one trait gives its set
 * bonuses (`content/traits.ts`).
 */
export const TRAITS = Object.freeze([
  "treble",
  "double",
  "bull",
  "nerves",
  "gold",
  "band",
] as const);
export type Trait = (typeof TRAITS)[number];

/** The most levels one piece of content may have, the first included. */
export const MAX_LEVELS = 9;

/** IDs are lower-case words joined by hyphens, such as `wide-lane`. */
export const ID_PATTERN = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export interface ContentDef {
  /** Unique across the whole content set, in `ID_PATTERN` form. Saves refer to content by it. */
  readonly id: string;
  readonly kind: ContentKind;
  /** The name players see. */
  readonly name: string;
  /** One or two sentences on what it does, as players read it. */
  readonly description: string;
  /** How rare it is in the shop and in rolls. */
  readonly rarity: Rarity;
  /** Free labels for grouping, each in `ID_PATTERN` form, no repeats. */
  readonly tags: readonly string[];
  /** The set traits it counts towards, no repeats. None when left out. */
  readonly traits?: readonly Trait[];
  /** What it does, at its first level. */
  readonly effect: EffectDef;
  /**
   * The levels above the first, in order: buying the content again raises it to the next. Left out
   * for content with one level.
   */
  readonly levels?: readonly LevelDef[];
}

/** One level above the first. */
export interface LevelDef {
  /** What it does at this level, as players read it, in place of the content's description. */
  readonly description: string;
  /** The effect's numbers that are different at this level from the first level's. */
  readonly numbers: Readonly<Record<string, number>>;
}

export interface EffectDef {
  /** The `type` of the factory that builds the effect. */
  readonly type: string;
  /** Overrides the factory's priority. */
  readonly priority?: number;
  /** Overrides the factory's scope. */
  readonly scope?: EffectScope;
  /** A value for every number the factory declares, and nothing else. */
  readonly numbers: Readonly<Record<string, number>>;
  /**
   * For a hazard, how hard it hits the player: the share of its level they feel, from 0 (nothing)
   * to 1, which is also what leaving it out means. The rival always feels all of it
   * (`content/hazards.ts`). It isn't one of the `numbers`, so a saved leg goes on whatever it is.
   */
  readonly strength?: number;
}

/** The allowed values of one number: finite, from `min` to `max`, whole when `integer`. */
export interface NumberSpec {
  readonly min: number;
  readonly max: number;
  readonly integer?: boolean;
}

/** What a factory gets to build one effect. */
export interface EffectArgs<N extends string = string> {
  /** The effect's ID: the content ID, or an instance ID when the same content is active twice. */
  readonly id: string;
  readonly priority: number;
  readonly scope: EffectScope;
  readonly numbers: Readonly<Record<N, number>>;
  /** `EffectDef.strength`: 1 when left out. Only the hazards' factories read it. */
  readonly strength?: number;
}

/** Builds effects of one kind from content numbers. */
export interface EffectFactory<N extends string = string> {
  /** Unique among the factories. Content names it in `EffectDef.type`. */
  readonly type: string;
  /** The priority its effects get unless the content overrides it. */
  readonly priority: number;
  /** The scope its effects get unless the content overrides it. */
  readonly scope: EffectScope;
  /** Every number it takes, with its range. */
  readonly numbers: Readonly<Record<N, NumberSpec>>;
  create(args: EffectArgs<N>): Effect;
}

/** The highest level `def` has: 1 for content without levels. */
export function maxLevel(def: ContentDef): number {
  return 1 + (def.levels?.length ?? 0);
}

/**
 * What `def` does at `level`, from 1: how players read it, and the numbers that differ from the
 * first level's. Throws a `RangeError` for a level it doesn't have.
 */
export function levelOf(def: ContentDef, level: number): LevelDef {
  if (level === 1) return { description: def.description, numbers: {} };
  const found = def.levels?.[level - 2];
  if (found === undefined) throw new RangeError(`${def.id} has no level ${level}`);
  return found;
}

/** Types a factory by the numbers it declares, so `create` sees exactly those names. */
export function defineFactory<const N extends string>(factory: EffectFactory<N>): EffectFactory {
  return factory;
}
