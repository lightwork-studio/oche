import { FIRST_OPTIONS } from "../../core/career/options";
import { DIFFICULTIES } from "../../core/career/player/hand";
import type { LengthSize } from "../../core/career/tour/types";
import type { NewCareer, TrainingSpeed } from "../../core/career/types";
import { drawNameOf, drawNickname, type FirstNameKind } from "../../core/career/world/names";
import type { CountryCode } from "../../core/career/world/types";
import { createRng, type Rng } from "../../core/rng";
import { anyFace, faceText, SHIRTS } from "./face";

/** Making a player: what can be chosen, and what is wrong with it. */
export const AGES = { from: 16, to: 40, usual: 18 } as const;
export const NAME_LENGTH = 14;
export const NICKNAME_LENGTH = 18;

export const LEVEL_IDS = DIFFICULTIES;

const NOBODY: ReadonlySet<string> = new Set();

/** A name for whoever doesn't want to type one. A woman's only where it is asked for. */
export function anyName(
  country: CountryCode,
  rng: Rng,
  kind: FirstNameKind = "man",
): Pick<NewCareer, "first" | "last" | "nickname"> {
  return { ...drawNameOf(kind, country, rng), nickname: drawNickname(NOBODY, rng) };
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
    options: FIRST_OPTIONS,
  };
}

/** The seed of the career after `old`, so nobody starts over with the same people in the same world. */
export function nextSeed(seed: string, old: string | null): string {
  const n = Number(/~(\d+)$/.exec(old ?? "")?.[1] ?? 0) + 1;
  return `${seed.replace(/~\d+$/, "").slice(0, 40)}~${n}`;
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
