import { DIFFICULTIES, type Difficulty } from "../../core/career/player/hand";
import type { LengthSize } from "../../core/career/tour/types";
import type { NewCareer, TrainingSpeed } from "../../core/career/types";
import { drawName, drawNickname } from "../../core/career/world/names";
import type { CountryCode } from "../../core/career/world/types";
import { createRng, type Rng } from "../../core/rng";
import { anyFace, faceText, SHIRTS } from "./face";

/** Making a player: what can be chosen, and what is wrong with it. */
export const AGES = { from: 16, to: 40, usual: 18 } as const;
export const NAME_LENGTH = 14;
export const NICKNAME_LENGTH = 18;

export const LEVELS: Readonly<
  Record<Difficulty, { readonly name: string; readonly text: string }>
> = {
  amateur: { name: "Amateur", text: "The others play worse, and your hand is calmer." },
  "semi-pro": { name: "Semi-pro", text: "The others are a little off their best." },
  professional: { name: "Professional", text: "Everybody as good as they are. The usual way." },
  "world-class": { name: "World class", text: "The others play better, and your hand is worse." },
};

export const LEVEL_IDS = DIFFICULTIES;

const NOBODY: ReadonlySet<string> = new Set();

/** A name for whoever doesn't want to type one. */
export function anyName(
  country: CountryCode,
  rng: Rng,
): Pick<NewCareer, "first" | "last" | "nickname"> {
  return { ...drawName(country, NOBODY, rng), nickname: drawNickname(NOBODY, rng) };
}

/**
 * The seed of a career that follows `before` on the same page: the page's own seed, or a numbered one after
 * it. The same seed would bring the same people and the same luck.
 */
export function seedAfter(page: string, before: string): string {
  if (before === page) return `${page}-1`;
  const n = before.startsWith(`${page}-`) ? Number(before.slice(page.length + 1)) : Number.NaN;
  return Number.isInteger(n) && n > 0 ? `${page}-${n + 1}` : page;
}

/** What the page starts with: somebody who could go straight to the board. */
export function startingPlayer(seed: string): NewCareer {
  const rng = createRng(`career:new:${seed}`);
  const face = anyFace(rng, AGES.usual);
  return {
    seed,
    ...anyName("ENG", rng),
    country: "ENG",
    age: AGES.usual,
    look: {
      face: faceText(face),
      shirt: SHIRTS.claret.colour,
      walkOn: SHIRTS.brass.colour,
      hand: "right",
    },
    options: { difficulty: "professional", size: "normal", training: "normal" },
  };
}

export const SIZES: Readonly<Record<LengthSize, { readonly name: string; readonly text: string }>> =
  {
    short: { name: "Short", text: "Best of 5 on most days. A season in an evening or two." },
    normal: { name: "Normal", text: "Best of 7 on most days, longer in the finals." },
    real: { name: "Full length", text: "As long as the tour plays them. Bring sandwiches." },
  };

export const SPEEDS: Readonly<
  Record<TrainingSpeed, { readonly name: string; readonly text: string }>
> = {
  slow: { name: "Slow", text: "Every point is hard work." },
  normal: { name: "Normal", text: "A few seasons to the top." },
  fast: { name: "Fast", text: "For people with something else on." },
};

export type NameField = "first" | "last" | "nickname";

/** What is missing, by field. Empty when the career can begin. */
export function problemsOf(player: NewCareer): Readonly<Partial<Record<NameField, string>>> {
  return {
    ...(player.first.trim() === "" ? { first: "The caller has to shout something." } : {}),
    ...(player.last.trim() === "" ? { last: "It goes on the scoreboard." } : {}),
  };
}

/** The player as they go into the career, without spaces at the ends of the names. */
export function tidy(player: NewCareer): NewCareer {
  const name = (text: string): string => text.trim().replace(/\s+/g, " ");
  return {
    ...player,
    first: name(player.first),
    last: name(player.last),
    nickname: name(player.nickname),
  };
}
