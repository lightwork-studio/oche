import { describe, expect, it } from "vitest";
import { checksum } from "../checksum";
import { findCharacter } from "../content/cast";
import { GAME_CONTENT } from "../content/game";
import { drawHazards, drawPeople, PLACEHOLDER_LADDER } from "../content/ladder";
import { UPGRADE_CONTENT } from "../content/upgrades";
import { currentLeg, type MatchAction, replay } from "../match/match";
import { summarizePlay, throwParamsOf } from "../play/play";
import { SNAPSHOT_LIMITS } from "../play/snapshot";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import { autoplay, autoplayInput } from "./autoplay";
import { drawChoice, drawFoe } from "./choice";
import { dealKey, dealLeg } from "./deal";
import { WALLET_MAX } from "./economy";
import { loseLeg } from "./losing";
import { finishLeg, readRunState, runStats } from "./run";
import {
  checksumOf,
  decodeRunSave,
  encodeRunSave,
  MIGRATIONS,
  type Migration,
  migrate,
  NewerSaveError,
  PLACEHOLDER_PRICES,
  SAVE_FORMAT,
  SAVE_VERSION,
  SaveError,
  v1ToV2,
  v2ToV3,
  v3ToV4,
  v4ToV5,
  v5ToV6,
  v6ToV7,
  v7ToV8,
  v8ToV9,
  v9ToV10,
  v10ToV11,
  v11ToV12,
  v12ToV13,
  v13ToV14,
  v14ToV15,
  v15ToV16,
} from "./save";
import { type RunSave, resumeRunSession, startRunSession } from "./session";

const LADDER = PLACEHOLDER_LADDER;
const OPTIONS = { ladder: LADDER };
const STEP = 1000 / 60;

/**
 * A save from every version of the format, as that version wrote it. Never change or regenerate
 * one: they prove that saves players already have keep loading. A new version adds its own file.
 *
 * - `run-v1.save` was written by version 1 after the test player (`autoplay`) had won the first
 *   leg of the seed `fixture-v1` and thrown the first dart of a visit in the second.
 * - `run-v2.save` was written by version 2 after the test player had won the first leg of the seed
 *   `fixture-v2`, with 78 gold and a run score of 1131, and thrown the first dart of a visit in the
 *   second, on a hot streak of 1.
 * - `run-v3.save` was written by version 3 after the test player had won the first five legs of
 *   the seed `fixture-v3-a`, with 442 gold and a run score of 6414, and thrown the first dart of a
 *   visit in the sixth, at the Harbour Bar, on a hot streak of 2. Its hazards that leg are the
 *   spinning board and the sticky floor, both at level 1, with the board turned 34.18° and the
 *   dart stuck in it.
 * - `run-v4.save` was written by version 4 in the shop, after the test player had won the first
 *   three legs of the seed `fixture-v4` with 221 gold and a run score of 3892. It bought the
 *   Practice Grip in the first shop and the Slow Exhale in the second, then in this one rerolled
 *   once (5 gold) and bought a Bar Towel (12). Only the Loose Change and the Closing Bell are left
 *   to offer, and the next leg, the first at the Harbour Bar, has the spinning board and the sticky
 *   floor.
 * - `run-v5.save` was written by version 5 after the test player had won the first three legs of
 *   the seed `fixture-v5-h` with 182 gold and a run score of 4394, buying the Practice Grip, the
 *   Loose Change and the Closing Bell on the way. Before the fourth leg it picked the riskier card
 *   (the Net Mender, with a long night of 701 and 40 gold for the win, over the Deckhand with a
 *   happy hour), and it has thrown the first dart of its third visit, at 401 to the Net Mender's
 *   606. Its hazards that leg are the spinning board and the shrinking bull, both at level 1, with
 *   the board turned 34.18°.
 * - `run-v6.save` was written by version 6 after the test player had won the first three legs of
 *   the seed `fixture-v6-3` with 156 gold and a run score of 3787, buying the Spare Flight and the
 *   Fat Wire in the first shop and the Wide Lane and the Tab Runner in the second. Before the
 *   fourth leg it picked the safer card (the Deckhand, with a happy hour, over the Net Mender with
 *   a short leg). Its first visit took the Spare Flight's fourth dart for 160 (the charge is spent),
 *   and it has thrown the first dart of its second visit, at 281 to the Deckhand's 429, on a hot
 *   streak of 1, with the sticky floor and the shrinking bull at level 0.
 * - `run-v7.save` was written by version 7 after the test player had won the first six legs of the
 *   seed `fixture-v7-1` with 714 gold and a run score of 8608, buying the Fat Wire, the Pint Money,
 *   the Chalked Fingers and the Wide Lane on the way. Before the seventh leg, the first at the Ski
 *   Lodge, it picked the riskier card (Berta the piste basher, with a short leg of 301, over Milo
 *   the lift attendant with a bounty on the 13), and it has thrown the first dart of its third
 *   visit, at 61 to Berta's 141. Its hazards that leg are the spinning board and the shrinking bull,
 *   both at level 1, with the board turned 34.18°.
 * - `run-v8.save` was written by version 8 after the test player had won the first four legs of the
 *   seed `fixture-v8-5` with 166 gold and a run score of 6256. On the way it bought the Chalked
 *   Fingers and raised it to level 3, the Wide Lane and raised it to level 2, the Spare Flight and
 *   the Second Wind, so the first bonuses of the Double Act and the Cool Heads are in force. Before
 *   the fifth leg, at the Harbour Bar, it picked the riskier card (Osric, with a long night of 701
 *   and 40 gold for the win), and it has thrown the first dart of its third visit, at 301 to
 *   Osric's 541, with the Spare Flight's charge spent. Its hazards that leg are the spinning board
 *   and the sticky floor, both at level 1, with the board turned 34.18°.
 * - `run-v9.save` was written by version 9 after the test player had won the first four legs of the
 *   seed `fixture-v9-43` with 426 gold and a run score of 5985, buying the Wide Lane (raised to level
 *   3), the Dinner Plate, the Tab Runner and the Crowd Pleaser. Before the fifth leg, at the Harbour
 *   Bar, it picked the riskier card (Osric, with Winner Stays On and 40 gold for the win). The player
 *   opened with three visits in a row, for 140, 100 and 60, Osric answered with three of his own, for
 *   100, 100 and 26, and the player has thrown the first dart of the next, at 181 to Osric's 275. Its
 *   hazards that leg are the spinning board and the sticky floor, with the board turned 117.13°.
 * - `run-v10.save` was written by version 10 in the player's seventh run, of the seed `fixture-v10-2`,
 *   which can draw from 30 of the 42 upgrades. The test player had won the first four legs with 439
 *   gold and a run score of 4809, buying the Silver Service, the Closing In, the Second Wind and the
 *   Bull Market. Before the fifth leg, at the Harbour Bar, it picked the riskier card (the Tide
 *   Caller, with Winner Stays On and 40 gold for the win), and it has thrown the first dart of a
 *   visit. Its hazards that leg are the spinning board and the shrinking bull, both at level 1, with
 *   the board turned 28.93°.
 * - `run-v10-swell.save` was written by version 10 too, after the venues got hazards of their own and
 *   a dart kept how far the board had swung (`ThrownDart.shift`), which came without a new version.
 *   The test player had won the first three legs of the seed `fixture-v10-swell-1` with 314 gold and a
 *   run score of 4050, buying nothing. Before the fourth leg, at the Harbour Bar, it picked the safer
 *   card (the Deckhand, with a happy hour), and it has thrown two darts of its third visit, at 181 to
 *   the Deckhand's 340. Its hazards that leg are the shrinking bull and the heavy swell, both at
 *   level 1, and the board has swung under both darts.
 * - `run-v11.save` was written by version 11 in the player's ninth run, of the seed `fixture-v11-1`.
 *   The test player had won the first five legs with 573 gold and a run score of 5655, buying the
 *   Plumb Bob, the Fat Wire, the Closing In and the Silver Service. The sixth leg is the boss's of the
 *   Harbour Bar, Desmond, whose house rule shuts a quarter of the board. It has thrown the first dart
 *   of its fourth visit, into the treble 20 while the 20 is shut, at 221 to Desmond's 201. Its hazards
 *   that leg are the spinning board and the shrinking bull, both at level 1, with the board turned
 *   34.18°.
 * - `run-v12.save` was written by version 12 in the player's eleventh run, of the seed
 *   `fixture-v12-2`, started with the Handful, so a visit has four darts. The test player had won the
 *   first four legs with 490 gold and a run score of 6141, buying the Firm Grip, the Hot Hand, the
 *   First of the Night and the House Rules. Before the fifth leg, at the Harbour Bar, it picked the
 *   riskier card (Osric, who shuts an unlucky number, with a rowdy house and 40 gold for the win), and
 *   it has thrown three darts of a visit, with the fourth to come, at 161 to Osric's 432. Its hazards
 *   that leg are the spinning board and the heavy swell, both at level 1, with the board turned 43.75°.
 * - `run-v13.save` was written by version 13 in the player's fifth run, of the seed `fixture-v13-1`, on
 *   Tuesday Night without the hints, with the Handful. The test player had won the first three
 *   legs with 207 gold and a run score of 4235, buying the Spare Flight (raised to level 2), the Silver
 *   Service, the Gold Watch and the Slow Pulse. It lost the fourth leg, against the riskier card (Winner
 *   Stays On), with a spare leg left, and plays it again: it has thrown two darts of a visit, at 360
 *   to the opponent's 456.
 * - `run-v14.save` was written by version 14 in the player's fourteenth run, of the seed
 *   `fixture-v14-72`, on Tuesday Night with the All-Weathers. The test player had won the first eleven
 *   legs, the tenth at its second go, with 1749 gold and a run score of 13603, buying the First of the
 *   Night (raised to level 3), the Silver Service and the Bull Market. Before the twelfth leg, at the
 *   League Final, it picked the riskier card (Agnes, with Winner Stays On and 50 gold for
 *   the win), and had put Agnes off with a dart in the 16. Agnes is braced now, and has thrown two darts of the visit, at
 *   95. Its hazards that leg are the spotlight and the spinning board, both at level 2,
 *   with the board turned 24.03°.
 * - `run-v15.save` was written by version 15 in the fifth run of the player of `profile-v5.save`, on
 *   Tuesday Night, of the seed `fixture-v15-1`. The run has a random ID, as every run has from then on.
 *   The test player had won the first two legs with 177 gold and a run score of 2543, buying nothing. In
 *   the third it has thrown the first dart of a visit.
 * - `run-v16.save` is of a run that the recorder of old saves played (`testing/saves/record.ts`), "v16-17
 *   leg 12 try 2 step 1272". It is on Tuesday Night without the hints, with the Handful. The test player had
 *   won the first eleven legs with 890 gold and a run score of 10964, and owns two upgrades that came with
 *   version 16, the Last Word (raised to level 3) and Due One. Before the twelfth leg, at the League Final, it
 *   picked the riskier card (a copycat, with Winner Stays On and 50 gold for the win), which it is about to
 *   win. Its hazards that leg are the jukebox and the shrinking bull, both at level 1.
 *
 * `run-v14-wide-bulls.save` is for `ring-saves.test.ts`, which says what is in it.
 *
 * The upgrades of `run-v4.save` and `run-v5.save` were placeholders, which version 6 drops
 * (`v5ToV6`): they load without them, with their price back as gold.
 */
const FIXTURES = import.meta.glob<string>("./fixtures/*.save", {
  query: "?raw",
  import: "default",
  eager: true,
});

function fixture(version: number | "10-swell"): string {
  const text = FIXTURES[`./fixtures/run-v${version}.save`];
  if (text === undefined) throw new Error(`there is no save fixture for version ${version}`);
  return text;
}

/**
 * The next darts that land after resuming `run-v1.save`, the AI's and the player's: ring, segment
 * and landing to a thousandth of a millimetre. Recorded once from the fixture. A change to how a
 * leg's stream is derived, saved or resumed moves them, and fails the fixture's test.
 */
const FIXTURE_V1_NEXT_DARTS: readonly string[] = [
  "treble 20 1.414,103.474",
  "treble 20 -9.309,103.471",
  "treble 19 -42.870,-90.504",
  "treble 19 -32.399,-94.251",
  "treble 7 -60.175,-79.182",
  "treble 20 4.109,106.844",
  "treble 19 -34.909,-93.097",
  "miss null -101.360,138.650",
  "single 8 -106.934,-52.324",
  "single 16 -72.816,-66.848",
  "single 7 -56.493,-106.956",
  "double 12 -95.600,137.300",
];

/**
 * The same for `run-v2.save`, with what each dart paid the player (`kind:gold/score`), recorded
 * once from the fixture. A change to the economy's rules or numbers moves them too.
 */
const FIXTURE_V2_NEXT_DARTS: readonly string[] = [
  "treble 20 4.486,106.368 dart:5/104",
  "treble 20 2.403,101.815 dart:5/109",
  "single 19 -28.086,-64.983",
  "single 17 21.759,-120.213",
  "single 19 -31.911,-108.276",
  "single 20 3.085,110.085 dart:2/45",
  "treble 20 -0.322,103.716 dart:6/137",
  "treble 20 -10.316,104.414 dart:6/142",
  "single 3 -18.746,-118.793",
  "single 7 -35.157,-59.489",
  "treble 19 -17.186,-100.286",
  "treble 20 -3.540,103.055 dart:7/172",
];

/** The same for `run-v3.save`, with their pay: the board turns under them, and the player leads it. */
const FIXTURE_V3_NEXT_DARTS: readonly string[] = [
  "single 20 75.054,82.414 dart:2/46",
  "treble 20 72.579,68.824 dart:6/138",
  "single 20 95.654,53.913",
  "treble 20 90.926,50.137",
  "treble 1 104.312,0.905",
  "treble 20 105.831,8.554 dart:7/167",
  "single 17 -94.581,-29.161 dart:2/49",
  "single 20 94.855,-14.283 dart:2/58",
  "single 20 101.344,-60.286",
  "single 5 97.670,-59.265",
  "treble 5 73.000,-71.170",
  "treble 16 76.901,74.319 dart:8/160",
];

/** The hazards the version 2 fixture's run draws for its second leg, at the Back Room. */
const V2_LEG_2_HAZARDS = drawHazards(LADDER, "fixture-v2", 1);
const OTHER_BACK_ROOM_HAZARDS = (LADDER.venues[0]?.hazards?.pool ?? []).filter(
  (id) => !V2_LEG_2_HAZARDS.includes(id),
);

/**
 * The same for `run-v4.save`, after leaving the shop for the next leg, played with its hazards and
 * the upgrades bought. A change to how a shop visit is saved or resumed, or to how upgrades become
 * effects, moves them.
 *
 * Re-recorded in M2.T5, because version 6 drops the placeholder upgrades by design (`v5ToV6`): the
 * fixture's Practice Grip (10% less sway) and Slow Exhale (400 ms more breath) are gone, so the
 * player's darts land elsewhere, and their 55 gold comes back. As recorded with them, the twelfth
 * dart was a treble 20 for a 180 and the economy ended at 277 gold, a run score of 4704, a crowd
 * of 91 and a hot streak of 2.
 */
const FIXTURE_V4_NEXT_DARTS: readonly string[] = [
  "single 3 -10.317,-83.360",
  "single 19 -18.736,-107.410",
  "treble 19 -24.620,-99.420",
  "single 20 -4.720,97.501 dart:1/26",
  "treble 20 7.015,104.209 dart:4/79",
  "treble 20 7.057,101.487 dart:4/82",
  "single 19 -16.702,-87.353",
  "single 19 -33.754,-117.219",
  "single 3 4.240,-96.830",
  "treble 20 -12.629,103.850 dart:5/107",
  "treble 20 -0.856,104.898 dart:5/112",
  "single 20 10.362,106.548 dart:1/39",
];

/**
 * The same for `run-v5.save`: a leg of 701 against the rival the player picked, with the hazards.
 * A change to how the cards, the pick or the twist are saved or resumed moves them.
 *
 * Re-recorded in M2.T5, because version 6 drops the placeholder upgrades by design (`v5ToV6`): the
 * fixture's Practice Grip (10% less sway), Loose Change (1 more gold a paying dart) and Closing
 * Bell (30 more gold a checkout) are gone, so the player's darts land elsewhere and pay less, and
 * their 165 gold comes back. As recorded with them, the twelfth dart paid 9 gold and the economy
 * ended at 291 gold, a run score of 6203, a crowd of 100 and a hot streak of 4.
 */
const FIXTURE_V5_NEXT_DARTS: readonly string[] = [
  "single 20 61.681,74.495 dart:2/47",
  "treble 20 67.605,78.049 dart:6/142",
  "treble 20 84.964,56.503",
  "single 20 154.211,41.650",
  "single 20 70.536,21.889",
  "treble 20 101.673,3.654 dart:7/172",
  "single 20 98.939,-1.037 dart:2/60",
  "treble 20 99.049,-4.693 dart:7/180",
  "single 20 69.998,-52.731",
  "single 20 96.440,-65.957",
  "treble 20 61.854,-86.658",
  "treble 20 6.204,-100.877 dart:8/212",
];

/**
 * The same for `run-v6.save`: a leg with a happy hour, against the safer card, with four of the
 * first fifteen upgrades: wider treble and double rings, and a dart that pays more on the hot
 * streak, which the happy hour doubles with the rest. A change to any of their numbers or effects
 * moves them.
 */
const FIXTURE_V6_NEXT_DARTS: readonly string[] = [
  "single 20 -0.705,112.307 dart:5/38",
  "treble 20 -1.487,107.433 dart:12/113",
  "single 7 -37.511,-59.127",
  "single 19 -40.900,-108.016",
  "single 19 -22.187,-76.475",
  "single 20 -2.832,95.088 dart:7/47",
  "treble 20 -4.468,105.116 dart:16/142",
  "single 20 -11.489,97.043 dart:7/49",
  "treble 3 9.363,-102.923",
  "single 19 -57.551,-128.832",
  "single 19 -28.593,-122.422",
  "treble 20 -0.441,101.389 dart:20/173",
];

/**
 * The same for `run-v7.save`: a short leg of 301 against the rival the player picked, named by ID,
 * on a turning board, to the checkout that wins it.
 *
 * The balance pass (M4.T7) has the Chalked Fingers steady the hand more, so the player's darts land
 * a little elsewhere. The rival's are as they were.
 */
const FIXTURE_V7_NEXT_DARTS: readonly string[] = [
  "single 15 32.831,-107.172 dart:1/25",
  "treble 20 75.294,69.749",
  "single 20 105.651,52.992",
  "single 20 83.358,38.945",
  "single 5 108.356,59.820",
  "treble 20 100.044,10.654 dart:4/85",
  "treble 15 -64.462,-76.659 dart:4/67",
  "double 8 -29.970,167.604 dart:6/25 checkout:54/192",
];

/**
 * The same for `run-v8.save`: a long night on a turning board with two upgrades above their first
 * level and the first bonus of two sets. A change to a level's or a bonus's numbers moves them.
 *
 * The balance pass (M4.T7) has the Chalked Fingers and the Cool Heads steady the hand more, so the
 * player's darts land a little elsewhere. The rival's are as they were.
 */
const FIXTURE_V8_NEXT_DARTS: readonly string[] = [
  "single 20 60.323,76.648 dart:2/59",
  "treble 20 73.148,70.485 dart:6/179",
  "single 20 85.330,38.704",
  "single 20 86.989,37.878",
  "treble 20 96.142,37.010",
  "treble 20 104.084,7.877 dart:7/210",
  "single 20 113.517,-7.571 dart:2/70",
  "treble 20 100.904,-15.652 dart:7/210",
  "single 20 92.304,-66.793",
  "single 20 57.312,-71.562",
  "single 20 35.763,-76.075",
  "single 19 27.395,92.384 dart:2/76",
];

/**
 * The same for `run-v9.save`: a leg under Winner Stays On, on a turning board, with its double ring
 * at level 3, to the checkout that wins it.
 */
const FIXTURE_V9_NEXT_DARTS: readonly string[] = [
  "treble 20 78.418,-60.622 dart:11/163",
  "single 20 78.136,-59.452 dart:8/56",
  "treble 20 61.497,-80.711 dart:15/194",
  "single 1 19.202,-140.116 dart:9/3",
  "double 20 37.118,-162.205 dart:13/135 checkout:53/176",
];

/**
 * The same for `run-v10.save`, on a turning board with four upgrades, to the checkout.
 *
 * The balance pass (M4.T7) has the Closing In and the Cool Heads steady the hand more, so the
 * player's darts land a little elsewhere. The rival's are as they were.
 */
const FIXTURE_V10_NEXT_DARTS: readonly string[] = [
  "single 17 -36.210,-108.414 dart:3/49",
  "single 20 70.260,87.024 dart:3/58",
  "treble 20 91.136,52.652",
  "single 20 101.104,41.554",
  "single 1 119.078,-18.757",
  "single 16 -13.192,92.996 dart:3/53",
  "single 8 44.806,133.145 dart:3/27",
  "double 20 116.843,-119.452 dart:7/135 checkout:40/111",
];

/** The same for `run-v10-swell.save`, on a board that swings further by the end, to the checkout. */
const FIXTURE_V10_SWELL_NEXT_DARTS: readonly string[] = [
  "single 20 6.459,110.915 dart:3/47",
  "single 19 -36.577,-111.229",
  "single 7 -67.679,-108.836",
  "treble 7 -50.975,-82.860",
  "single 20 -1.157,112.276 dart:4/56",
  "treble 20 -9.992,100.078 dart:14/168",
  "treble 20 -15.007,104.655 dart:14/174",
  "single 19 -14.418,-87.569",
  "single 3 -1.661,-87.388",
  "treble 7 -47.423,-94.043",
  "single 5 -45.501,132.409 dart:4/17",
  "double 8 -172.475,-43.858 dart:12/55 checkout:51/37",
];

