import type { Character } from "../cast";

/** More regulars of the Back Room. `cast.ts` says how a character is written. */
export const BACK_ROOM_REGULARS: readonly Character[] = [
  {
    id: "street-sweeper",
    name: "Tomasz",
    role: "The street sweeper",
    about: "Knows what you dropped. And where.",
    quirk: "shuts-number",
    lean: "finisher",
    look: {
      backdrop: { pattern: "scales", colour: "#5f7f8c", mark: "#7394a0" },
      build: "broad",
      head: "wide",
      skin: "#e9b897",
      shade: "#cb9471",
      hair: { style: "sides", colour: "#7a5a3c" },
      hat: { style: "bucket", colour: "#4d6b3f", trim: "#e8e0c4" },
      brows: "bushy",
      eyes: "sleepy",
      nose: "broad",
      mouth: "smile",
      beard: { style: "handlebar", colour: "#7a5a3c" },
      outfit: { style: "hi-vis", colour: "#ee7f2d", trim: "#f2e04f" },
      prop: "broom",
    },
    banter: {
      goodVisit: [
        "There. A clean sweep.",
        "All in one neat pile.",
        "You could eat off that. Please don't.",
      ],
      bust: [
        "Somebody has to pick those up. It's me.",
        "We'll sweep that one under the rug.",
        "Straight into the gutter.",
      ],
      yourGoodVisit: [
        "Very tidy. I notice these things.",
        "Not a thing left on the floor. Lovely.",
        "I'd leave that one just where it is.",
      ],
      yourBust: [
        "Never mind. I'll bring the broom.",
        "I've seen worse on a Sunday morning.",
        "Leave it. I'm here at five anyway.",
      ],
      win: [
        "All clean. Nothing left to see.",
        "Lift your feet, please.",
        "That's the whole street done.",
      ],
      lose: [
        "You missed a bit. No, you didn't. Well played.",
        "Swept up. By somebody else, for once.",
        "I'll find your glove by morning. I always do.",
      ],
    },
  },
  {
    // Meant for the habit "seen-it-before".
    id: "jukebox-man",
    name: "Vince",
    role: "The jukebox man",
    about: "One pound in. Same song as in 1979.",
    quirk: "seen-it-before",
    lean: "scorer",
    look: {
      backdrop: { pattern: "checks", colour: "#b8466a", mark: "#cc6283" },
      build: "slim",
      head: "square",
      skin: "#d7a27a",
      shade: "#b67f58",
      hair: { style: "pompadour", colour: "#b9bcc4" },
      brows: "cocked",
      eyes: "hooded",
      nose: "hook",
      mouth: "smirk",
      beard: { style: "trim", colour: "#b9bcc4" },
      glasses: "shades",
      outfit: { style: "leather", colour: "#3a3440", trim: "#f0ece0" },
      prop: "record",
    },
    banter: {
      goodVisit: [
        "That's my song. They're all my song.",
        "Straight to the top of the pile.",
        "Turn it up. No, that's as loud as it goes.",
      ],
      bust: [
        "The needle slipped.",
        "That was the other side of the record.",
        "It always jumps at that bit.",
      ],
      yourGoodVisit: ["Now that's a tune.", "Who put a pound in you?", "I'd play that one twice."],
      yourBust: [
        "Wrong button. Easily done.",
        "Nobody ever picks that one. Now I know why.",
        "Bit of dust in the groove, that's all.",
      ],
      win: [
        "And that's the last song of the night.",
        "Same tune, same ending.",
        "You'll be humming that all the way home.",
      ],
      lose: [
        "Fair enough. Your turn to pick.",
        "That's my pound gone, then.",
        "Give it a week. You'll want the old one back.",
      ],
    },
  },
];
