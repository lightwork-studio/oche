/**
 * What a name the player gives may be made of. It comes from a text field or from a file somebody else has
 * written, and stands in the middle of sentences, tables and what a screen reader says, so it must not be able
 * to change anything round it.
 */

/** The most letters a name may have. The screens have room for so many of any width. */
export const LONGEST = { first: 16, last: 18, nickname: 24, event: 32 } as const;

/** Control characters, breaks of a line and those nobody sees, which include all that turn the writing. */
const UNSEEN = /[\p{Cc}\p{Cf}\p{Cs}\p{Co}\p{Cn}\p{Zl}\p{Zp}]/u;
/** Letters of scripts that run from right to left: they turn the numbers and marks beside them round, too. */
const LEFTWARD =
  /[\u0590-\u08FF\u200F\uFB1D-\uFDFF\uFE70-\uFEFF\u{10800}-\u{10FFF}\u{1E800}-\u{1EFFF}]/u;
/** Marks piled up over a letter, which would reach into the lines above. */
const PILED = /\p{M}{3}/u;
/** Something one can say. */
const LETTER = /[\p{L}\p{N}]/u;

/** Why a name can't be used. */
export type NameFault = "empty" | "long" | "unseen" | "leftward" | "piled" | "no-letter";

/** A name as it is kept: each letter in one piece, and one space wherever there is any. */
export function tidyName(text: string): string {
  return text.normalize("NFC").trim().replace(/ +/g, " ");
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
  if (name === "") return "empty";
  if (!LETTER.test(name)) return "no-letter";
  return lettersOf(name) > longest ? "long" : null;
}
