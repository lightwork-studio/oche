import { DIFFICULTIES, type Difficulty } from "../../core/career/player/hand";
import { createRng, type Rng } from "../../core/rng";
import { COUNTRIES } from "./countries";
import { anyFace } from "./face";
import type { NewCareer } from "./source";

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

export const COUNTRY_CHOICES: readonly { readonly id: string; readonly name: string }[] =
  Object.entries(COUNTRIES)
    .map(([id, name]) => ({ id, name }))
    .sort((a, b) => a.name.localeCompare(b.name, "en"));

/** Names for whoever doesn't want to type one. */
const FIRST = [
  "Tom",
  "Ellie",
  "Marek",
  "Nora",
  "Jonas",
  "Priya",
  "Callum",
  "Ines",
  "Owen",
  "Lotte",
  "Sam",
  "Freya",
] as const;
const LAST = [
  "Harrowgate",
  "Pennyfold",
  "Quillby",
  "Tarrant",
  "Winslade",
  "Ormsby",
  "Blackthwaite",
  "Fennimore",
  "Oakhanger",
  "Thistlewood",
  "Marlpit",
  "Copperthwaite",
] as const;
const NICKNAMES = [
  "The Chalk",
  "Half Past Eight",
  "The Kettle",
  "Slow Hand",
  "The Postman",
  "Last Orders",
  "The Lamp",
  "Tuesday",
  "The Umbrella",
  "Loose Change",
] as const;

export function anyName(rng: Rng): Pick<NewCareer, "first" | "last" | "nickname"> {
  const one = <T>(from: readonly T[]): T => from[rng.int(0, from.length - 1)] as T;
  return { first: one(FIRST), last: one(LAST), nickname: one(NICKNAMES) };
}

/** What the page starts with: somebody who could go straight to the board. */
export function startingPlayer(seed: string): NewCareer {
  const rng = createRng(`career:new:${seed}`);
  return {
    ...anyName(rng),
    country: "ENG",
    age: AGES.usual,
    hand: "right",
    face: anyFace(rng),
    difficulty: "professional",
  };
}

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
