import type { SceneFactory } from "../render/view";

/**
 * A scenario is a named, seeded starting state that tests and screenshots load with
 * `?scenario=<name>&seed=<seed>`. Scenarios exist only in dev and test builds.
 *
 * To add one, append an entry here. The e2e suite then checks, for each of its shot seeds, that it
 * boots and renders the same pixels on every load, and saves that screenshot (`pnpm e2e`, or
 * `pnpm shots` for only these checks). This file must stay free of runtime imports, because the
 * Playwright tests read it in Node.
 */
export interface Scenario {
  /** Lowercase words joined by hyphens. It names the URL parameter and the screenshot files. */
  readonly name: string;
  /** What the scenario shows, in one sentence. */
  readonly description: string;
  /** The seeds `pnpm shots` captures. Without them it uses `DEFAULT_SEED`. */
  readonly shotSeeds?: readonly string[];
  /**
   * How much frozen time passes before the screenshot, in milliseconds. The determinism check in
   * the e2e suite compares two loads at this same moment. Defaults to 0, the first frame.
   */
  readonly shotAtMs?: number;
  /** Loads the scene on demand, so scenarios cost nothing until one is picked. */
  load(): Promise<SceneFactory>;
}

/** The seed a page uses when the URL gives none. */
export const DEFAULT_SEED = "1";

