import { checkoutSolver } from "../core/ai/checkout";
import { createBoardGeometry } from "../core/board/geometry";
import type { Hit } from "../core/board/hit-test";
import { ECONOMY } from "../core/content/economy";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import { FIRST_STYLE } from "../core/content/styles";
import { LEVEL_TIER } from "../core/content/tiers";
import { NO_EFFECTS } from "../core/effects/pipeline";
import { replay } from "../core/match/match";
import { type EconomyState, earn, startEconomy } from "../core/run/economy";
import {
  awaitsChoice,
  chooseOpponent,
  finishLeg,
  PLAYER,
  plainId,
  type RunState,
  startRun,
} from "../core/run/run";
import { encodeRunSave } from "../core/run/save";
import { closeShop, openShop, type ShopAction, shopAct } from "../core/run/shop";
import type { LegWallet } from "../core/run/tally";
import { RUN_SLOT } from "../platform/run-save";
import { memorySaveStorage } from "../platform/save-slot";
import { createRunScene } from "../render/run-scene";
import type { SceneFactory } from "../render/view";

const BEDS = checkoutSolver(createBoardGeometry()).targets;

/** Darts in the usual notation, `|` between visits. */
function darts(codes: string): Hit[] {
  return codes
    .split(/\s+/)
    .filter((c) => c !== "" && c !== "|")
    .map((c) => {
      const target = BEDS.find((t) => t.label === c);
      if (target === undefined) throw new Error(`no bed ${c}`);
      return target.hit;
    });
}

/**
 * The player's legs as they went, each with the visits in throwing order. The player starts the
 * even legs and the opponent the odd ones.
 */
const LEGS: readonly string[] = [
  // Leg 1: 180, 137, 140, then 44 on S12 D16.
  `T20 T20 T20 | S20 S1 S5 | T20 T19 S20 | T20 S20 S1 | T20 T20 S20 | S5 S20 S1 | S12 D16`,
  // Leg 2: 100, 81, 140, 140, then 40 on D20.
  `T20 S20 S5 | T20 S20 S20 | S20 T20 S1 | T20 S20 S1 | T19 S20 S5 | T20 T20 S20 | S20 S5 S1 |
   T20 T20 S20 | S20 S1 S5 | D20`,
  // Leg 3: 140, 121, 100, 100, then 40 on D20.
  `T20 T20 S20 | S20 S20 S1 | T20 T19 S4 | T20 S20 S5 | T20 S20 S20 | S1 S20 S5 |
   T20 S20 S20 | S20 S20 S20 | D20`,
  // Leg 4: 125, 180, 140, then 56 on S16 D20.
  `S20 S20 S20 | T20 T20 S5 | S20 S1 S5 | T20 T20 T20 | S20 S20 S1 | T20 T20 S20 | S5 S5 S5 |
   S16 D20`,
  // Leg 5, lost: Solveig the ferry captain checks out 141 while the player is on 330.
  `S20 S20 S20 | T20 T20 T20 | S20 S1 S5 | T20 T20 T20 | T20 S20 S5 | T20 T19 D12`,
];

/** What the player holds after a leg without upgrades: all it paid is its base pay. */
function heldAfter(run: RunState, { gold, score }: EconomyState): LegWallet {
  return { gold, score, basePay: gold - run.gold };
}

/**
 * A run lost on its fifth leg, at the second venue, after four wins, with what its darts earned
 * and the safer card's purse for the fourth.
 */
export function summaryRun(): RunState {
  const ladder = PLACEHOLDER_LADDER;
  let run = startRun("summary", ladder);
  LEGS.forEach((codes, leg) => {
    // At the Harbour Bar the player took the safer card, whose twists leave the leg at 501. What
    // they paid on top is left out.
    if (awaitsChoice(run)) run = chooseOpponent(run, "safer");
    const { state: match, events } = replay({ firstStarter: leg % 2 }, darts(codes));
    const { economy } = earn(startEconomy(ECONOMY, run), ECONOMY, events, { owner: PLAYER });
    run = finishLeg(run, match, run.effects, ladder, NO_EFFECTS, heldAfter(run, economy));
  });
  if (run.status !== "lost") throw new Error("the summary run should be lost");
  return run;
}

/**
 * The seed of the choice scenario's run: its fourth leg offers Nell the net mender on a short
 * leg against Bram the deckhand with a bounty (`runs.test.ts` checks it).
 */
export const CHOICE_SEED = "choice-403773";

/**
 * A run of `seed` that has won its first `legs` legs (three by default, so it waits at the fourth
 * leg's cards).
 */
export function choiceRun(legs = 3, seed = CHOICE_SEED): RunState {
  const ladder = PLACEHOLDER_LADDER;
  let run = startRun(seed, ladder, NO_EFFECTS, GAME_CONTENT, { tier: LEVEL_TIER });
  LEGS.slice(0, legs).forEach((codes, leg) => {
    const { state: match, events } = replay({ firstStarter: leg % 2 }, darts(codes));
    const { economy } = earn(startEconomy(ECONOMY, run), ECONOMY, events, { owner: PLAYER });
    run = finishLeg(run, match, run.effects, ladder, NO_EFFECTS, heldAfter(run, economy));
  });
  return run;
}

/**
 * A run saved after its third leg, opening on the fourth leg's two opponent cards at the Harbour
 * Bar, past the title.
 */
export function choice(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: choiceRun(), leg: null }),
  });
  return createRunScene({ storage, start: "play", profile: false });
}

/** `run` as the player's run of this number: a run of its own beside the ones with other numbers. */
export function numbered(run: RunState, number: number): RunState {
  return { ...run, number, id: plainId({ ...run, number }) };
}

