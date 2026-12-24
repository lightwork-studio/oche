import type { ContentDef } from "./schema";
import { NO_RING_AMOUNT, NO_RING_FACTOR, NO_RING_SCALE } from "./upgrade-factories";

/**
 * The upgrades the shop sells (`run/shop.ts`), as content. The effect factories they name are in
 * `upgrade-factories.ts`.
 *
 * - **Staples** (`STAPLE_CONTENT`) are always in stock (`content/shop.ts` lists them with their
 *   prices) and can be bought again and again: each copy takes a slot and stacks with the others.
 *   They are small, plain upgrades that keep the shop useful on any visit.
 * - **Upgrades** (`UPGRADE_CONTENT`) are rolled onto the counter by rarity, and the player owns
 *   each one at most once. They come in four groups, by what they work on: the rings and the board,
 *   the sway and the breath, the darts' count and value, and the gold. Each carries its group as a
 *   tag (`board`, `hand`, `darts`, `economy`).
 * - **Traits.** Every upgrade belongs to one or two set traits, and owning two or four upgrades of a
 *   trait gives its set bonuses (`traits.ts`). A staple belongs to none.
 * - **Levels.** Most commons and uncommons and some rares have three levels: buying one again raises it
 *   to the next, in the slot it has. The legendaries, House Rules and all that only pays gold but Pint
 *   Money have one. Each level's description says all it does at that level.
 *
 * Every number an upgrade uses is in its content entry, and its description says the number, so
 * tuning changes data, not code. `upgrades.test.ts` checks that the two agree.
 *
 * **Saved runs.** Ring widths, sway, breath, scores, gold, rarities, traits and texts can change
 * under a saved run. Removing or renaming an upgrade, removing a level, or lowering a `perLeg` makes
 * saves unreadable, so it needs a new save version with a migration (docs/plan.md, "What a save is
 * checked against").
 *
 * **Who they help.** Only the player: their board, their darts, their hand and their gold. The
 * opponent throws at the board without the player's upgrades.
 */

/** The staples: always in stock, and they stack. */
export const STAPLE_CONTENT: readonly ContentDef[] = Object.freeze([
  {
    id: "fresh-flights",
    kind: "upgrade",
    name: "Fresh Flights",
    description: "A crisp new set of flights: the aim sways 8% less. Stacks.",
    rarity: "common",
    tags: ["staple", "sway"],
    effect: { type: "sway-scale", numbers: { factor: 0.92 } },
  },
  {
    id: "bar-towel",
    kind: "upgrade",
    name: "Bar Towel",
    description: "Dry hands hold a breath 250 ms longer each visit. Stacks.",
    rarity: "common",
    tags: ["staple", "breath"],
    effect: { type: "breath-bonus", numbers: { ms: 250 } },
  },
]);

/**
 * The forty upgrades the counter rolls, by group: thirteen common, fourteen uncommon, nine rare and
 * four legendary.
 */
