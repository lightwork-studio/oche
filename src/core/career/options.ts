import type { Difficulty } from "./player/hand";
import type { CareerOptions } from "./types";

/** What a new career starts with. Semi-pro is set so that an average player can win something big. */
export const FIRST_OPTIONS: CareerOptions = Object.freeze({
  difficulty: "semi-pro",
  size: "normal",
  training: "normal",
});

/** Each difficulty in a line that says who it is for. What they do is `DIFFICULTY_TABLE`'s. */
export const DIFFICULTY_TEXTS: Readonly<
  Record<Difficulty, { readonly name: string; readonly text: string }>
> = Object.freeze({
  amateur: {
    name: "Amateur",
    text: "New to darts games? Start here. The others play worse, and your hand is calmer.",
  },
  "semi-pro": {
    name: "Semi-pro",
    text: "For most players. The others are a little off their best, and the big titles are in reach.",
  },
  professional: {
    name: "Professional",
    text: "For people who hit what they aim at. The others are as good as they are.",
  },
  "world-class": {
    name: "World class",
    text: "For people who win on Professional. The others play better, your hand is worse, and near misses get only a little help.",
  },
});