/** The clock of every scenario that says what day it is: the evening of the 24th of December 2026. */
export const SCENARIO_NOW = (): Date => new Date(2026, 11, 24, 20);

/** The run-end summary of a run lost on its fifth leg, at the Harbour Bar. */
export function summary(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: summaryRun(), leg: null }),
  });
  return createRunScene({ storage, start: "play", profile: false });
}

/**
 * The upgrades the shop scenes' players have unlocked: a few of every rarity, with some of the longest cards
 * there are among them. With a list of their own their counters stay as they are when the game gets more.
 */
const SHOP_UNLOCKED: readonly string[] = [
  ...["fresh-flights", "bar-towel", "fat-wire", "wide-lane", "chalked-fingers", "pint-money"],
  ...["deep-lungs", "slow-pulse", "second-wind", "silver-service", "spare-flight", "tip-jar"],
  ...[
    "wild-double",
    "golden-arrows",
    "answer-back",
    "danger-money",
    "follow-your-nose",
    "top-me-up",
  ],
];

/**
 * A run in the shop after its first leg (the summary run's 180, 137, 140 and 44 out), with the gold
 * that leg earned: the player has bought the Wide Lane off the counter and a Fresh Flights staple,
 * which leaves the Answer Back to buy and the Top Me Up too dear. `style` is what they started with.
 */
export function shopRun(style = FIRST_STYLE): RunState {
  const ladder = PLACEHOLDER_LADDER;
  const start = startRun("shop-19799", ladder, NO_EFFECTS, GAME_CONTENT, {
    style,
    unlocked: SHOP_UNLOCKED,
  });
  const codes = LEGS[0] ?? "";
  const { state: match, events } = replay({ firstStarter: 0 }, darts(codes));
  const { economy } = earn(startEconomy(ECONOMY, start), ECONOMY, events, { owner: PLAYER });
  let run = openShop(
    finishLeg(start, match, start.effects, ladder, NO_EFFECTS, heldAfter(start, economy)),
    GAME_CONTENT,
    SHOP,
  );
  const actions: ShopAction[] = [
    { type: "buy", item: { offer: 1 } },
    { type: "buy", item: { staple: "fresh-flights" } },
  ];
  for (const action of actions) {
    const result = shopAct(run, action, GAME_CONTENT, SHOP);
    if (!result.ok) throw new Error(`the shop run couldn't ${action.type}: ${result.reason}`);
    run = result.run;
  }
  return run;
}

/**
 * A run in the shop before its fifth leg with a full dart case: Danger Money, the Wide Lane at level 2,
 * the Pint Money and Follow Your Nose, which make up two of the Double Act and two of the Kitty. There is
 * no slot for anything on the counter.
 */
export function fullShopRun(): RunState {
  const ladder = PLACEHOLDER_LADDER;
  /** What the player buys in each shop: upgrades off the counter, and a level of the one they have. */
  const buys: readonly (readonly string[])[] = [
    ["danger-money", "wide-lane", "pint-money"],
    ["follow-your-nose", "wide-lane"],
    [],
    [],
  ];
  let run = startRun("full-109553", ladder, NO_EFFECTS, GAME_CONTENT, {
    tier: LEVEL_TIER,
    unlocked: SHOP_UNLOCKED,
  });
  buys.forEach((ids, leg) => {
    if (run.shop !== null) run = closeShop(run);
    if (awaitsChoice(run)) run = chooseOpponent(run, "safer");
    const { state: match, events } = replay({ firstStarter: leg % 2 }, darts(LEGS[leg] ?? ""));
    const { economy } = earn(startEconomy(ECONOMY, run), ECONOMY, events, { owner: PLAYER });
    const after = finishLeg(run, match, run.effects, ladder, NO_EFFECTS, heldAfter(run, economy));
    run = openShop(after, GAME_CONTENT, SHOP);
    for (const id of ids) {
      const action: ShopAction = run.upgrades.includes(id)
        ? { type: "raise", id }
        : { type: "buy", item: { offer: run.shop?.offers.indexOf(id) ?? -1 } };
      const result = shopAct(run, action, GAME_CONTENT, SHOP);
      if (!result.ok) throw new Error(`the full shop run couldn't buy: ${result.reason}`);
      run = result.run;
    }
  });
  return run;
}

/** The shop before the fifth leg, with a full dart case, levels and set bonuses. */
export function shopFull(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: fullShopRun(), leg: null }),
  });
  return createRunScene({ storage, start: "play", profile: false });
}

/** The shop before the second leg, with offers on the counter and two upgrades bought. */
export function shop(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: shopRun(), leg: null }),
  });
  return createRunScene({ storage, start: "play", profile: false });
}

/** The same shop with the All-Weathers, whose three slots hold no full set. */
export function shopThreeSlots(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: shopRun("all-weathers"), leg: null }),
  });
  return createRunScene({ storage, start: "play", profile: false });
}

/**
 * Past the title into play: the run saved in the page's storage, continued, or else a new run on
 * the page's seed, saved there.
 */
export function start(): SceneFactory {
  return createRunScene({ start: "play" });
}

/** The title, with the shop run saved to continue. */
export function title(): SceneFactory {
  const storage = memorySaveStorage({
    [RUN_SLOT]: encodeRunSave({ run: shopRun(), leg: null }),
  });
  return createRunScene({ storage, now: SCENARIO_NOW });
}

/** The pause menu over a new run's first leg, which is saved nowhere. */
export function paused(): SceneFactory {
  return createRunScene({ storage: memorySaveStorage(), start: "paused" });
}