export const SCENARIO_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const scenarios: readonly Scenario[] = [
  {
    name: "board-default",
    description: "The regulation board in the first venue, seen from the oche.",
    load: async () => (await import("./boards")).defaultBoard(),
  },
  {
    name: "board-treble-1-5x",
    description: "The board with its treble ring 1.5 times as wide, seen from the oche.",
    load: async () => (await import("./boards")).wideTreble(),
  },
  {
    name: "board-widest",
    description:
      "The widest rings a run can have: the Old Pair with Fat Wire, Dinner Plate, Bullseye Lens and Old Faithful at their top levels, seen from the oche.",
    load: async () => (await import("./boards")).widestRings(),
  },
  {
    name: "venue-back-room",
    description:
      "A leg at the Back Room: brick, the open cabinet and smoke drifting through the lamplight.",
    shotAtMs: 2000,
    load: async () => (await import("./venues")).venueLeg("back-room"),
  },
  {
    name: "venue-harbour-bar",
    description:
      "A leg at the Harbour Bar: teal boards, the lifebuoy, and the lamps and the horizon at the top of a swing.",
    shotAtMs: 7700,
    load: async () => (await import("./venues")).venueLeg("harbour-bar"),
  },
  {
    name: "venue-ski-lodge",
    description:
      "A leg at the Ski Lodge: logs, crossed skis and frost creeping over the board's edge.",
    shotAtMs: 8000,
    load: async () => (await import("./venues")).venueLeg("ski-lodge"),
  },
  {
    name: "venue-league-final",
    description:
      "A leg at the League Final: the curtain, the bulbs, the follow spots and a camera flash.",
    shotAtMs: 3100,
    load: async () => (await import("./venues")).venueLeg("league-final"),
  },
  {
    name: "venue-sports-hall",
    description:
      "A leg in the sports hall: the partition, the foam mats, the other boards and the referee's desk.",
    shotAtMs: 2000,
    load: async () => (await import("./venues")).venueLeg("sports-hall"),
  },
  {
    name: "venue-stage-tour",
    description:
      "A leg on the big stage as most of the tour's events have it: royal blue and brass.",
    shotAtMs: 2000,
    load: async () => (await import("./venues")).venueLeg("stage-tour"),
  },
  {
    name: "venue-stage-thursday",
    description: "A leg on the big stage on a league night: violet, with neon chevrons.",
    shotAtMs: 2000,
    load: async () => (await import("./venues")).venueLeg("stage-thursday"),
  },
  {
    name: "venue-stage-seaside",
    description: "A leg on the big stage by the sea: a shell, the pier and the waves.",
    shotAtMs: 2000,
    load: async () => (await import("./venues")).venueLeg("stage-seaside"),
  },
  {
    name: "venue-stage-world",
    description: "A leg on the big stage at the World Championship: green and gold, with a laurel.",
    shotAtMs: 2000,
    load: async () => (await import("./venues")).venueLeg("stage-world"),
  },
  {
    name: "throw-aim",
    description: "Aiming at the treble 20, with the reticle swayed off the aim point.",
    shotAtMs: 1500,
    load: async () => (await import("./throws")).aim(),
  },
  {
    name: "throw-breathe",
    description:
      "Aiming at the bull with a held breath: the reticle drawn in, the breath draining.",
    shotAtMs: 1300,
    load: async () => (await import("./throws")).breathe(),
  },
  {
    name: "throw-flight",
    description: "A dart just out of the hand, flying at the treble 20.",
    shotAtMs: 625,
    load: async () => (await import("./throws")).flight(),
  },
  {
    name: "throw-visit",
    description: "Three darts thrown at the treble 20, stuck in the board, with the score updated.",
    shotAtMs: 2600,
    load: async () => (await import("./throws")).visit(),
  },
  {
    name: "throw-misses",
    description: "Three darts that miss the scoring area: in the surround, the cabinet and a door.",
    shotAtMs: 2600,
    load: async () => (await import("./throws")).misses(),
  },
  {
    name: "hand-rest",
    description:
      "The player's hand holding a dart, drawn back and ready to throw at the treble 20.",
    shotAtMs: 850,
    load: async () => (await import("./hand")).handThrow(),
  },
  {
    name: "hand-release",
    description:
      "The step the dart leaves the hand: the fingers open, the dart just ahead of them.",
    shotAtMs: 917,
    load: async () => (await import("./hand")).handThrow(),
  },
  {
    name: "hand-flight",
    description: "The dart halfway to the treble 20 with its trail, the hand following through.",
    shotAtMs: 1034,
    load: async () => (await import("./hand")).handThrow(),
  },
  {
    name: "landing-single",
    description: "A dart just landed: a puff of specks in the 6.",
    shotAtMs: 1300,
    load: async () => (await import("./hand")).landingSingle(),
  },
  {
    name: "landing-double",
    description: "A dart just landed: two rings on the double 16.",
    shotAtMs: 1300,
    load: async () => (await import("./hand")).landingDouble(),
  },
  {
    name: "landing-treble",
    description: "A dart just landed: three rings and a burst on the treble 20.",
    shotAtMs: 1300,
    load: async () => (await import("./hand")).landingTreble(),
  },
  {
    name: "landing-outer-bull",
    description: "A dart just landed: a dashed ring around the 25.",
    shotAtMs: 1300,
    load: async () => (await import("./hand")).landingOuterBull(),
  },
  {
    name: "landing-bull",
    description: "A dart just landed: a sunburst from the bull.",
    shotAtMs: 1300,
    load: async () => (await import("./hand")).landingBull(),
  },
  {
    name: "landing-miss",
    description: "A dart just landed: a chalked cross and falling dust beside the board.",
    shotAtMs: 1300,
    load: async () => (await import("./hand")).landingMiss(),
  },
  {
    name: "leg-hud",
    description:
      "Mid-leg against the AI on 100: a dart in the treble 20, the checkout route and the visit timer.",
    shotAtMs: 4000,
    load: async () => (await import("./legs")).hud(),
  },
  {
    name: "leg-opponent",
    description: "The AI's visit: its first dart in the board, its second in the air.",
    shotAtMs: 1750,
    load: async () => (await import("./legs")).opponent(),
  },
  {
    name: "leg-won",
    description: "The player checks out 40 on the double 20, and the result card shows the win.",
    shotAtMs: 2600,
    load: async () => (await import("./legs")).won(),
  },
  {
    name: "leg-maximum",
    description:
      "The player opens with three darts in the treble 20, and the callout calls the 180.",
    shotAtMs: 2000,
    load: async () => (await import("./legs")).maximum(),
  },
  {
    name: "leg-lost",
    description:
      "The AI, who started the leg, checks out 32 (16, then the double 8), and the result card shows the loss.",
    shotSeeds: ["16"],
    shotAtMs: 3600,
    load: async () => (await import("./legs")).lost(),
  },
  {
    name: "leg-hot-streak",
    description:
      "After a 180 and the opponent's visit, two more trebles on a hot streak: the gold, the streak, the crowd and a dart's gold floating up.",
    shotAtMs: 9050,
    load: async () => (await import("./legs")).hotStreak(),
  },
  {
    name: "leg-spare-flight",
    description:
      "On 170 with the Spare Flight: the widest checkout route, T20 T20 Bull. Played on, the visit gains a fourth dart.",
    load: async () => (await import("./legs")).spareFlight(),
  },
  {
    name: "leg-own-board",
    description:
      "The player's own board, with treble and double rings as wide as upgrades, levels and sets make them. Played on, the rings slide to the house's widths for the opponent's visit and back again.",
    load: async () => (await import("./legs")).ownBoard(),
  },
  {
    name: "leg-changed-scores",
    description:
      "Upgrades that change what fields score, and the number beside the aim that shows it: more for trebles, bulls and the 5, nothing for singles. It fades as smoke drifts over the aim. The mouse aims.",
    load: async () => (await import("./legs")).changedScores(),
  },
  {
    name: "leg-wide-labels",
    description:
      "A visit of four darts with the widest labels: a miss and three bulls. Played on, the next visit is a miss and two bulls.",
    shotAtMs: 2600,
    load: async () => (await import("./legs")).wideLabels(),
  },
  {
    name: "leg-banter",
    description:
      "The player opens a 301 with a 180 and Berta the piste basher answers: her line over her portrait at the bottom left. Played on, the player busts, then checks out.",
    shotAtMs: 2600,
    load: async () => (await import("./cast")).banter(),
  },
  {
    name: "crowd-back-room",
    description: "A 180 cheered by the regulars at the Back Room, beer mats in the air.",
    shotAtMs: 2950,
    load: async () => (await import("./moments")).cheer("back-room"),
  },
  {
    name: "crowd-harbour-bar",
    description: "A 180 cheered by the dockers at the Harbour Bar, signal flags in the air.",
    shotAtMs: 2950,
    load: async () => (await import("./moments")).cheer("harbour-bar"),
  },
  {
    name: "crowd-ski-lodge",
    description: "A 180 cheered by the cabin at the Ski Lodge, snow in the air.",
    shotAtMs: 2950,
    load: async () => (await import("./moments")).cheer("ski-lodge"),
  },
  {
    name: "crowd-league-final",
    description: "A 180 cheered by the hall at the League Final, confetti in the air.",
    shotAtMs: 2950,
    load: async () => (await import("./moments")).cheer("league-final"),
  },
  {
    name: "moment-push-in",
    description:
      "One dart from winning: the camera most of the way in on the double 10, the crowd leaning in. Played on, the player checks out.",
    shotAtMs: 5000,
    load: async () => (await import("./moments")).finish("harbour-bar"),
  },
  {
    name: "moment-punch-in",
    description: "The player checks out on the double 10, and the camera is all the way in on it.",
    shotAtMs: 6500,
    load: async () => (await import("./moments")).finish("ski-lodge"),
  },
  {
    name: "moment-bust",
    description: "The player busts, and the crowd groans, some with their hands on their heads.",
    shotAtMs: 1500,
    load: async () => (await import("./moments")).bust("back-room"),
  },
  {
    name: "moment-run-won",
    description:
      "The player checks out the last leg of a run at the League Final: the whole hall up, and confetti all over it.",
    shotAtMs: 4300,
    load: async () => (await import("./moments")).runWon(),
  },
  {
    name: "moment-free",
    description:
      "On 40 in the Back Room with a hand that never misses, for tests to throw at the finish.",
    load: async () => (await import("./moments")).free(),
  },
  {
    name: "moment-moved",
    description:
      "A leg that has just moved from the Back Room to the League Final. Played on, the player hits a 180 there.",
    shotAtMs: 400,
    load: async () => (await import("./moments")).movedIn(),
  },
  {
    name: "cast-gallery",
    description: "Every portrait of the cast with its name. No game behind it.",
    load: async () => (await import("./cast")).gallery(),
  },
  {
    name: "hazards-board",
    description:
      "Board hazards built up late in a leg: the board turning, numbers swapped and the bull worn down, with three darts turning in the board and the hazards listed in the HUD.",
    shotAtMs: 2600,
    load: async () => (await import("./hazards")).board(),
  },
  {
    name: "hazards-power-cut",
    description:
      "A power cut at full strength at the bottom of a dip, with a sticky floor and last call listed in the HUD and the visit timer cut short.",
    shotAtMs: 2667,
    load: async () => (await import("./hazards")).powerCut(),
  },
  {
    name: "hazard-jukebox",
    description:
      "The Back Room's jukebox at its cap, on a quick record: its lights glow on the wall round the cabinet.",
    shotAtMs: 1900,
    load: async () => (await import("./venue-hazards")).atCap("jukebox"),
  },
  {
    name: "hazard-smoke-bank",
    description:
      "The Back Room's smoke at its cap, with the bank halfway over the board and two darts in it.",
    shotAtMs: 4300,
    load: async () => (await import("./venue-hazards")).atCap("smoke-bank"),
  },
  {
    name: "hazard-heavy-swell",
    description:
      "The Harbour Bar's swell at its cap: the board swung to one side in its lifebuoy, with two darts in it.",
    shotAtMs: 1700,
    load: async () => (await import("./venue-hazards")).atCap("heavy-swell"),
  },
  {
    name: "hazard-iced-rings",
    description:
      "The Ski Lodge's black ice at its cap: the treble and the double narrowed, with ice where they were.",
    shotAtMs: 1900,
    load: async () => (await import("./venue-hazards")).atCap("iced-rings"),
  },
  {
    name: "hazard-thin-air",
    description:
      "The Ski Lodge's thin air at its cap: the breath run out after two darts of the visit.",
    shotAtMs: 1900,
    load: async () => (await import("./venue-hazards")).atCap("thin-air"),
  },
  {
    name: "hazard-spotlight",
    description:
      "The League Final's spotlight at its cap: one pool of light on the board, and the rest of the hall in the dark.",
    shotAtMs: 2400,
    load: async () => (await import("./venue-hazards")).atCap("spotlight"),
  },
  {
    name: "hazard-introduced",
    description: "A hazard at the start of a leg, where the HUD says what it does.",
    load: async () => (await import("./venue-hazards")).introduced("heavy-swell"),
  },
  {
    name: "hazard-checked-out",
    description:
      "A short leg the player checks out while its hazard is still building, with the checkout called out.",
    shotAtMs: 2200,
    load: async () => (await import("./venue-hazards")).checkedOut(),
  },
  {
    name: "hazards-build-up",
    description:
      "All twelve hazards in one leg at the Ski Lodge, a visit short of their first level. Played on, they build up together.",
    load: async () => (await import("./venue-hazards")).buildingUp(),
  },
  {
    name: "hazards-build-up-moved",
    description: "The same in the League Final, right after the leg has moved there.",
    shotAtMs: 400,
    load: async () => (await import("./venue-hazards")).buildingUp(true),
  },
  {
    name: "run-start",
    description:
      "Straight past the title into play: the run saved in the page's storage, continued, or else a new run on the URL's seed, saved there. Tests start runs here.",
    load: async () => (await import("./runs")).start(),
  },
  {
    name: "menu-title",
    description:
      "The title over the board, with a run saved in the shop to continue, New run and its seed field, and Settings.",
    load: async () => (await import("./runs")).title(),
  },
  {
    name: "menu-title-new",
    description:
      "The title as somebody new sees it: the lesson first, New run right under it, and nothing to continue.",
    load: async () => (await import("./lesson")).newPlayer(),
  },
  {
    name: "lesson-hazard",
    description:
      "The lesson at its hazard: what to do in the strip under the board, the most of the HUD it shows, and what the hazard does on the right.",
    shotAtMs: 600,
    load: async () => (await import("./lesson")).lessonFrom("hazard"),
  },
  {
    name: "lesson-shop",
    description:
      "The lesson's shop: gold from the first leg won, and the answer to the coming hazard first on the counter.",
    load: async () => (await import("./lesson")).lessonFrom("shop"),
  },
  {
    name: "lesson-end",
    description: "The lesson's last card: what a run adds, and a new run or the menu to go on to.",
    load: async () => (await import("./lesson")).lessonEnd(),
  },
  {
    name: "run-first-shop",
    description:
      "The first shop of a player's first run, with a line on what it is for, over the fullest counter there is.",
    shotAtMs: 600,
    load: async () => (await import("./lesson")).firstShop(),
  },
  {
    name: "leg-first-hazard",
    description:
      "The hint of a run's first hazards, as they begin to act, under a twist and a habit: the fullest its column gets.",
    shotAtMs: 600,
    load: async () => (await import("./lesson")).firstHazard(),
  },
  {
    name: "run-paused",
    description:
      "The pause menu over a new run's first leg: where the run stands, its seed to copy, Resume, Settings and Quit to menu.",
    load: async () => (await import("./runs")).paused(),
  },
  {
    name: "run-shop",
    description:
      "The shop after the first leg: gold, three offers (one sold, one too dear), the staples, two upgrades bought with their sell buttons, Reroll and Continue.",
    load: async () => (await import("./runs")).shop(),
  },
  {
    name: "run-shop-full",
    description:
      "The shop after the fourth leg with every slot taken: upgrades at higher levels, the sets they make up with their bonuses in force, the next levels on the counter and an offer with no slot for it.",
    load: async () => (await import("./runs")).shopFull(),
  },
  {
    name: "run-shop-three-slots",
    description:
      "The shop after the first leg with the All-Weathers: three slots, so the bonuses for a full set of four are out of reach.",
    load: async () => (await import("./runs")).shopThreeSlots(),
  },
  {
    name: "run-choice",
    description:
      "After three legs won and the shop left, the fourth leg's two opponent cards at the Harbour Bar: Nell, the riskier rival, on a short leg of 301, and Bram, the gentler, with a side bet.",
    load: async () => (await import("./runs")).choice(),
  },
  {
    name: "boss-back-room",
    description:
      "The first boss announced before the leg: Peg, her house rule and what beating her pays, over the Back Room.",
    load: async () => (await import("./bosses")).announced("landlady"),
  },
  {
    name: "boss-league-final",
    description:
      "The last boss announced before the last leg: Hortense, whose rule brings back the other three.",
    load: async () => (await import("./bosses")).announced("chairwoman"),
  },
  {
    name: "rule-last-orders",
    description:
      "A leg under Peg's house rule: her trebles have cut the player's visit timer, and the HUD says by how much.",
    load: async () => (await import("./bosses")).houseRule("landlady"),
  },
  {
    name: "rule-closed-for-inspection",
    description:
      "A leg under Desmond's house rule: a quarter of the board shut and in shade, the 20 in it, and a dart in the board.",
    load: async () => (await import("./bosses")).houseRule("harbourmaster"),
  },
  {
    name: "rule-second-helpings",
    description:
      "A leg under Anselm's house rule: he throws, well fed by two of the player's darts in one number.",
    load: async () => (await import("./bosses")).houseRule("lodge-keeper"),
  },
  {
    name: "rule-any-other-business",
    description:
      "Late in the last leg under Hortense's house rule: a quarter shut, the clock cut and her well fed, the most the HUD says about a rule.",
    load: async () => (await import("./bosses")).houseRule("chairwoman"),
  },
  {
    name: "habit-shuts-up-shop",
    description:
      "A leg against Nell, whose habit has shut the number the player hit twice: in shade on the board, and named in the HUD.",
    load: async () => (await import("./bosses")).habit(),
  },
  {
    name: "moment-boss-beaten",
    description:
      "The player checks out against a boss: the bell, the whole room up and more in the air than for any other leg.",
    shotAtMs: 4300,
    load: async () => (await import("./bosses")).bossBeaten(),
  },
  {
    name: "twist-closing-time",
    description:
      "Closing Time: the player's first visit of a leg, with the shorter visit timer running down.",
    shotAtMs: 5000,
    load: async () => (await import("./twists")).twistLeg("closing-time"),
  },
  {
    name: "twist-head-start",
    description: "Head Start: the first moment of a leg the rival starts 40 points ahead.",
    load: async () => (await import("./twists")).twistLeg("head-start"),
  },
  {
    name: "twist-stay-on",
    description: "Winner Stays On: the player has scored 100 or more and throws again.",
    load: async () => (await import("./twists")).twistLeg("stay-on"),
  },
  {
    name: "twist-quiet-night",
    description:
      "Quiet Night: two darts in a board with narrow treble and double rings, and no hazards in the leg.",
    shotAtMs: 1000,
    load: async () => (await import("./twists")).twistLeg("quiet-night"),
  },
  {
    name: "twist-any-way-home",
    description: "Any Way Home: a checkout route that ends in a single.",
    shotAtMs: 1000,
    load: async () => (await import("./twists")).twistLeg("any-way-home"),
  },
  {
    name: "twist-rowdy-house",
    description: "Rowdy House: a loud crowd, and the hand at its shakiest.",
    shotAtMs: 1300,
    load: async () => (await import("./twists")).twistLeg("rowdy-house"),
  },
  {
    name: "run-summary",
    description:
      "The summary of a run lost on its fifth leg, at the second venue: legs won, venue reached, darts, average, best visit and checkouts.",
    load: async () => (await import("./runs")).summary(),
  },
  {
    name: "run-summary-earned",
    description:
      "The summary of a new player's first run, with what it unlocked and achieved under the numbers.",
    load: async () => (await import("./progress")).summaryEarned(),
  },
  {
    name: "run-spare-leg",
    description:
      "The result card of a leg lost on Tuesday Night: a spare leg covers it, so it is played again.",
    shotAtMs: 3600,
    load: async () => (await import("./nights")).spareLeg(),
  },
  {
    name: "run-no-hints",
    description:
      "A leg on Saturday Night without the hints: the player is on 100 and gets no route.",
    shotAtMs: 600,
    load: async () => (await import("./nights")).noHints(),
  },
  {
    name: "style-choice",
    description:
      "The starting styles for a new run: four cards with what each gives and costs, the last used one in focus, and a locked one with what opens it.",
    load: async () => (await import("./progress")).styleChoice(),
  },
  {
    name: "leg-four-darts",
    description:
      "A leg with a style of four darts a visit: three are in the board, and the visit has a slot for each.",
    shotAtMs: 2900,
    load: async () => (await import("./progress")).fourDarts(),
  },
  {
    name: "record-book",
    description:
      "The record book of a player some runs in, opened from the title: the lifetime stats, with the unlocks and the achievements a tab away.",
    load: async () => (await import("./progress")).recordBook(),
  },
  {
    name: "daily-title",
    description:
      "The title of a regular with a saved run and two tries at the day's daily run: its entry has the date and the best.",
    load: async () => (await import("./daily")).dailyTitle(),
  },
  {
    name: "daily-question",
    description:
      "The question about yesterday's daily run, which isn't finished: go on with it, or start the new day's.",
    load: async () => (await import("./daily")).dailyQuestion(),
  },
  {
    name: "daily-summary",
    description:
      "The summary of a daily run thrown with the sway assist, with the day's best and the tries under its score.",
    load: async () => (await import("./daily")).dailySummary(),
  },
  {
    name: "leg-earned",
    description:
      "The notes of what the player just earned, in the right column at the oche, clear of the board: three at once.",
    shotAtMs: 1500,
    load: async () => (await import("./progress")).legEarned(),
  },
  {
    name: "leg-earned-twist",
    description:
      "The same notes under a habit, a twist and two hazards, the fullest the right column gets.",
    shotAtMs: 1500,
    load: async () => (await import("./progress")).twistEarned(),
  },
  {
    name: "benchmark",
    description:
      "The game playing itself, run after run through every venue, for the measurements.",
    load: async () => (await import("./benchmark")).benchmark(),
  },
  {
    name: "store-run",
    description:
      "The moments of real runs on the store page and in the trailer, one for each seed: the names are in store/moments.ts. The shot is the dart that wins a run, against Hortense.",
    shotSeeds: ["last-leg"],
    shotAtMs: 1650,
    load: async () => (await import("./store/runs")).storeRun(),
  },
  {
    name: "store-art",
    description:
      "The store page's pictures and the trailer's cards, one for each seed: the names are in store/pictures.ts. The shot is the main capsule.",
    shotSeeds: ["main-capsule"],
    load: async () => (await import("./store/art")).storeArt(),
  },
  {
    name: "career-faces",
    description: "The 128 faces of a floor event's field. No game behind them.",
    load: async () => (await import("./career/faces")).field(),
  },
  {
    name: "career-faces-ageing",
    description: "Five people of the tour from 18 to 74, a row for each. No game behind them.",
    load: async () => (await import("./career/faces")).ageing(),
  },
  {
    name: "career-tournament",
    description:
      "A whole Floor Event of a real career, from the page before its first match: played, joined or simulated, and kept in the page's storage.",
    load: async () => (await import("./career/board")).tournament(),
  },
  {
    name: "career-bull",
    description: "A career's match about to begin: one dart each at the bull for the first throw.",
    load: async () => (await import("./career/board")).boardAt({}),
  },
  {
    name: "career-board",
    description:
      "A career's match two legs in, with the score of a broadcast in the corner and a few visits thrown.",
    load: async () => (await import("./career/board")).boardAt({ legs: 2, on: 21_000 }),
  },
  {
    name: "career-short",
    description:
      "A career's match of a few darts, against somebody who rarely finishes: from the throw at the bull to the result.",
    load: async () =>
      (await import("./career/board")).boardAt({
        setup: { length: { legs: 2 }, startScore: 40 },
        rival: 25,
      }),
  },
  {
    name: "career-decider",
    description:
      "The deciding leg of a career's match with everything hanging on it, one double from the end, with the heart at the edge of the picture.",
    load: async () =>
      (await import("./career/board")).boardAt({
        setup: {
          stage: { crowd: 1, television: true, stake: 1 },
          startScore: 40,
          firstStarter: 0,
        },
        hand: 60,
        legs: "decider",
      }),
  },
  {
    name: "career-walk-on",
    description:
      "The player walks on to the big stage in their own colour, and the match begins. The seed names the event: world, seaside, tour or thursday.",
    shotSeeds: ["world"],
    shotAtMs: 2600,
    load: async () => (await import("./career/walk-on")).walkOn(),
  },
  {
    name: "career-sets",
    description: "A career's match in sets, a few legs in, with the sets in a column of their own.",
    load: async () =>
      (await import("./career/board")).boardAt({
        setup: { length: { legs: 2, sets: 2 }, startScore: 40 },
        legs: 1,
      }),
  },
  {
    name: "career-practice",
    description:
      "The office of a career with a training drill in its week, to be played at the board and kept in the page's storage.",
    load: async () => (await import("./career/drills")).practice(),
  },
  {
    name: "career-drill",
    description:
      "A career's training drill at the board, a few darts in. The seed is the drill: clock, hundred-at-twenty, doubles-ladder, one-two-one, pressure, long-breath or practice-match.",
    shotSeeds: ["pressure"],
    load: async () => (await import("./career/drills")).drillAt(),
  },
  {
    name: "career-title",
    description:
      "The title with the way to the career on it, and the career behind it, from its office to back here.",
    load: async () => (await import("./career/scenes")).careerFromTitle(),
  },
  {
    name: "career-trouble",
    description:
      "The title with a career behind it that can't be opened, because another program holds its file.",
    load: async () => (await import("./career/scenes")).careerInTrouble(),
  },
  {
    name: "career-new",
    description:
      "Making a player for a new career: the form, with the licence as it will be printed beside it.",
    load: async () => (await import("./career/scenes")).newCareer(),
  },
  {
    name: "career-office",
    description:
      "The office of a career in its third season: the week on paper, the race on the slate, messages and the season.",
    load: async () => (await import("./career/scenes")).careerAt("tour"),
  },
  {
    name: "career-pub",
    description:
      "The office of a career in its first weeks, without a card: the pub league's table is the race.",
    load: async () => (await import("./career/scenes")).careerAt("pub"),
  },
  {
    name: "career-last-night",
    description:
      "The office with the pub league's last match before its break due, and nothing entered after it.",
    load: async () => (await import("./career/scenes")).careerAt("last-night"),
  },
  {
    name: "career-break",
    description:
      "The office once the pub league rests, with nothing entered: the next open is the thing to do.",
    load: async () => (await import("./career/scenes")).careerAt("break"),
  },
  {
    name: "career-broke",
    description:
      "The office in the same break with a debt: it says what the next open costs, and offers none.",
    load: async () => (await import("./career/scenes")).careerAt("broke"),
  },
  {
    name: "career-opens",
    description: "The messages, with the landlord asking whether to enter the weekend opens.",
    load: async () => (await import("./career/scenes")).careerAt("opens", { kind: "messages" }),
  },
  {
    name: "career-asks",
    description: "The messages, with an offer that waits for an answer.",
    load: async () => (await import("./career/scenes")).careerAt("asks", { kind: "messages" }),
  },
  {
    name: "career-card",
    description: "The messages, with the letter about a card just won, which asks what to enter.",
    load: async () => (await import("./career/scenes")).careerAt("card", { kind: "messages" }),
  },
  {
    name: "career-calendar",
    description: "The season's calendar with what the player can enter, and an event beside it.",
    load: async () => (await import("./career/scenes")).careerAt("tour", { kind: "calendar" }),
  },
  {
    name: "career-rankings",
    description:
      "The World Ranking round the player, with the lines across it and what drops out for them.",
    load: async () => (await import("./career/scenes")).careerAt("tour", { kind: "rankings" }),
  },
  {
    name: "career-draw",
    description:
      "The draw of a Floor Event being played, as a tree of 128, at the player's section.",
    load: async () =>
      (await import("./career/scenes")).careerAt("match", { kind: "draw", event: "3:floor-07" }),
  },
  {
    name: "career-draw-names",
    description: "The same draw with the longest name there can be on every line of it.",
    load: async () =>
      (await import("./career/scenes")).careerAt("names", { kind: "draw", event: "3:floor-07" }),
  },
  {
    name: "career-match",
    description:
      "Before a match: both players side by side, what is at stake, and the ways to take it.",
    load: async () => (await import("./career/scenes")).careerAt("match", { kind: "match" }),
  },
  {
    name: "career-result",
    description: "After a match: the score, both players' figures and the way through the draw.",
    load: async () =>
      (await import("./career/scenes")).careerAt("result", { kind: "match-result" }),
  },
  {
    name: "career-week-over",
    description: "After a week with an event: how far it went, what it paid and the ranking.",
    load: async () => (await import("./career/scenes")).careerAt("after", { kind: "event-result" }),
  },
  {
    name: "career-player",
    description:
      "The page of somebody the player has met: figures, places, last events, seasons, titles.",
    load: async () => (await import("./career/scenes")).opponentsPage(),
  },
  {
    name: "career-history",
    description: "The player's own history: two curves, the seasons and what they came to.",
    load: async () => (await import("./career/scenes")).careerAt("tour", { kind: "history" }),
  },
  {
    name: "career-training",
    description: "Training: the six attributes, the plan of every week and the drills.",
    load: async () => (await import("./career/scenes")).careerAt("tour", { kind: "training" }),
  },
  {
    name: "career-money",
    description: "The money: the account, who pays, and what it buys.",
    load: async () => (await import("./career/scenes")).careerAt("tour", { kind: "money" }),
  },
  {
    name: "career-owing",
    description: "The money with nothing in the account, and a debt.",
    load: async () => (await import("./career/scenes")).careerAt("owing", { kind: "money" }),
  },
];

export function findScenario(name: string): Scenario | undefined {
  return scenarios.find((s) => s.name === name);
}

/** When to capture `scenario`, in milliseconds of frozen time. */
export function shotAtMs(scenario: Scenario): number {
  return scenario.shotAtMs ?? 0;
}

/** The seeds to capture for `scenario`. */
export function shotSeeds(scenario: Scenario): readonly string[] {
  return scenario.shotSeeds && scenario.shotSeeds.length > 0 ? scenario.shotSeeds : [DEFAULT_SEED];
}
