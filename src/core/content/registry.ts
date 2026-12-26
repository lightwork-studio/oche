import { type Effect, freezeState } from "../effects/effect";
import { createPipeline } from "../effects/pipeline";
import {
  CONTENT_KINDS,
  type ContentDef,
  type ContentKind,
  type EffectFactory,
  ID_PATTERN,
  levelOf,
  MAX_LEVELS,
  maxLevel,
  type NumberSpec,
  RARITIES,
  TRAITS,
} from "./schema";

/**
 * A loaded, checked content set: look content up by ID or kind, and build its effects.
 *
 * `loadContent` checks everything up front, so a mistake in the data fails when the game loads,
 * with a message that says where, and never halfway through a run:
 * - the shape: every field present with the right type, and no unknown fields (a typo such as
 *   `rarty` is an error, not a silent default),
 * - unique IDs, in `ID_PATTERN` form, and a known kind and rarity,
 * - known references: the effect's factory exists, and its numbers are exactly the ones that
 *   factory declares,
 * - valid numbers: every number finite and in its declared range, whole where it must be, and the
 *   priority finite,
 * - known traits, and levels that each say what they do and change numbers the factory takes,
 * - that every factory builds its effect from the content, at every level, without an error.
 *
 * All problems are collected and thrown together as one `ContentError`.
 */
export interface ContentRegistry {
  /** Every piece of content, in the order it was given. */
  readonly all: readonly ContentDef[];
  /** The content with `id`. Throws a `RangeError` for an unknown ID. */
  get(id: string): ContentDef;
  has(id: string): boolean;
  /** The content of one kind, in the order it was given. */
  ofKind(kind: ContentKind): readonly ContentDef[];
  /**
   * Builds the effect of the content with `id`. `instanceId` gives the effect its own ID when the
   * same content is active more than once; it defaults to the content ID. `numbers` replaces some
   * of the content's numbers, such as the cap a venue puts on a hazard, and is checked as the
   * content's are: a number the factory doesn't take, or one out of its range, throws a
   * `RangeError`. `strength` replaces the content's own (`EffectDef.strength`), for a player whom a
   * hazard hits less hard.
   */
  createEffect(
    id: string,
    instanceId?: string,
    numbers?: Readonly<Record<string, number>>,
    strength?: number,
  ): Effect;
}

/** Content that failed its checks. `problems` lists each one, and the message lists them all. */
export class ContentError extends Error {
  readonly problems: readonly string[];

  constructor(problems: readonly string[]) {
    super(`content has ${problems.length} problem(s):\n- ${problems.join("\n- ")}`);
    this.name = "ContentError";
    this.problems = problems;
  }
}

const CONTENT_FIELDS = new Set([
  "id",
  "kind",
  "name",
  "description",
  "rarity",
  "tags",
  "traits",
  "effect",
  "levels",
]);
const LEVEL_FIELDS = new Set(["description", "numbers"]);
const EFFECT_FIELDS = new Set(["type", "priority", "scope", "numbers", "strength"]);
const SCOPES = new Set(["player", "everyone"]);

/**
 * Checks `input` against the schema and the `factories`, and returns the registry. Throws a
 * `ContentError` listing every problem. `input` can be TypeScript data or parsed JSON.
 */
export function loadContent(input: unknown, factories: readonly EffectFactory[]): ContentRegistry {
  const problems: string[] = [];
  const byType = checkFactories(factories, problems);
  if (!Array.isArray(input)) throw new ContentError(["content must be a list"]);

  const byId = new Map<string, ContentDef>();
  input.forEach((entry: unknown, index) => {
    const def = checkEntry(entry, index, byType, problems);
    if (def === null) return;
    if (byId.has(def.id)) {
      problems.push(`${where(index, def.id)}: the ID "${def.id}" is used twice`);
      return;
    }
    byId.set(def.id, def);
  });
  if (problems.length > 0) throw new ContentError(problems);

  const all = Object.freeze([...byId.values()]);
  const create = (
    def: ContentDef,
    instanceId: string,
    overrides?: Readonly<Record<string, number>>,
    strength = def.effect.strength ?? 1,
  ): Effect => {
    if (!isStrength(strength)) {
      throw new RangeError(`${def.id}: strength must be from 0 to 1: ${strength}`);
    }
    const factory = byType.get(def.effect.type);
    if (factory === undefined) throw new RangeError(`unknown effect type ${def.effect.type}`);
    let numbers = def.effect.numbers;
    if (overrides !== undefined && Object.keys(overrides).length > 0) {
      numbers = { ...numbers, ...overrides };
      const wrong: string[] = [];
      checkNumbers(factory, numbers, (text) => wrong.push(text));
      if (wrong.length > 0) throw new RangeError(`${def.id}: ${wrong.join("; ")}`);
    }
    const effect = factory.create({
      id: instanceId,
      priority: def.effect.priority ?? factory.priority,
      scope: def.effect.scope ?? factory.scope,
      numbers,
      strength,
    });
    return def.kind === "hazard" ? { ...effect, hazard: true } : effect;
  };

  // Build every effect once at every level, so a factory that rejects its numbers fails here.
  all.forEach((def) => {
    try {
      for (let level = 1; level <= maxLevel(def); level++) {
        const effect = create(def, def.id, levelOf(def, level).numbers);
        if (effect.id !== def.id) throw new RangeError(`the effect's ID is "${effect.id}"`);
        createPipeline([effect]);
      }
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      problems.push(`${where(all.indexOf(def), def.id)}: the effect can't be built: ${message}`);
    }
  });
  if (problems.length > 0) throw new ContentError(problems);

  const get = (id: string): ContentDef => {
    const def = byId.get(id);
    if (def === undefined) throw new RangeError(`unknown content: ${id}`);
    return def;
  };
  return {
    all,
    get,
    has: (id) => byId.has(id),
    ofKind: (kind) => all.filter((d) => d.kind === kind),
    createEffect: (id, instanceId = id, numbers, strength) =>
      create(get(id), instanceId, numbers, strength),
  };
}

