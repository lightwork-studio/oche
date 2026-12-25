import type { Character } from "./cast";

/**
 * The bosses who are nobody's regular: the second one of the Back Room and of the League Final. The
 * others were regulars before they were bosses, and are with their venue's people in `cast.ts`.
 */

/** The portrait parts that are theirs alone (`ui/portrait-bosses.ts` draws them). */
export type BossHair = "finger-waves";
export type BossHat = "pillbox";
export type BossGlasses = "cat-eye" | "monocle";
export type BossOutfit = "sequins" | "tweed";
export type BossProp = "microphone" | "rulebook";

export const BOSS_CAST: readonly Character[] = Object.freeze([
  {
    id: "quiz-host",
    name: "Dot",
    role: "The quiz host",
    about: "Knows the answer. Would like you to guess.",
    quirk: "quiz-night",
    look: {
      backdrop: { pattern: "dots", colour: "#b9563a", mark: "#cd6d4d" },
      build: "stout",
      head: "wide",
      skin: "#a06a48",
      shade: "#83533a",
      hair: { style: "finger-waves", colour: "#e9e3d6" },
      brows: "raised",
      eyes: "dots",
      nose: "button",
      mouth: "hush",
      glasses: "cat-eye",
      outfit: { style: "sequins", colour: "#23606b", trim: "#f2c94f" },
      prop: "microphone",
    },
    banter: {
      goodVisit: [
        "Fingers on buzzers. Mine was quicker.",
        "I had the answer written on my hand.",
        "And that's a point to the quizmaster.",
      ],
      bust: [
        "I'll take that one back, thank you.",
        "Trick question. I fell for it.",
        "We'll cut that from the recording.",
      ],
      yourGoodVisit: [
        "Ooh. Did somebody pass you a note?",
        "Well done. Don't look so surprised.",
        "Full marks. I'd like my marks back.",
      ],
      yourBust: [
        "Close. The question was who, not where.",
        "I was looking for something smaller, dear.",
        "No conferring with the board, please.",
      ],
      win: [
        "And the answer was me.",
        "That's the end of the round. And of you.",
        "Better luck next week. Same questions.",
      ],
      lose: [
        "Well. I'll have to write a new sheet.",
        "First prize is a meat pie. Mind, it's hot.",
        "Is that your final answer? I feared so.",
      ],
    },
  },
  {
    id: "rule-keeper",
    name: "Enid",
    role: "The rule keeper",
    about: "Page nine. It is always page nine.",
    quirk: "seconded",
    look: {
      backdrop: { pattern: "stripes", colour: "#5d6e4c", mark: "#6e805b" },
      build: "slim",
      head: "pear",
      skin: "#f2d5c2",
      shade: "#d3ad96",
      hair: { style: "bun", colour: "#b9b3ad" },
      hat: { style: "pillbox", colour: "#7a2f45", trim: "#e2b64c" },
      brows: "stern",
      eyes: "wide",
      nose: "long",
      mouth: "flat",
      glasses: "monocle",
      outfit: { style: "tweed", colour: "#8a7350", trim: "#6b5638" },
      prop: "rulebook",
    },
    banter: {
      goodVisit: [
        "In accordance with paragraph four.",
        "Entirely regular. I checked.",
        "That is how it is written, so that is how.",
      ],
      bust: [
        "There is no rule against it. Pity.",
        "An error. I shall report myself.",
        "Kindly turn to the page on bad luck.",
      ],
      yourGoodVisit: [
        "I can find nothing wrong with that. Yet.",
        "Both feet behind the line. I did look.",
        "Permitted. Barely. There's a footnote.",
      ],
      yourBust: [
        "Page nine, dear. Read it again.",
        "That is not in the book. Nor is it good.",
        "Minus nothing is still nothing. Rule two.",
      ],
      win: [
        "The rules win. I merely carry them.",
        "Sign here. And here. And initial there.",
        "You may appeal. In writing. In March.",
      ],
      lose: [
        "It appears to be allowed. I'm as cross as you.",
        "Then page nine will need a new edition.",
        "Take the book. No, the small one.",
      ],
    },
  },
]);