export const UPGRADE_CONTENT: readonly ContentDef[] = Object.freeze([
  // The rings and the board.
  {
    id: "fat-wire",
    kind: "upgrade",
    name: "Fat Wire",
    description: "Thick new wire from the landlord: your treble ring is 20% wider.",
    rarity: "common",
    tags: ["board"],
    traits: ["treble"],
    effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, treble: 1.2 } },
    levels: [
      {
        description: "Thick new wire from the landlord: your treble ring is 35% wider.",
        numbers: { treble: 1.35 },
      },
      {
        description: "Thick new wire from the landlord: your treble ring is 50% wider.",
        numbers: { treble: 1.5 },
      },
    ],
  },
  {
    id: "wide-lane",
    kind: "upgrade",
    name: "Wide Lane",
    description: "A roomier outer lane: your double ring is 30% wider.",
    rarity: "common",
    tags: ["board"],
    traits: ["double"],
    effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, double: 1.3 } },
    levels: [
      {
        description: "A roomier outer lane: your double ring is 50% wider.",
        numbers: { double: 1.5 },
      },
      {
        description: "A roomier outer lane: your double ring is 70% wider.",
        numbers: { double: 1.7 },
      },
    ],
  },
  {
    id: "dinner-plate",
    kind: "upgrade",
    name: "Dinner Plate",
    description: "Hard to miss, even after pudding: your outer bull is 70% wider.",
    rarity: "common",
    tags: ["board"],
    traits: ["bull"],
    effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, outerBull: 1.7 } },
    levels: [
      {
        description: "Hard to miss, even after pudding: your outer bull is 100% wider.",
        numbers: { outerBull: 2 },
      },
      {
        description: "Hard to miss, even after pudding: your outer bull is 130% wider.",
        numbers: { outerBull: 2.3 },
      },
    ],
  },
  {
    id: "bullseye-lens",
    kind: "upgrade",
    name: "Bullseye Lens",
    description: "Squint through the glass: your bull is 50% wider and your outer bull 20%.",
    rarity: "uncommon",
    tags: ["board"],
    traits: ["bull"],
    effect: { type: "ring-scale", numbers: { ...NO_RING_SCALE, bull: 1.5, outerBull: 1.2 } },
    levels: [
      {
        description: "Squint through the glass: your bull is 75% wider and your outer bull 35%.",
        numbers: { bull: 1.75, outerBull: 1.35 },
      },
      {
        description: "Squint through the glass: your bull is 100% wider and your outer bull 50%.",
        numbers: { bull: 2, outerBull: 1.5 },
      },
    ],
  },
  {
    id: "chalk-line",
    kind: "upgrade",
    name: "Chalk Line",
    description: "Darts within 1.5 mm of your double ring are pulled 50% of the way to its middle.",
    rarity: "uncommon",
    tags: ["board"],
    traits: ["double"],
    effect: { type: "ring-pull", numbers: { radiusMm: 166, reachMm: 1.5, pull: 0.5 } },
    levels: [
      {
        description:
          "Darts within 2 mm of your double ring are pulled 50% of the way to its middle.",
        numbers: { reachMm: 2 },
      },
      {
        description:
          "Darts within 2.5 mm of your double ring are pulled 50% of the way to its middle.",
        numbers: { reachMm: 2.5 },
      },
    ],
  },
  {
    id: "plumb-bob",
    kind: "upgrade",
    name: "Plumb Bob",
    description: "Darts within 4 mm of your outer bull are pulled 40% of the way to its middle.",
    rarity: "uncommon",
    tags: ["board"],
    traits: ["bull", "nerves"],
    effect: { type: "ring-pull", numbers: { radiusMm: 1, reachMm: 4, pull: 0.4 } },
    levels: [
      {
        description:
          "Darts within 5.5 mm of your outer bull are pulled 40% of the way to its middle.",
        numbers: { reachMm: 5.5 },
      },
      {
        description:
          "Darts within 7 mm of your outer bull are pulled 40% of the way to its middle.",
        numbers: { reachMm: 7 },
      },
    ],
  },
  {
    id: "friendly-neighbour",
    kind: "upgrade",
    name: "Friendly Neighbour",
    description: "The number next door to your 20 has your back: your 5 is worth 12.",
    rarity: "uncommon",
    tags: ["board"],
    traits: ["treble"],
    effect: { type: "segment-value", numbers: { segment: 5, value: 12 } },
    levels: [
      {
        description: "The number next door to your 20 has your back: your 5 is worth 16.",
        numbers: { value: 16 },
      },
      {
        description: "The number next door to your 20 has your back: your 5 is worth 20.",
        numbers: { value: 20 },
      },
    ],
  },
  {
    id: "old-faithful",
    kind: "upgrade",
    name: "Old Faithful",
    description: "The club's worn old board, soft with age: every ring of yours is 15% wider.",
    rarity: "rare",
    tags: ["board"],
    traits: ["treble", "double"],
    effect: {
      type: "ring-scale",
      numbers: { bull: 1.15, outerBull: 1.15, treble: 1.15, double: 1.15 },
    },
    levels: [
      {
        description: "The club's worn old board, soft with age: every ring of yours is 20% wider.",
        numbers: { bull: 1.2, outerBull: 1.2, treble: 1.2, double: 1.2 },
      },
      {
        description: "The club's worn old board, soft with age: every ring of yours is 25% wider.",
        numbers: { bull: 1.25, outerBull: 1.25, treble: 1.25, double: 1.25 },
      },
    ],
  },
  {
    id: "lodestone-tips",
    kind: "upgrade",
    name: "Lodestone Tips",
    description: "Darts within 1.2 mm of your treble ring are pulled 50% of the way to its middle.",
    rarity: "legendary",
    tags: ["board"],
    traits: ["treble"],
    effect: { type: "ring-pull", numbers: { radiusMm: 103, reachMm: 1.2, pull: 0.5 } },
  },
  {
    id: "needle-point",
    kind: "upgrade",
    name: "Needle Point",
    description: "Showing off: your treble ring is 25% narrower, your trebles score 50% more.",
    rarity: "rare",
    tags: ["board"],
    traits: ["treble"],
    effect: { type: "treble-trade", numbers: { width: 0.75, score: 1.5 } },
    levels: [
      {
        description: "Showing off: your treble ring is 25% narrower, your trebles score 60% more.",
        numbers: { score: 1.6 },
      },
      {
        description: "Showing off: your treble ring is 25% narrower, your trebles score 70% more.",
        numbers: { score: 1.7 },
      },
    ],
  },
  // The sway and the breath.
  {
    id: "chalked-fingers",
    kind: "upgrade",
    name: "Chalked Fingers",
    description: "A pinch of chalk from the cue rack: the aim sways 20% less.",
    rarity: "common",
    tags: ["hand", "sway"],
    traits: ["nerves"],
    effect: { type: "sway-scale", numbers: { factor: 0.8 } },
    levels: [
      {
        description: "A pinch of chalk from the cue rack: the aim sways 30% less.",
        numbers: { factor: 0.7 },
      },
      {
        description: "A pinch of chalk from the cue rack: the aim sways 38% less.",
        numbers: { factor: 0.62 },
      },
    ],
  },
  {
    id: "firm-grip",
    kind: "upgrade",
    name: "Firm Grip",
    description: "No more slipping sideways: your darts stray 60% less from where you let go.",
    rarity: "common",
    tags: ["hand", "scatter"],
    traits: ["nerves"],
    effect: { type: "scatter-scale", numbers: { factor: 0.4 } },
    levels: [
      {
        description: "No more slipping sideways: your darts stray 75% less from where you let go.",
        numbers: { factor: 0.25 },
      },
      {
        description: "No more slipping sideways: your darts stray 90% less from where you let go.",
        numbers: { factor: 0.1 },
      },
    ],
  },
  {
    id: "first-of-the-night",
    kind: "upgrade",
    name: "First of the Night",
    description: "Fresh and steady: the aim sways 35% less for the first dart of each visit.",
    rarity: "common",
    tags: ["hand", "sway"],
    traits: ["nerves", "treble"],
    effect: { type: "first-dart-steady", numbers: { factor: 0.65 } },
    levels: [
      {
        description: "Fresh and steady: the aim sways 50% less for the first dart of each visit.",
        numbers: { factor: 0.5 },
      },
      {
        description: "Fresh and steady: the aim sways 65% less for the first dart of each visit.",
        numbers: { factor: 0.35 },
      },
    ],
  },
  {
    id: "closing-in",
    kind: "upgrade",
    name: "Closing In",
    description: "The bar goes quiet: with 100 or less left, the aim sways 30% less.",
    rarity: "common",
    tags: ["hand", "sway", "finish"],
    traits: ["double", "nerves"],
    effect: { type: "closing-steady", numbers: { upTo: 100, factor: 0.7 } },
    levels: [
      {
        description: "The bar goes quiet: with 100 or less left, the aim sways 42% less.",
        numbers: { factor: 0.58 },
      },
      {
        description: "The bar goes quiet: with 100 or less left, the aim sways 55% less.",
        numbers: { factor: 0.45 },
      },
    ],
  },
  {
    id: "deep-lungs",
    kind: "upgrade",
    name: "Deep Lungs",
    description: "Years of shouting last orders: hold a breath 600 ms longer each visit.",
    rarity: "uncommon",
    tags: ["hand", "breath"],
    traits: ["nerves"],
    effect: { type: "breath-bonus", numbers: { ms: 600 } },
    levels: [
      {
        description: "Years of shouting last orders: hold a breath 1000 ms longer each visit.",
        numbers: { ms: 1000 },
      },
      {
        description: "Years of shouting last orders: hold a breath 1400 ms longer each visit.",
        numbers: { ms: 1400 },
      },
    ],
  },
  {
    id: "slow-pulse",
    kind: "upgrade",
    name: "Slow Pulse",
    description: "Decaf only tonight: the aim drifts 25% slower, so it is easier to time.",
    rarity: "uncommon",
    tags: ["hand", "sway"],
    traits: ["nerves"],
    effect: { type: "sway-pace", numbers: { factor: 0.75 } },
    levels: [
      {
        description: "Decaf only tonight: the aim drifts 35% slower, so it is easier to time.",
        numbers: { factor: 0.65 },
      },
      {
        description: "Decaf only tonight: the aim drifts 45% slower, so it is easier to time.",
        numbers: { factor: 0.55 },
      },
    ],
  },
  {
    id: "second-wind",
    kind: "upgrade",
    name: "Second Wind",
    description: "Shake it off: after a visit under 40, the aim sways 40% less on your next one.",
    rarity: "uncommon",
    tags: ["hand", "sway"],
    traits: ["nerves"],
    effect: { type: "comeback-steady", numbers: { under: 40, factor: 0.6 } },
    levels: [
      {
        description:
          "Shake it off: after a visit under 40, the aim sways 55% less on your next one.",
        numbers: { factor: 0.45 },
      },
      {
        description:
          "Shake it off: after a visit under 40, the aim sways 70% less on your next one.",
        numbers: { factor: 0.3 },
      },
    ],
  },
  {
    id: "hot-hand",
    kind: "upgrade",
    name: "Hot Hand",
    description: "Do it again: every treble you hit makes the aim sway 30% less that visit.",
    rarity: "uncommon",
    tags: ["hand", "sway"],
    traits: ["treble", "nerves"],
    effect: { type: "treble-steady", numbers: { factor: 0.7 } },
    levels: [
      {
        description: "Do it again: every treble you hit makes the aim sway 40% less that visit.",
        numbers: { factor: 0.6 },
      },
      {
        description: "Do it again: every treble you hit makes the aim sway 50% less that visit.",
        numbers: { factor: 0.5 },
      },
    ],
  },
  {
    id: "sea-legs",
    kind: "upgrade",
    name: "Sea Legs",
    description: "All aboard: the board turns 60% slower, your aim trails the mouse 60% less.",
    rarity: "uncommon",
    tags: ["hand", "hazard"],
    traits: ["nerves", "bull"],
    effect: { type: "hazard-ease", numbers: { spin: 0.4, lag: 0.4 } },
    levels: [
      {
        description: "All aboard: the board turns 75% slower, your aim trails the mouse 75% less.",
        numbers: { spin: 0.25, lag: 0.25 },
      },
      {
        description: "All aboard: the board turns 90% slower, your aim trails the mouse 90% less.",
        numbers: { spin: 0.1, lag: 0.1 },
      },
    ],
  },
  {
    id: "ice-in-the-veins",
    kind: "upgrade",
    name: "Ice in the Veins",
    description: "Cold blood: when your next dart can win the leg, the aim sways 75% less.",
    rarity: "uncommon",
    tags: ["hand", "sway", "finish"],
    traits: ["nerves", "double"],
    effect: { type: "finish-steady", numbers: { factor: 0.25 } },
    levels: [
      {
        description: "Cold blood: when your next dart can win the leg, the aim sways 85% less.",
        numbers: { factor: 0.15 },
      },
      {
        description: "Cold blood: when your next dart can win the leg, the aim sways 95% less.",
        numbers: { factor: 0.05 },
      },
    ],
  },
  // The darts' count and value.
  {
    id: "fast-start",
    kind: "upgrade",
    name: "Fast Start",
    description: "Out of the blocks: with more than 300 left, your trebles score 25% more.",
    rarity: "common",
    tags: ["darts"],
    traits: ["treble"],
    effect: { type: "early-score", numbers: { above: 300, ...NO_RING_FACTOR, treble: 1.25 } },
    levels: [
      {
        description: "Out of the blocks: with more than 300 left, your trebles score 35% more.",
        numbers: { treble: 1.35 },
      },
      {
        description: "Out of the blocks: with more than 300 left, your trebles score 45% more.",
        numbers: { treble: 1.45 },
      },
    ],
  },
  {
    id: "day-shift",
    kind: "upgrade",
    name: "Day Shift",
    description: "Honest work: with more than 200 left, your singles score 25% more.",
    rarity: "common",
    tags: ["darts"],
    traits: ["gold"],
    effect: { type: "early-score", numbers: { above: 200, ...NO_RING_FACTOR, single: 1.25 } },
    levels: [
      {
        description: "Honest work: with more than 200 left, your singles score 35% more.",
        numbers: { single: 1.35 },
      },
      {
        description: "Honest work: with more than 200 left, your singles score 45% more.",
        numbers: { single: 1.45 },
      },
    ],
  },
  {
    id: "brass-barrels",
    kind: "upgrade",
    name: "Brass Barrels",
    description: "Heavy darts that bite deep: your trebles score 20% more, rounded.",
    rarity: "rare",
    tags: ["darts"],
    traits: ["treble"],
    effect: { type: "ring-score", numbers: { ...NO_RING_FACTOR, treble: 1.2 } },
    levels: [
      {
        description: "Heavy darts that bite deep: your trebles score 25% more, rounded.",
        numbers: { treble: 1.25 },
      },
      {
        description: "Heavy darts that bite deep: your trebles score 30% more, rounded.",
        numbers: { treble: 1.3 },
      },
    ],
  },
  {
    id: "house-rules",
    kind: "upgrade",
    name: "House Rules",
    description:
      "It says so behind the bar: you can finish a leg on the outer bull or any treble too.",
    rarity: "uncommon",
    tags: ["darts", "finish"],
    traits: ["bull", "double"],
    effect: { type: "ring-finish", numbers: { ...NO_RING_AMOUNT, treble: 1, outerBull: 1 } },
  },
  {
    id: "spare-flight",
    kind: "upgrade",
    name: "Spare Flight",
    description: "Once a leg, your visit gets one more dart if its last dart scores points.",
    rarity: "rare",
    tags: ["darts", "count"],
    traits: ["double"],
    effect: { type: "extra-dart", numbers: { darts: 1, perLeg: 1 } },
    levels: [
      {
        description: "Twice a leg, your visit gets one more dart if its last dart scores points.",
        numbers: { perLeg: 2 },
      },
      {
        description:
          "Three times a leg, your visit gets one more dart if its last dart scores points.",
        numbers: { perLeg: 3 },
      },
    ],
  },
  {
    id: "lucky-bounce",
    kind: "upgrade",
    name: "Lucky Bounce",
    description: "Off the wire: once a leg, a dart that would bust scores nothing instead.",
    rarity: "uncommon",
    tags: ["darts", "finish"],
    traits: ["double", "nerves"],
    effect: { type: "bust-guard", numbers: { perLeg: 1 } },
    levels: [
      {
        description: "Off the wire: twice a leg, a dart that would bust scores nothing instead.",
        numbers: { perLeg: 2 },
      },
      {
        description:
          "Off the wire: three times a leg, a dart that would bust scores nothing instead.",
        numbers: { perLeg: 3 },
      },
    ],
  },
  {
    id: "cannonballs",
    kind: "upgrade",
    name: "Cannonballs",
    description: "They land with a thud: your bull and your outer bull score 30% more.",
    rarity: "rare",
    tags: ["darts"],
    traits: ["bull"],
    effect: { type: "ring-score", numbers: { ...NO_RING_FACTOR, outerBull: 1.3, bull: 1.3 } },
    levels: [
      {
        description: "They land with a thud: your bull and your outer bull score 40% more.",
        numbers: { outerBull: 1.4, bull: 1.4 },
      },
      {
        description: "They land with a thud: your bull and your outer bull score 50% more.",
        numbers: { outerBull: 1.5, bull: 1.5 },
      },
    ],
  },
  {
    id: "top-shelf-only",
    kind: "upgrade",
    name: "Top Shelf Only",
    description:
      "With more than 170 left, your trebles score 50% more, but your singles score 40% less.",
    rarity: "legendary",
    tags: ["darts"],
    traits: ["treble"],
    effect: {
      type: "early-score",
      numbers: { above: 170, ...NO_RING_FACTOR, treble: 1.5, single: 0.6 },
    },
  },
  {
    id: "wild-double",
    kind: "upgrade",
    name: "Wild Double",
    description: "Who is counting? You can finish a leg on any bed at all.",
    rarity: "legendary",
    tags: ["darts", "finish"],
    traits: ["treble", "double"],
    effect: {
      type: "ring-finish",
      numbers: { single: 1, double: 1, treble: 1, outerBull: 1, bull: 1 },
    },
  },
  // The gold.
  {
    id: "pint-money",
    kind: "upgrade",
    name: "Pint Money",
    description: "The regulars chip in: every double and bull you hit pays 3 more gold.",
    rarity: "common",
    tags: ["economy"],
    traits: ["gold", "double"],
    effect: { type: "ring-gold", numbers: { ...NO_RING_AMOUNT, double: 3, bull: 3 } },
    levels: [
      {
        description: "The regulars chip in: every double and bull you hit pays 5 more gold.",
        numbers: { double: 5, bull: 5 },
      },
      {
        description: "The regulars chip in: every double and bull you hit pays 7 more gold.",
        numbers: { double: 7, bull: 7 },
      },
    ],
  },
  {
    id: "bull-market",
    kind: "upgrade",
    name: "Bull Market",
    description: "Buy low, throw high: your bull and your outer bull pay 4 more gold.",
    rarity: "common",
    tags: ["economy"],
    traits: ["gold", "bull"],
    effect: { type: "ring-gold", numbers: { ...NO_RING_AMOUNT, outerBull: 4, bull: 4 } },
  },
  {
    id: "prize-cheque",
    kind: "upgrade",
    name: "Prize Cheque",
    description: "The big cardboard kind: every checkout pays 15 more gold.",
    rarity: "common",
    tags: ["economy", "checkout"],
    traits: ["gold", "double"],
    effect: { type: "checkout-gold", numbers: { checkout: 15 } },
  },
  {
    id: "gold-watch",
    kind: "upgrade",
    name: "Gold Watch",
    description: "A retirement gift that runs slow: you get 5 more seconds for each visit.",
    rarity: "common",
    tags: ["economy", "clock"],
    traits: ["gold"],
    effect: { type: "visit-time", numbers: { ms: 5000 } },
  },
  {
    id: "tab-runner",
    kind: "upgrade",
    name: "Tab Runner",
    description: "On the tab: each dart that pays gold pays 1 more gold for every streak level.",
    rarity: "uncommon",
    tags: ["economy", "streak"],
    traits: ["gold"],
    effect: { type: "streak-gold", numbers: { goldPerLevel: 1 } },
  },
  {
    id: "silver-service",
    kind: "upgrade",
    name: "Silver Service",
    description: "Served with a flourish: every treble you hit pays 2 more gold.",
    rarity: "uncommon",
    tags: ["economy"],
    traits: ["gold", "treble"],
    effect: { type: "ring-gold", numbers: { ...NO_RING_AMOUNT, treble: 2 } },
  },
  {
    id: "same-again",
    kind: "upgrade",
    name: "Same Again",
    description: "A dart in the same number as the one before it in the visit pays 2 more gold.",
    rarity: "uncommon",
    tags: ["economy"],
    traits: ["gold", "bull"],
    effect: { type: "repeat-gold", numbers: { gold: 2 } },
  },
  {
    id: "tip-jar",
    kind: "upgrade",
    name: "Tip Jar",
    description: "A checkout pays 10% of the gold you hold, up to 30 more.",
    rarity: "rare",
    tags: ["economy", "checkout"],
    traits: ["gold"],
    effect: { type: "checkout-interest", numbers: { rate: 0.1, max: 30 } },
  },
  {
    id: "crowd-pleaser",
    kind: "upgrade",
    name: "Crowd Pleaser",
    description: "With the crowd at least 60% full, each dart that pays gold pays 2 more.",
    rarity: "rare",
    tags: ["economy", "crowd"],
    traits: ["gold", "bull"],
    effect: { type: "crowd-gold", numbers: { atLeast: 60, gold: 2 } },
  },
  {
    id: "encore",
    kind: "upgrade",
    name: "Encore",
    description: "They want to see it again: a visit that scores 100 or more pays 10 gold.",
    rarity: "rare",
    tags: ["economy"],
    traits: ["gold", "treble"],
    effect: { type: "visit-gold", numbers: { atLeast: 100, gold: 10 } },
  },
  {
    id: "golden-arrows",
    kind: "upgrade",
    name: "Golden Arrows",
    description: "Plated, at least: every dart that pays gold pays double.",
    rarity: "legendary",
    tags: ["economy"],
    traits: ["gold"],
    effect: { type: "gold-scale", numbers: { dart: 2, maximum: 1, checkout: 1 } },
  },
]);
