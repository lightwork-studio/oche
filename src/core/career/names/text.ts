/**
 * What a name the player gives may be made of. It comes from a text field or from a file somebody else has
 * written, and stands in the middle of sentences, tables and what a screen reader says, so it must not be able
 * to change anything round it.
 */

/** The most letters a name may have. The screens have room for so many of any width. */
export const LONGEST = { first: 16, last: 18, nickname: 24, event: 32 } as const;

/**
 * Control characters, breaks of a line and those nobody sees, which include all that turn the writing, letters
 * that only fill a place, and the braille sign without a dot.
 */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}\p{DI}\u2800]/u;
/** Letters of scripts that run from right to left: they turn the numbers and marks beside them round, too. */
const LEFTWARD =
  /[\u0590-\u08FF\u200F\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
/** Marks piled up over a letter, which would reach into the lines above. */
const PILED = /\p{M}{3}/u;
/** A mark without a letter in front, which would sit on whatever stands before the name. */
const MARK_FIRST = /^\p{M}/u;
/** Something one can say. */
const LETTER = /[\p{L}\p{N}]/u;

/** Why a name can't be used. */
export type NameFault =
  "empty" | "long" | "unseen" | "leftward" | "piled" | "mark-first" | "no-letter";

/** A name as it is kept: each letter in one piece, and one plain space wherever there is any, however wide. */
export function tidyName(text: string): string {
  return text
    .normalize("NFC")
    .trim()
    .replace(/\p{Zs}+/gu, " ");
}

const UNFIT = new RegExp(`${UNSEEN.source}|${LEFTWARD.source}|\\p{M}`, "gu");
/** How much of it is shown, from its start and from its end. */
const SHOWN = [80, 40] as const;

/**
 * A reason that may quote what somebody else has written, as it can stand in a sentence of the game's: only what
 * can be seen, from left to right, and not much of it.
 */
export function briefly(text: string): string {
  const [start, end] = SHOWN;
  // It can be as long as a file. A letter that is cut in half here counts as one nobody sees.
  const near = text.length > 2000 ? `${text.slice(0, 1000)}${text.slice(-1000)}` : text;
  const all = [...near.replace(UNFIT, "").replace(/\s+/g, " ")];
  return all.length <= start + end + 1
    ? all.join("")
    : `${all.slice(0, start).join("")}…${all.slice(-end).join("")}`;
}

/** The letters of a name, as somebody would count them. */
export function lettersOf(name: string): number {
  return [...name].length;
}

/** What is wrong with a tidy name, or null. */
export function nameFault(name: string, longest: number): NameFault | null {
  if (UNSEEN.test(name)) return "unseen";
  if (LEFTWARD.test(name)) return "leftward";
  if (PILED.test(name)) return "piled";
  if (MARK_FIRST.test(name)) return "mark-first";
  if (name === "") return "empty";
  if (!LETTER.test(name)) return "no-letter";
  return lettersOf(name) > longest ? "long" : null;
}