/**
 * The same for `run-v11.save`, against a boss whose rule shuts a quarter of the board.
 *
 * The balance pass (M4.T7) has the Cool Heads steady the hand more and the Fat Wire widen the treble
 * less, so the player's darts land a little elsewhere. The rival's are as they were.
 */
const FIXTURE_V11_NEXT_DARTS: readonly string[] = [
  "single 20 59.583,76.988",
  "treble 20 70.614,72.452",
  "single 19 -84.746,-29.244",
  "single 19 -96.311,-14.090",
  "treble 19 -101.900,13.751",
  "single 20 93.637,2.140 dart:1/25",
  "single 20 92.255,-10.010 dart:1/25",
  "treble 20 105.557,-20.175 dart:6/77",
  "single 19 -56.389,71.308",
  "single 1 70.297,-98.801",
  "single 4 -14.093,-65.402",
  "treble 20 4.182,-106.254 dart:7/101",
];

/**
 * The same for `run-v12.save`, whose player throws four darts a visit and their opponent three.
 *
 * The balance pass (M4.T7) has the Hot Hand and the Cool Heads steady the hand more, so the
 * player's darts land a little elsewhere. The rival's are as they were.
 */
const FIXTURE_V12_NEXT_DARTS: readonly string[] = [
  "single 20 78.191,63.448 dart:2/47",
  "single 5 73.478,82.138",
  "single 5 78.862,44.174",
  "single 20 54.149,2.662",
  "single 20 114.075,2.517 dart:3/55",
  "single 20 117.787,-12.021 dart:3/55",
  "treble 17 -98.940,-11.930 dart:11/142",
  "outer-bull null -4.493,-6.742 dart:9/72",
  "treble 1 56.419,-73.103",
  "single 20 81.322,-82.439",
  "single 1 23.020,-86.355",
  "single 9 103.851,-86.231 dart:3/30",
];

/** The style of every run before version 12, as `v11ToV12` gives it. */
const V12_STYLE = {
  style: "house-darts",
  gear: {
    darts: 3,
    slots: 4,
    sway: 1,
    treble: 1,
    double: 1,
    outerBull: 1,
    bull: 1,
    hazards: 1,
  },
} as const;

/**
 * The same for `run-v13.save`, in the leg it plays again, on the leg's second stream. The balance pass
 * (M4.T7) has the Slow Pulse slow the drift more, so the darts land a little elsewhere.
 */
const FIXTURE_V13_NEXT_DARTS: readonly string[] = [
  "single 20 -2.109,96.985 dart:2/35",
  "treble 20 -7.944,100.658 dart:8/104",
  "single 20 10.527,105.857 dart:3/44",
  "treble 20 14.251,104.594 dart:9/131",
  "treble 20 15.016,102.572 dart:9/137",
  "single 20 25.868,104.632 dart:3/47",
  "treble 20 46.122,88.624 dart:10/167",
  "single 20 76.109,100.241 dart:3/58",
  "double 20 107.961,123.118 dart:6/116 checkout:58/205",
];

/** The same for `run-v14.save`, from the rival's last dart of the visit they are braced for. */
const FIXTURE_V14_NEXT_DARTS: readonly string[] = [
  "single 20 31.994,108.313",
  "single 1 94.665,84.981",
  "single 14 -87.648,72.660",
  "single 14 -112.592,114.043",
  "single 1 107.751,89.752 dart:2/2",
  "double 4 169.362,0.288 dart:4/14 checkout:22/17",
];

/** The same from `run-v15.save`, and what the player has then. */
const FIXTURE_V15_NEXT_DARTS: readonly string[] = [
  "treble 20 2.899,101.223 dart:6/168",
  "single 20 5.908,95.860 dart:2/58",
  "miss null -104.879,-159.059",
  "single 8 -83.312,-21.577",
  "miss null -236.912,-136.848",
  "single 20 -5.299,112.244 dart:2/68",
  "treble 17 26.403,-103.569 dart:7/174",
  "outer-bull null -8.392,0.199 dart:5/88",
  "single 11 -147.481,-9.186",
  "single 16 -110.559,-75.593",
  "single 8 -79.219,-19.492",
  "single 9 -110.452,73.051 dart:2/36",
];
const FIXTURE_V15_PAY = { gold: 255, score: 3928, crowd: 100, streak: 4 };
/** The same from `run-v16.save`, to the end of its leg. */
const FIXTURE_V16_NEXT_DARTS: readonly string[] = [
  "single 18 61.225,96.030 dart:1/34",
  "single 7 -90.830,-126.838 dart:1/13",
  "single 20 0.807,107.438",
  "single 20 -2.028,94.949",
  "treble 20 3.158,103.690",
  "single 5 -14.509,84.952",
  "single 16 -131.409,-90.211 dart:1/26",
  "double 8 -159.409,-47.462 dart:3/26 checkout:28/54",
];
const FIXTURE_V16_PAY = { gold: 987, score: 12341, crowd: 70, streak: 0 };

/** What the run in `run-v15.save` is. */
const V15_RUN = {
  ...{
    id: "0b96fe4318d74ac5927be03c6fa58d71",
    seed: "fixture-v15-1",
    number: 5,
    provisional: false,
  },
  ...{ leg: 2, gold: 177, score: 2543, terms: { tier: "tuesday", hints: true } },
};

/** The cards the version 5 fixture's run offered for the leg in play, with the pick. */
const V5_CHOICE = {
  riskier: {
    opponent: "net-mender",
    average: 62,
    checkoutRate: 0.27,
    quirk: null,
    twist: { id: "long-night", numbers: {} },
    gold: 40,
  },
  safer: {
    opponent: "deckhand",
    average: 56,
    checkoutRate: 0.24,
    quirk: null,
    twist: { id: "happy-hour", numbers: {} },
    gold: 10,
  },
  picked: "riskier",
} as const;

/**
 * Data of version 10 as it reads today: as version 15 has it, and a run in play goes on up today's
 * ladder.
 */
function fromV10(data: unknown): unknown {
  const v15 = v14ToV15(v13ToV14(v12ToV13(v11ToV12(v10ToV11(data))))) as {
    run: { status: string };
  };
  const { run } = v15;
  return run.status === "playing" ? { ...v15, run: { ...run, legs: LADDER.legs.length } } : v15;
}

/** The same for data of version 9. */
const fromV9 = (data: unknown): unknown => fromV10(v9ToV10(data));

/**
 * The landings of the next `count` darts after resuming `text`, as `FIXTURE_V1_NEXT_DARTS`, with
 * their rewards when `rewards` is set, and the economy after them.
 */
function nextDarts(
  text: string,
  count: number,
  rewards = false,
): { darts: string[]; economy: unknown } {
  const session = resumeRunSession(decodeRunSave(text, LADDER), OPTIONS);
  // A save made in the shop goes on once the player leaves it.
  if (session.run.shop !== null) session.nextLeg();
  const darts: string[] = [];
  for (let i = 0; i < 20_000 && darts.length < count; i++) {
    for (const event of session.step(autoplayInput(session), STEP).events) {
      if (event.type !== "landed") continue;
      const { hit, landing } = event.dart;
      const paid = event.rewards.map((r) => ` ${r.kind}:${r.gold}/${r.score}`).join("");
      darts.push(
        `${hit.ring} ${hit.segment} ${landing.x.toFixed(3)},${landing.y.toFixed(3)}${rewards ? paid : ""}`,
      );
    }
  }
  return { darts: darts.slice(0, count), economy: session.state.economy };
}

/** A save of a run played for `steps` steps. */
function savedRun(seed = "save", steps = 1000): RunSave {
  const session = startRunSession(seed, OPTIONS);
  autoplay(session, steps, STEP);
  return session.save();
}

/**
 * The same as version 7 would hold it: without the upgrades' levels, the deal or its numbers, the
 * leg's opponent, the ladder's length, the run's number, what it can draw from or its legs'
 * tallies. Its seed draws a hazard version 7 had.
 */
function savedRunV7() {
  const save = JSON.parse(JSON.stringify(savedRun("save-v7-1")));
  delete save.run.number;
  delete save.run.provisional;
  delete save.run.id;
  delete save.run.unlocked;
  delete save.run.style;
  delete save.run.gear;
  delete save.run.terms;
  for (const result of save.run.results) {
    delete result.leg;
    delete result.tally;
  }
  delete save.run.levels;
  delete save.run.deal;
  delete save.run.foe;
  delete save.run.legs;
  if (save.leg !== null) {
    delete save.leg.numbers;
    delete save.leg.play.basePay;
  }
  return save;
}

/** A leg's tally, as version 10 keeps it. */
const TALLY = {
  venue: "back-room",
  opponent: "regular",
  risk: null,
  bestVisit: 140,
  tons: 1,
  maximums: 0,
  trebles: 4,
  doubles: 1,
  bulls: 0,
  misses: 2,
  busts: 1,
  finish: "D16",
  gold: 40,
  basePay: 35,
};

/** A save file with `data` as it is, and a checksum that matches it. */
function file(data: unknown, version = SAVE_VERSION): string {
  return JSON.stringify({
    format: SAVE_FORMAT,
    version,
    checksum: checksumOf(SAVE_FORMAT, version, JSON.stringify(data)),
    data,
  });
}