function checkFactories(
  factories: readonly EffectFactory[],
  problems: string[],
): Map<string, EffectFactory> {
  const byType = new Map<string, EffectFactory>();
  for (const factory of factories) {
    const name = `factory "${factory.type}"`;
    if (typeof factory.type !== "string" || !ID_PATTERN.test(factory.type)) {
      problems.push(`${name}: the type must be lower-case words joined by hyphens`);
    } else if (byType.has(factory.type)) {
      problems.push(`${name}: the type is used twice`);
    } else {
      byType.set(factory.type, factory);
    }
    if (!Number.isFinite(factory.priority)) {
      problems.push(`${name}: priority must be a finite number: ${factory.priority}`);
    }
    if (!SCOPES.has(factory.scope)) problems.push(`${name}: unknown scope ${factory.scope}`);
    for (const [key, spec] of Object.entries<NumberSpec>(factory.numbers)) {
      if (!Number.isFinite(spec.min) || !Number.isFinite(spec.max) || spec.min > spec.max) {
        problems.push(`${name}: the range of ${key} must be finite, min ≤ max`);
      }
    }
  }
  return byType;
}

/** Checks one entry, adding its problems. Returns it typed when it is sound, otherwise null. */
function checkEntry(
  entry: unknown,
  index: number,
  factories: ReadonlyMap<string, EffectFactory>,
  problems: string[],
): ContentDef | null {
  if (!isRecord(entry)) {
    problems.push(`${where(index, null)}: must be an object`);
    return null;
  }
  const id = typeof entry.id === "string" ? entry.id : null;
  const at = where(index, id);
  const before = problems.length;
  const problem = (text: string): void => {
    problems.push(`${at}: ${text}`);
  };

  for (const key of Object.keys(entry)) {
    if (!CONTENT_FIELDS.has(key)) problem(`unknown field "${key}"`);
  }
  if (id === null || !ID_PATTERN.test(id)) {
    problem(`id must be lower-case words joined by hyphens: ${show(entry.id)}`);
  }
  if (!includes(CONTENT_KINDS, entry.kind)) {
    problem(`kind must be one of ${CONTENT_KINDS.join(", ")}: ${show(entry.kind)}`);
  }
  for (const field of ["name", "description"] as const) {
    const value = entry[field];
    if (typeof value !== "string" || value.trim() === "") problem(`${field} must be text`);
  }
  if (!includes(RARITIES, entry.rarity)) {
    problem(`rarity must be one of ${RARITIES.join(", ")}: ${show(entry.rarity)}`);
  }
  checkTags(entry.tags, problem);
  checkTraits(entry.traits, problem);
  checkLevels(entry.levels, problem);
  checkEffect(entry.effect, factories, problem);
  if (isRecord(entry.effect) && entry.effect.strength !== undefined && entry.kind !== "hazard") {
    problem("effect.strength is only for a hazard");
  }

  if (problems.length > before) return null;
  // A frozen copy, so the registry can't be changed through the data it was given.
  return freezeState(entry, at) as unknown as ContentDef;
}

