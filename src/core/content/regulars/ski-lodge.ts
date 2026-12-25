import type { Character } from "../cast";

/** More regulars of the Ski Lodge. `cast.ts` says how a character is written. */
export const SKI_LODGE_REGULARS: readonly Character[] = [
  {
    // Meant for the strength "slow-starter".
    id: "clockmaker",
    name: "Bettina",
    role: "The clockmaker",
    about: "Nine clocks in her kitchen. Nine opinions.",
    quirk: "slow-starter",
    lean: "finisher",
    look: {
      backdrop: { pattern: "checks", colour: "#7c8f5c", mark: "#90a372" },
      build: "stout",
      head: "wide",
      skin: "#87573b",
      shade: "#6a4029",
      hair: { style: "plaited-bun", colour: "#e9e4da" },
      brows: "stern",
      eyes: "dots",
      nose: "button",
      mouth: "smile",
      glasses: "loupe",
      outfit: { style: "bodice", colour: "#f4eede", trim: "#8f2f3c" },
      prop: "cuckoo-clock",
    },
    banter: {
      goodVisit: [
        "Tick. And, if you don't mind, tock.",
        "Nicely wound, that one.",
        "Every wheel where it should be.",
      ],
      bust: [
        "A spring went somewhere. Don't move.",
        "It's stopped. Pass me the small screwdriver.",
        "I shall have to take that apart and look.",
      ],
      yourGoodVisit: [
        "That ran like a good clock.",
        "Not a grain of dust in that arm.",
        "Well. Who oiled you?",
      ],
      yourBust: [
        "You're running fast. It happens.",
        "One cog too many.",
        "Right twice a day, that one.",
      ],
      win: [
        "On the hour. Somebody fetch the cuckoo.",
        "That's your time, I'm afraid.",
        "All nine of them agree, for once.",
      ],
      lose: [
        "Well, that's set me back.",
        "You kept better time than I did.",
        "Now I must reset the whole wall.",
      ],
    },
  },
  {
    // Meant for the habit "ill-wind".
    id: "snow-maker",
    name: "Aksel",
    role: "The snow maker",
    about: "Made the snow himself. Kindly wipe your feet.",
    quirk: "ill-wind",
    lean: "scorer",
    look: {
      backdrop: { pattern: "dots", colour: "#3f6f8f", mark: "#dcebf0" },
      build: "broad",
      head: "round",
      skin: "#e2a583",
      shade: "#c08160",
      hair: { style: "crop", colour: "#e8ddc6" },
      hat: { style: "hood", colour: "#1f8a86", trim: "#efe4cf" },
      brows: "level",
      eyes: "happy",
      nose: "bulb",
      mouth: "grin",
      beard: { style: "icicles", colour: "#e4eef0" },
      outfit: { style: "snowsuit", colour: "#1f8a86", trim: "#f2b53c" },
      prop: "snow-lance",
    },
    banter: {
      goodVisit: [
        "That one came out nice and even.",
        "Homemade. You can tell.",
        "Good cover on that.",
      ],
      bust: [
        "The nozzle's frozen. Give me a minute.",
        "That came out as rain.",
        "I'll spread some over that. Nobody will know.",
      ],
      yourGoodVisit: [
        "Proper powder, that. Natural?",
        "That landed softly. I listened.",
        "I couldn't have made it better. I'd try.",
      ],
      yourBust: [
        "Slush. We don't throw it away.",
        "You've gone right through to the grass.",
        "That's melting, that is.",
      ],
      win: [
        "That'll hold till morning.",
        "All white. I can go to bed.",
        "Covered you completely. Sorry. It's the job.",
      ],
      lose: [
        "There's a thaw every year. It's you.",
        "You've left tracks all over my work.",
        "I'll make some more. I always do.",
      ],
    },
  },
  {
    // Meant for the habit "quiet-please".
    id: "gondola-painter",
    name: "Lotte",
    role: "The gondola painter",
    about: "One side red, one side wet. Mind the door.",
    quirk: "quiet-please",
    lean: "scorer",
    look: {
      backdrop: { pattern: "rays", colour: "#e0c65a", mark: "#ecd67c" },
      build: "slim",
      head: "pear",
      skin: "#f0c6a4",
      shade: "#d09f7b",
      hair: { style: "pigtails", colour: "#7b3b22" },
      hat: { style: "beret", colour: "#3a6fb0", trim: "#274e80" },
      brows: "cocked",
      eyes: "wide",
      nose: "broad",
      mouth: "tongue",
      outfit: { style: "splashed", colour: "#efe7d6", trim: "#3a6fb0" },
      prop: "paintbrush",
    },
    banter: {
      goodVisit: ["One coat. No drips.", "Stand back. Now look at it.", "I'd sign that one."],
      bust: ["That's gone over the edge.", "I'll paint over that.", "Wrong tin. Wrong tin!"],
      yourGoodVisit: [
        "Ooh, that's a strong colour.",
        "Don't touch it. It's perfect. Don't.",
        "That's dried beautifully.",
      ],
      yourBust: [
        "Don't lean on it. You leaned on it.",
        "It's all over your sleeve.",
        "There was a sign. I painted it myself.",
      ],
      win: [
        "Finished. Nobody breathe on it.",
        "There. Red. Both sides, finally.",
        "And that's you varnished.",
      ],
      lose: [
        "Fine. I was never sure about the red.",
        "Well done. That chair's wet, by the way.",
        "I'll start again from the top.",
      ],
    },
  },
];
