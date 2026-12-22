/**
 * Reading plain data back from outside the game, such as a save file: every value is checked
 * against the shape the game expects before the game uses it.
 *
 * Each reader takes an `unknown` and the value's path for messages (`save.run.leg`), and returns
 * the value typed or throws a `DataError` that names the path. Objects are read with an exact set
 * of fields: a missing field or one the game doesn't know is an error, so a damaged file can't slip
 * through as a default.
 */
export class DataError extends RangeError {
  constructor(message: string) {
    super(message);
    this.name = "DataError";
  }
}

export interface NumberRule {
  readonly min?: number;
  readonly max?: number;
  readonly integer?: boolean;
}

/** An object with exactly `required` fields, plus any of `optional`. */
export function readObject(
  value: unknown,
  path: string,
  required: readonly string[],
  optional: readonly string[] = [],
): Record<string, unknown> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DataError(`${path} must be an object`);
  }
  const proto = Object.getPrototypeOf(value);
  if (proto !== Object.prototype && proto !== null) {
    throw new DataError(`${path} must be a plain object`);
  }
  const record = value as Record<string, unknown>;
  for (const key of required) {
    if (!Object.hasOwn(record, key)) throw new DataError(`${path}.${key} is missing`);
  }
  for (const key of Object.keys(record)) {
    if (!required.includes(key) && !optional.includes(key)) {
      throw new DataError(`${path}.${key} isn't a known field`);
    }
  }
  return record;
}

/** A finite number within `rule`. */
export function readNumber(value: unknown, path: string, rule: NumberRule = {}): number {
  if (typeof value !== "number" || !Number.isFinite(value)) {
    throw new DataError(`${path} must be a finite number`);
  }
  if (rule.integer === true && !Number.isSafeInteger(value)) {
    throw new DataError(`${path} must be a whole number: ${value}`);
  }
  if (rule.min !== undefined && value < rule.min) {
    throw new DataError(`${path} must be at least ${rule.min}: ${value}`);
  }
  if (rule.max !== undefined && value > rule.max) {
    throw new DataError(`${path} must be at most ${rule.max}: ${value}`);
  }
  return value;
}

/** A string, at most `maxLength` long, matching `pattern` when given. */
export function readString(
  value: unknown,
  path: string,
  rule: { readonly maxLength?: number; readonly pattern?: RegExp } = {},
): string {
  if (typeof value !== "string") throw new DataError(`${path} must be text`);
  if (rule.maxLength !== undefined && value.length > rule.maxLength) {
    throw new DataError(`${path} must be at most ${rule.maxLength} characters`);
  }
  if (rule.pattern !== undefined && !rule.pattern.test(value)) {
    throw new DataError(`${path} has the wrong form: ${JSON.stringify(value)}`);
  }
  return value;
}

export function readBoolean(value: unknown, path: string): boolean {
  if (typeof value !== "boolean") throw new DataError(`${path} must be true or false`);
  return value;
}

/** One of `options`. */
export function readChoice<T extends string>(
  value: unknown,
  path: string,
  options: readonly T[],
): T {
  if (!(options as readonly unknown[]).includes(value)) {
    throw new DataError(`${path} must be one of ${options.join(", ")}: ${String(value)}`);
  }
  return value as T;
}

/** A list of at most `max` items, each read with `item`. */
export function readList<T>(
  value: unknown,
  path: string,
  item: (value: unknown, path: string) => T,
  max = 100_000,
): T[] {
  if (!Array.isArray(value)) throw new DataError(`${path} must be a list`);
  if (value.length > max) throw new DataError(`${path} must have at most ${max} items`);
  return value.map((v, i) => item(v, `${path}[${i}]`));
}

/** `null`, or a value read with `read`. */
export function readNullable<T>(
  value: unknown,
  path: string,
  read: (value: unknown, path: string) => T,
): T | null {
  return value === null ? null : read(value, path);
}

/** A point with finite `x` and `y`, each at most `limit` either side of 0 when given. */
export function readPoint(value: unknown, path: string, limit?: number): { x: number; y: number } {
  const p = readObject(value, path, ["x", "y"]);
  const rule = limit === undefined ? {} : { min: -limit, max: limit };
  return { x: readNumber(p.x, `${path}.x`, rule), y: readNumber(p.y, `${path}.y`, rule) };
}