function checkTags(tags: unknown, problem: (text: string) => void): void {
  if (!Array.isArray(tags)) {
    problem("tags must be a list");
    return;
  }
  const seen = new Set<unknown>();
  for (const tag of tags) {
    if (typeof tag !== "string" || !ID_PATTERN.test(tag)) {
      problem(`a tag must be lower-case words joined by hyphens: ${show(tag)}`);
    } else if (seen.has(tag)) {
      problem(`the tag "${tag}" is listed twice`);
    }
    seen.add(tag);
  }
}

function checkTraits(traits: unknown, problem: (text: string) => void): void {
  if (traits === undefined) return;
  if (!Array.isArray(traits)) {
    problem("traits must be a list");
    return;
  }
  traits.forEach((trait: unknown, i) => {
    if (!includes(TRAITS, trait)) {
      problem(`a trait must be one of ${TRAITS.join(", ")}: ${show(trait)}`);
    } else if (traits.indexOf(trait) !== i) {
      problem(`the trait "${trait}" is listed twice`);
    }
  });
}

/** Checks the levels' shape. Their numbers are checked when each level's effect is built. */
function checkLevels(levels: unknown, problem: (text: string) => void): void {
  if (levels === undefined) return;
  if (!Array.isArray(levels) || levels.length === 0 || levels.length >= MAX_LEVELS) {
    problem(`levels must be a list of 1 to ${MAX_LEVELS - 1}`);
    return;
  }
  levels.forEach((level: unknown, i) => {
    const at = `levels[${i}]`;
    if (!isRecord(level)) {
      problem(`${at} must be an object`);
      return;
    }
    for (const key of Object.keys(level)) {
      if (!LEVEL_FIELDS.has(key)) problem(`${at}: unknown field "${key}"`);
    }
    if (typeof level.description !== "string" || level.description.trim() === "") {
      problem(`${at}.description must be text`);
    }
    if (!isRecord(level.numbers) || Object.keys(level.numbers).length === 0) {
      problem(`${at}.numbers must change at least one number`);
    }
  });
}

function checkEffect(
  effect: unknown,
  factories: ReadonlyMap<string, EffectFactory>,
  problem: (text: string) => void,
): void {
  if (!isRecord(effect)) {
    problem("effect must be an object");
    return;
  }
  for (const key of Object.keys(effect)) {
    if (!EFFECT_FIELDS.has(key)) problem(`effect: unknown field "${key}"`);
  }
  if (effect.priority !== undefined && !isFiniteNumber(effect.priority)) {
    problem(`effect.priority must be a finite number: ${show(effect.priority)}`);
  }
  if (effect.scope !== undefined && !SCOPES.has(effect.scope as string)) {
    problem(`effect.scope must be player or everyone: ${show(effect.scope)}`);
  }
  if (effect.strength !== undefined && !isStrength(effect.strength)) {
    problem(`effect.strength must be from 0 to 1: ${show(effect.strength)}`);
  }
  const factory = typeof effect.type === "string" ? factories.get(effect.type) : undefined;
  if (factory === undefined) {
    problem(`effect.type names no known effect: ${show(effect.type)}`);
  }
  const numbers = effect.numbers;
  if (!isRecord(numbers)) {
    problem("effect.numbers must be an object");
    return;
  }
  if (factory === undefined) return;
  checkNumbers(factory, numbers, problem);
}

/** Checks `numbers` against what `factory` declares: each one taken, finite and in range. */
function checkNumbers(
  factory: EffectFactory,
  numbers: Readonly<Record<string, unknown>>,
  problem: (text: string) => void,
): void {
  const specs: Readonly<Record<string, NumberSpec>> = factory.numbers;
  for (const key of Object.keys(numbers)) {
    if (!Object.hasOwn(specs, key)) {
      problem(`effect.numbers.${key} isn't a number ${factory.type} takes`);
    }
  }
  for (const [key, spec] of Object.entries(specs)) {
    const value = numbers[key];
    const name = `effect.numbers.${key}`;
    if (value === undefined) problem(`${name} is missing`);
    else if (!isFiniteNumber(value)) problem(`${name} must be a finite number: ${show(value)}`);
    else if (value < spec.min || value > spec.max) {
      problem(`${name} must be from ${spec.min} to ${spec.max}: ${value}`);
    } else if (spec.integer === true && !Number.isInteger(value)) {
      problem(`${name} must be a whole number: ${value}`);
    }
  }
}

function where(index: number, id: string | null): string {
  return id === null ? `content[${index}]` : `content[${index}] "${id}"`;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === "number" && Number.isFinite(value);
}

function isStrength(value: unknown): value is number {
  return isFiniteNumber(value) && value >= 0 && value <= 1;
}

function includes<T extends string>(list: readonly T[], value: unknown): value is T {
  return (list as readonly unknown[]).includes(value);
}

function show(value: unknown): string {
  return typeof value === "string" ? `"${value}"` : String(value);
}