describe("the save file", () => {
  it("carries the format, the version and a checksum of its data", () => {
    const save = savedRun();
    const text = encodeRunSave(save);
    const parsed = JSON.parse(text);
    expect(parsed).toMatchObject({ format: "oche-run", version: SAVE_VERSION });
    expect(parsed.checksum).toMatch(/^[0-9a-f]{8}$/);
    expect(parsed.checksum).toBe(checksumOf("oche-run", SAVE_VERSION, JSON.stringify(save)));
    expect(decodeRunSave(text, LADDER)).toEqual(save);
  });

  it("reads the same file with any whitespace around its JSON", () => {
    const save = savedRun();
    const pretty = JSON.stringify(JSON.parse(encodeRunSave(save)), null, 2);
    expect(decodeRunSave(pretty, LADDER)).toEqual(save);
  });

  // It plays every save on for 4000 steps: about 3 s alone, so the 5 s default is too tight
  // when the whole suite shares the machine.
  it("keeps loading a save from every version, and plays on from it", { timeout: 60_000 }, () => {
    const won = (darts: number, bestVisit: number, checkout: number) => ({
      won: true,
      darts,
      scored: 501,
      bestVisit,
      checkout,
      // None of these versions kept more of a leg (`v9ToV10`).
      tally: null,
    });
    // What each fixture holds: the run so far, and the leg in play with one dart in the board.
    const expected = {
      1: {
        run: { seed: "fixture-v1", leg: 1, gold: 0, score: 0, hazards: [] },
        results: [won(13, 140, 32)],
        scores: [261, 391],
        // Version 1 had no economy: the migration starts the leg's as version 2 starts a leg.
        economy: { gold: 0, score: 0, crowd: 30, streak: 0 },
        spinDeg: 0,
      },
      2: {
        run: { seed: "fixture-v2", leg: 1, gold: 78, score: 1131, hazards: [] },
        results: [won(15, 140, 21)],
        scores: [381, 431],
        economy: { gold: 85, score: 1298, crowd: 39, streak: 1 },
        spinDeg: 0,
      },
      3: {
        run: {
          seed: "fixture-v3-a",
          leg: 5,
          gold: 442,
          score: 6414,
          hazards: ["spinning-board", "sticky-floor"],
        },
        results: [
          won(25, 140, 20),
          won(16, 140, 8),
          won(13, 180, 26),
          won(15, 140, 61),
          won(13, 180, 24),
        ],
        scores: [241, 277],
        economy: { gold: 461, score: 6852, crowd: 52, streak: 2 },
        spinDeg: 34.18333333333342,
      },
      5: {
        // Version 6 drops its placeholder upgrades and pays their 20 + 55 + 90 gold back, to the
        // run and to the leg in play (`v5ToV6`): it was saved with 182 and 212.
        run: {
          seed: "fixture-v5-h",
          leg: 3,
          gold: 182 + 165,
          score: 4394,
          hazards: ["spinning-board", "shrinking-bull"],
          upgrades: [],
          effects: {},
        },
        results: [won(12, 180, 41), won(14, 180, 25), won(15, 140, 21)],
        scores: [401, 606],
        economy: { gold: 212 + 165, score: 4910, crowd: 57, streak: 2 },
        spinDeg: 34.18333333333342,
      },
    } as const;
    for (const version of [1, 2, 3, 5] as const) {
      const want = expected[version];
      const save = decodeRunSave(fixture(version), LADDER);
      const session = resumeRunSession(save, OPTIONS);
      expect(session.run).toMatchObject({ ...want.run, status: "playing", shop: null });
      expect(session.run.results).toEqual(want.results.map((r, leg) => ({ leg, ...r })));
      expect(session.state).toMatchObject({
        phase: "aiming",
        turn: 0,
        economy: want.economy,
        spinDeg: want.spinDeg,
      });
      expect(session.state.darts).toHaveLength(1);
      expect(session.state.darts[0]?.turnDeg).toBe(want.spinDeg);
      expect(session.state.match.legs[0]?.scores).toEqual(want.scores);
      autoplay(session, 4000, STEP);
      expect(session.run.results.length).toBeGreaterThan(want.results.length);
      // The run kept the leg's earnings, and went on earning.
      expect(session.run.gold).toBeGreaterThan(want.economy.gold);
      expect(session.run.score).toBeGreaterThan(want.economy.score);
    }

    // Version 4 was saved in the shop: it reloads in the shop, with the hazards already drawn for
    // the next leg. Its upgrades were placeholders, which version 6 drops (`v5ToV6`): the Practice
    // Grip and the Slow Exhale it owned are gone, with their state slots, and their price is back
    // (20 and 35 gold); the Loose Change and the Closing Bell on the counter leave empty places.
    const session = resumeRunSession(decodeRunSave(fixture(4), LADDER), OPTIONS);
    const upgrades = ["bar-towel"];
    expect(PLACEHOLDER_PRICES).toMatchObject({ "placeholder-grip": 20, "placeholder-exhale": 35 });
    const gold = Math.min(WALLET_MAX, 221 + 20 + 35);
    expect(session.run).toMatchObject({
      seed: "fixture-v4",
      leg: 3,
      status: "playing",
      gold,
      score: 3892,
      hazards: ["spinning-board", "sticky-floor"],
      upgrades,
      effects: {},
      shop: { offers: [null, null], rerolls: 1 },
    });
    expect(session.run.results).toEqual(
      [won(11, 180, 81), won(13, 140, 24), won(14, 140, 61)].map((r, leg) => ({ leg, ...r })),
    );
    expect(session.save()).toEqual({ run: session.run, leg: null });
    // Nothing plays while the shop is open.
    expect(session.step({ aim: null, breathe: false, throw: true }, STEP).events).toEqual([]);
    // The second reroll of the visit costs 10, and fills the counter from the new upgrades.
    expect(session.shop({ type: "reroll" })).toMatchObject({ ok: true, run: { gold: gold - 10 } });
    const offers = session.run.shop?.offers ?? [];
    expect(offers).toHaveLength(3);
    for (const id of offers) expect(UPGRADE_CONTENT.map((d) => d.id)).toContain(id);
    session.leaveShop();
    session.nextLeg();
    expect(session.run.shop).toBeNull();
    // The next leg plays with the Bar Towel only, and its hazards.
    expect(session.config.effects?.effects.map((e) => e.id).sort()).toEqual([
      "bar-towel",
      "spinning-board",
      "sticky-floor",
    ]);
    expect(session.config.hazards?.map((h) => h.id)).toEqual(["spinning-board", "sticky-floor"]);
    const params = throwParamsOf(session.state, session.config);
    expect(params.sway).toEqual(DEFAULT_THROW_PARAMS.sway);
    expect(params.breathe.budgetMs).toBe(DEFAULT_THROW_PARAMS.breathe.budgetMs + 250);
    // The leg starts from the gold the run has after the shop, and only goes up from there.
    expect(session.state.economy.gold).toBe(gold - 10);
    autoplay(session, 4000, STEP);
    expect(session.run.results.length).toBeGreaterThan(3);
    expect(session.run.gold).toBeGreaterThan(gold - 10);
    expect(session.run.upgrades).toEqual(upgrades);

    // Version 6 was saved mid-leg with four of the new upgrades and a happy hour, the Spare
    // Flight's charge for the leg spent on the first visit's fourth dart.
    const v6 = resumeRunSession(decodeRunSave(fixture(6), LADDER), OPTIONS);
    expect(v6.run).toMatchObject({
      seed: "fixture-v6-3",
      leg: 3,
      status: "playing",
      gold: 156,
      score: 3787,
      hazards: ["shrinking-bull", "sticky-floor"],
      upgrades: ["spare-flight", "fat-wire", "wide-lane", "tab-runner"],
      shop: null,
      choice: { picked: "safer" },
    });
    expect(v6.twist).toMatchObject({ id: "happy-hour" });
    expect(v6.state).toMatchObject({
      phase: "aiming",
      turn: 0,
      economy: { gold: 188, score: 4111, crowd: 50, streak: 1 },
    });
    expect(v6.state.effects).toMatchObject({ "spare-flight": 1, "happy-hour": { visits: 1 } });
    expect(v6.state.darts).toHaveLength(1);
    expect(v6.state.match.legs[0]?.scores).toEqual([281, 429]);
    const own = v6.state.match.legs[0]?.visits.filter((v) => v.player === 0) ?? [];
    expect(own[0]).toMatchObject({ dartsAllowed: 4, scored: 160 });
    // The upgrades are in force: a treble ring 20% wider and a double ring 30% wider. The Spare
    // Flight and the Wide Lane are both of the Double Act, so its first set bonus (M4.T1) widens the
    // double ring by 20% more. The Deckhand throws at the board without them.
    expect(v6.state.geometry.rings.treble.inner).toBeCloseTo(98.2, 9);
    expect(v6.state.geometry.rings.treble.outer).toBeCloseTo(107.8, 9);
    expect(v6.state.geometry.rings.double.inner).toBeCloseTo(166 - 4 * 1.3 * 1.2, 9);
    expect(v6.state.geometry.rings.double.outer).toBeCloseTo(166 + 4 * 1.3 * 1.2, 9);
    const theirs = v6.state.boards[1]?.geometry.rings;
    expect(theirs?.treble).toEqual({ inner: 99, outer: 107 });
    expect(theirs?.double).toEqual({ inner: 162, outer: 170 });
    // It saves as it was read, but for its cards' opponents, which version 7 names by ID, its
    // upgrades' levels, which version 8 added, and its leg's numbers, which version 9 added.
    expect(v6.save()).toEqual(fromV9(v8ToV9(v7ToV8(v6ToV7(JSON.parse(fixture(6)).data)))));
    expect(v6.config.seats[1]).toEqual({
      kind: "ai",
      id: "deckhand",
      name: "Bram",
      profile: { average: 56, checkoutRate: 0.24 },
    });
    autoplay(v6, 4000, STEP);
    expect(v6.run.results.length).toBeGreaterThan(3);
    expect(v6.run.gold).toBeGreaterThan(188);

    // Version 7 was saved mid-leg at the Ski Lodge, against the riskier card on a short leg.
    const v7 = resumeRunSession(decodeRunSave(fixture(7), LADDER), OPTIONS);
    expect(v7.run).toMatchObject({
      seed: "fixture-v7-1",
      leg: 6,
      status: "playing",
      gold: 714,
      score: 8608,
      hazards: ["spinning-board", "shrinking-bull"],
      upgrades: ["fat-wire", "pint-money", "chalked-fingers", "wide-lane"],
      shop: null,
      choice: {
        riskier: { opponent: "piste-basher", twist: { id: "short-leg", numbers: {} }, gold: 40 },
        safer: {
          opponent: "lift-attendant",
          twist: { id: "bounty-segment", numbers: { segment: 13 } },
          gold: 10,
        },
        picked: "riskier",
      },
    });
    expect(v7.run.results).toHaveLength(6);
    expect(v7.twist).toMatchObject({ id: "short-leg" });
    expect(v7.config.seats[1]).toMatchObject({ id: "piste-basher", profile: { average: 76 } });
    expect(v7.state).toMatchObject({
      phase: "aiming",
      turn: 0,
      economy: { gold: 766, score: 9384, crowd: 66, streak: 0 },
    });
    expect(v7.state.darts).toHaveLength(1);
    expect(v7.state.match.legs[0]?.scores).toEqual([61, 141]);
    // It saves as it was read, with its upgrades' levels (none) and its leg's numbers added.
    expect(v7.save()).toEqual(fromV9(v8ToV9(v7ToV8(JSON.parse(fixture(7)).data))));
    autoplay(v7, 4000, STEP);
    expect(v7.run.results.length).toBeGreaterThan(6);
    expect(v7.run.gold).toBeGreaterThan(766);

    // Version 8 was saved mid-leg with the Chalked Fingers at level 3 and the Wide Lane at level 2,
    // the Spare Flight's charge for the leg spent, and the first bonuses of the Double Act and the
    // Cool Heads in force, which no save holds.
    const v8 = resumeRunSession(decodeRunSave(fixture(8), LADDER), OPTIONS);
    expect(v8.run).toMatchObject({
      seed: "fixture-v8-5",
      leg: 4,
      status: "playing",
      gold: 166,
      score: 6256,
      hazards: ["spinning-board", "sticky-floor"],
      upgrades: ["chalked-fingers", "spare-flight", "wide-lane", "second-wind"],
      levels: { "chalked-fingers": 3, "wide-lane": 2 },
      shop: null,
      choice: { picked: "riskier" },
    });
    expect(v8.run.results).toHaveLength(4);
    expect(v8.twist).toMatchObject({ id: "long-night" });
    expect(v8.state).toMatchObject({
      phase: "aiming",
      turn: 0,
      economy: { gold: 226, score: 7322, crowd: 98, streak: 2 },
    });
    expect(v8.state.effects).toMatchObject({ "spare-flight": 1, "second-wind": false });
    expect(Object.keys(v8.state.effects)).not.toContain("double-set-2");
    expect(v8.state.darts).toHaveLength(1);
    expect(v8.state.match.legs[0]?.scores).toEqual([301, 541]);
    const bonuses = v8.config.effects?.effects
      .map((e) => e.id)
      .filter((id) => id.includes("-set-"));
    expect(bonuses?.sort()).toEqual(["double-set-2", "nerves-set-2"]);
    // The Wide Lane at level 2 (50% wider) and the Double Act's 20% on top.
    expect(v8.state.geometry.rings.double.outer).toBeCloseTo(166 + 4 * 1.5 * 1.2, 9);
    // It saves as it was read, with its leg's numbers added.
    expect(v8.save()).toEqual(fromV9(v8ToV9(JSON.parse(fixture(8)).data)));
    autoplay(v8, 4000, STEP);
    expect(v8.run.results.length).toBeGreaterThan(4);
    expect(v8.run.gold).toBeGreaterThan(226);

    // Version 9 was saved mid-leg under Winner Stays On, after both players had stayed at the oche.
    const v9 = resumeRunSession(decodeRunSave(fixture(9), LADDER), OPTIONS);
    expect(v9.run).toMatchObject({
      seed: "fixture-v9-43",
      leg: 4,
      status: "playing",
      gold: 426,
      score: 5985,
      hazards: ["spinning-board", "sticky-floor"],
      upgrades: ["wide-lane", "dinner-plate", "tab-runner", "crowd-pleaser"],
      levels: { "wide-lane": 3 },
      choice: { picked: "riskier" },
    });
    expect(v9.twist).toMatchObject({ id: "stay-on", detail: "Score 100 or more to throw again" });
    expect(v9.config.match.stayFrom).toBe(100);
    const v9Leg = v9.state.match.legs[0];
    expect(v9Leg?.visits.map((v) => [v.player, v.scored])).toEqual([
      [0, 140],
      [0, 100],
      [0, 60],
      [1, 100],
      [1, 100],
      [1, 26],
    ]);
    expect(v9Leg?.scores).toEqual([181, 275]);
    expect(v9.state.darts).toHaveLength(1);
    // It saves as it was read, but for the key of the tables that dealt it, which have changed.
    const v9Data = v9ToV10(JSON.parse(fixture(9)).data) as RunSave;
    expect(v9.save()).toEqual(fromV10({ ...v9Data, run: { ...v9Data.run, deal: null } }));
    autoplay(v9, 4000, STEP);
    expect(v9.run.results.length).toBeGreaterThan(4);
    expect(v9.run.gold).toBeGreaterThan(472);

    // Version 10 was saved mid-leg in the player's seventh run, which can't draw from every upgrade,
    // with what each leg came to.
    const v10 = resumeRunSession(decodeRunSave(fixture(10), LADDER), OPTIONS);
    expect(v10.run).toMatchObject({
      seed: "fixture-v10-2",
      number: 7,
      provisional: false,
      leg: 4,
      status: "playing",
      gold: 439,
      score: 4809,
      upgrades: ["silver-service", "closing-in", "second-wind", "bull-market"],
      choice: { picked: "riskier" },
    });
    expect(v10.run.unlocked).toHaveLength(30);
    expect(v10.run.unlocked).not.toContain("encore");
    expect(v10.run.results[0]?.tally).toEqual({
      venue: "back-room",
      opponent: "regular",
      risk: null,
      bestVisit: 100,
      tons: 3,
      maximums: 0,
      trebles: 4,
      doubles: 1,
      bulls: 0,
      misses: 2,
      busts: 1,
      finish: "D1",
      gold: 68,
      basePay: 68,
    });
    // The upgrades it bought after that paid on top of the base pay.
    expect(v10.run.results.map((leg) => [leg.tally?.gold, leg.tally?.basePay])).toEqual([
      [68, 68],
      [84, 70],
      [102, 76],
      [295, 245],
    ]);
    expect(v10.state.economy.gold - v10.run.gold).toBe(55);
    expect(v10.state.basePay).toEqual({ gold: 35, crowd: 65, streak: 3 });
    expect(v10.run.results[3]?.tally).toMatchObject({ venue: "harbour-bar", risk: "safer" });
    // It saves as it was read, but for the key of the tables that dealt it, which have changed.
    const v10Data = JSON.parse(fixture(10)).data;
    expect(v10.save()).toEqual(fromV10({ ...v10Data, run: { ...v10Data.run, deal: null } }));
    autoplay(v10, 4000, STEP);
    expect(v10.run.results.length).toBeGreaterThan(4);
    expect(v10.run.results[4]?.tally).toMatchObject({ opponent: "tide-caller", risk: "riskier" });
    expect(v10.run.unlocked).toHaveLength(30);
    const versions = Array.from(
      { length: SAVE_VERSION },
      (_, i) => `./fixtures/run-v${i + 1}.save`,
    );
    expect(Object.keys(FIXTURES).sort()).toEqual(
      [...versions, "./fixtures/run-v10-swell.save", "./fixtures/run-v14-wide-bulls.save"].sort(),
    );
  });

  it("plays on from the version 1 fixture with the same darts as when it was recorded", () => {
    expect(nextDarts(fixture(1), 12).darts).toEqual(FIXTURE_V1_NEXT_DARTS);
  });

  it("plays on from the version 2 fixture with the same darts and pay as when it was recorded", () => {
    const next = nextDarts(fixture(2), 12, true);
    expect(next.darts).toEqual(FIXTURE_V2_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 116, score: 2007, crowd: 70, streak: 3 });
  });

  it("plays on from the version 3 fixture with the same darts and pay, its board still turning", () => {
    const next = nextDarts(fixture(3), 12, true);
    expect(next.darts).toEqual(FIXTURE_V3_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 488, score: 7470, crowd: 73, streak: 4 });
    const session = resumeRunSession(decodeRunSave(fixture(3), LADDER), OPTIONS);
    const built = { visits: 2, level: 1 };
    expect(session.state.effects).toEqual({ "spinning-board": built, "sticky-floor": built });
    expect(session.state.inForce).toEqual(session.state.effects);
    expect(session.config.hazards?.map((h) => h.id)).toEqual(["spinning-board", "sticky-floor"]);
  });

  it("plays on from the version 4 fixture, out of the shop, with the same darts and pay", () => {
    // Through every migration, without its placeholders (see `FIXTURE_V4_NEXT_DARTS`).
    const next = nextDarts(fixture(4), 12, true);
    expect(next.darts).toEqual(FIXTURE_V4_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 296, score: 4337, crowd: 56, streak: 2 });
  });

  it("plays on from the version 5 fixture against the card it picked, a long night of 701", () => {
    // Through the migration to version 6, without its placeholders (see `FIXTURE_V5_NEXT_DARTS`).
    const next = nextDarts(fixture(5), 12, true);
    expect(next.darts).toEqual(FIXTURE_V5_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 409, score: 5723, crowd: 83, streak: 4 });
    // The cards offered, the card picked and so the twist in force all came back.
    const session = resumeRunSession(decodeRunSave(fixture(5), LADDER), OPTIONS);
    expect(session.run.choice).toEqual(V5_CHOICE);
    expect(session.config.seats[1]).toMatchObject({ id: "net-mender", profile: { average: 62 } });
    expect(session.config.match.startScore).toBe(701);
    expect(session.state.match.config.startScore).toBe(701);
    expect(session.twist).toMatchObject({ id: "long-night", name: "Long Night" });
    const built = { visits: 2, level: 1 };
    // The placeholders it owned are gone from the run and from the leg's states, and their price
    // (20 + 55 + 90) is back in the run's gold and the leg's.
    expect(session.state.effects).toEqual({
      "spinning-board": built,
      "shrinking-bull": built,
      "long-night": null,
    });
    expect(session.state.inForce).toEqual(session.state.effects);
    expect(session.run).toMatchObject({ upgrades: [], effects: {}, gold: 182 + 165 });
    expect(session.state.economy).toEqual({ gold: 212 + 165, score: 4910, crowd: 57, streak: 2 });
    // The twist and the hazards play on without them, with the plain hand.
    expect(session.config.effects?.effects.map((e) => e.id).sort()).toEqual([
      "long-night",
      "shrinking-bull",
      "spinning-board",
    ]);
    expect(throwParamsOf(session.state, session.config)).toEqual(DEFAULT_THROW_PARAMS);
    // It saves what was read, as the current version.
    expect(session.save()).toEqual(decodeRunSave(fixture(5), LADDER));
    expect(JSON.parse(encodeRunSave(session.save())).version).toBe(SAVE_VERSION);
  });

  it("plays on from the version 6 fixture, mid-leg with its upgrades and a happy hour, with the same darts and pay", () => {
    const next = nextDarts(fixture(6), 12, true);
    expect(next.darts).toEqual(FIXTURE_V6_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 255, score: 4673, crowd: 71, streak: 3 });
  });

  it("plays on from the version 7 fixture against the rival it picked, with the same darts and pay", () => {
    const next = nextDarts(fixture(7), FIXTURE_V7_NEXT_DARTS.length, true);
    expect(next.darts).toEqual(FIXTURE_V7_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 835, score: 9778, crowd: 59, streak: 1 });
  });

  it("plays on from the version 8 fixture with the same darts and pay, on a wider double ring and a steadier hand", () => {
    const next = nextDarts(fixture(8), 12, true);
    expect(next.darts).toEqual(FIXTURE_V8_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 252, score: 8126, crowd: 100, streak: 4 });
  });

  it("plays on from the version 9 fixture with the same darts and pay, under Winner Stays On", () => {
    const next = nextDarts(fixture(9), FIXTURE_V9_NEXT_DARTS.length, true);
    expect(next.darts).toEqual(FIXTURE_V9_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 581, score: 7271, crowd: 74, streak: 4 });
  });

  it("plays on from the version 10 fixture with the same darts and pay, on a turning board", () => {
    const next = nextDarts(fixture(10), FIXTURE_V10_NEXT_DARTS.length, true);
    expect(next.darts).toEqual(FIXTURE_V10_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 553, score: 6042, crowd: 74, streak: 4 });
  });

  it("plays on from the version 10 fixture on a swinging board with the same darts and pay", () => {
    const save = decodeRunSave(fixture("10-swell"), LADDER);
    const { data } = JSON.parse(fixture("10-swell"));
    expect(save).toEqual(fromV10({ ...data, run: { ...data.run, deal: null } }));
    const session = resumeRunSession(save, OPTIONS);
    expect(session.save()).toEqual(save);
    expect(session.run.hazards).toEqual(["shrinking-bull", "heavy-swell"]);
    const built = { visits: 2, level: 1 };
    expect(session.state.inForce).toMatchObject({ "heavy-swell": built });
    expect(currentLeg(session.state.match).current?.darts).toHaveLength(2);
    // Each dart keeps where the board hung when it stuck.
    expect(session.state.darts.map((d) => [d.stuck, d.shift])).toEqual([
      [true, { x: expect.closeTo(6.382, 3), y: expect.closeTo(1.632, 3) }],
      [true, { x: expect.closeTo(2.584, 3), y: expect.closeTo(2.397, 3) }],
    ]);
    const next = nextDarts(fixture("10-swell"), FIXTURE_V10_SWELL_NEXT_DARTS.length, true);
    expect(next.darts).toEqual(FIXTURE_V10_SWELL_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 465, score: 5155, crowd: 78, streak: 0 });
  });

  it("plays on from the version 11 fixture against a boss, under his house rule, with the same darts and pay", () => {
    const text = fixture(11);
    const save = decodeRunSave(text, LADDER);
    expect(save.run).toMatchObject({
      number: 9,
      leg: 5,
      legs: 13,
      choice: null,
      foe: { opponent: "harbourmaster", quirk: "closed-for-inspection", gold: 60 },
    });
    const session = resumeRunSession(save, OPTIONS);
    // It saves as it was read, but for the key of the tables that dealt it, once they change.
    const { data } = JSON.parse(text);
    expect([null, data.run.deal]).toContain(save.run.deal);
    const { deal } = save.run;
    const v12 = { ...data, run: { ...data.run, ...V12_STYLE, deal } };
    expect(session.save()).toEqual(v14ToV15(v12ToV13(v12)));
    // Three rounds are over, so the fourth quarter after the first is shut: the one with the 20.
    expect(session.quirk).toMatchObject({ id: "closed-for-inspection", rule: true });
    expect(session.shut).toEqual([20, 1, 18, 4, 13]);
    expect(currentLeg(session.state.match).current?.darts.map((d) => d.hit.score)).toEqual([0]);
    const next = nextDarts(text, FIXTURE_V11_NEXT_DARTS.length, true);
    expect(next.darts).toEqual(FIXTURE_V11_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 616, score: 6328, crowd: 40, streak: 1 });
  });

  it("plays on from the version 12 fixture with its style's four darts, on a board bent by it", () => {
    const text = fixture(12);
    const save = decodeRunSave(text, LADDER);
    const { data } = JSON.parse(text);
    expect(save.run).toMatchObject({ number: 11, leg: 4, style: "handful" });
    expect(save.run.gear).toEqual(data.run.gear);
    const session = resumeRunSession(save, OPTIONS);
    expect(session.save()).toEqual(
      v14ToV15(v12ToV13({ ...data, run: { ...data.run, deal: save.run.deal } })),
    );
    expect(session.config.match.visitDarts).toEqual([4]);
    // The fourth dart is still to come, in the player's own visit.
    const { current } = currentLeg(session.state.match);
    expect(current).toMatchObject({ player: 0 });
    expect(current?.darts).toHaveLength(3);
    session.step(autoplayInput(session), STEP);
    expect(currentLeg(session.state.match).current?.player).toBe(0);
    const next = nextDarts(text, 12, true);
    expect(next.darts).toEqual(FIXTURE_V12_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 556, score: 7151, crowd: 70, streak: 4 });
  });

  it("plays on from the version 13 fixture in a leg played again, with the same darts and pay", () => {
    const text = fixture(13);
    const save = decodeRunSave(text, LADDER);
    const { data } = JSON.parse(text);
    expect(save.run).toMatchObject({
      number: 5,
      leg: 3,
      style: "handful",
      gold: 207,
      score: 4235,
      choice: { picked: "riskier", riskier: { opponent: "tide-caller", average: 53 } },
      // Its own numbers, whatever the tier's are by now.
      terms: {
        tier: "tuesday",
        hints: false,
        spares: 2,
        tierScore: 1,
        hintsScore: 1.25,
        wage: 1,
      },
    });
    expect(save.run.results.map((r) => [r.leg, r.won, r.tally?.gold === 0])).toEqual([
      [0, true, false],
      [1, true, false],
      [2, true, false],
      [3, false, true],
    ]);
    const session = resumeRunSession(save, OPTIONS);
    expect(session.save()).toEqual(
      v14ToV15({ ...data, run: { ...data.run, deal: save.run.deal } }),
    );
    const next = nextDarts(text, 12, true);
    expect(next.darts).toEqual(FIXTURE_V13_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 334, score: 5481, crowd: 71, streak: 4 });
  });

  it("plays on from the version 14 fixture against a rival who is braced, with the same darts and pay", () => {
    const text = fixture(14);
    const save = decodeRunSave(text, LADDER);
    const { data } = JSON.parse(text);
    expect(save.run).toMatchObject({
      number: 14,
      leg: 11,
      style: "all-weathers",
      gold: 1749,
      score: 13603,
      levels: { "first-of-the-night": 3 },
      choice: { picked: "riskier", riskier: { quirk: "same-old-double" } },
    });
    expect(data.leg.play.effects["same-old-double"]).toEqual({ on: "braced" });
    expect(data.leg.play.inForce["same-old-double"]).toEqual({ on: "braced" });
    const session = resumeRunSession(save, OPTIONS);
    expect(session.quirkNow).toEqual(["Braced for a visit"]);
    expect(session.save()).toEqual(
      v14ToV15({ ...data, run: { ...data.run, deal: save.run.deal } }),
    );
    const next = nextDarts(text, FIXTURE_V14_NEXT_DARTS.length, true);
    expect(next.darts).toEqual(FIXTURE_V14_NEXT_DARTS);
    expect(next.economy).toEqual({ gold: 1857, score: 14689, crowd: 86, streak: 0 });
  });

  it("plays on from the version 15 fixture with its own ID, and with the same darts and pay", () => {
    const text = fixture(15);
    const save = decodeRunSave(text, LADDER);
    const { data } = JSON.parse(text);
    expect(save.run).toMatchObject(V15_RUN);
    const session = resumeRunSession(save, OPTIONS);
    expect(session.save()).toEqual({ ...data, run: { ...data.run, deal: save.run.deal } });
    // It keeps its ID when it gets another number.
    session.renumber(99);
    expect(session.run).toMatchObject({ id: V15_RUN.id, number: 99, provisional: false });
    const next = nextDarts(text, 12, true);
    expect(next.darts).toEqual(FIXTURE_V15_NEXT_DARTS);
    expect(next.economy).toEqual(FIXTURE_V15_PAY);
  });

  it("plays on from the version 16 fixture, with content of its own, with the same darts and pay", () => {
    const text = fixture(16);
    const save = decodeRunSave(text, LADDER);
    const { data } = JSON.parse(text);
    expect(save.run).toMatchObject({
      choice: { riskier: { opponent: "first-reserve", quirk: "copycat" } },
      upgrades: expect.arrayContaining(["last-word", "due-one"]),
    });
    const session = resumeRunSession(save, OPTIONS);
    expect(session.save()).toEqual({ ...data, run: { ...data.run, deal: save.run.deal } });
    const next = nextDarts(text, 8, true);
    expect(next.darts).toEqual(FIXTURE_V16_NEXT_DARTS);
    expect(next.economy).toEqual(FIXTURE_V16_PAY);
  });

  it("goes on with a version 3 leg in play against the leg's own opponent, with no twist", () => {
    // The version 3 fixture is mid-leg against the Harbourmaster, who has a house rule now. They
    // had none then, and played at another strength.
    const save = decodeRunSave(fixture(3), LADDER);
    expect(save.run).toMatchObject({ leg: 5, choice: null });
    const session = resumeRunSession(save, OPTIONS);
    expect(session.config.seats[1]).toMatchObject({
      id: "harbourmaster",
      profile: { average: 66, checkoutRate: 0.3 },
    });
    expect(session.quirk).toBeNull();
    expect(session.config.match.startScore).toBe(501);
    expect(session.twist).toBeNull();
    // The leg pays no card's gold when it ends: the run keeps what the darts earned.
    for (let i = 0; i < 20_000 && !session.between; i++) {
      session.step(autoplayInput(session), STEP);
    }
    expect(session.run.results).toHaveLength(6);
    expect(session.run.gold).toBe(session.state.economy.gold);
    // A win moves on to a leg that offers a choice again.
    expect(session.run.choice !== null).toBe(session.run.results[5]?.won);
  });

  it("plays a run from the ladder of nine legs on up today's, whichever leg it was saved at", () => {
    const { data } = JSON.parse(fixture(10));
    const won = data.run.results[0];
    // One of whose later legs today's draw names somebody the run has played, whoever plays there.
    const met10 = won.tally.opponent;
    const names = (seed: string) => drawPeople(LADDER, seed)[9]?.rival === met10;
    const seed = Array.from({ length: 500 }, (_, n) => `nine-${n}`).find(names) ?? "";
    const cards = (riskier: string, safer: string) => ({
      riskier: { opponent: riskier, twist: { id: "stay-on", numbers: {} }, gold: 40 },
      safer: { opponent: safer, twist: { id: "quiet-night", numbers: {} }, gold: 10 },
      picked: null,
    });
    /** The run as version 10 saved it between legs, before leg `leg` (from 0). */
    const waitingAt = (leg: number, choice: unknown) => ({
      run: {
        ...data.run,
        seed,
        leg,
        results: Array.from({ length: leg }, () => won),
        hazards: ["last-call", "power-cut"],
        choice,
      },
      leg: null,
    });
    // The last leg of the nine, against the opponents it had then.
    const text = file(waitingAt(8, cards("avalanche-warden", "lodge-keeper")), 10);
    const session = resumeRunSession(decodeRunSave(text, LADDER), OPTIONS);
    expect(session.run).toMatchObject({ leg: 8, legs: 13, status: "playing" });
    session.choose("safer");
    session.nextLeg();
    expect(session.config.seats[1]).toMatchObject({
      id: "lodge-keeper",
      profile: { average: 80, checkoutRate: 0.38 },
    });
    expect(session.quirk).toBeNull();
    // Won, it is no longer the end: the League Final comes next, dealt from today's ladder.
    const { state } = replay({ firstStarter: 0 }, wonDarts());
    const next = finishLeg(session.run, state, {}, LADDER);
    expect(next).toMatchObject({ leg: 9, status: "playing" });
    expect(next).toMatchObject(dealLeg(LADDER, GAME_CONTENT, seed, 9, next.results));
    // Nobody the run has played is on its cards, though today's draw names one of them. It loads so.
    const met = next.results.flatMap((r) => r.tally?.opponent ?? []);
    const { riskier, safer } = next.choice ?? {};
    expect(met).toContain(drawPeople(LADDER, seed)[9]?.rival);
    expect(met).not.toContain(riskier?.opponent);
    expect(met).not.toContain(safer?.opponent);
    const waiting = resumeRunSession({ run: next, leg: null }, OPTIONS);
    expect(decodeRunSave(encodeRunSave(waiting.save()), LADDER).run.choice).toEqual(next.choice);
    // An earlier leg's cards go on as they were, and nobody of the rest is met at another strength.
    for (const leg of [3, 5, 6]) {
      const at = decodeRunSave(file(waitingAt(leg, cards("net-mender", "deckhand")), 10), LADDER);
      const up = resumeRunSession(at, OPTIONS);
      up.choose("riskier");
      up.nextLeg();
      expect(up.config.seats[1]).toMatchObject({ id: "net-mender", profile: { average: 62 } });
      const further = finishLeg(up.run, state, {}, LADDER);
      const { results } = further;
      expect(further).toMatchObject(dealLeg(LADDER, GAME_CONTENT, seed, leg + 1, results));
      expect(further.legs).toBe(13);
    }
  });

  it("keeps a run that ended on the nine legs as it ended: won on nine, or lost on one of nine", () => {
    const { data } = JSON.parse(fixture(10));
    const won = data.run.results[0];
    const lost = { ...won, won: false, checkout: null, tally: null };
    const over = (status: string, leg: number, results: unknown[], choice = data.run.choice) =>
      decodeRunSave(
        file({ run: { ...data.run, status, leg, results, choice }, leg: null }, 10),
        LADDER,
      );
    const nine = Array.from({ length: 9 }, () => won);
    const winner = over("won", 8, nine);
    expect(winner.run).toMatchObject({ status: "won", leg: 8, legs: 9 });
    expect(runStats(winner.run, LADDER)).toMatchObject({
      status: "won",
      legs: 9,
      legsWon: 9,
      venues: 3,
      venue: { id: "ski-lodge" },
    });
    // It is still over after another save.
    const again = decodeRunSave(encodeRunSave({ run: winner.run, leg: null }), LADDER);
    expect(again).toEqual(winner);
    expect(resumeRunSession(again, OPTIONS).between).toBe(true);
    const loser = over("lost", 4, [won, won, won, won, lost]);
    expect(runStats(loser.run, LADDER)).toMatchObject({ status: "lost", legs: 9, legsWon: 4 });
    // Won on fewer legs than its ladder had, or on nine of today's, it was tampered with.
    expect(() => over("won", 4, nine.slice(0, 5))).toThrow(/a won run ends on the last leg/);
    const today = JSON.parse(JSON.stringify(winner));
    today.run = { ...today.run, ...dealLeg(LADDER, GAME_CONTENT, today.run.seed, 8) };
    expect(() => decodeRunSave(file(today), LADDER)).toThrow(/the ladder has 13 legs, not 9/);
  });

  it("refuses an opponent the leg wasn't dealt, even under a matching checksum", () => {
    const data = JSON.parse(JSON.stringify(savedRun("foe")));
    const read = (change: (d: typeof data) => void): RunSave => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      return decodeRunSave(file(copy), LADDER);
    };
    expect(() => read(() => {})).not.toThrow();
    const own = drawPeople(LADDER, "foe")[0]?.own;
    expect(data.run.foe.opponent).toBe(own);
    const cases: [string, (d: typeof data) => void, RegExp][] = [
      ["somebody else", (d) => (d.run.foe.opponent = "landlady"), /isn't who leg 1 is against/],
      ["a weaker one", (d) => (d.run.foe.average = 5), /isn't who leg 1 is against/],
      ["one who pays", (d) => (d.run.foe.gold = 500), /isn't who leg 1 is against/],
      ["another habit", (d) => (d.run.foe.quirk = "copycat"), /isn't who leg 1 is against/],
      ["nobody", (d) => (d.run.foe = null), /either an opponent or two opponent cards/],
      ["no strength at all", (d) => (d.run.foe.average = 181), /average must be at most/],
      ["a bad ID", (d) => (d.run.foe.opponent = "Peg!"), /wrong form/],
      ["a field missing", (d) => delete d.run.foe.quirk, /foe.quirk is missing/],
      // From other tables it isn't held to a draw, but still has to be somebody with a real quirk.
      [
        "nobody we know",
        (d) => Object.assign(d.run, { deal: null, foe: { ...d.run.foe, opponent: "me" } }),
        /the cast has nobody me/,
      ],
      [
        "a quirk that is none",
        (d) => Object.assign(d.run, { deal: null, foe: { ...d.run.foe, quirk: "fat-wire" } }),
        /fat-wire is no quirk/,
      ],
    ];
    for (const [what, change, message] of cases) {
      expect(() => read(change), what).toThrow(message);
    }
  });

  it("rejects a file that isn't JSON, is cut short, or isn't a run save", () => {
    const text = encodeRunSave(savedRun());
    expect(() => decodeRunSave("", LADDER)).toThrow(SaveError);
    expect(() => decodeRunSave("not a save", LADDER)).toThrow(/JSON/);
    expect(() => decodeRunSave(text.slice(0, text.length / 2), LADDER)).toThrow(/JSON/);
    expect(() => decodeRunSave("[]", LADDER)).toThrow(SaveError);
    const other = JSON.parse(text);
    other.format = "oche-settings";
    expect(() => decodeRunSave(JSON.stringify(other), LADDER)).toThrow(/format/);
  });

  it("rejects data changed after it was written, by its checksum", () => {
    const text = encodeRunSave(savedRun());
    // A digit flipped in the middle of the data still parses, but no longer matches.
    const at = text.indexOf('"draws":') + '"draws":'.length;
    const digit = text[at] === "1" ? "2" : "1";
    const flipped = `${text.slice(0, at)}${digit}${text.slice(at + 1)}`;
    expect(() => JSON.parse(flipped)).not.toThrow();
    expect(() => decodeRunSave(flipped, LADDER)).toThrow(/checksum/);
  });

  it("covers the format and the version in the checksum", () => {
    const text = encodeRunSave(savedRun());
    const parsed = JSON.parse(text);
    // Relabelled as another version, with the data and checksum as they were.
    const relabelled = JSON.stringify({ ...parsed, version: 0 });
    expect(() => decodeRunSave(relabelled, LADDER, { migrations: { 0: (d) => d } })).toThrow(
      /checksum/,
    );
    // A checksum of the data alone isn't the file's checksum.
    const dataOnly = JSON.stringify({ ...parsed, checksum: checksum(JSON.stringify(parsed.data)) });
    expect(() => decodeRunSave(dataOnly, LADDER)).toThrow(/checksum/);
    expect(checksumOf("oche-run", 1, "{}")).not.toBe(checksumOf("oche-run", 2, "{}"));
    expect(checksumOf("oche-run", 1, "{}")).not.toBe(checksumOf("oche-other", 1, "{}"));
  });

  it("checks every field, even under a matching checksum", () => {
    // The fixture: on the second leg, with one dart in the board.
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(2), LADDER)));
    const broken = (change: (d: typeof data) => void): string => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      return file(copy);
    };
    expect(decodeRunSave(file(data), LADDER)).toEqual(data);
    /** The leg with these hazards, as if today's tables had dealt them. */
    const dealt = (d: typeof data, hazards: readonly string[]): void => {
      d.run.deal = dealKey(LADDER, GAME_CONTENT);
      d.run.hazards = hazards;
    };
    const won = {
      leg: 1,
      won: true,
      darts: 9,
      scored: 501,
      bestVisit: 180,
      checkout: 141,
      tally: null,
    };
    const cases: [string, (d: typeof data) => void, RegExp][] = [
      ["an unknown field", (d) => (d.run.extra = 1), /extra isn't a known field/],
      ["a missing field", (d) => delete d.run.gold, /gold is missing/],
      ["a leg off the ladder", (d) => (d.run.leg = 13), /leg must be at most 12/],
      ["negative gold", (d) => (d.run.gold = -1), /gold must be at least 0/],
      ["an unknown status", (d) => (d.run.status = "paused"), /status/],
      ["a result too many", (d) => d.run.results.push(won), /wrong results/],
      [
        "a lost leg before this one",
        (d) => (d.run.results[0] = { ...d.run.results[0], won: false, checkout: null }),
        /no spare leg left/,
      ],
      ["a won leg with no checkout", (d) => (d.run.results[0].checkout = null), /checkout/],
      ["another ladder", (d) => (d.run.ladder = "elsewhere"), /ladder/],
      ["a fractional position", (d) => (d.leg.draws = 1.5), /draws must be a whole number/],
      ["a leg in a lost run", (d) => (d.run.status = "lost"), /results|over/],
      ["an unknown ring", (d) => (d.leg.play.actions[0].hit.ring = "wire"), /ring/],
      // Half a point would leave a score that no dart ever takes to 0.
      ...([0.5, -20, SNAPSHOT_LIMITS.dartScore + 1, "20"] as const).flatMap(
        (score): [string, (d: typeof data) => void, RegExp][] => [
          [
            `a counted dart of ${JSON.stringify(score)}`,
            (d) => (d.leg.play.actions[0].hit.score = score),
            /actions\[0\]\.hit\.score must be/,
          ],
          [
            `a dart in the board of ${JSON.stringify(score)}`,
            (d) => (d.leg.play.darts[0].hit.score = score),
            /darts\[0\]\.hit\.score must be/,
          ],
          [
            `points of ${JSON.stringify(score)}`,
            (d) => (d.leg.play.darts[0].points = score),
            /darts\[0\]\.points must be/,
          ],
        ],
      ),
      [
        "a rule that isn't yes or no",
        (d) => (d.leg.play.actions[0].rules = { canLeaveOne: 1 }),
        /canLeaveOne must be/,
      ],
      ["a breath past full", (d) => (d.leg.play.thrower.breath.steadiness = 2), /steadiness/],
      ["an unknown phase", (d) => (d.leg.play.phase = "paused"), /phase/],
      ["a dart with no landing", (d) => delete d.leg.play.darts[0].landing, /landing is missing/],
      ["levels in a list", (d) => (d.run.levels = []), /levels must be an object/],
      ["no levels", (d) => delete d.run.levels, /levels is missing/],
      [
        "a level of an upgrade it doesn't own",
        (d) => (d.run.levels = { "fat-wire": 2 }),
        /level of fat-wire, which it doesn't own/,
      ],
      ...([1, 2.5, 10, "2"] as const).map((level): [string, (d: typeof data) => void, RegExp] => [
        `level ${JSON.stringify(level)}`,
        (d) => {
          d.run.upgrades = ["fat-wire"];
          d.run.levels = { "fat-wire": level };
        },
        /levels\.fat-wire must be/,
      ]),
      ["effect states in a list", (d) => (d.run.effects = []), /effects must be an object/],
      ["no run score", (d) => delete d.run.score, /score is missing/],
      ["a fractional run score", (d) => (d.run.score = 1.5), /score must be a whole number/],
      ["gold past any run", (d) => (d.run.gold = 1e12), /gold must be at most/],
      ["a leg with no economy", (d) => delete d.leg.play.economy, /economy is missing/],
      [
        "negative leg gold",
        (d) => (d.leg.play.economy.gold = -5),
        /economy\.gold must be at least 0/,
      ],
      ["a fractional crowd", (d) => (d.leg.play.economy.crowd = 39.5), /crowd must be a whole/],
      ["a negative streak", (d) => (d.leg.play.economy.streak = -1), /streak must be at least 0/],
      ["an unknown meter", (d) => (d.leg.play.economy.mood = 1), /mood isn't a known field/],
      ["a leg with no base pay", (d) => delete d.leg.play.basePay, /basePay is missing/],
      [
        "a base pay below 0",
        (d) => (d.leg.play.basePay.gold = -5),
        /basePay\.gold must be at least/,
      ],
      [
        "a score in the base pay",
        (d) => (d.leg.play.basePay.score = 1),
        /score isn't a known field/,
      ],
      ["a leg with less gold than its run", (d) => (d.leg.play.economy.gold = 77), /less gold/],
      [
        "a leg with a lower run score than its run",
        (d) => (d.leg.play.economy.score = 1130),
        /lower run score/,
      ],
      [
        "a hazard of another venue",
        (d) => dealt(d, ["spinning-board"]),
        new RegExp(`leg 2 has the hazards ${V2_LEG_2_HAZARDS.join(", ")}, not spinning-board`),
      ],
      [
        "another hazard of the venue",
        (d) => dealt(d, OTHER_BACK_ROOM_HAZARDS.slice(0, 1)),
        /leg 2 has the hazards/,
      ],
      [
        "a hazard more than the venue draws",
        (d) => dealt(d, [...V2_LEG_2_HAZARDS, ...OTHER_BACK_ROOM_HAZARDS.slice(0, 1)]),
        /leg 2 has the hazards/,
      ],
      [
        "a hazard twice",
        (d) => dealt(d, [...V2_LEG_2_HAZARDS, ...V2_LEG_2_HAZARDS]),
        /leg 2 has the hazards/,
      ],
      ["an unknown hazard", (d) => dealt(d, ["fog"]), /not fog/],
      // The same from other tables: what isn't a hazard, or one twice, still isn't a leg's.
      ["an unknown hazard before", (d) => (d.run.hazards = ["fog"]), /fog is no hazard/],
      ["an upgrade as a hazard", (d) => (d.run.hazards = ["fat-wire"]), /fat-wire is no hazard/],
      [
        "a hazard twice before",
        (d) => (d.run.hazards = [...V2_LEG_2_HAZARDS, ...V2_LEG_2_HAZARDS]),
        /in it twice/,
      ],
      ["a key that isn't one", (d) => (d.run.deal = "today"), /deal has the wrong form/],
      ["no key", (d) => delete d.run.deal, /deal is missing/],
      ["no number", (d) => delete d.run.number, /number is missing/],
      ["a run before the first", (d) => (d.run.number = 0), /number must be at least 1/],
      ["part of a run", (d) => (d.run.number = 1.5), /number must be a whole number/],
      ["nothing said of what is unlocked", (d) => delete d.run.unlocked, /unlocked is missing/],
      ["unlocked upgrades in no list", (d) => (d.run.unlocked = {}), /unlocked must be a list/],
      ["an unlocked one in the wrong form", (d) => (d.run.unlocked[0] = "Bad Id"), /wrong form/],
      ["one unlocked twice", (d) => d.run.unlocked.push(d.run.unlocked[0]), /twice/],
      ["no tally", (d) => delete d.run.results[0].tally, /tally is missing/],
      ["a tally of nothing", (d) => (d.run.results[0].tally = {}), /tally\.venue is missing/],
      ...(
        [
          ["busts", -1, /busts must be at least 0/],
          ["trebles", 0.5, /trebles must be a whole number/],
          ["finish", "D21", /finish has the wrong form/],
          ["risk", "both", /risk must be one of/],
          ["opponent", "The Regular", /opponent has the wrong form/],
          ["mood", 1, /mood isn't a known field/],
        ] as const
      ).map(([field, value, message]): [string, (d: typeof data) => void, RegExp] => [
        `a tally with ${field} ${value}`,
        (d) => (d.run.results[0].tally = { ...TALLY, [field]: value }),
        message,
      ]),
      [
        "a lost leg with a finish",
        (d) => {
          d.run.status = "lost";
          d.leg = null;
          d.run.leg = 0;
          d.run.results = [{ ...d.run.results[0], won: false, checkout: null, tally: TALLY }];
        },
        /a lost leg has no finish/,
      ],
      ["no numbers", (d) => delete d.leg.numbers, /numbers is missing/],
      [
        "numbers for a hazard the leg hasn't",
        (d) => (d.leg.numbers["power-cut"] = {}),
        /numbers\.power-cut isn't a known field/,
      ],
      ["no states in force", (d) => delete d.leg.play.inForce, /inForce is missing/],
      ["a board turned a full turn", (d) => (d.leg.play.spinDeg = 360), /spinDeg/],
      ["a dart turned backwards", (d) => (d.leg.play.darts[0].turnDeg = -1), /turnDeg/],
    ];
    for (const [what, change, message] of cases) {
      expect(() => decodeRunSave(broken(change), LADDER), what).toThrow(message);
    }
  });

  it("checks the shop's fields, even under a matching checksum", () => {
    // The fixture: in the shop before the second leg.
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(4), LADDER)));
    const broken = (change: (d: typeof data) => void): string => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      return file(copy);
    };
    expect(decodeRunSave(file(data), LADDER)).toEqual(data);
    const leg = JSON.parse(JSON.stringify(decodeRunSave(fixture(2), LADDER))).leg;
    const cases: [string, (d: typeof data) => void, RegExp][] = [
      ["no shop field", (d) => delete d.run.shop, /shop is missing/],
      ["offers that aren't a list", (d) => (d.run.shop.offers = {}), /offers must be a list/],
      ["an offer in the wrong form", (d) => (d.run.shop.offers[1] = "Bad Id"), /wrong form/],
      ["a negative reroll count", (d) => (d.run.shop.rerolls = -1), /rerolls must be at least 0/],
      ["a fractional reroll count", (d) => (d.run.shop.rerolls = 0.5), /rerolls must be a whole/],
      ["an unknown shop field", (d) => (d.run.shop.discount = 1), /discount isn't a known/],
      [
        "too many offers",
        (d) => (d.run.shop.offers = Array(17).fill(null)),
        /offers must have at most 16/,
      ],
      [
        "a shop before the first leg",
        (d) => {
          d.run.leg = 0;
          d.run.results = [];
          d.run.hazards = [];
        },
        /only open between legs/,
      ],
      [
        "a shop in a lost run",
        (d) => {
          d.run.status = "lost";
          d.run.results.push({
            leg: d.run.leg,
            won: false,
            darts: 9,
            scored: 100,
            bestVisit: 60,
            checkout: null,
            tally: null,
          });
        },
        /only open between legs/,
      ],
      ["a leg in play in the shop", (d) => (d.leg = leg), /in the shop has no leg in play/],
      [
        "too many upgrades",
        (d) => (d.run.upgrades = Array(65).fill("fresh-flights")),
        /upgrades must have at most 64/,
      ],
    ];
    for (const [what, change, message] of cases) {
      expect(() => decodeRunSave(broken(change), LADDER), what).toThrow(message);
    }
  });

  it("refuses to resume a shop or upgrades the content doesn't have, even under a matching checksum", () => {
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(4), LADDER)));
    const resume = (change: (d: typeof data) => void): void => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(() => resume(() => {})).not.toThrow();
    expect(() => resume((d) => d.run.upgrades.push("gold-plated-darts"))).toThrow(
      /gold-plated-darts isn't an upgrade/,
    );
    expect(() => resume((d) => (d.run.shop.offers[0] = "gold-plated-darts"))).toThrow(/offer/);
    // The placeholders are gone from the game: a current save that still names one is refused.
    expect(() => resume((d) => d.run.upgrades.push("placeholder-grip"))).toThrow(
      /placeholder-grip isn't an upgrade/,
    );
    expect(() => resume((d) => (d.run.shop.offers[0] = "placeholder-bell"))).toThrow(/offer/);
    // A staple is never on the counter, and an owned upgrade is never offered.
    expect(() => resume((d) => (d.run.shop.offers[0] = "bar-towel"))).toThrow(/offer/);
    expect(() =>
      resume((d) => {
        d.run.upgrades.push("tip-jar");
        d.run.shop.offers[0] = "tip-jar";
      }),
    ).toThrow(/offers/);
    // One with a level left can be offered again, up to its top level.
    const raised = (level: number) => () =>
      resume((d) => {
        d.run.upgrades.push("fat-wire");
        d.run.levels = { "fat-wire": level };
        d.run.shop.offers[0] = "fat-wire";
      });
    expect(raised(2)).not.toThrow();
    expect(raised(3)).toThrow(/offers fat-wire/);
    expect(raised(4)).toThrow(/level 4 of 3/);
    // A staple's copies stack, so it has no levels.
    expect(() => resume((d) => (d.run.levels = { "bar-towel": 2 }))).toThrow(/level 2 of 1/);
    expect(() => resume((d) => (d.run.shop.offers = ["wide-lane", "wide-lane"]))).toThrow(/twice/);
    expect(() => resume((d) => (d.run.shop.offers = ["wide-lane", "fat-wire"]))).not.toThrow();
    // A hazard is content too, but neither an upgrade nor for sale.
    expect(() => resume((d) => d.run.upgrades.push("sticky-floor"))).toThrow(/isn't an upgrade/);
    expect(() => resume((d) => (d.run.shop.offers[0] = "power-cut"))).toThrow(/offer/);
    // Only a staple can be owned twice.
    expect(() => resume((d) => d.run.upgrades.push("fat-wire", "fat-wire"))).toThrow(/twice/);
    expect(() => resume((d) => d.run.upgrades.push("bar-towel"))).not.toThrow();
    expect(() => resume((d) => d.run.upgrades.push("fresh-flights"))).not.toThrow();
    // No more upgrades than the game's 4 slots, and no more places than its 3 offers.
    expect(() =>
      resume((d) => d.run.upgrades.push("bar-towel", "fat-wire", "tip-jar")),
    ).not.toThrow();
    expect(() =>
      resume((d) => d.run.upgrades.push("bar-towel", "fat-wire", "tip-jar", "wide-lane")),
    ).toThrow(/slots/);
    expect(() => resume((d) => d.run.shop.offers.push(null))).not.toThrow();
    expect(() => resume((d) => d.run.shop.offers.push(null, null))).toThrow(/places/);
  });

  it("rejects numbers far past anything play reaches, even under a matching checksum", () => {
    // Each would resume, then turn the sway or the hit test into NaN some frames later.
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(1), LADDER)));
    const broken = (change: (play: typeof data.leg.play) => void): string => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy.leg.play);
      return file(copy);
    };
    const cases: [string, (p: typeof data.leg.play) => void, RegExp][] = [
      ["a huge wave ratio", (p) => (p.thrower.pattern.x[0].ratio = 1e300), /ratio must be at most/],
      [
        "a negative wave ratio",
        (p) => (p.thrower.pattern.y[1].ratio = -1),
        /ratio must be at least/,
      ],
      ["a wave weight past 1", (p) => (p.thrower.pattern.x[2].weight = 1e200), /weight/],
      [
        "a phase past a turn",
        (p) => (p.thrower.pattern.y[0].phase = 1e300),
        /phase must be at most/,
      ],
      [
        "too many waves",
        (p) => (p.thrower.pattern.x = Array(17).fill(p.thrower.pattern.x[0])),
        /pattern\.x/,
      ],
      ["a huge sway time", (p) => (p.thrower.swayTimeS = 1e300), /swayTimeS must be at most/],
      ["a huge breath left", (p) => (p.thrower.breath.leftMs = 1e300), /leftMs must be at most/],
      ["a huge phase timer", (p) => (p.phaseMs = 1e20), /phaseMs must be at most/],
      ["a huge visit clock", (p) => (p.visitClockMs = 1e20), /visitClockMs must be at most/],
      ["a huge guard", (p) => (p.guardMs = 1e20), /guardMs must be at most/],
      ["a huge leg clock", (p) => (p.timeMs = 1e300), /timeMs must be at most/],
      ["an aim far off the board", (p) => (p.aim.x = 1e300), /aim\.x must be at most/],
      ["a landing far off", (p) => (p.darts[0].landing.y = -1e300), /landing\.y must be at least/],
    ];
    for (const [what, change, message] of cases) {
      expect(() => decodeRunSave(broken(change), LADDER), what).toThrow(message);
    }
  });

  it("keeps saving a run whose gold and run score are at their top", () => {
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(2), LADDER)));
    data.run.gold = WALLET_MAX;
    data.run.score = WALLET_MAX;
    data.leg.play.economy.gold = WALLET_MAX;
    data.leg.play.economy.score = WALLET_MAX;
    const session = resumeRunSession(decodeRunSave(file(data), LADDER), OPTIONS);
    let paid = 0;
    for (let i = 0; i < 3000; i++) {
      for (const event of session.step(autoplayInput(session), STEP).events) {
        if (event.type === "landed") paid += event.rewards.length;
      }
      if (i % 100 === 99) {
        const text = encodeRunSave(session.save());
        expect(decodeRunSave(text, LADDER)).toEqual(session.save());
      }
    }
    expect(paid).toBeGreaterThan(0);
    expect(session.state.economy).toMatchObject({ gold: WALLET_MAX, score: WALLET_MAX });
    // Past the top, a save is refused.
    data.run.gold = WALLET_MAX + 1;
    expect(() => decodeRunSave(file(data), LADDER)).toThrow(/gold must be at most/);
  });

  it("plays on without NaN from numbers at their limits", () => {
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(1), LADDER)));
    const { thrower } = data.leg.play;
    for (const wave of [...thrower.pattern.x, ...thrower.pattern.y]) {
      wave.ratio = SNAPSHOT_LIMITS.waveRatio;
      wave.weight = 1;
      wave.phase = SNAPSHOT_LIMITS.wavePhase;
    }
    thrower.pattern.x = Array(SNAPSHOT_LIMITS.waves).fill(thrower.pattern.x[0]);
    thrower.swayTimeS = SNAPSHOT_LIMITS.swayTimeS;
    const session = resumeRunSession(decodeRunSave(file(data), LADDER), OPTIONS);
    let landed = 0;
    for (let i = 0; i < 600; i++) {
      const step = session.step(autoplayInput(session), STEP);
      const { reticle } = summarizePlay(session.state, session.config);
      expect(Number.isFinite(reticle.x) && Number.isFinite(reticle.y)).toBe(true);
      for (const event of step.events) {
        if (event.type !== "landed") continue;
        landed++;
        expect(Number.isFinite(event.dart.landing.x + event.dart.landing.y)).toBe(true);
        expect(Number.isFinite(event.dart.hit.score)).toBe(true);
      }
    }
    expect(landed).toBeGreaterThan(0);
  });

  it("refuses to resume a leg that doesn't add up, even under a matching checksum", () => {
    // The fixture is mid-visit: the player has one dart in the board.
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(2), LADDER)));
    const resume = (change: (d: typeof data) => void): void => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(() => resume(() => {})).not.toThrow();
    // The match no longer counts the dart that is in the board.
    expect(() => resume((d) => d.leg.play.actions.pop())).toThrow(/1 in the board/);
    // A starter other than the leg's own: a player the leg doesn't have, or the other player.
    expect(() => resume((d) => (d.leg.play.firstStarter = 5))).toThrow(/not the saved 5/);
    expect(() => resume((d) => (d.leg.play.firstStarter = 0))).toThrow(/not the saved 0/);
    expect(() => resume((d) => (d.leg.play.turn = 1))).toThrow(/player 1's visit/);
    // A dart in the air while aiming.
    expect(() => resume((d) => (d.leg.play.darts[0].stuck = false))).toThrow(/in the air/);
    // Meters past the economy table's tops: a crowd over 100, a streak over 4.
    expect(() => resume((d) => (d.leg.play.economy.crowd = 101))).toThrow(/crowd is past/);
    expect(() => resume((d) => (d.leg.play.economy.streak = 5))).toThrow(/streak is past/);
    expect(() => resume((d) => (d.leg.play.economy.crowd = 100))).not.toThrow();
    // A board that turned in a leg without a spinning board, or a dart that turned with it.
    expect(() => resume((d) => (d.leg.play.spinDeg = 10))).toThrow(/no spinning board/);
    expect(() => resume((d) => (d.leg.play.darts[0].turnDeg = 5))).toThrow(/no spinning board/);

    // The version 5 fixture's leg is a long night of 701 against the riskier card. Its saved darts
    // were thrown under that card's rules: another pick, or none, would replay them at 501 against
    // the Deckhand.
    const v5 = JSON.parse(JSON.stringify(decodeRunSave(fixture(5), LADDER)));
    const resumeV5 = (change: (d: typeof v5) => void): void => {
      const copy = JSON.parse(JSON.stringify(v5));
      change(copy);
      resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(() => resumeV5(() => {})).not.toThrow();
    // The leg's numbers give the other card away, and with those changed too, its slots do.
    expect(() => resumeV5((d) => (d.run.choice.picked = "safer"))).toThrow(
      /numbers.happy-hour is missing/,
    );
    const withoutCards = (d: typeof v5): void => {
      d.run.choice = null;
      d.run.foe = { opponent: "deckhand", average: 56, checkoutRate: 0.24, quirk: null, gold: 0 };
    };
    expect(() => resumeV5(withoutCards)).toThrow(/numbers.long-night isn't a known field/);
    const renumber = (d: typeof v5, id: string | null): void => {
      delete d.leg.numbers["long-night"];
      if (id !== null) d.leg.numbers[id] = { ...GAME_CONTENT.get(id).effect.numbers };
    };
    expect(() =>
      resumeV5((d) => {
        d.run.choice.picked = "safer";
        renumber(d, "happy-hour");
      }),
    ).toThrow(/twist long-night, but its card has happy-hour/);
    expect(() =>
      resumeV5((d) => {
        withoutCards(d);
        renumber(d, null);
      }),
    ).toThrow(/twist long-night, but its card has none/);
    // The picked card's twist slot must be in both slot sets, and no other twist's.
    for (const slots of ["effects", "inForce"] as const) {
      expect(() => resumeV5((d) => delete d.leg.play[slots]["long-night"]), slots).toThrow(
        /twist none, but its card has long-night/,
      );
      expect(() => resumeV5((d) => (d.leg.play[slots]["happy-hour"] = null)), slots).toThrow(
        /twist happy-hour, long-night/,
      );
    }
    // The version 6 fixture's leg is played with four upgrades, Spare Flight's charge spent. Every
    // effect of the leg has its slot in both slot sets, so the slots must name exactly the leg's
    // upgrades, hazards and twist.
    const v6 = JSON.parse(JSON.stringify(decodeRunSave(fixture(6), LADDER)));
    const resumeV6 = (change: (d: typeof v6) => void): void => {
      const copy = JSON.parse(JSON.stringify(v6));
      change(copy);
      resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(() => resumeV6(() => {})).not.toThrow();
    // Fat Wire taken from the run mid-leg: the darts were thrown on its wider trebles. Its slot in
    // the run gives it away, and without that the leg's slots do.
    const withoutFatWire = (d: typeof v6): void => {
      d.run.upgrades = d.run.upgrades.filter((id: string) => id !== "fat-wire");
    };
    expect(() => resumeV6(withoutFatWire)).toThrow(/run keeps state for fat-wire/);
    expect(() =>
      resumeV6((d) => {
        withoutFatWire(d);
        delete d.run.effects["fat-wire"];
      }),
    ).toThrow(/hold fat-wire, which it isn't played with/);
    for (const slots of ["effects", "inForce"] as const) {
      // An upgrade the run owns without its slot: its spent charge would come back.
      expect(() => resumeV6((d) => delete d.leg.play[slots]["spare-flight"]), slots).toThrow(
        /spare-flight has no state in the leg/,
      );
      // A slot for an upgrade the run doesn't own, a further copy, or a leftover placeholder.
      for (const id of ["bullseye-lens", "fat-wire#2", "placeholder-grip"]) {
        expect(() => resumeV6((d) => (d.leg.play[slots][id] = null)), `${slots} ${id}`).toThrow(
          new RegExp(`hold ${id}, which it isn't played with`),
        );
      }
      // An upgrade that keeps no state, holding some.
      expect(() => resumeV6((d) => (d.leg.play[slots]["fat-wire"] = { big: 1 })), slots).toThrow(
        /fat-wire.*keeps no state/,
      );
    }
    // The run's own slots: a leftover placeholder, or state for an upgrade that keeps none.
    expect(() => resumeV6((d) => (d.run.effects["placeholder-grip"] = null))).toThrow(
      /run keeps state for placeholder-grip/,
    );
    expect(() => resumeV6((d) => (d.run.effects["fat-wire"] = { big: 1 }))).toThrow(
      /fat-wire.*keeps no state/,
    );
    // A sold upgrade's slot leaves the run with it, so the run keeps none for an upgrade it doesn't
    // own, or for a copy it doesn't have, however valid the state.
    for (const [id, state] of [
      ["bullseye-lens", null],
      ["fat-wire#2", null],
      ["spare-flight#2", 0],
    ] as const) {
      expect(() => resumeV6((d) => (d.run.effects[id] = state)), id).toThrow(
        new RegExp(`run keeps state for ${id}, which is none of its effects`),
      );
    }
    // Accepted: a charge set back to 0 is a state Spare Flight can hold, and isn't checked against
    // the leg's darts.
    expect(() => resumeV6((d) => (d.leg.play.effects["spare-flight"] = 0))).not.toThrow();
    // A leg with no card plays with no twist: the version 3 fixture's leg, given one, is refused.
    const v3 = JSON.parse(JSON.stringify(decodeRunSave(fixture(3), LADDER)));
    v3.leg.play.effects["long-night"] = null;
    v3.leg.play.inForce["long-night"] = null;
    expect(() => resumeRunSession(decodeRunSave(file(v3), LADDER), OPTIONS)).toThrow(
      /twist long-night, but its card has none/,
    );
  });

  it("refuses a run that keeps state for an upgrade it doesn't own, which would stop its next leg", () => {
    // The version 4 fixture in the shop, owning a Bar Towel bought there, with no slot yet.
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(4), LADDER)));
    expect(data.run).toMatchObject({ upgrades: ["bar-towel"], effects: {} });
    const resume = (change: (d: typeof data) => void) => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      return resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    // Such a slot would be taken by the upgrade bought next, and its state refused as the next
    // leg starts, on every reload: the run could never go on. So the save is refused as it loads.
    for (const [id, state] of [
      ["bar-towel#2", { junk: 1 }],
      ["spare-flight", 999],
      ["bar-towel#2", null],
      ["spare-flight", 0],
    ] as const) {
      expect(() => resume((d) => (d.run.effects[id] = state)), `${id} ${state}`).toThrow(
        new RegExp(`run keeps state for ${id}, which is none of its effects`),
      );
    }
    // An upgrade it owns, with state it can't hold, is refused too.
    expect(() => resume((d) => (d.run.effects["bar-towel"] = { junk: 1 }))).toThrow(
      /bar-towel.*keeps no state/,
    );
    // As saved, it buys a second Bar Towel and plays its next leg with both, from their first
    // states.
    const session = resume((d) => (d.run.gold = 500));
    expect(session.shop({ type: "buy", item: { staple: "bar-towel" } })).toMatchObject({
      ok: true,
    });
    session.leaveShop();
    session.nextLeg();
    expect(session.state.effects).toMatchObject({ "bar-towel": null, "bar-towel#2": null });
  });

  it("drops the slot of an upgrade sold, so the save made after it resumes and plays on", () => {
    // The version 6 fixture, as if saved in the shop after its third leg, with two Bar Towels bought
    // around the Spare Flight.
    const v6 = JSON.parse(JSON.stringify(decodeRunSave(fixture(6), LADDER)));
    const data = {
      run: {
        ...v6.run,
        upgrades: ["bar-towel", "spare-flight", "bar-towel"],
        effects: { "bar-towel": null, "spare-flight": 0, "bar-towel#2": null },
        shop: { offers: [null, null, null], rerolls: 0 },
        foe: { opponent: "deckhand", average: 56, checkoutRate: 0.24, quirk: null, gold: 0 },
        choice: null,
      },
      leg: null,
    };
    const session = resumeRunSession(decodeRunSave(file(data), LADDER), OPTIONS);
    // Spare Flight sold: its slot leaves with it.
    expect(session.shop({ type: "sell", slot: 1 })).toMatchObject({ ok: true });
    expect(session.run.effects).toEqual({ "bar-towel": null, "bar-towel#2": null });
    // The first of two Bar Towels sold: one is left, in the first copy's slot.
    expect(session.shop({ type: "sell", slot: 0 })).toMatchObject({ ok: true });
    expect(session.run).toMatchObject({ upgrades: ["bar-towel"], effects: { "bar-towel": null } });
    // The save made now resumes, and its next leg plays with the one Bar Towel.
    const again = resumeRunSession(decodeRunSave(encodeRunSave(session.save()), LADDER), OPTIONS);
    again.leaveShop();
    again.nextLeg();
    expect(again.config.effects?.effects.map((e) => e.id).sort()).toEqual([
      "bar-towel",
      ...again.run.hazards,
    ]);
  });

  it("refuses hazard states the leg couldn't have built up, even under a matching checksum", () => {
    // The version 3 fixture is at the Harbour Bar, its two hazards at level 1 after two visits.
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(3), LADDER)));
    const resume = (change: (play: typeof data.leg.play) => void): void => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy.leg.play);
      resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(() => resume(() => {})).not.toThrow();
    for (const slots of ["effects", "inForce"] as const) {
      const cases: [string, unknown, RegExp][] = [
        ["a level far past anything", { visits: 2, level: 1e308 }, /level must be 1 after 2/],
        ["a level past the cap", { visits: 99, level: 99 }, /level must be 3 after 99/],
        ["a level below 0", { visits: 2, level: -5 }, /level must be 1 after 2/],
        ["a level its visits don't make", { visits: 5, level: 1 }, /level must be 2 after 5/],
        ["no level", { visits: 2 }, /level must be 1 after 2/],
        ["visits below 0", { visits: -1, level: 0 }, /visits must be a whole number/],
        ["part of a visit", { visits: 2.5, level: 1 }, /visits must be a whole number/],
        ["visits past any leg", { visits: 1e9, level: 3 }, /visits must be a whole number/],
        ["another field", { visits: 2, level: 1, places: [] }, /places isn't a field/],
        ["not an object", 3, /must be an object/],
      ];
      for (const [what, state, message] of cases) {
        expect(
          () => resume((p) => (p[slots]["spinning-board"] = state)),
          `${slots}: ${what}`,
        ).toThrow(message);
      }
    }
    // The cap is the venue's, not the content's 3: at the Back Room, 2.
    const backRoom = JSON.parse(JSON.stringify(decodeRunSave(fixture(2), LADDER)));
    const [id] = V2_LEG_2_HAZARDS;
    if (id === undefined) throw new Error("the Back Room leg has no hazard");
    const atBackRoom = (state: unknown) => {
      const copy = JSON.parse(JSON.stringify(backRoom));
      copy.run.hazards = V2_LEG_2_HAZARDS;
      copy.leg.play.effects[id] = state;
      copy.leg.play.inForce[id] = state;
      copy.leg.numbers[id] = { ...GAME_CONTENT.get(id).effect.numbers, cap: 2 };
      return () => resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(atBackRoom({ visits: 6, level: 2 })).not.toThrow();
    expect(atBackRoom({ visits: 6, level: 3 })).toThrow(/level must be 2 after 6/);
  });

  it("refuses an upgrade's count that the leg's darts couldn't have made", () => {
    // The version 8 fixture is mid-visit, one dart in, with the Spare Flight's charge spent. Hot Hand
    // takes the place of its Second Wind here, and Lucky Bounce that of its Wide Lane.
    const swap = (d: Record<string, unknown>, from: string, to: string, state: unknown) => {
      delete d[from];
      d[to] = state;
    };
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(8), LADDER)));
    const { run, leg } = data;
    const actions = leg.play.actions as { hit: { ring: string } }[];
    const first = actions.at(-1)?.hit.ring === "treble" ? 1 : 0;
    run.upgrades = run.upgrades.map(
      (id: string) => ({ "second-wind": "hot-hand", "wide-lane": "lucky-bounce" })[id] ?? id,
    );
    delete run.levels["wide-lane"];
    run.levels["spare-flight"] = 3;
    for (const slots of [run.effects, leg.play.effects, leg.play.inForce]) {
      swap(slots, "second-wind", "hot-hand", 0);
      swap(slots, "wide-lane", "lucky-bounce", 0);
    }
    leg.play.effects["hot-hand"] = first;
    const resume = (change: (d: typeof data) => void): void => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(leg.play.effects["spare-flight"]).toBe(1);
    expect(() => resume(() => {})).not.toThrow();
    const cases: [string, (d: typeof data) => void, RegExp][] = [
      ["64 trebles", (d) => (d.leg.play.effects["hot-hand"] = 64), /has \d trebles, not 64/],
      ["one too many", (d) => (d.leg.play.effects["hot-hand"] = first + 1), /trebles, not/],
      ["trebles before the visit", (d) => (d.leg.play.inForce["hot-hand"] = 1), /0 trebles, not 1/],
      ["trebles between legs", (d) => (d.run.effects["hot-hand"] = 1), /0 trebles, not 1/],
      // Level 3 has three charges, but the leg has one dart that added one.
      ["two charges", (d) => (d.leg.play.effects["spare-flight"] = 2), /added this leg.*0 to 1: 2/],
      ["the same in force", (d) => (d.leg.play.inForce["spare-flight"] = 2), /added this leg/],
      ["a charge between legs", (d) => (d.run.effects["spare-flight"] = 1), /added.*0 to 0: 1/],
      ["a bust nobody forgave", (d) => (d.leg.play.effects["lucky-bounce"] = 1), /forgiven.*: 1/],
    ];
    for (const [what, change, message] of cases) {
      expect(() => resume(change), what).toThrow(message);
    }
    // In the shop, with no leg in play, nothing is spent either.
    const shop = (state: number) =>
      resume((d) => {
        d.leg = null;
        d.run.choice.picked = null;
        d.run.shop = { offers: [], rerolls: 0 };
        d.run.effects["spare-flight"] = state;
      });
    expect(() => shop(0)).not.toThrow();
    expect(() => shop(1)).toThrow(/added this leg/);
  });

  // It resumes a save after every dart and visit of nine legs.
  it("never refuses a count that play made, at any point of a leg", { timeout: 30_000 }, () => {
    const seen = { added: 0, forgiven: 0, trebles: 0, comeback: 0, number: 0 };
    for (const other of ["hot-hand", "second-wind", "same-again"]) {
      for (const seed of ["counts-1", "counts-2", "counts-3"]) {
        const { run } = startRunSession(seed, OPTIONS);
        const upgrades = ["spare-flight", "lucky-bounce", other];
        const session = resumeRunSession(
          { run: { ...run, upgrades, levels: { "spare-flight": 3 } }, leg: null },
          OPTIONS,
        );
        for (let i = 0; i < 20_000 && session.run.leg === 0; i++) {
          if (session.run.status !== "playing") break;
          // Aiming at the treble 20 whatever is left busts, once the score is low.
          const input = { ...autoplayInput(session) };
          if (session.state.turn === 0 && input.aim !== null && i % 7 !== 0) {
            input.aim = { x: 0, y: 103 };
          }
          if (!session.step(input, STEP).checkpoint) continue;
          const text = encodeRunSave(session.save());
          const again = resumeRunSession(decodeRunSave(text, LADDER), OPTIONS);
          expect(encodeRunSave(again.save())).toBe(text);
          const { effects } = session.state;
          if (Number(effects["spare-flight"]) > 0) seen.added++;
          if (Number(effects["lucky-bounce"]) > 0) seen.forgiven++;
          if (Number(effects["hot-hand"] ?? 0) > 0) seen.trebles++;
          if (effects["second-wind"] === true) seen.comeback++;
          if (Number(effects["same-again"] ?? 0) > 0) seen.number++;
        }
      }
    }
    // Every one of them had something to check.
    for (const [what, times] of Object.entries(seen)) expect(times, what).toBeGreaterThan(0);
  });

  it("refuses a hazard without its slots, or one changed mid-visit but not in force", () => {
    // The version 3 fixture is mid-visit at the Harbour Bar, with its two hazards' slots.
    const data = JSON.parse(JSON.stringify(decodeRunSave(fixture(3), LADDER)));
    const resume = (change: (play: typeof data.leg.play) => void): void => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy.leg.play);
      resumeRunSession(decodeRunSave(file(copy), LADDER), OPTIONS);
    };
    expect(() => resume(() => {})).not.toThrow();
    for (const slots of ["effects", "inForce"] as const) {
      expect(() => resume((p) => delete p[slots]["sticky-floor"]), slots).toThrow(
        /sticky-floor has no state/,
      );
    }
    // A visit ended and built a hazard up, but the darts were never pulled out.
    const ahead = { visits: 3, level: 1 };
    expect(() => resume((p) => (p.effects["spinning-board"] = ahead))).toThrow(
      /spinning-board has changed mid-visit/,
    );
    expect(() => resume((p) => (p.inForce["spinning-board"] = ahead))).toThrow(/mid-visit/);
    // The same states in both are fine.
    expect(() =>
      resume((p) => {
        p.effects["spinning-board"] = ahead;
        p.inForce["spinning-board"] = ahead;
      }),
    ).not.toThrow();
    // Once the visit is over, a hazard's change waits for the darts to come out: saved then, its
    // states differ, and the leg resumes with them as they were.
    const session = resumeRunSession(decodeRunSave(fixture(3), LADDER), OPTIONS);
    const waiting = (): boolean =>
      session.state.phase === "visit-over" &&
      JSON.stringify(session.state.effects) !== JSON.stringify(session.state.inForce);
    for (let i = 0; i < 20_000 && !waiting(); i++) session.step(autoplayInput(session), STEP);
    expect(waiting()).toBe(true);
    const over = session.save();
    expect(over.leg?.play.phase).toBe("visit-over");
    expect(() =>
      resumeRunSession(decodeRunSave(encodeRunSave(over), LADDER), OPTIONS),
    ).not.toThrow();
  });

  it("refuses opponent cards that aren't the leg's own, even under a matching checksum", () => {
    // A fourth leg dealt from today's tables, in play against the riskier card: a short leg on it,
    // and a happy hour on the other.
    const seed = seedWithCards("short-leg", "happy-hour");
    const data = JSON.parse(JSON.stringify(legInPlay(seed).save()));
    const read = (change: (d: typeof data) => void): RunSave => {
      const copy = JSON.parse(JSON.stringify(data));
      change(copy);
      return decodeRunSave(file(copy), LADDER);
    };
    expect(() => read(() => {})).not.toThrow();
    const cases: [string, (d: typeof data) => void, RegExp][] = [
      ["another twist", (d) => (d.run.choice.riskier.twist.id = "stay-on"), /aren't leg 4's/],
      ["more gold", (d) => (d.run.choice.riskier.gold = 400), /aren't leg 4's/],
      ["another rival", (d) => (d.run.choice.riskier.opponent = "regular"), /aren't leg 4's/],
      ["a weaker rival", (d) => (d.run.choice.riskier.average = 20), /aren't leg 4's/],
      ["a rival nobody could be", (d) => (d.run.choice.riskier.average = 180), /nobody can play/],
      [
        "a rival without their habit, or with one",
        (d) =>
          (d.run.choice.riskier.quirk = d.run.choice.riskier.quirk === null ? "copycat" : null),
        /aren't leg 4's/,
      ],
      [
        "an opponent besides the cards",
        (d) => (d.run.foe = drawFoe(LADDER, seed, 2)),
        /either an opponent or two opponent cards/,
      ],
      ["nobody we know", (d) => (d.run.choice.riskier.opponent = "me"), /aren't leg 4's/],
      ["another safer twist", (d) => (d.run.choice.safer.twist.id = "bounty-segment"), /aren't/],
      ["a number it never rolled", (d) => (d.run.choice.safer.twist.numbers.gold = 99), /aren't/],
      ["cards swapped", (d) => swap(d.run.choice), /aren't leg 4's/],
      [
        "cards on a leg without a rival",
        (d) => {
          d.leg = null;
          d.run.leg = 2;
          d.run.results = d.run.results.slice(0, 2);
          d.run.hazards = drawHazards(LADDER, seed, 2);
          d.run.foe = drawFoe(LADDER, seed, 2);
        },
        /either an opponent or two opponent cards/,
      ],
      ["a pick of neither card", (d) => (d.run.choice.picked = "both"), /picked must be one of/],
      ["a leg in play before the pick", (d) => (d.run.choice.picked = null), /before its opponent/],
      [
        "a pick while the shop is still open",
        (d) => {
          d.leg = null;
          d.run.shop = { offers: [], rerolls: 0 };
        },
        /picked after the shop/,
      ],
      ["a card's field missing", (d) => delete d.run.choice.safer.gold, /safer.gold is missing/],
      ["an unknown field", (d) => (d.run.choice.extra = 1), /extra isn't a known field/],
      ["gold past its top", (d) => (d.run.choice.riskier.gold = 1e9), /gold must be at most/],
      ["part of a gold", (d) => (d.run.choice.riskier.gold = 40.5), /whole number/],
      ["a bad twist ID", (d) => (d.run.choice.riskier.twist.id = "Long Night"), /wrong form/],
      ["a bad number name", (d) => (d.run.choice.safer.twist.numbers.__x = 1), /bad name/],
      ["a number not finite", (d) => (d.run.choice.safer.twist.numbers.segment = "15"), /finite/],
      ["a bad opponent ID", (d) => (d.run.choice.riskier.opponent = "Net Mender"), /wrong form/],
      [
        "an opponent as version 6 wrote them",
        (d) =>
          (d.run.choice.riskier.opponent = JSON.parse(fixture(5)).data.run.choice.riskier.opponent),
        /opponent must be text/,
      ],
      ["cards that aren't an object", (d) => (d.run.choice = [1, 2]), /must be an object/],
    ];
    for (const [what, change, message] of cases) {
      expect(() => read(change), what).toThrow(message);
    }
    // Between legs, before the pick, the cards wait for the player.
    const between = read((d) => {
      d.leg = null;
      d.run.choice.picked = null;
    });
    expect(between.run.choice?.picked).toBeNull();
    // A run that is over was played against a card.
    const lost = (picked: string | null) =>
      read((d) => {
        d.leg = null;
        d.run.status = "lost";
        d.run.results.push({
          leg: d.run.leg,
          won: false,
          darts: 9,
          scored: 100,
          bestVisit: 60,
          checkout: null,
          tally: null,
        });
        d.run.choice.picked = picked;
      });
    expect(() => lost("safer")).not.toThrow();
    expect(() => lost(null)).toThrow(/played without a pick/);
  });

  it("plays the next leg of a save from before the choice against the leg's own opponent", () => {
    // The version 3 fixture's run, as if saved after winning its third leg.
    const old = JSON.parse(fixture(3));
    const data = { run: { ...old.data.run, leg: 3, results: old.data.run.results.slice(0, 3) } };
    const v3 = { ...data, leg: null, run: { ...data.run, hazards: [] } };
    const save = decodeRunSave(file(v3, 3), LADDER);
    expect(save.run.choice).toBeNull();
    const session = resumeRunSession(save, OPTIONS);
    // The leg has cards in this version, but the run was already on its way to the Deckhand: it
    // starts there at once, with no twist, without waiting for a pick.
    expect(drawChoice(LADDER, "fixture-v3-a", 3)).not.toBeNull();
    expect(session.run.choice).toBeNull();
    expect(session.between).toBe(false);
    expect(session.state.phase).toBe("aiming");
    expect(() => session.choose("riskier")).toThrow(/already has its opponent/);
    expect(session.config.seats[1]).toMatchObject({ id: "deckhand", profile: { average: 56 } });
    expect(session.config.match.startScore).toBe(501);
    expect(session.twist).toBeNull();
  });

  it("draws the next leg's hazards for an older save made between legs", () => {
    for (const version of [1, 2]) {
      const old = JSON.parse(fixture(version));
      const save = decodeRunSave(file({ ...old.data, leg: null }, version), LADDER);
      expect(save.run.hazards).toEqual([]);
      const session = resumeRunSession(save, OPTIONS);
      const drawn = drawHazards(LADDER, old.data.run.seed, 1);
      expect(drawn).toHaveLength(1);
      expect(session.run.hazards).toEqual(drawn);
      expect(session.config.hazards?.map((h) => h.id)).toEqual(drawn);
      expect(Object.keys(session.state.effects)).toEqual(drawn);
    }
  });

  it("rejects a save from a newer game, and one with no way up from its version", () => {
    const data = JSON.parse(JSON.stringify(savedRun()));
    expect(() => decodeRunSave(file(data, SAVE_VERSION + 1), LADDER)).toThrow(/newer/);
    // Told apart from a damaged save by its envelope, whatever shape a newer game gave its data.
    const newer = file({ shape: "new" }, SAVE_VERSION + 1);
    expect(() => decodeRunSave(newer, LADDER)).toThrow(NewerSaveError);
    // A version number damaged upwards fails the checksum: the save is damaged, not newer.
    const text = encodeRunSave(savedRun());
    const damaged = text.replace(`"version":${SAVE_VERSION}`, `"version":${SAVE_VERSION + 1}`);
    expect(damaged).not.toBe(text);
    expect(() => decodeRunSave(damaged, LADDER)).toThrow(/checksum/);
    expect(() => decodeRunSave(damaged, LADDER)).not.toThrow(NewerSaveError);
    expect(() => decodeRunSave(file(data, SAVE_VERSION), LADDER)).not.toThrow();
    expect(() => decodeRunSave(file(data, 0), LADDER)).not.toThrow(NewerSaveError);
    expect(() => decodeRunSave(file(data, 0), LADDER)).toThrow(/version 0/);
  });
});

/** The first seed whose fourth leg offers these twists on its riskier and its safer card. */
function seedWithCards(riskier: string, safer: string): string {
  for (let n = 0; n < 2000; n++) {
    const choice = drawChoice(LADDER, `cards-${n}`, 3);
    if (choice?.riskier.twist.id === riskier && choice.safer.twist.id === safer)
      return `cards-${n}`;
  }
  throw new Error(`no seed offers ${riskier} and ${safer}`);
}

/** The darts of a leg the player starts and wins in nine: 180, 180, then 141 out. */
function wonDarts(): MatchAction[] {
  const hit = (ring: "treble" | "double" | "miss", segment: number | null, score: number) =>
    ({ type: "throw", hit: { ring, segment, score } }) as MatchAction;
  const t20 = hit("treble", 20, 60);
  const miss = hit("miss", null, 0);
  const visit = [t20, t20, t20];
  const missed = [miss, miss, miss];
  const out = [t20, hit("treble", 19, 57), hit("double", 12, 24)];
  return [...visit, ...missed, ...visit, ...missed, ...out];
}

/** A run of `seed` on its fourth leg, dealt from today's tables, in play against the riskier card. */
function legInPlay(seed: string): ReturnType<typeof resumeRunSession> {
  const { run } = startRunSession(seed, OPTIONS);
  const won = { won: true, darts: 15, scored: 501, bestVisit: 140, checkout: 40, tally: null };
  const dealt = dealLeg(LADDER, GAME_CONTENT, seed, 3);
  const session = resumeRunSession(
    {
      run: { ...run, leg: 3, results: [0, 1, 2].map((leg) => ({ leg, ...won })), ...dealt },
      leg: null,
    },
    OPTIONS,
  );
  session.choose("riskier");
  session.nextLeg();
  for (let i = 0; i < 300; i++) session.step(autoplayInput(session), STEP);
  return session;
}

function swap(choice: { riskier: unknown; safer: unknown }): void {
  [choice.riskier, choice.safer] = [choice.safer, choice.riskier];
}

/** Every upgrade version 9 had, in its order: all of them could come up in any run. */
const V9_UPGRADES = [
  "fresh-flights",
  "bar-towel",
  "fat-wire",
  "wide-lane",
  "dinner-plate",
  "bullseye-lens",
  "chalk-line",
  "plumb-bob",
  "friendly-neighbour",
  "old-faithful",
  "lodestone-tips",
  "needle-point",
  "chalked-fingers",
  "firm-grip",
  "first-of-the-night",
  "closing-in",
  "deep-lungs",
  "slow-pulse",
  "second-wind",
  "hot-hand",
  "sea-legs",
  "ice-in-the-veins",
  "fast-start",
  "day-shift",
  "brass-barrels",
  "house-rules",
  "spare-flight",
  "lucky-bounce",
  "cannonballs",
  "top-shelf-only",
  "wild-double",
  "pint-money",
  "bull-market",
  "prize-cheque",
  "gold-watch",
  "tab-runner",
  "silver-service",
  "same-again",
  "tip-jar",
  "crowd-pleaser",
  "encore",
  "golden-arrows",
];

/** What the leg of `run-v9.save` had paid, 472 gold after the run's 426, with its meters. */
const V9_BASE_PAY = { gold: 46, crowd: 55, streak: 3 };

/**
 * What the shop offers after the version 9 fixture's leg, from the pool version 9 drew from. Version 9
 * drew the Needle Point first; the balance pass (M4.T7) made other upgrades rare, and the draw goes by
 * today's rarities. It also leans towards the sets the run has begun since M7.T4, and has nothing the run
 * owns since M7.T6.
 */
const V9_NEXT_OFFERS: readonly string[] = ["cannonballs", "house-rules", "gold-watch"];

describe("migrating old saves", () => {
  it("brings data up one version at a time, in order", () => {
    const steps: Record<number, Migration> = {
      0: (d) => [...(d as string[]), "0→1"],
      1: (d) => [...(d as string[]), "1→2"],
      2: (d) => [...(d as string[]), "2→3"],
    };
    expect(migrate([], 0, 3, steps)).toEqual(["0→1", "1→2", "2→3"]);
    expect(migrate([], 2, 3, steps)).toEqual(["2→3"]);
    expect(migrate(["as is"], 3, 3, steps)).toEqual(["as is"]);
    expect(() => migrate([], 0, 3, { 0: steps[0] as Migration })).toThrow(/version 1/);
  });

  it("reads a synthetic version 0 save through its migration and every one after it", () => {
    // Version 0 is made up for this test: it called the leg `legIndex`, and had no gold or
    // upgrades. Its migration renames the field and adds the others empty, which makes it the
    // version 1 fixture, and the game's own steps take it on from there.
    const v1 = JSON.parse(fixture(1)).data as { run: Record<string, unknown>; leg: unknown };
    const { leg, gold, upgrades, ...rest } = v1.run;
    expect(gold).toBe(0);
    expect(upgrades).toEqual([]);
    const v0 = { run: { ...rest, legIndex: leg }, leg: v1.leg };
    const migrations: Record<number, Migration> = {
      ...MIGRATIONS,
      0: (data) => {
        const d = data as { run: Record<string, unknown>; leg: unknown };
        const { legIndex, ...run } = d.run;
        return { run: { ...run, leg: legIndex, gold: 0, upgrades: [] }, leg: d.leg };
      },
    };
    const text = file(v0, 0);
    expect(() => decodeRunSave(text, LADDER)).toThrow(/version 0/);
    const loaded = decodeRunSave(text, LADDER, { migrations });
    expect(loaded).toEqual(decodeRunSave(fixture(1), LADDER));
    const session = resumeRunSession(loaded, OPTIONS);
    expect(session.save()).toEqual(loaded);
  });

  it("brings a version 1 save to version 2: no run score yet, and the leg's economy started", () => {
    const v1 = JSON.parse(fixture(1)).data;
    const v2 = v1ToV2(v1) as typeof v1;
    // Only the economy is added: everything version 1 had stays as it was.
    expect(v2).toEqual({
      run: { ...v1.run, score: 0 },
      leg: {
        ...v1.leg,
        play: { ...v1.leg.play, economy: { gold: 0, score: 0, crowd: 30, streak: 0 } },
      },
    });
    expect(v1.run.score).toBeUndefined();
    // The leg starts with the run's gold, which a version 1 save always had at 0.
    const rich = { ...v1, run: { ...v1.run, gold: 12 } };
    expect((v1ToV2(rich) as typeof v1).leg.play.economy.gold).toBe(12);
    // Between legs there is no leg to start.
    expect(v1ToV2({ run: v1.run, leg: null })).toEqual({ run: { ...v1.run, score: 0 }, leg: null });
    // Fields version 1 never had are left as they are, for the reader to reject.
    const odd = {
      run: { ...v1.run, score: "x" },
      leg: { ...v1.leg, play: { ...v1.leg.play, economy: 7 } },
    };
    expect(v1ToV2(odd)).toEqual(odd);
    expect(() => decodeRunSave(file(odd, 1), LADDER)).toThrow(/score must be a finite number/);
    // Data that isn't version 1's shape passes on as it is, and the reader rejects it.
    expect(v1ToV2([1])).toEqual([1]);
    expect(v1ToV2({ run: 5 })).toEqual({ run: 5 });
    expect(() => decodeRunSave(file({ run: 5, leg: null }, 1), LADDER)).toThrow(
      /run must be an object/,
    );
    // A whole version 1 file reads as the version 2 data brought on to the current version.
    const loaded = decodeRunSave(fixture(1), LADDER);
    expect(loaded).toEqual(fromV9(v8ToV9(v7ToV8(v5ToV6(v4ToV5(v3ToV4(v2ToV3(v2))))))));
    expect(JSON.parse(encodeRunSave(loaded)).version).toBe(SAVE_VERSION);
  });

  it("brings a version 2 save to version 3: a leg with no hazards and a board that hasn't turned", () => {
    const v2 = JSON.parse(fixture(2)).data;
    const v3 = v2ToV3(v2) as typeof v2;
    // Only the hazards' fields are added: everything version 2 had stays as it was.
    expect(v3).toEqual({
      run: { ...v2.run, hazards: [] },
      leg: {
        ...v2.leg,
        play: {
          ...v2.leg.play,
          spinDeg: 0,
          darts: v2.leg.play.darts.map((d: object) => ({ ...d, turnDeg: 0 })),
          inForce: v2.leg.play.effects,
        },
      },
    });
    expect(v2.run.hazards).toBeUndefined();
    expect(v2.leg.play.spinDeg).toBeUndefined();
    expect(v2.leg.play.inForce).toBeUndefined();
    // Between legs there is no leg to change.
    expect(v2ToV3({ run: v2.run, leg: null })).toEqual({
      run: { ...v2.run, hazards: [] },
      leg: null,
    });
    // Fields version 2 never had are left as they are, for the reader to reject.
    const odd = {
      run: { ...v2.run, hazards: "x" },
      leg: {
        ...v2.leg,
        play: {
          ...v2.leg.play,
          spinDeg: "y",
          inForce: 7,
          darts: v2.leg.play.darts.map((d: object) => ({ ...d, turnDeg: -3 })),
        },
      },
    };
    expect(v2ToV3(odd)).toEqual(odd);
    expect(() => decodeRunSave(file(odd, 2), LADDER)).toThrow(/hazards must be a list/);
    // Data that isn't version 2's shape passes on as it is, and the reader rejects it.
    expect(v2ToV3([1])).toEqual([1]);
    expect(v2ToV3({ run: 5 })).toEqual({ run: 5 });
    // A whole version 2 file reads as the version 3 data brought on to the current version.
    const loaded = decodeRunSave(fixture(2), LADDER);
    expect(loaded).toEqual(fromV9(v8ToV9(v7ToV8(v5ToV6(v4ToV5(v3ToV4(v3)))))));
    expect(JSON.parse(encodeRunSave(loaded)).version).toBe(SAVE_VERSION);
  });

  it("brings a version 3 save to version 4: the shop closed, and nothing else changed", () => {
    const v3 = JSON.parse(fixture(3)).data;
    const v4 = v3ToV4(v3) as typeof v3;
    expect(v4).toEqual({ ...v3, run: { ...v3.run, shop: null } });
    expect(v3.run.shop).toBeUndefined();
    expect(v3.run.upgrades).toEqual([]);
    // Between legs too: the run goes straight on to the next leg, and the shop opens after it.
    expect(v3ToV4({ run: v3.run, leg: null })).toEqual({
      run: { ...v3.run, shop: null },
      leg: null,
    });
    // A shop version 3 never had is left as it is, for the reader to reject.
    const odd = { ...v3, run: { ...v3.run, shop: { offers: "all", rerolls: 0 } } };
    expect(v3ToV4(odd)).toEqual(odd);
    expect(() => decodeRunSave(file(odd, 3), LADDER)).toThrow(/offers must be a list/);
    // Data that isn't version 3's shape passes on as it is, and the reader rejects it.
    expect(v3ToV4([3])).toEqual([3]);
    expect(v3ToV4({ run: null })).toEqual({ run: null });
    expect(() => decodeRunSave(file({ run: null, leg: null }, 3), LADDER)).toThrow(
      /run must be an object/,
    );
    // The whole version 3 file reads as the version 4 data, and saves as the current version.
    const loaded = decodeRunSave(fixture(3), LADDER);
    expect(loaded).toEqual(fromV9(v8ToV9(v7ToV8(v5ToV6(v4ToV5(v4))))));
    expect(JSON.parse(encodeRunSave(loaded)).version).toBe(SAVE_VERSION);
  });

  it("brings a version 4 save to version 5: no opponent cards for the leg it was at", () => {
    // The version 4 fixture was saved in the shop, before the first leg at the Harbour Bar.
    const v4 = JSON.parse(fixture(4)).data;
    const v5 = v4ToV5(v4) as typeof v4;
    // Only the choice is added: everything version 4 had stays as it was.
    expect(v5).toEqual({ ...v4, run: { ...v4.run, choice: null } });
    expect(v4.run.choice).toBeUndefined();
    // With a leg in play too: the leg goes on as it started.
    const inLeg = v3ToV4(JSON.parse(fixture(3)).data) as typeof v4;
    expect(v4ToV5(inLeg)).toEqual({ ...inLeg, run: { ...inLeg.run, choice: null } });
    // A choice version 4 never had is left as it is, for the reader to reject.
    const odd = { ...v4, run: { ...v4.run, choice: "x" } };
    expect(v4ToV5(odd)).toEqual(odd);
    expect(() => decodeRunSave(file(odd, 4), LADDER)).toThrow(/choice must be an object/);
    // Data that isn't version 4's shape passes on as it is, and the reader rejects it.
    expect(v4ToV5([4])).toEqual([4]);
    expect(v4ToV5({ run: null })).toEqual({ run: null });
    expect(() => decodeRunSave(file({ run: null, leg: null }, 4), LADDER)).toThrow(
      /run must be an object/,
    );
    // The whole version 4 file reads as the version 5 data brought on to the current version.
    const loaded = decodeRunSave(fixture(4), LADDER);
    expect(loaded).toEqual(fromV9(v8ToV9(v7ToV8(v5ToV6(v5)))));
    expect(JSON.parse(encodeRunSave(loaded)).version).toBe(SAVE_VERSION);
    // The leg after its shop offers a choice now, but the save's run was already on its way to the
    // Deckhand: it plays them at 501, with no twist, and the legs after it offer cards.
    const session = resumeRunSession(loaded, OPTIONS);
    expect(LADDER.legs[session.run.leg]?.rival).toBeDefined();
    expect(session.run.choice).toBeNull();
    session.nextLeg();
    expect(session.config.seats[1]).toMatchObject({
      id: "deckhand",
      profile: { average: 56, checkoutRate: 0.24 },
    });
    expect(session.config.match.startScore).toBe(501);
    expect(session.twist).toBeNull();
  });

  it("brings a version 5 save to version 6: the placeholders it owns refunded, and gone from the counter", () => {
    // The version 4 fixture as version 5 has it: in the shop, owning the Practice Grip (20) and
    // the Slow Exhale (35), with the Loose Change and the Closing Bell on the counter.
    const v5 = v4ToV5(JSON.parse(fixture(4)).data) as {
      run: Record<string, unknown> & { upgrades: string[] };
      leg: null;
    };
    expect(v5.run.upgrades).toEqual(["placeholder-grip", "placeholder-exhale", "bar-towel"]);
    const v6 = v5ToV6(v5);
    // Only those change.
    expect(v6).toEqual({
      ...v5,
      run: {
        ...v5.run,
        upgrades: ["bar-towel"],
        effects: {},
        gold: 221 + 20 + 35,
        shop: { offers: [null, null], rerolls: 1 },
      },
    });
    expect(decodeRunSave(fixture(4), LADDER)).toEqual(fromV9(v8ToV9(v7ToV8(v6))));
    expect(JSON.parse(encodeRunSave(decodeRunSave(fixture(4), LADDER))).version).toBe(SAVE_VERSION);
  });

  it("brings a version 5 leg in play with placeholders to version 6, and plays on", () => {
    // The version 5 fixture is mid-leg, owning the Practice Grip (20), the Loose Change (55) and
    // the Closing Bell (90), with their slots in the run's and the leg's states.
    const v5 = JSON.parse(fixture(5)).data;
    expect(v5.run.upgrades).toEqual(["placeholder-grip", "placeholder-change", "placeholder-bell"]);
    const v6 = v5ToV6(v5) as typeof v5;
    const without = (states: Record<string, unknown>) =>
      Object.fromEntries(Object.entries(states).filter(([id]) => !id.startsWith("placeholder-")));
    expect(v6).toEqual({
      run: { ...v5.run, upgrades: [], effects: {}, gold: 182 + 165 },
      leg: {
        ...v5.leg,
        play: {
          ...v5.leg.play,
          effects: without(v5.leg.play.effects),
          inForce: without(v5.leg.play.inForce),
          // The leg keeps at least the gold its run brought: it gets the refund too.
          economy: { ...v5.leg.play.economy, gold: 212 + 165 },
        },
      },
    });
    expect(Object.keys(v6.leg.play.effects).sort()).toEqual([
      "long-night",
      "shrinking-bull",
      "spinning-board",
    ]);
    const session = resumeRunSession(decodeRunSave(fixture(5), LADDER), OPTIONS);
    autoplay(session, 2000, STEP);
    expect(session.run.results.length).toBeGreaterThan(3);
  });

  it("empties a placeholder's place on a version 5 counter, and refunds only what the run owned", () => {
    const v5 = v4ToV5(JSON.parse(fixture(4)).data) as { run: Record<string, unknown>; leg: null };
    const counter = {
      ...v5,
      run: {
        ...v5.run,
        upgrades: ["bar-towel"],
        effects: {},
        shop: { offers: ["placeholder-bell", null, "placeholder-grip"], rerolls: 0 },
      },
    };
    expect(v5ToV6(counter)).toEqual({
      ...counter,
      run: { ...counter.run, shop: { offers: [null, null, null], rerolls: 0 } },
    });
    const session = resumeRunSession(decodeRunSave(file(counter, 5), LADDER), OPTIONS);
    expect(session.run).toMatchObject({ gold: 221, shop: { offers: [null, null, null] } });
  });

  it("caps the refund at the wallet's top, for the run and the leg in play", () => {
    const v5 = JSON.parse(fixture(5)).data;
    const rich = {
      run: { ...v5.run, gold: WALLET_MAX - 30 },
      leg: {
        ...v5.leg,
        play: { ...v5.leg.play, economy: { ...v5.leg.play.economy, gold: WALLET_MAX - 1 } },
      },
    };
    const v6 = v5ToV6(rich) as typeof v5;
    expect(v6.run.gold).toBe(WALLET_MAX);
    expect(v6.leg.play.economy.gold).toBe(WALLET_MAX);
    const loaded = decodeRunSave(file(rich, 5), LADDER);
    expect(loaded.run.gold).toBe(WALLET_MAX);
    expect(loaded.leg?.play.economy.gold).toBe(WALLET_MAX);
  });

  it("drops the slots a version 5 run kept for staples it had sold", () => {
    // Up to version 5 a sold upgrade's slot stayed in the run until the next leg ended. The version
    // 4 fixture in the shop owns one Bar Towel; say it had sold a Fresh Flights and a second Bar
    // Towel there.
    const v5 = v4ToV5(JSON.parse(fixture(4)).data) as { run: { effects: Record<string, unknown> } };
    v5.run.effects = {
      ...v5.run.effects,
      "bar-towel": null,
      "bar-towel#2": null,
      "fresh-flights": null,
      "run-own": 3,
    };
    const v6 = v5ToV6(v5) as { run: { upgrades: string[]; effects: Record<string, unknown> } };
    expect(v6.run.upgrades).toEqual(["bar-towel"]);
    // The owned copy's slot stays, and so does a slot that isn't a staple's.
    expect(v6.run.effects).toEqual({ "bar-towel": null, "run-own": 3 });
    // Without the run's own effect, the save resumes and plays on.
    delete v5.run.effects["run-own"];
    const session = resumeRunSession(decodeRunSave(file(v5, 5), LADDER), OPTIONS);
    expect(session.run.effects).toEqual({ "bar-towel": null });
    session.leaveShop();
    session.nextLeg();
    expect(session.state.effects).toMatchObject({ "bar-towel": null });
  });

  it("leaves a version 5 save without placeholders as it is, apart from the version", () => {
    for (const data of [
      v4ToV5(v3ToV4(v2ToV3(v1ToV2(JSON.parse(fixture(1)).data)))),
      v4ToV5(v3ToV4(JSON.parse(fixture(3)).data)),
      savedRunV7(),
    ]) {
      expect(v5ToV6(data)).toEqual(data);
      const text = file(data, 5);
      const loaded = decodeRunSave(text, LADDER);
      expect(loaded).toEqual(fromV9(v8ToV9(v7ToV8(data))));
      const saved = JSON.parse(encodeRunSave(loaded));
      expect(saved.version).toBe(SAVE_VERSION);
      expect(saved.data).toEqual(fromV9(v8ToV9(v7ToV8(JSON.parse(text).data))));
    }
    // Data that isn't version 5's shape passes on as it is, and the reader rejects it.
    expect(v5ToV6([5])).toEqual([5]);
    expect(v5ToV6({ run: null })).toEqual({ run: null });
    const fresh = savedRunV7();
    const odd = { ...fresh, run: { ...fresh.run, upgrades: "all" } };
    expect(v5ToV6(odd)).toEqual(odd);
    expect(() => decodeRunSave(file(odd, 5), LADDER)).toThrow(/upgrades must be a list/);
  });

  it("brings a version 6 save to version 7: its cards' opponents by ID, and nothing else changed", () => {
    const v6 = JSON.parse(fixture(6)).data;
    expect(v6.run.choice.safer.opponent).toEqual({
      name: "Deckhand",
      profile: { average: 56, checkoutRate: 0.24 },
    });
    const v7 = v6ToV7(v6) as typeof v6;
    expect(v7).toEqual({
      ...v6,
      run: {
        ...v6.run,
        choice: {
          riskier: { ...v6.run.choice.riskier, opponent: "net-mender" },
          safer: { ...v6.run.choice.safer, opponent: "deckhand" },
          picked: "safer",
        },
      },
    });
    expect(decodeRunSave(fixture(6), LADDER)).toEqual(fromV9(v8ToV9(v7ToV8(v7))));
    // Cards still to pick from come along too.
    const { choice } = v6.run;
    const waiting = { run: { ...v6.run, choice: { ...choice, picked: null } }, leg: null };
    expect(decodeRunSave(file(waiting, 6), LADDER).run.choice).toMatchObject({
      ...v7.run.choice,
      picked: null,
    });
  });

  it("knows every opponent a version 6 card could name, as they were then", () => {
    // Written out, as version 6 had them: the migration must hold when the ladder changes.
    const legs: readonly (readonly [safer: V6Row, riskier: V6Row])[] = [
      [
        ["Deckhand", 56, 0.24, "deckhand"],
        ["Net Mender", 62, 0.27, "net-mender"],
      ],
      [
        ["Ferry Captain", 61, 0.27, "ferry-captain"],
        ["Tide Caller", 67, 0.3, "tide-caller"],
      ],
      [
        ["Harbourmaster", 66, 0.3, "harbourmaster"],
        ["Lamp Keeper", 72, 0.33, "lamp-keeper"],
      ],
      [
        ["Lift Attendant", 70, 0.32, "lift-attendant"],
        ["Piste Basher", 76, 0.35, "piste-basher"],
      ],
      [
        ["Ski Instructor", 75, 0.35, "ski-instructor"],
        ["Mountain Guide", 81, 0.38, "mountain-guide"],
      ],
      [
        ["Lodge Keeper", 80, 0.38, "lodge-keeper"],
        ["Avalanche Warden", 86, 0.41, "avalanche-warden"],
      ],
    ];
    type V6Row = readonly [name: string, average: number, checkoutRate: number, id: string];
    const old = ([name, average, checkoutRate]: V6Row) => ({
      name,
      profile: { average, checkoutRate },
    });
    const card = { twist: { id: "x", numbers: {} }, gold: 1 };
    for (const [safer, riskier] of legs) {
      const run = (a: unknown, b: unknown) => ({
        run: {
          choice: {
            riskier: { ...card, opponent: a },
            safer: { ...card, opponent: b },
            picked: null,
          },
        },
        leg: null,
      });
      expect(v6ToV7(run(old(riskier), old(safer)))).toEqual(run(riskier[3], safer[3]));
      // And the cast still has them, so a run in play goes on against them.
      for (const [, , , id] of [safer, riskier]) expect(findCharacter(id)).not.toBeNull();
    }
  });

  it("still refuses a version 6 card that was tampered with", () => {
    const v6 = JSON.parse(fixture(6)).data;
    const read = (change: (opponent: Record<string, unknown>) => void): RunSave => {
      const copy = JSON.parse(JSON.stringify(v6));
      change(copy.run.choice.safer.opponent);
      return decodeRunSave(file(copy, 6), LADDER);
    };
    expect(() => read(() => {})).not.toThrow();
    for (const change of [
      (o: Record<string, unknown>) => (o.name = "Me"),
      (o: Record<string, unknown>) => (o.name = "toString"),
      (o: Record<string, unknown>) => (o.profile = { average: 30, checkoutRate: 0.24 }),
      (o: Record<string, unknown>) => (o.profile = { average: 56, checkoutRate: 0.01 }),
      (o: Record<string, unknown>) => (o.extra = 1),
      (o: Record<string, unknown>) => (o.profile = { average: 56, checkoutRate: 0.24, extra: 1 }),
    ]) {
      expect(() => read(change)).toThrow(/safer.opponent must be text/);
    }
    // Another opponent version 6 had, but not on this leg.
    expect(() =>
      read((o) => {
        o.name = "Lodge Keeper";
        o.profile = { average: 80, checkoutRate: 0.38 };
      }),
    ).toThrow(/version 8 never dealt leg 4 this card/);
  });

  it("refuses a version 6 card that already holds an ID, even the right one", () => {
    const v6 = JSON.parse(fixture(6)).data;
    for (const [risk, id] of [
      ["riskier", "net-mender"],
      ["safer", "deckhand"],
    ] as const) {
      const copy = JSON.parse(JSON.stringify(v6));
      copy.run.choice[risk].opponent = id;
      expect(() => decodeRunSave(file(copy, 6), LADDER)).toThrow(SaveError);
      expect(() => decodeRunSave(file(copy, 6), LADDER)).toThrow(
        `choice.${risk}.opponent: version 6 has no opponent IDs`,
      );
    }
  });

  it("leaves a version 6 save without cards as it is, apart from the version", () => {
    const data = savedRunV7();
    expect(data.run.choice).toBeNull();
    expect(v6ToV7(data)).toEqual(data);
    expect(decodeRunSave(file(data, 6), LADDER)).toEqual(fromV9(v8ToV9(v7ToV8(data))));
    // Data that isn't version 6's shape passes on as it is, and the reader rejects it.
    expect(v6ToV7([6])).toEqual([6]);
    expect(v6ToV7({ run: null })).toEqual({ run: null });
    const odd = { ...data, run: { ...data.run, choice: { riskier: "x", safer: null, picked: 1 } } };
    expect(v6ToV7(odd)).toEqual(odd);
    expect(() => decodeRunSave(file(odd, 6), LADDER)).toThrow(/riskier must be an object/);
  });

  it("brings a version 7 save to version 8: every upgrade at level 1, and nothing else changed", () => {
    const v7 = JSON.parse(fixture(7)).data;
    const v8 = v7ToV8(v7) as typeof v7;
    expect(v8).toEqual({ ...v7, run: { ...v7.run, levels: {} } });
    expect(v7.run.levels).toBeUndefined();
    expect(decodeRunSave(fixture(7), LADDER)).toEqual(fromV9(v8ToV9(v8)));
    // Between legs too.
    expect(v7ToV8({ run: v7.run, leg: null })).toEqual({ run: v8.run, leg: null });
    // Levels version 7 never had are refused, even empty ones.
    for (const levels of [{}, { "fat-wire": 3 }, "x"]) {
      const odd = { ...v7, run: { ...v7.run, levels } };
      expect(() => decodeRunSave(file(odd, 7), LADDER)).toThrow(SaveError);
      expect(() => decodeRunSave(file(odd, 7), LADDER)).toThrow(/version 7 has no levels/);
    }
    // Data that isn't version 7's shape passes on as it is, and the reader rejects it.
    expect(v7ToV8([7])).toEqual([7]);
    expect(v7ToV8({ run: null })).toEqual({ run: null });
    expect(() => decodeRunSave(file({ run: null, leg: null }, 7), LADDER)).toThrow(
      /run must be an object/,
    );
  });

  it("brings a version 9 save to version 10: everything unlocked, a number to come, and no tallies", () => {
    const v9 = JSON.parse(fixture(9)).data;
    const v10 = v9ToV10(v9) as typeof v9;
    expect(v10).toEqual({
      run: {
        ...v9.run,
        number: 1,
        provisional: true,
        // Written out, as version 9 could draw them: the migration must hold when the content changes.
        unlocked: V9_UPGRADES,
        results: v9.run.results.map((r: object) => ({ ...r, tally: null })),
      },
      leg: {
        ...v9.leg,
        // Version 9 didn't say which part of the leg's pay was its upgrades', so all of it counts.
        play: { ...v9.leg.play, basePay: V9_BASE_PAY },
      },
    });
    expect(v9ToV10({ ...v9, leg: null })).toMatchObject({ leg: null });
    expect(v9.run.unlocked).toBeUndefined();
    expect(decodeRunSave(fixture(9), LADDER)).toMatchObject({
      run: { number: 1, unlocked: V9_UPGRADES },
    });
    // The shop goes on from the pool version 9 drew from, so the run's next counter has the same number of upgrades to draw from.
    const session = resumeRunSession(decodeRunSave(fixture(9), LADDER), OPTIONS);
    for (let i = 0; i < 20_000 && !session.between; i++) {
      session.step(autoplayInput(session), STEP);
    }
    expect(session.run.shop?.offers).toEqual(V9_NEXT_OFFERS);
    // A save without a run, or with something else in its place, stays as it was and is refused as
    // it is read.
    expect(v9ToV10([9])).toEqual([9]);
    expect(v9ToV10({ run: null })).toEqual({ run: null });
    expect(() => decodeRunSave(file({ run: null, leg: null }, 9), LADDER)).toThrow(
      /run must be an object/,
    );
    // Nothing version 9 wrote has the new fields, so a save with one was tampered with.
    for (const field of ["number", "provisional", "unlocked"]) {
      const odd = { run: { ...v9.run, [field]: 1 }, leg: null };
      expect(() => decodeRunSave(file(odd, 9), LADDER)).toThrow(/version 9 has no such field/);
    }
    const { basePay } = v10.leg.play;
    const based = { run: v9.run, leg: { ...v9.leg, play: { ...v9.leg.play, basePay } } };
    expect(() => decodeRunSave(file(based, 9), LADDER)).toThrow(/basePay: version 9 has no such/);
    const tallied = { run: { ...v9.run, results: v10.run.results }, leg: v9.leg };
    expect(() => decodeRunSave(file(tallied, 9), LADDER)).toThrow(/tally: version 9 has no such/);
  });

  it("brings a version 10 save to version 11: everybody at the strength they had, and nine legs", () => {
    // Written out, as version 10 had them: the migration must hold when the ladder changes.
    const strengths = {
      regular: [40, 0.15],
      "pool-shark": [46, 0.18],
      landlady: [52, 0.21],
      deckhand: [56, 0.24],
      "net-mender": [62, 0.27],
      "ferry-captain": [61, 0.27],
      "tide-caller": [67, 0.3],
      harbourmaster: [66, 0.3],
      "lamp-keeper": [72, 0.33],
      "lift-attendant": [70, 0.32],
      "piste-basher": [76, 0.35],
      "ski-instructor": [75, 0.35],
      "mountain-guide": [81, 0.38],
      "lodge-keeper": [80, 0.38],
      "avalanche-warden": [86, 0.41],
    } as const;
    const v10 = JSON.parse(fixture(10)).data;
    const { riskier, safer } = v10.run.choice;
    const plain = { quirk: null };
    expect(v10ToV11(v10)).toEqual({
      ...v10,
      run: {
        ...v10.run,
        legs: 9,
        foe: null,
        choice: {
          riskier: { ...riskier, ...plain, average: 67, checkoutRate: 0.3 },
          safer: { ...safer, ...plain, average: 61, checkoutRate: 0.27 },
          picked: "riskier",
        },
      },
    });
    for (const [id, [average, checkoutRate]] of Object.entries(strengths)) {
      const choice = { riskier: { ...riskier, opponent: id }, safer, picked: null };
      const up = v10ToV11({ run: { ...v10.run, choice }, leg: null }) as typeof v10;
      expect(up.run.choice.riskier).toMatchObject({ opponent: id, average, checkoutRate });
      expect(findCharacter(id)).not.toBeNull();
    }
    // A leg without cards was against the leg's own opponent.
    const own = Array.from({ length: 9 }, (_, leg) => {
      const up = v10ToV11({ run: { ...v10.run, leg, choice: null }, leg: null }) as typeof v10;
      const [average, checkoutRate] = strengths[up.run.foe.opponent as keyof typeof strengths];
      expect(up.run.foe).toEqual({
        opponent: up.run.foe.opponent,
        average,
        checkoutRate,
        quirk: null,
        gold: 0,
      });
      return up.run.foe.opponent;
    });
    expect(own).toEqual([
      "regular",
      "pool-shark",
      "landlady",
      "deckhand",
      "ferry-captain",
      "harbourmaster",
      "lift-attendant",
      "ski-instructor",
      "lodge-keeper",
    ]);
    // What version 10 never wrote is refused.
    const refuse = (change: (run: typeof v10.run) => void, message: RegExp) => {
      const copy = JSON.parse(JSON.stringify(v10));
      change(copy.run);
      expect(() => decodeRunSave(file(copy, 10), LADDER)).toThrow(message);
    };
    refuse((run) => (run.foe = null), /foe: version 10 has no such field/);
    refuse((run) => (run.legs = 13), /legs: version 10 has no such field/);
    refuse((run) => (run.leg = 9), /version 10 has 9 legs/);
    refuse((run) => (run.choice.safer.average = 20), /safer.average: version 10 has no such/);
    refuse((run) => (run.choice.safer.opponent = "treasurer"), /has no opponent treasurer/);
    refuse((run) => (run.choice.safer.opponent = "constructor"), /has no opponent constructor/);
    refuse((run) => (run.choice.safer.opponent = 7), /opponent must be text/);
    refuse((run) => (run.choice = "x"), /choice must be an object/);
    // Data that isn't version 10's shape passes on as it is, and the reader rejects it.
    expect(v10ToV11([10])).toEqual([10]);
    expect(v10ToV11({ run: null })).toEqual({ run: null });
    expect(() => decodeRunSave(file({ run: null, leg: null }, 10), LADDER)).toThrow(
      /run must be an object/,
    );
  });

  it("brings a version 11 save to version 12: the run was played with the house darts", () => {
    const v11 = JSON.parse(fixture(11)).data;
    expect(v11ToV12(v11)).toEqual({ ...v11, run: { ...v11.run, ...V12_STYLE } });
    expect(decodeRunSave(fixture(11), LADDER).run).toMatchObject(V12_STYLE);
    // Later versions may tune the styles, but not what an old run was played with.
    for (const field of ["style", "gear"] as const) {
      const odd = { ...v11, run: { ...v11.run, [field]: V12_STYLE[field] } };
      expect(() => decodeRunSave(file(odd, 11), LADDER), field).toThrow(
        `${field}: version 11 has no such field`,
      );
    }
    // Data that isn't version 11's shape passes on as it is, and the reader rejects it.
    expect(v11ToV12([11])).toEqual([11]);
    expect(v11ToV12({ run: null })).toEqual({ run: null });
  });

  it("refuses a style the game doesn't have, and gear out of its range", () => {
    const good = JSON.parse(JSON.stringify(v14ToV15(v12ToV13(JSON.parse(fixture(12)).data))));
    const refuse = (change: (run: typeof good.run) => void, message: RegExp) => {
      const copy = JSON.parse(JSON.stringify(good));
      change(copy.run);
      expect(() => decodeRunSave(file(copy, SAVE_VERSION), LADDER)).toThrow(message);
    };
    refuse((run) => delete run.style, /style is missing/);
    refuse((run) => (run.style = "borrowed"), /run\.style: the game has no style borrowed/);
    refuse((run) => (run.style = "constructor"), /the game has no style constructor/);
    refuse((run) => (run.style = 4), /style must be text/);
    refuse((run) => delete run.gear, /gear is missing/);
    refuse((run) => delete run.gear.sway, /gear\.sway is missing/);
    refuse((run) => (run.gear.luck = 1), /luck isn't a known field/);
    refuse((run) => (run.gear.darts = 0), /gear\.darts must be at least 1/);
    refuse((run) => (run.gear.darts = 7), /gear\.darts must be at most 6/);
    refuse((run) => (run.gear.darts = 3.5), /gear\.darts must be a whole/);
    refuse((run) => (run.gear.slots = 0), /gear\.slots must be at least 1/);
    refuse((run) => (run.gear.sway = 0), /gear\.sway must be at least/);
    refuse((run) => (run.gear.treble = 9), /gear\.treble must be at most/);
    refuse((run) => (run.gear.hazards = -1), /gear\.hazards must be at least 0/);
    // A leg with more darts in its visit than the gear gives can't have been played.
    const fewer = JSON.parse(JSON.stringify(good));
    fewer.run.gear.darts = 2;
    expect(() =>
      resumeRunSession(decodeRunSave(file(fewer, SAVE_VERSION), LADDER), OPTIONS),
    ).toThrow();
  });

  it("goes on with the gear the run was started with, whatever its style gives today", () => {
    const copy = JSON.parse(JSON.stringify(v14ToV15(v12ToV13(JSON.parse(fixture(12)).data))));
    copy.leg = null;
    copy.run.gear = { ...copy.run.gear, darts: 5, slots: 6, sway: 0.5 };
    const session = resumeRunSession(decodeRunSave(file(copy, SAVE_VERSION), LADDER), OPTIONS);
    expect(session.config.match.visitDarts).toEqual([5]);
    expect(session.run.gear).toMatchObject({ darts: 5, slots: 6, sway: 0.5 });
    expect(session.save().run.gear).toEqual(copy.run.gear);
  });

  it("brings a version 12 save to version 13: its first loss is still its last, and nothing changes", () => {
    const v12 = JSON.parse(fixture(12)).data;
    // Written out: later versions may tune the tiers, but not what an old run was played on.
    const terms = {
      tier: "thursday",
      hints: true,
      spares: 0,
      tierScore: 1,
      hintsScore: 1,
      wage: 1,
    };
    const v13 = v12ToV13(v12) as typeof v12;
    expect(v13).toEqual({
      ...v12,
      run: {
        ...v12.run,
        terms,
        results: v12.run.results.map((r: object, leg: number) => ({ ...r, leg })),
      },
    });
    for (let version = 1; version < 13; version++) {
      const { run } = decodeRunSave(fixture(version), LADDER);
      expect(run.terms, `version ${version}`).toEqual(terms);
      expect(run.results.map((r) => r.leg)).toEqual(run.results.map((_, i) => i));
    }
    // A run version 12 lost stays lost, and one in play is lost with its next lost leg.
    const lost = { ...v12.run.results[0], won: false, checkout: null, tally: null };
    const over = { ...v12.run, status: "lost", results: [...v12.run.results, lost] };
    const text = file({ run: over, leg: null }, 12);
    expect(decodeRunSave(text, LADDER).run).toMatchObject({ status: "lost", leg: v12.run.leg });
    const session = resumeRunSession(decodeRunSave(fixture(12), LADDER), OPTIONS);
    loseLeg(session);
    expect(session.run.status).toBe("lost");
    // What version 12 never wrote is refused.
    const odd = (run: object) => () => decodeRunSave(file({ ...v12, run }, 12), LADDER);
    expect(odd({ ...v12.run, terms })).toThrow(/terms: version 12 has no such field/);
    expect(odd({ ...v12.run, results: v13.run.results })).toThrow(/leg: version 12 has no such/);
    // Data that isn't version 12's shape passes on as it is, and the reader rejects it.
    expect(v12ToV13([12])).toEqual([12]);
    expect(v12ToV13({ run: null })).toEqual({ run: null });
    expect(odd({ ...v12.run, results: "none" })).toThrow(/results must be a list/);
    expect(odd({ ...v12.run, results: ["won"] })).toThrow(/results\[0\] must be an object/);
  });

  it("brings a version 13 save to version 14 as it is, and refuses the states only version 14 has", () => {
    const v13 = JSON.parse(fixture(13)).data;
    const before = JSON.stringify(v13);
    expect(v13ToV14(v13)).toBe(v13);
    expect(JSON.stringify(v13)).toBe(before);
    // Whatever the rival's habit had version 13 write goes through, and loads.
    const v14 = JSON.parse(fixture(14)).data;
    const HABIT = "same-old-double";
    const as13 = (change: (play: typeof v14.leg.play) => void): string => {
      const copy = JSON.parse(JSON.stringify(v14));
      copy.leg.play.effects[HABIT] = { on: true };
      copy.leg.play.inForce[HABIT] = { on: true };
      change(copy.leg.play);
      return file(copy, 13);
    };
    const load = (text: string) => resumeRunSession(decodeRunSave(text, LADDER), OPTIONS);
    expect(load(as13(() => {})).save().leg?.play.effects[HABIT]).toEqual({ on: true });
    // What version 13 never wrote is refused, in either list of states.
    for (const list of ["effects", "inForce"]) {
      expect(() => load(as13((play) => (play[list][HABIT] = { on: "braced" })))).toThrow(
        `save.data.leg.play.${list}.same-old-double.on: version 13 never wrote "braced"`,
      );
      expect(() => load(as13((play) => (play[list].copycat = { last: -1 })))).toThrow(
        `save.data.leg.play.${list}.copycat.last: version 13 never wrote -1`,
      );
    }
    // Under its own version a braced rival loads, and one who is neither thing doesn't.
    expect(() => load(file(v14, 14))).not.toThrow();
    for (const state of [{ on: "wise" }, { on: 1 }, { on: null }, {}, { on: "braced", last: -1 }]) {
      const copy = JSON.parse(JSON.stringify(v14));
      copy.leg.play.effects[HABIT] = state;
      expect(() => load(file(copy, 14)), JSON.stringify(state)).toThrow(/"same-old-double"/);
    }
    // Data that isn't version 13's shape passes on as it is, and the reader rejects it.
    for (const odd of [
      [13],
      { run: null },
      { run: {}, leg: null },
      { run: {}, leg: { play: 4 } },
    ]) {
      expect(v13ToV14(odd)).toBe(odd);
      expect(() => decodeRunSave(file(odd, 13), LADDER)).toThrow(SaveError);
    }
    const none = { run: v13.run, leg: { ...v13.leg, play: { ...v13.leg.play, effects: "none" } } };
    expect(v13ToV14(none)).toBe(none);
    expect(() => decodeRunSave(file(none, 13), LADDER)).toThrow(SaveError);
  });

  it("brings a version 14 save to version 15: an ID from its number and seed, and nothing else changes", () => {
    const v14 = JSON.parse(fixture(14)).data;
    const before = JSON.stringify(v14);
    const id = "14 fixture-v14-72";
    expect(v14ToV15(v14)).toEqual({ ...v14, run: { ...v14.run, id } });
    expect(JSON.stringify(v14)).toBe(before);
    expect(decodeRunSave(fixture(14), LADDER).run.id).toBe(id);
    // A stand-in is no number: another run may have been counted under it, on the same seed.
    const waits = { ...v14, run: { ...v14.run, provisional: true } };
    expect(decodeRunSave(file(waits, 14), LADDER).run.id).toBe("14? fixture-v14-72");
    // Runs from before they had numbers all have a stand-in.
    expect(decodeRunSave(fixture(9), LADDER).run.id).toBe("1? fixture-v9-43");
    // The longest seed and the highest number there can be fit.
    const longest = { ...v14.run, seed: "s".repeat(200), number: 1_000_000_000, provisional: true };
    expect(
      readRunState({ ...longest, id: `1000000000? ${longest.seed}`, deal: null }, "run", LADDER).id,
    ).toHaveLength(212);
    // What version 14 never wrote is refused.
    const odd = file({ ...v14, run: { ...v14.run, id } }, 14);
    expect(() => decodeRunSave(odd, LADDER)).toThrow(/run\.id: version 14 has no such field/);
    // Data that isn't version 14's shape passes on as it is, and the reader rejects it.
    expect(v14ToV15([14])).toEqual([14]);
    expect(v14ToV15({ run: null })).toEqual({ run: null });
    expect(() => decodeRunSave(file({ run: {}, leg: null }, 14), LADDER)).toThrow(SaveError);
    // And version 15 has to have one.
    const { data } = JSON.parse(fixture(15));
    for (const [bad, message] of [
      [undefined, /run\.id is missing/],
      ["", /run\.id is empty/],
      [7, /run\.id must be text/],
      ["x".repeat(300), /run\.id/],
    ] as const) {
      const text = file({ ...data, run: { ...data.run, id: bad } });
      expect(() => decodeRunSave(text, LADDER)).toThrow(message);
    }
  });

  it("brings a version 15 save to version 16 as it is", () => {
    const { data } = JSON.parse(fixture(15));
    const before = JSON.stringify(data);
    expect(v15ToV16(data)).toBe(data);
    expect(JSON.stringify(data)).toBe(before);
    expect(decodeRunSave(fixture(15), LADDER)).toEqual(decodeRunSave(file(data), LADDER));
    expect(JSON.parse(encodeRunSave(decodeRunSave(fixture(15), LADDER))).version).toBe(
      SAVE_VERSION,
    );
  });

  it("has a game of version 15, which lacks the new content, take a save for a newer one and not a damaged one", () => {
    const all = GAME_CONTENT.all.filter((d) => d.id !== "last-word");
    const get = (id: string) => {
      if (id === "last-word") throw new RangeError(`there is no content ${id}`);
      return GAME_CONTENT.get(id);
    };
    const content = {
      ...GAME_CONTENT,
      all,
      get,
      has: (id: string) => all.some((d) => d.id === id),
    };
    const old = { version: 15, content };
    expect(() => decodeRunSave(fixture(16), LADDER, old)).toThrow(NewerSaveError);
    // With the number it had before it would be damaged, and saved over.
    const { data } = JSON.parse(fixture(16));
    const as15 = () =>
      resumeRunSession(decodeRunSave(file(data, 15), LADDER, old), { ...OPTIONS, content });
    expect(as15).toThrow(/last-word/);
    expect(as15).not.toThrow(NewerSaveError);
  });

  it("brings a version 8 save to version 9: the leg keeps its cards, and gains the numbers it was played with", () => {
    const v8 = JSON.parse(fixture(8)).data;
    const v9 = v8ToV9(v8) as typeof v8;
    expect(v9).toEqual({
      run: { ...v8.run, deal: null },
      leg: {
        ...v8.leg,
        // Written out, as version 8 had them: the migration must hold when the content changes.
        numbers: {
          "spinning-board": { visitsPerLevel: 2, degPerSecond: 7, cap: 3 },
          "sticky-floor": { visitsPerLevel: 2, lagMsPerLevel: 70, cap: 3 },
          "long-night": { startScore: 701 },
        },
      },
    });
    expect(v8.run.deal).toBeUndefined();
    expect(decodeRunSave(fixture(8), LADDER)).toEqual(fromV9(v9));
    // Every hazard and twist version 8 had, at the caps of its venues, the bounty on its own roll.
    const numbersOf = (leg: number, hazards: string[], riskier?: string, segment?: number) => {
      const card = (opponent: string, id: string, gold: number) => ({
        opponent,
        twist: { id, numbers: id === "bounty-segment" ? { segment } : {} },
        gold,
      });
      const choice =
        riskier === undefined
          ? null
          : {
              riskier: card("net-mender", riskier, 40),
              safer: card("deckhand", segment === undefined ? "happy-hour" : "bounty-segment", 10),
              picked: segment === undefined && riskier === "short-leg" ? "riskier" : "safer",
            };
      const up = v8ToV9({ run: { leg, hazards, choice }, leg: {} }) as typeof v8;
      return up.leg.numbers;
    };
    expect(numbersOf(0, [])).toEqual({});
    expect(numbersOf(1, ["last-call"])).toEqual({
      "last-call": { visitsPerLevel: 2, factor: 0.8, cap: 2 },
    });
    expect(numbersOf(3, ["shrinking-bull", "power-cut"], "short-leg")).toEqual({
      "shrinking-bull": { visitsPerLevel: 2, factor: 0.8, cap: 3 },
      "power-cut": { visitsPerLevel: 2, flickerPerLevel: 0.34, cap: 3 },
      "short-leg": { startScore: 301 },
    });
    expect(numbersOf(3, [], "long-night")).toEqual({ "happy-hour": { goldFactor: 2, visits: 5 } });
    expect(numbersOf(3, [], "long-night", 7)).toEqual({
      "bounty-segment": { segment: 7, gold: 4, score: 0 },
    });
    expect(numbersOf(8, ["shuffled-numbers", "last-call"])).toEqual({
      "shuffled-numbers": { visitsPerLevel: 2, swapsPerLevel: 2, cap: 4 },
      "last-call": { visitsPerLevel: 2, factor: 0.8, cap: 4 },
    });
    // Data that isn't version 8's shape passes on as it is, and the reader rejects it.
    expect(v8ToV9([8])).toEqual([8]);
    expect(v8ToV9({ run: null })).toEqual({ run: null });
    expect(() => decodeRunSave(file({ run: null, leg: null }, 8), LADDER)).toThrow(
      /run must be an object/,
    );
  });

  it("plays on from a version 8 save with its cards open, picks one of them, and deals the next leg from today's ladder", () => {
    // The version 7 fixture's run as version 8 had it before the player picked: the cards of its
    // seventh leg, whose draw is another one since the pools grew.
    const v8 = v7ToV8(JSON.parse(fixture(7)).data) as { run: Record<string, unknown> };
    const { choice } = v8.run as { choice: { riskier: unknown; safer: unknown } };
    const text = file({ run: { ...v8.run, choice: { ...choice, picked: null } }, leg: null }, 8);
    // The strengths Berta and Milo had then, and no habits.
    const open = {
      riskier: { ...(choice.riskier as object), average: 76, checkoutRate: 0.35, quirk: null },
      safer: { ...(choice.safer as object), average: 70, checkoutRate: 0.32, quirk: null },
      picked: null,
    };
    const own = drawChoice(LADDER, "fixture-v7-1", 6);
    expect([own?.riskier, own?.safer]).not.toEqual([choice.riskier, choice.safer]);
    const saved = decodeRunSave(text, LADDER);
    expect(saved.run).toMatchObject({ choice: open, deal: null });
    for (const risk of ["riskier", "safer"] as const) {
      const session = resumeRunSession(saved, OPTIONS);
      expect(session.run.choice).toEqual(open);
      session.choose(risk);
      // Picked, and still between legs: another save and another load, which starts the leg.
      const picked = resumeRunSession(
        decodeRunSave(encodeRunSave(session.save()), LADDER),
        OPTIONS,
      );
      expect(picked.run.choice).toEqual({ ...open, picked: risk });
      expect(picked.twist?.id).toBe(risk === "riskier" ? "short-leg" : "bounty-segment");
      expect(picked.twist?.detail).toBe(
        risk === "riskier" ? "301 to start" : "Money on the 13: +4 gold a dart",
      );
      expect(picked.config.seats[1]).toMatchObject({
        id: risk === "riskier" ? "piste-basher" : "lift-attendant",
      });
    }
    // The leg after one that version 8 dealt is dealt from today's tables.
    const won = resumeRunSession(decodeRunSave(fixture(8), LADDER), OPTIONS);
    for (let i = 0; i < 20_000 && won.run.leg === 4; i++) {
      won.step(autoplayInput(won), STEP);
    }
    expect(won.run).toMatchObject({ leg: 5, deal: dealKey(LADDER, GAME_CONTENT) });
    expect(won.run).toMatchObject({ choice: null, foe: { opponent: "harbourmaster", gold: 70 } });
    expect(won.run.foe).toEqual(drawFoe(LADDER, "fixture-v8-5", 5));
  });

  it("refuses a version 8 save with a deal version 8 never made", () => {
    const v8 = JSON.parse(fixture(8)).data;
    // Its fifth leg, against the riskier card: the spinning board and the sticky floor.
    const cases: [string, (d: typeof v8) => void, RegExp][] = [
      [
        "a hazard of another venue",
        (d) => (d.run.hazards = ["last-call", "sticky-floor"]),
        /never dealt leg 5 last-call/,
      ],
      ["one hazard too few", (d) => (d.run.hazards = ["sticky-floor"]), /never dealt leg 5 sticky/],
      [
        "a hazard twice",
        (d) => (d.run.hazards = ["sticky-floor", "sticky-floor"]),
        /never dealt leg 5/,
      ],
      [
        "a new twist",
        (d) => (d.run.choice.riskier.twist.id = "stay-on"),
        /riskier: version 8 never dealt/,
      ],
      [
        "the other card's twist",
        (d) => (d.run.choice.safer.twist.id = "short-leg"),
        /safer: version 8 never/,
      ],
      [
        "another reward",
        (d) => (d.run.choice.riskier.gold = 400),
        /riskier: version 8 never dealt/,
      ],
      [
        "a roll of its own",
        (d) => (d.run.choice.riskier.twist.numbers = { startScore: 101 }),
        /riskier: version 8/,
      ],
      [
        "another leg's opponent",
        (d) => (d.run.choice.riskier.opponent = "net-mender"),
        /riskier: version 8/,
      ],
      ["a deal", (d) => (d.run.deal = null), /version 8 doesn't say what dealt a leg/],
      ["a leg's numbers", (d) => (d.leg.numbers = {}), /version 8 doesn't keep a leg's numbers/],
    ];
    for (const [name, change, message] of cases) {
      const copy = JSON.parse(JSON.stringify(v8));
      change(copy);
      expect(() => decodeRunSave(file(copy, 8), LADDER), name).toThrow(SaveError);
      expect(() => decodeRunSave(file(copy, 8), LADDER), name).toThrow(message);
    }
  });
});
