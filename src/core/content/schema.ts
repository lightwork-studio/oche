import type { Effect, EffectScope } from "../effects/effect";

/**
 * The content schema: upgrades, hazards and rule twists as data.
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

export const CONTENT_KINDS = Object.freeze(["upgrade", "hazard", "twist"] as const);
export type ContentKind = (typeof CONTENT_KINDS)[number];

export const RARITIES = Object.freeze(["common", "uncommon", "rare", "legendary"] as const);
export type Rarity = (typeof RARITIES)[number];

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
  /** Free labels for grouping and set bonuses, each in `ID_PATTERN` form, no repeats. */
  readonly tags: readonly string[];
  readonly effect: EffectDef;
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

/** Types a factory by the numbers it declares, so `create` sees exactly those names. */
export function defineFactory<const N extends string>(factory: EffectFactory<N>): EffectFactory {
  return factory;
}
