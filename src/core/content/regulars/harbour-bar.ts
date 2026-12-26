import type { Character } from "../cast";

/** More regulars of the Harbour Bar. `cast.ts` says how a character is written. */
export const HARBOUR_BAR_REGULARS: readonly Character[] = [
  {
    // Meant for the strength "front-runner".
    id: "beachcomber",
    name: "Una",
    role: "The beachcomber",
    about: "Finds things. Not all of them were lost.",
    quirk: "front-runner",
    lean: "finisher",
    look: {
      backdrop: { pattern: "scales", colour: "#d8b07e", mark: "#e6c599" },
      build: "slim",
      head: "round",
      skin: "#c98d66",
      shade: "#a86d49",
      hair: { style: "windswept", colour: "#d9743a" },
      hat: { style: "sunhat", colour: "#7fa7a0", trim: "#e9604a" },
      brows: "raised",
      eyes: "happy",
      nose: "button",
      mouth: "gap",
      outfit: { style: "smock", colour: "#37506b", trim: "#f2e6cc" },
      prop: "bottle",
    },
    banter: {
      goodVisit: [
        "Ooh, look what's washed up.",
        "Finders keepers.",
        "That one's going on the windowsill.",
      ],
      bust: [
        "Just a bottle top. It's usually a bottle top.",
        "I'll put that back where I found it.",
        "Buried it. I'll never find it again.",
      ],
      yourGoodVisit: [
        "That's a proper find, that is.",
        "Somebody must be missing that.",
        "Ooh. Does it come in driftwood?",
      ],
      yourBust: [
        "Nice to look at. No use at all.",
        "The beach takes some of them back.",
        "Leave it there. Somebody will love it.",
      ],
      win: [
        "Nobody claimed it, so it's mine.",
        "Straight in the bucket with that.",
        "I only came in for a look round.",
      ],
      lose: [
        "You found that fair and square.",
        "I'd have kept it in a jar.",
        "Oh well. I found a nice button on the way in.",
      ],
    },
  },
  {
    // Meant for the habit "shuts-double".
    id: "fishmonger",
    name: "Hamish",
    role: "The fishmonger",
    about: "Weighs everything twice. Thumb well clear.",
    quirk: "shuts-double",
    lean: "scorer",
    look: {
      backdrop: { pattern: "stripes", colour: "#6fa3a0", mark: "#84b5b1" },
      build: "stout",
      head: "square",
      skin: "#f3c3a8",
      shade: "#d79c80",
      hair: { style: "sides", colour: "#c8622f" },
      hat: { style: "boater", colour: "#ecd9a0", trim: "#24476b" },
      brows: "bushy",
      eyes: "wink",
      nose: "bulb",
      mouth: "grin",
      beard: { style: "chops", colour: "#c8622f" },
      outfit: { style: "striped-apron", colour: "#f1ead8", trim: "#2f5a86" },
      prop: "fish",
    },
    banter: {
      goodVisit: [
        "A fine one. Look at the shine on it.",
        "Shall I wrap that for you?",
        "Bit over the pound. Is that all right?",
      ],
      bust: [
        "Slipped right out of my hands.",
        "That one's gone off.",
        "I'll knock a bit off for that.",
      ],
      yourGoodVisit: [
        "What a whopper. Nobody will believe you.",
        "I'd put that in the window.",
        "You'll want that arm on ice.",
      ],
      yourBust: [
        "It was this big. And then it wasn't.",
        "The one that got away.",
        "Bit on the bony side, that.",
      ],
      win: [
        "Sold. To the man in the apron.",
        "Shutters down. Mind the wet floor.",
        "Anything else? No? Next, please.",
      ],
      lose: [
        "Weighed, and found a bit light.",
        "You drive a hard bargain.",
        "Take it. It won't keep till Monday.",
      ],
    },
  },
  {
    id: "gull-counter",
    name: "Piet",
    role: "The gull counter",
    about: "Four hundred and six. No. Start again.",
    quirk: "unlucky-number",
    lean: "finisher",
    look: {
      backdrop: { pattern: "waves", colour: "#8f9dbf", mark: "#a6b2cf" },
      build: "slim",
      head: "long",
      skin: "#f2cdb0",
      shade: "#d4a585",
      hair: { style: "mop", colour: "#c9a35c" },
      hat: { style: "gull", colour: "#fbf8f0", trim: "#9fa9b3" },
      brows: "raised",
      eyes: "side",
      nose: "long",
      mouth: "hush",
      outfit: { style: "duffel", colour: "#a9833f", trim: "#6f5426" },
      prop: "binoculars",
    },
    banter: {
      goodVisit: [
        "Did you see that? That was four hundred and seven.",
        "A rare one. I'll put a star next to it.",
        "Nobody flap. It's going well.",
      ],
      bust: [
        "Now I've lost count of both.",
        "I looked up. Never look up.",
        "That one was a pigeon.",
      ],
      yourGoodVisit: [
        "A whole flock at once. Splendid.",
        "Could you do that slower? I'm counting.",
        "I've only the one pencil, you know.",
      ],
      yourBust: [
        "They've all flown off now.",
        "That happens when you blink.",
        "Somebody dropped a chip. It's chaos.",
      ],
      win: [
        "Counted twice. Same answer both times.",
        "There. Nobody move till I've written it.",
        "Home to roost. All of them. I think.",
      ],
      lose: [
        "Right. Back to one.",
        "You've put me off my gulls.",
        "I'll put you down as a visiting species.",
      ],
    },
  },
];
