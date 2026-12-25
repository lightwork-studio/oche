import { everyoneOn, PLACEHOLDER_LADDER } from "../content/ladder";
import type { Condition } from "./stats";

/**
 * The achievements: feats worth a line in the league's book. Some come on the first night, some take
 * a season. Every one of them can be earned by playing better or longer, alone and offline.
 *
 * The IDs are stable: a profile keeps them, and Steam's own are mapped to them
 * (`electron/steam/config.ts`). Names and texts can change freely.
 */
export interface AchievementDef {
  readonly id: string;
  readonly name: string;
  /** What the player has to do, as they read it. */
  readonly how: string;
  readonly condition: Condition;
}

const feat = (id: string, name: string, how: string, condition: Condition): AchievementDef =>
  Object.freeze({ id, name, how, condition: Object.freeze(condition) });

/** Everybody a run can meet, so that somebody new counts too. An achievement already earned stays earned. */
const EVERYONE = everyoneOn(PLACEHOLDER_LADDER).length;

export const ACHIEVEMENTS: readonly AchievementDef[] = Object.freeze([
  feat("first-leg", "First Round's on Them", "Win a leg", { stat: "legsWon", atLeast: 1 }),
  feat("first-ton", "Heads Turn at the Bar", "Score 100 or more in a visit, upgrades not counted", {
    stat: "best-visit",
    atLeast: 100,
  }),
  feat("first-run", "On the Fixture List", "Finish a run, won or lost", {
    stat: "runs-finished",
    atLeast: 1,
  }),
  feat("first-maximum", "Mind the Lampshade", "Score 180 with three darts, upgrades not counted", {
    stat: "best-visit",
    atLeast: 180,
  }),
  feat("harbour", "Follow the Foghorn", "Win 3 legs in one run", { stat: "best-run", atLeast: 3 }),
  feat("lodge", "Bring a Coat", "Win 6 legs in one run", { stat: "best-run", atLeast: 6 }),
  feat("run-won", "Name on the Shield", "Win a run", { stat: "runsWon", atLeast: 1 }),
  feat("ton-checkout", "Straight Out the Door", "Check out from 100 or more", {
    stat: "best-checkout",
    atLeast: 100,
  }),
  feat("leg-18", "Before the Pie Arrives", "Win a leg of 501 or more in 18 darts or fewer", {
    stat: "best-leg",
    atMost: 18,
  }),
  feat("level-3", "Nicely Worn In", "Raise an upgrade to level 3", {
    stat: "best-level",
    atLeast: 3,
  }),
  feat("full-set", "All One Suit", "Hold 4 upgrades of one set", { stat: "best-set", atLeast: 4 }),
  feat("deep-pockets", "Trousers Full of Coins", "Hold 400 gold at once", {
    stat: "best-purse",
    atLeast: 400,
  }),
  feat("busts-50", "It Happens to Landlords Too", "Bust 50 times", { stat: "busts", atLeast: 50 }),
  feat("runs-10", "The Usual?", "Finish 10 runs", { stat: "runs-finished", atLeast: 10 }),
  feat("bulls-100", "Dents in the Middle", "Hit the bull or the outer bull 100 times", {
    stat: "bulls",
    atLeast: 100,
  }),
  feat("same-double-10", "My Double, That One", "Win 10 legs on the same double", {
    stat: "favourite-double",
    atLeast: 10,
  }),
  feat("risky-25", "Never the Easy Draw", "Beat 25 riskier opponents", {
    stat: "riskyWins",
    atLeast: 25,
  }),
  feat(
    "maximums-25",
    "New Lampshade, Please",
    "Score 180 with three darts 25 times, upgrades not counted",
    {
      stat: "maximums",
      atLeast: 25,
    },
  ),
  feat("leg-12", "Taxi's Still Running", "Win a leg of 501 or more in 12 darts or fewer", {
    stat: "best-leg",
    atMost: 12,
  }),
  feat("everyone", "Hands Shaken All Round", `Beat all ${EVERYONE} people of the league`, {
    stat: "opponents-beaten",
    atLeast: EVERYONE,
  }),
  feat("every-double", "Once Round the Outside", "Win a leg on every double and on the bull", {
    stat: "doubles-used",
    atLeast: 21,
  }),
  // A Shanghai from 170 or more counts as a checkout of 170 (`checkoutScore`), so it earns this one too. That is
  // on purpose: nothing in the game is heard next door like it.
  feat("checkout-170", "They Heard It Next Door", "Check out from 170 or more", {
    stat: "best-checkout",
    atLeast: 170,
  }),
  feat("runs-won-10", "A Bigger Shield", "Win 10 runs", { stat: "runsWon", atLeast: 10 }),
  feat("runs-100", "Part of the Furniture", "Finish 100 runs", {
    stat: "runs-finished",
    atLeast: 100,
  }),
  feat("darts-20000", "Down to the Floorboards", "Throw 20,000 darts", {
    stat: "darts",
    atLeast: 20_000,
  }),
]);
