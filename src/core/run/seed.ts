/** The longest seed a player can type in. Far under the run's own limit (`MAX_SEED_LENGTH`). */
export const MAX_ENTERED_SEED_LENGTH = 32;

/**
 * A seed as the player typed it, read:
 * - `random`: nothing but spaces, so the game picks the seed.
 * - `seed`: the seed to play, trimmed of spaces at either end.
 * - `invalid`: too long, or with a character that can't be seen (a tab, a line break, a zero-width
 *   space, a text direction mark), with why.
 */
export type SeedInput =
  | { readonly kind: "random" }
  | { readonly kind: "seed"; readonly seed: string }
  | { readonly kind: "invalid"; readonly reason: string };

/**
 * Characters a seed can't hold because a player can't see them: control characters (tabs, line
 * breaks) and format characters (zero-width spaces and joiners, text direction marks). A seed
 * with them would look like another seed when shown on the pause menu or the summary.
 */
const UNSEEN = /[\p{Cc}\p{Cf}]/u;

/** Reads a seed the player typed in. */
export function parseSeedInput(text: string): SeedInput {
  const seed = text.trim();
  if (seed === "") return { kind: "random" };
  // Count Unicode code points rather than UTF-16 units, so a dart emoji counts once.
  if ([...seed].length > MAX_ENTERED_SEED_LENGTH) {
    return {
      kind: "invalid",
      reason: `A seed is at most ${MAX_ENTERED_SEED_LENGTH} characters.`,
    };
  }
  if (UNSEEN.test(seed)) {
    return {
      kind: "invalid",
      reason: "A seed can't hold tabs, line breaks or other characters that can't be seen.",
    };
  }
  return { kind: "seed", seed };
}
