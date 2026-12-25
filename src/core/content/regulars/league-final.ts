import type { Character } from "../cast";

/** More regulars of the League Final, who are up at that hour anyway. `cast.ts` says how a character is written. */
export const LEAGUE_FINAL_REGULARS: readonly Character[] = [
  {
    // Meant for the strength "warms-up".
    id: "baker",
    name: "Ottilie",
    role: "The baker",
    about: "Four in the morning is a perfectly good time.",
    quirk: "warms-up",
    lean: "finisher",
    look: {
      backdrop: { pattern: "scales", colour: "#c4785a", mark: "#d48e72" },
      build: "stout",
      head: "pear",
      skin: "#b67a52",
      shade: "#955d3a",
      hair: { style: "curls", colour: "#5a3a34" },
      hat: { style: "toque", colour: "#fbf6ea", trim: "#e6dcc6" },
      brows: "soft",
      eyes: "sleepy",
      nose: "bulb",
      mouth: "smile",
      outfit: { style: "whites", colour: "#f3ecdc", trim: "#c9473f" },
      prop: "loaves",
    },
    banter: {
      goodVisit: [
        "That's risen nicely.",
        "Golden on top. Just as it should be.",
        "Out of the oven at the right moment.",
      ],
      bust: [
        "That one needs another ten minutes.",
        "I opened the door too early.",
        "Flat as a board. The ducks can have it.",
      ],
      yourGoodVisit: [
        "Now that has a good crust.",
        "You can smell how good that was.",
        "And it's not even light outside.",
      ],
      yourBust: [
        "Too much yeast. You got carried away.",
        "It sank in the middle. They do that.",
        "Scrape the burnt bit off. It's fine.",
      ],
      win: [
        "There. And the street's still asleep.",
        "Take a loaf home. It's still warm.",
        "That's me done. Good morning.",
      ],
      lose: [
        "You got up earlier than me. Nobody does.",
        "Well kneaded. I felt that.",
        "That's my bread buttered, then.",
      ],
    },
  },
  {
    id: "night-bus-driver",
    name: "Bashir",
    role: "The night bus driver",
    about: "This stop is a request stop.",
    quirk: "copycat",
    lean: "scorer",
    look: {
      backdrop: { pattern: "stripes", colour: "#2f3f73", mark: "#3f5189" },
      build: "broad",
      head: "long",
      skin: "#9a6440",
      shade: "#7b4b2d",
      hair: { style: "flat-top", colour: "#1d1a22" },
      brows: "raised",
      eyes: "sleepy",
      nose: "broad",
      mouth: "grin",
      beard: { style: "trim", colour: "#1d1a22" },
      outfit: { style: "pullover", colour: "#a8323a", trim: "#f0c64a" },
      prop: "steering-wheel",
    },
    banter: {
      goodVisit: [
        "Green lights all the way.",
        "Hold on tight, please. There's a corner.",
        "That's my favourite stop.",
      ],
      bust: [
        "Sorry, folks. Diversion.",
        "I've gone past it. I always go past it.",
        "That's the depot. We don't want the depot.",
      ],
      yourGoodVisit: [
        "Exact change. You don't see that often.",
        "Somebody's got the front seat.",
        "And you didn't even ring the bell.",
      ],
      yourBust: [
        "You just missed one. Another in twenty.",
        "Wrong bus. Right idea.",
        "You've slept through your stop.",
      ],
      win: [
        "Last stop. Everybody off.",
        "Check your seat for umbrellas.",
        "No more tonight. It's a nice walk, though.",
      ],
      lose: [
        "Go on, sit down. This one's free.",
        "You drive, then. I'll have a nap.",
        "This is where I get off.",
      ],
    },
  },
];
