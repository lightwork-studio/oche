import { readBoolean, readNumber, readObject } from "../../plain";
import type { LengthSize, MatchLength } from "../tour/types";

/**
 * How long a match is, and what wins it (`MatchLength`): first to a number of legs, or of sets of
 * legs, with two clear legs where the event asks for them, and starting on a double where it does.
 */

/** The three sizes a career, or a single match, can be played at, shortest first. */
export const LENGTH_SIZES: readonly LengthSize[] = Object.freeze(["short", "normal", "real"]);

/** A best of `n` legs, or sets, as a first to. */
export function bestOf(n: number): number {
  if (!Number.isInteger(n) || n < 1 || n % 2 === 0) {
    throw new RangeError(`best of needs an odd number: ${n}`);
  }
  return (n + 1) / 2;
}

/**
 * A real length at the size the player wants. Best of 11 legs becomes best of 7 or 5, best of 35 best
 * of 19 or 11. Sets keep their five legs and get fewer: first to 7 becomes first to 4 or 3. It stays
 * the same kind of match, and a longer round never gets shorter than an earlier one.
 */
export function sized(real: MatchLength, size: LengthSize): MatchLength {
  if (size === "real") return real;
  const short = size === "short";
  const clear = real.clear === undefined ? {} : { clear: Math.min(real.clear, short ? 1 : 2) };
  if (real.sets === undefined) {
    const legs = short
      ? Math.max(3, Math.floor(0.29 * real.legs + 1.4))
      : Math.max(4, Math.floor(0.5 * real.legs + 1.2));
    return { ...real, legs: Math.min(real.legs, legs), ...clear };
  }
  const { sets } = real;
  const fewer = short ? (sets >= 6 ? 3 : 2) : Math.floor(sets / 2) + 1;
  return { ...real, sets: Math.min(sets, fewer), ...clear };
}

/** A length as the screens say it: "Best of 7 legs", "First to 3 sets". */
export function lengthText({ legs, sets }: MatchLength): string {
  if (sets !== undefined) return `First to ${sets} set${sets === 1 ? "" : "s"}`;
  return legs === 1 ? "One leg" : `Best of ${2 * legs - 1} legs`;
}

/** More legs or sets than any match has. */
const MOST = 99;

/** Throws a `RangeError` for a length that can't be played. */
export function assertLength({ legs, sets, clear }: MatchLength): void {
  for (const [what, n, least] of [
    ["legs", legs, 1],
    ["sets", sets ?? 1, 1],
    ["extra legs", clear ?? 0, 0],
  ] as const) {
    if (!Number.isInteger(n) || n < least || n > MOST) {
      throw new RangeError(`a match can't be to ${n} ${what}`);
    }
  }
}

/** Reads a length from a save. */
export function readLength(value: unknown, path: string): MatchLength {
  const o = readObject(value, path, ["legs"], ["sets", "clear", "doubleIn"]);
  const whole = (v: unknown, name: string, min = 1): number =>
    readNumber(v, `${path}.${name}`, { min, max: MOST, integer: true });
  return {
    legs: whole(o.legs, "legs"),
    ...(o.sets === undefined ? {} : { sets: whole(o.sets, "sets") }),
    ...(o.clear === undefined ? {} : { clear: whole(o.clear, "clear", 0) }),
    ...(o.doubleIn !== undefined && readBoolean(o.doubleIn, `${path}.doubleIn`)
      ? { doubleIn: true }
      : {}),
  };
}
