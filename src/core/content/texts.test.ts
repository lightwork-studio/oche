import { describe, expect, it } from "vitest";
import { ACHIEVEMENTS } from "../meta/achievements";
import { UNLOCKS } from "../meta/unlocks";
import { CAST } from "./cast";
import { GAME_CONTENT } from "./game";
import { PLACEHOLDER_LADDER } from "./ladder";
import { STYLES } from "./styles";
import { TIERS } from "./tiers";
import { TRAIT_DEFS } from "./traits";

/** Every text of more than a word in `value`, however deep: names and descriptions, but no IDs. */
function textsOf(value: unknown): string[] {
  if (typeof value === "string") return value.includes(" ") ? [value] : [];
  if (typeof value !== "object" || value === null) return [];
  return Object.values(value).flatMap(textsOf);
}

/** A year, as somebody at the bar says it: "In about 1987". It has no comma. */
const YEAR = /\bin (about )?(19|20)\d{2}\b/gi;

describe("the content's texts", () => {
  it("write a number over 999 with a comma, as the rest of the game does", () => {
    const texts = textsOf([
      GAME_CONTENT.all,
      [...CAST.values()],
      PLACEHOLDER_LADDER,
      STYLES,
      TIERS,
      TRAIT_DEFS,
      ACHIEVEMENTS,
      UNLOCKS,
    ]);
    expect(texts.filter((text) => /\d,\d{3}/.test(text)).length).toBeGreaterThan(0);
    expect(texts.filter((text) => /\d{4}/.test(text.replace(YEAR, "")))).toEqual([]);
  });
});
