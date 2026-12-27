import { GAME_CONTENT } from "../content/game";
import type { Ladder } from "../content/ladder";
import type { ContentRegistry } from "../content/registry";
import { ID_PATTERN } from "../content/schema";
import { DataError, readNullable, readNumber, readObject } from "../plain";
import { readPlaySnapshot } from "../play/snapshot";
import { MAX_STREAM_DRAWS } from "../rng";
import { decodeSaveFile, encodeSaveFile, type Migration } from "../save-file";
import { readLegNumbers } from "./deal";
import { WALLET_MAX } from "./economy";
import { ladderOf, readRunState } from "./run";
import type { RunSave } from "./session";

export {
  checksumOf,
  type Migration,
  migrate,
  NewerSaveError,
  SaveError,
} from "../save-file";

/**
 * The run save file: a run as text, and back. The file is a save envelope (`save-file.ts`) whose
 * `data` is the `RunSave`.
 *
 * `MIGRATIONS` holds a step from each version to the next. Version 1 is the first; version 2 added
 * the economy (`v1ToV2`), version 3 the hazards (`v2ToV3`), version 4 the shop (`v3ToV4`), version 5
 * the opponent choice (`v4ToV5`), version 6 the first real upgrades in place of the placeholders
 * (`v5ToV6`), version 7 the opponents' IDs in place of their names and stats (`v6ToV7`), version 8
 * the upgrades' levels (`v7ToV8`), version 9 which tables dealt the leg and the numbers it is played
 * with (`v8ToV9`), so that a change to those tables needs no new version (`deal.ts`), version 10
 * the upgrades the run can draw from and what the profile counts of it (`v9ToV10`), version 11 who
 * the leg is against, with their strength and their quirk, and the legs of the climb (`v10ToV11`),
 * version 12 the style the run was started with, and its numbers (`v11ToV12`), version 13 the terms
 * the run is played on, and which leg each result is of (`v12ToV13`), version 14 the visits in which two
 * of the habits rest (`v13ToV14`), version 15 the run's ID (`v14ToV15`), and version 16 nothing but its
 * number, for a game with more content (`v15ToV16`).
 *
 * Reading it checks every field (`readRunState`, `readPlaySnapshot`). That a leg in play replays
 * under the rules is checked when the session resumes it (`resumeRunSession`), so a loader should
 * resume a save before trusting it.
 *
 * Every save that ever shipped keeps loading: `fixtures/` holds a save from each version, and the
 * tests load them all with the current code.
 */
export const SAVE_FORMAT = "oche-run";
export const SAVE_VERSION = 16;

/** Where the crowd started each leg in version 2, which a migrated leg in play starts from. */
const V2_CROWD_START = 30;

/**
 * Version 1 to 2, the economy (M2.T3): the run gains its run score, at 0, and a leg in play gains
 * its economy, as if the leg had started under version 2: the run's gold, no run score, the crowd
 * at its start and no hot streak. So the darts a leg saw before the update pay nothing. Data that
 * isn't shaped like version 1 is passed on as it is, for the reader to reject.
 */
export function v1ToV2(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  // A field version 1 never had is left as it is, for the reader to reject.
  const run = Object.hasOwn(data.run, "score") ? data.run : { ...data.run, score: 0 };
  const { leg } = data;
  if (!isRecord(leg) || !isRecord(leg.play) || Object.hasOwn(leg.play, "economy")) {
    return { ...data, run };
  }
  const economy = { gold: data.run.gold, score: 0, crowd: V2_CROWD_START, streak: 0 };
  return { ...data, run, leg: { ...leg, play: { ...leg.play, economy } } };
}

/**
 * Version 2 to 3, the hazards (M2.T6): the run gains the hazards of the leg in play
 * (`RunState.hazards`), and a leg in play gains how far the board has turned (`spinDeg`), for
 * each dart of the visit how far the board had turned when it stuck (`turnDeg`), and the effects'
 * states in force (`inForce`). A version 2 save was made before there were hazards, so its leg in
 * play goes on without any, on a board at rest: no hazards, every turn 0, and the states in force
 * the states as they are. A save between legs has no leg in play, and the next leg draws its
 * hazards when the run resumes (`resumeRunSession`), as do the legs after it. A field version 2
 * never had is left as it is, and data that isn't shaped like version 2 is passed on as it is,
 * for the reader to reject.
 */
export function v2ToV3(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  const run = Object.hasOwn(data.run, "hazards") ? data.run : { ...data.run, hazards: [] };
  const { leg } = data;
  if (!isRecord(leg) || !isRecord(leg.play)) return { ...data, run };
  const { play } = leg;
  const darts = Array.isArray(play.darts)
    ? play.darts.map((d: unknown) =>
        isRecord(d) && !Object.hasOwn(d, "turnDeg") ? { ...d, turnDeg: 0 } : d,
      )
    : play.darts;
  const next: Record<string, unknown> = { ...play, darts };
  if (!Object.hasOwn(play, "spinDeg")) next.spinDeg = 0;
  if (!Object.hasOwn(play, "inForce")) next.inForce = play.effects;
  return { ...data, run, leg: { ...leg, play: next } };
}

/**
 * Version 3 to 4, the shop (M2.T4): the run gains its shop visit, closed. A version 3 save was
 * made in a leg, or between legs before the shop existed, so the player isn't in the shop: the run
 * goes on as it was, and the shop opens after the next leg won. Its upgrades were always empty, and
 * stay so. Every other field is left as it is. A `shop` field version 3 never had is left as it
 * is, for the reader to reject, and data that isn't shaped like version 3 is passed on as it is.
 */
export function v3ToV4(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run) || Object.hasOwn(data.run, "shop")) return data;
  return { ...data, run: { ...data.run, shop: null } };
}

/**
 * Version 4 to 5, the opponent choice (M2.T7): the run gains the opponent cards of the leg in play
 * (`RunState.choice`), as none. A version 4 save was made before there was a choice, so the run
 * goes on to the leg it was at as it would have: its leg in play, or the next leg after the shop or
 * between legs, is played against the leg's own opponent, with no twist and no card's reward. The
 * legs after it offer their cards as usual (`finishLeg`). A `choice` field version 4 never had
 * is left as it is, for the reader to reject, and data that isn't shaped like version 4 is passed
 * on as it is.
 */
export function v4ToV5(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run) || Object.hasOwn(data.run, "choice")) return data;
  return { ...data, run: { ...data.run, choice: null } };
}

/**
 * The placeholder upgrades versions 4 and 5 sold, by ID, with what each cost then: one of each
 * rarity at those versions' prices. Kept here, not read from the content or the shop's table, so
 * the migration stays as it was written when the game drops or reprices them.
 */
export const PLACEHOLDER_PRICES: Readonly<Record<string, number>> = Object.freeze({
  "placeholder-grip": 20,
  "placeholder-exhale": 35,
  "placeholder-change": 55,
  "placeholder-bell": 90,
});

/** The staples versions 4 and 5 sold, which a run could own more than once. */
const V5_STAPLES: readonly string[] = Object.freeze(["fresh-flights", "bar-towel"]);

/**
 * Version 5 to 6, the first fifteen upgrades (M2.T5), which replace the four placeholders. The
 * placeholders are gone from the game, so a save loses them and gets their price back:
 * - each placeholder the run owns leaves `run.upgrades`, and the run's gold gains its full price
 *   (`PLACEHOLDER_PRICES`), up to `WALLET_MAX`. A leg in play gains the same gold, so it keeps at
 *   least the gold its run brought into it;
 * - a placeholder's state slot leaves the run's effect states, and a leg in play's (`effects` and
 *   `inForce`), as do the slots of further copies (`<id>#2`);
 * - a placeholder on the shop's counter leaves an empty place (null), as a bought offer does, so
 *   the counter keeps its places and nothing is refunded for it;
 * - the run's state slot of a staple it no longer owns leaves the run. Up to version 5 a sold
 *   upgrade's slot stayed in the run until the next leg ended, and an upgrade bought again took it
 *   back; from version 6 the slot leaves with the sale, so the run's slots are those of what it
 *   owns. A sold copy's slot goes too (`<id>#2` with one copy left); copies are alike, so which
 *   copy's slot goes doesn't matter. A leg in play holds only the slots of what it is played with.
 *
 * Everything else is left as it is, so a save without placeholders only changes its version. Data
 * that isn't shaped like version 5 is passed on as it is, for the reader to reject.
 */
export function v5ToV6(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  const { run } = data;
  const isPlaceholder = (id: unknown): boolean =>
    typeof id === "string" && Object.hasOwn(PLACEHOLDER_PRICES, id);
  const owned = Array.isArray(run.upgrades) ? run.upgrades.filter(isPlaceholder) : [];
  const refund = owned.reduce((sum: number, id: string) => sum + (PLACEHOLDER_PRICES[id] ?? 0), 0);
  const paid = (gold: unknown): unknown =>
    typeof gold === "number" && refund > 0 ? Math.min(WALLET_MAX, gold + refund) : gold;
  const withoutSlots = (states: unknown): unknown =>
    isRecord(states)
      ? Object.fromEntries(
          Object.entries(states).filter(([key]) => !isPlaceholder(key.replace(/#\d+$/, ""))),
        )
      : states;
  const next: Record<string, unknown> = { ...run, effects: withoutSlots(run.effects) };
  if (Array.isArray(run.upgrades)) {
    next.upgrades = run.upgrades.filter((id: unknown) => !isPlaceholder(id));
  }
  if (isRecord(next.effects) && Array.isArray(next.upgrades)) {
    const owned = new Set<string>();
    const copies = new Map<string, number>();
    for (const id of next.upgrades) {
      if (typeof id !== "string") continue;
      const n = (copies.get(id) ?? 0) + 1;
      copies.set(id, n);
      owned.add(n === 1 ? id : `${id}#${n}`);
    }
    next.effects = Object.fromEntries(
      Object.entries(next.effects).filter(
        ([key]) => owned.has(key) || !V5_STAPLES.includes(key.replace(/#\d+$/, "")),
      ),
    );
  }
  next.gold = paid(run.gold);
  if (isRecord(run.shop) && Array.isArray(run.shop.offers)) {
    next.shop = {
      ...run.shop,
      offers: run.shop.offers.map((id: unknown) => (isPlaceholder(id) ? null : id)),
    };
  }
  const { leg } = data;
  if (!isRecord(leg) || !isRecord(leg.play)) return { ...data, run: next };
  const { play } = leg;
  const economy = isRecord(play.economy)
    ? { ...play.economy, gold: paid(play.economy.gold) }
    : play.economy;
  return {
    ...data,
    run: next,
    leg: {
      ...leg,
      play: {
        ...play,
        effects: withoutSlots(play.effects),
        inForce: withoutSlots(play.inForce),
        economy,
      },
    },
  };
}

/**
 * The opponents that could be on a card up to version 6, by the name they had then, with their ID
 * since version 7 and their strength at the time. Kept here, not read from the ladder, so the
 * migration stays as it was written when the game renames or rebalances them.
 */
const V6_OPPONENTS: Readonly<
  Record<string, { readonly id: string; readonly average: number; readonly checkoutRate: number }>
> = Object.freeze({
  Deckhand: { id: "deckhand", average: 56, checkoutRate: 0.24 },
  "Net Mender": { id: "net-mender", average: 62, checkoutRate: 0.27 },
  "Ferry Captain": { id: "ferry-captain", average: 61, checkoutRate: 0.27 },
  "Tide Caller": { id: "tide-caller", average: 67, checkoutRate: 0.3 },
  Harbourmaster: { id: "harbourmaster", average: 66, checkoutRate: 0.3 },
  "Lamp Keeper": { id: "lamp-keeper", average: 72, checkoutRate: 0.33 },
  "Lift Attendant": { id: "lift-attendant", average: 70, checkoutRate: 0.32 },
  "Piste Basher": { id: "piste-basher", average: 76, checkoutRate: 0.35 },
  "Ski Instructor": { id: "ski-instructor", average: 75, checkoutRate: 0.35 },
  "Mountain Guide": { id: "mountain-guide", average: 81, checkoutRate: 0.38 },
  "Lodge Keeper": { id: "lodge-keeper", average: 80, checkoutRate: 0.38 },
  "Avalanche Warden": { id: "avalanche-warden", average: 86, checkoutRate: 0.41 },
});

/**
 * Version 6 to 7, the cast (M3.T3): the opponents got characters with names of their own, so a card
 * no longer holds its opponent's name and stats but their ID (`OpponentCard.opponent`). Each card
 * of the leg in play, picked or not, changes its opponent for the ID they have now. The leg goes on
 * against the same opponent at the same strength, under their new name. Nothing else changes, and a
 * save without cards only changes its version.
 *
 * An opponent version 6 never had, or one with other stats or fields than version 6 gave them,
 * is left as it is, for the reader to reject, as is data that isn't shaped like version 6. An
 * opponent written as text is rejected here, with a `DataError`: version 6 never wrote one, and the
 * reader would take it for a version 7 ID.
 */
export function v6ToV7(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run) || !isRecord(data.run.choice)) return data;
  const { choice } = data.run;
  const next: Record<string, unknown> = { ...choice };
  for (const risk of ["riskier", "safer"]) {
    const card = choice[risk];
    if (!isRecord(card)) continue;
    if (typeof card.opponent === "string") {
      throw new DataError(`save.data.run.choice.${risk}.opponent: version 6 has no opponent IDs`);
    }
    next[risk] = { ...card, opponent: v7Opponent(card.opponent) };
  }
  return { ...data, run: { ...data.run, choice: next } };
}

function v7Opponent(opponent: unknown): unknown {
  if (!isRecord(opponent) || !isRecord(opponent.profile)) return opponent;
  const { name, profile } = opponent;
  if (typeof name !== "string" || !Object.hasOwn(V6_OPPONENTS, name)) return opponent;
  const known = V6_OPPONENTS[name];
  const same =
    known !== undefined &&
    Object.keys(opponent).length === 2 &&
    Object.keys(profile).length === 2 &&
    profile.average === known.average &&
    profile.checkoutRate === known.checkoutRate;
  return same ? known.id : opponent;
}

/**
 * Version 7 to 8, upgrade levels (M4.T1): the run gains the levels of the upgrades the player raised
 * (`RunState.levels`), as none, because up to version 7 every upgrade had one level. So the player
 * keeps every upgrade at level 1 and can raise it from the next shop on. The counter of an open shop
 * stays as it is. A `levels` field, which version 7 never wrote, is rejected with a `DataError`, and
 * data that isn't shaped like version 7 is passed on as it is, for the reader to reject.
 *
 * The same task gave the upgrades set traits and made the ring upgrades the player's own. Neither is
 * in the save: a leg in play goes on with the set bonuses its upgrades give, and on the boards the
 * game now makes of them.
 */
export function v7ToV8(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  // The reader would take a `levels` field for version 8's own, so it is rejected here.
  if (Object.hasOwn(data.run, "levels")) {
    throw new DataError("save.data.run.levels: version 7 has no levels");
  }
  return { ...data, run: { ...data.run, levels: {} } };
}

/**
 * What version 8 dealt its legs from: at each venue, three legs each, the hazards' cap, how many
 * hazards a leg drew and which. Like the opponents, cards and numbers below, it is kept here and not
 * read from the ladder or the content, so the migration stays as it was written when they change.
 */
const V8_VENUES = [
  { cap: 2, perLeg: 1, pool: ["last-call", "sticky-floor", "power-cut"] },
  { cap: 3, perLeg: 2, pool: ["spinning-board", "shrinking-bull", "sticky-floor", "power-cut"] },
  {
    cap: 4,
    perLeg: 2,
    pool: ["shuffled-numbers", "spinning-board", "shrinking-bull", "last-call", "power-cut"],
  },
] as const;
const V8_LEGS_PER_VENUE = 3;
const V8_LEGS_WITHOUT_CARDS = 3;

/** The opponents on the cards of version 8's legs, from the fourth: the rival, then the leg's own. */
const V8_OPPONENTS: readonly (readonly [riskier: string, safer: string])[] = [
  ["net-mender", "deckhand"],
  ["tide-caller", "ferry-captain"],
  ["lamp-keeper", "harbourmaster"],
  ["piste-basher", "lift-attendant"],
  ["mountain-guide", "ski-instructor"],
  ["avalanche-warden", "lodge-keeper"],
];

const V8_CARDS = {
  riskier: { gold: 40, twists: ["long-night", "short-leg"] },
  safer: { gold: 10, twists: ["happy-hour", "bounty-segment"] },
} as const;

/** The numbers version 8 built its hazards with, besides the cap. */
const V8_HAZARD_NUMBERS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "spinning-board": { visitsPerLevel: 2, degPerSecond: 7 },
  "shrinking-bull": { visitsPerLevel: 2, factor: 0.8 },
  "power-cut": { visitsPerLevel: 2, flickerPerLevel: 0.34 },
  "sticky-floor": { visitsPerLevel: 2, lagMsPerLevel: 70 },
  "shuffled-numbers": { visitsPerLevel: 2, swapsPerLevel: 2 },
  "last-call": { visitsPerLevel: 2, factor: 0.8 },
};

/** The numbers version 8 built its twists with. The bounty's segment is the one its card rolled. */
const V8_TWIST_NUMBERS: Readonly<Record<string, Readonly<Record<string, number>>>> = {
  "happy-hour": { goldFactor: 2, visits: 5 },
  "short-leg": { startScore: 301 },
  "long-night": { startScore: 701 },
  "bounty-segment": { segment: 20, gold: 4, score: 0 },
};

/**
 * Version 8 to 9, a leg keeps what it was dealt (M4.T3): six more twists joined the card pools, so
 * the cards a seed draws changed, and from version 9 on the run says which tables dealt its leg
 * (`RunState.deal`) and a leg in play keeps its hazards' and twist's numbers (`leg.numbers`). A
 * version 8 save gains:
 * - `deal` as null, for a leg dealt from tables that aren't today's, so it keeps its hazards and its
 *   cards, open or picked, and the leg after it is dealt from today's;
 * - for a leg in play, the numbers version 8 played it with (`V8_HAZARD_NUMBERS`,
 *   `V8_TWIST_NUMBERS`, the venue's cap and the card's roll).
 *
 * Version 8 read a save only if its hazards and cards were its leg's own draw. That draw can't be
 * repeated from today's tables, so what version 8 could never have dealt that leg is rejected here,
 * with a `DataError`: hazards of another venue or too many of them, another opponent, twist, roll or
 * reward. So is a field version 8 never wrote. Data that isn't shaped like version 8 is passed on as
 * it is, for the reader to reject.
 */
export function v8ToV9(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  if (Object.hasOwn(data.run, "deal")) {
    throw new DataError("save.data.run.deal: version 8 doesn't say what dealt a leg");
  }
  const { hazards, choice, leg: index } = data.run;
  const next = { ...data, run: { ...data.run, deal: null } };
  const venue =
    typeof index === "number" ? V8_VENUES[Math.floor(index / V8_LEGS_PER_VENUE)] : undefined;
  if (typeof index !== "number" || venue === undefined || !Array.isArray(hazards)) return next;
  const pool: readonly unknown[] = venue.pool;
  const drawn = hazards.every((id, i) => pool.includes(id) && hazards.indexOf(id) === i);
  if (hazards.length > 0 && !(drawn && hazards.length === venue.perLeg)) {
    throw new DataError(
      `save.data.run.hazards: version 8 never dealt leg ${index + 1} ${hazards.join(", ")}`,
    );
  }
  if (isRecord(choice)) {
    const opponents = V8_OPPONENTS[index - V8_LEGS_WITHOUT_CARDS];
    for (const [i, risk] of (["riskier", "safer"] as const).entries()) {
      const card = choice[risk];
      if (isRecord(card) && !isV8Card(card, risk, opponents?.[i])) {
        throw new DataError(
          `save.data.run.choice.${risk}: version 8 never dealt leg ${index + 1} this card`,
        );
      }
    }
  }
  const { leg } = data;
  if (!isRecord(leg)) return next;
  if (Object.hasOwn(leg, "numbers")) {
    throw new DataError("save.data.leg.numbers: version 8 doesn't keep a leg's numbers");
  }
  const numbers: Record<string, unknown> = {};
  for (const id of hazards) numbers[id] = { ...V8_HAZARD_NUMBERS[id], cap: venue.cap };
  const picked =
    isRecord(choice) && typeof choice.picked === "string" ? choice[choice.picked] : null;
  if (isRecord(picked) && isRecord(picked.twist) && typeof picked.twist.id === "string") {
    const { id, numbers: rolled } = picked.twist;
    numbers[id] = { ...V8_TWIST_NUMBERS[id], ...(isRecord(rolled) ? rolled : {}) };
  }
  return { ...next, leg: { ...leg, numbers } };
}

/**
 * Whether version 8 could have dealt this card, of this risk, against `opponent`. A card that isn't
 * shaped like one counts as one, for the reader to say what is wrong with it.
 */
function isV8Card(
  card: Readonly<Record<string, unknown>>,
  risk: keyof typeof V8_CARDS,
  opponent: string | undefined,
): boolean {
  const { twist } = card;
  if (typeof card.opponent !== "string" || !isRecord(twist) || !isRecord(twist.numbers))
    return true;
  const tier = V8_CARDS[risk];
  const twists: readonly unknown[] = tier.twists;
  const { segment, ...others } = twist.numbers;
  const rolled =
    twist.id === "bounty-segment"
      ? typeof segment === "number" && Number.isInteger(segment) && segment >= 1 && segment <= 20
      : segment === undefined;
  return (
    card.opponent === opponent &&
    card.gold === tier.gold &&
    twists.includes(twist.id) &&
    rolled &&
    Object.keys(others).length === 0
  );
}

/**
 * The upgrades version 9 sold, staples included, which a version 9 run could be offered. Kept here,
 * not read from the content, so the migration stays as it was written when upgrades are added.
 */
const V9_UPGRADES: readonly string[] = Object.freeze([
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
]);

/**
 * Version 9 to 10, unlocks and lifetime stats (M4.T8). A version 9 save gains:
 * - `unlocked` with every upgrade version 9 had (`V9_UPGRADES`), because every one of them was open
 *   to every run then. So the run goes on with the same shops as before the update;
 * - `number` as 1, and `provisional`: version 9 numbered no runs. The profile (`meta/profile.ts`) gives
 *   it a number of its own as it is loaded, which needn't be 1: the file may have been held at the first
 *   start after the update, and another run played meanwhile;
 * - `tally` as null for each finished leg: version 9 kept a leg's darts, its best visit and its
 *   checkout, but not the rest, so the profile counts only what is certain;
 * - `basePay` for a leg in play, as the leg's economy is: its meters, and all the gold it has paid so
 *   far. Version 9 didn't keep which part of that was the upgrades'. From the next dart on it is kept.
 *
 * A field version 9 never wrote is rejected with a `DataError`, since the reader would take it for
 * version 10's own, and data that isn't shaped like version 9 is passed on as it is, for the reader
 * to reject.
 */
export function v9ToV10(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  for (const field of ["unlocked", "number", "provisional"]) {
    if (Object.hasOwn(data.run, field)) {
      throw new DataError(`save.data.run.${field}: version 9 has no such field`);
    }
  }
  const { results } = data.run;
  const run = {
    ...data.run,
    number: 1,
    provisional: true,
    unlocked: [...V9_UPGRADES],
    results: Array.isArray(results)
      ? results.map((result: unknown, i) => {
          if (!isRecord(result)) return result;
          if (Object.hasOwn(result, "tally")) {
            throw new DataError(`save.data.run.results[${i}].tally: version 9 has no such field`);
          }
          return { ...result, tally: null };
        })
      : results,
  };
  const { leg } = data;
  if (!isRecord(leg) || !isRecord(leg.play)) return { ...data, run };
  if (Object.hasOwn(leg.play, "basePay")) {
    throw new DataError("save.data.leg.play.basePay: version 9 has no such field");
  }
  const { economy } = leg.play;
  if (!isRecord(economy)) return { ...data, run };
  const { gold, crowd, streak } = economy;
  const paid = Math.max(0, Number(gold) - Number(data.run.gold));
  const basePay = { gold: paid, crowd, streak };
  return { ...data, run, leg: { ...leg, play: { ...leg.play, basePay } } };
}

/** The legs of version 10's ladder, which earlier versions had too. */
const V10_LEGS = 9;

/**
 * The strengths version 10's opponents played at, by ID, and the leg's own opponent for each leg.
 * Kept here, not read from the ladder, so the migration stays as it was written.
 */
const V10_OPPONENTS: Readonly<Record<string, readonly [average: number, checkoutRate: number]>> =
  Object.freeze({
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
  });
const V10_OWN_OPPONENTS: readonly string[] = Object.freeze([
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

/**
 * Version 10 to 11, opponents and bosses (M4.T5): the ladder has 13 legs instead of 9, and a run draws
 * who it meets, so the ladder no longer says who a leg is against or how strong they are. A version 10
 * save gains:
 * - `foe`, for a leg without cards: the opponent the leg had, at the strength they had then
 *   (`V10_OPPONENTS`). That is also a leg an even older save had in play before there were cards;
 * - for each card, its opponent's strength then;
 * - `quirk` as null for all of them: nobody had a habit or a house rule. So the leg goes on as it was
 *   dealt, and the legs after it are drawn from today's ladder, on up to its last;
 * - `legs` as 9, which a run that is over keeps: won, it stays won, and lost on leg 4, it was lost on
 *   leg 4 of 9. A run in play gets today's number as it is read (`readRunState`).
 *
 * A field version 10 never wrote is rejected with a `DataError`, as are an opponent and a leg it never
 * had. Data that isn't shaped like version 10 is passed on as it is, for the reader to reject.
 */
export function v10ToV11(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  for (const field of ["foe", "legs"]) {
    if (Object.hasOwn(data.run, field)) {
      throw new DataError(`save.data.run.${field}: version 10 has no such field`);
    }
  }
  const { leg, choice } = data.run;
  if (typeof leg === "number" && leg >= V10_LEGS) {
    throw new DataError(`save.data.run.leg: version 10 has ${V10_LEGS} legs`);
  }
  let foe: unknown = null;
  let cards: unknown = choice;
  if (choice === null) {
    const opponent = typeof leg === "number" ? V10_OWN_OPPONENTS[leg] : undefined;
    if (opponent !== undefined) foe = { opponent, ...v11Strength(opponent), gold: 0 };
  } else if (isRecord(choice)) {
    const next: Record<string, unknown> = { ...choice };
    for (const risk of ["riskier", "safer"]) {
      const card = choice[risk];
      const path = `save.data.run.choice.${risk}`;
      if (!isRecord(card)) continue;
      for (const field of ["average", "checkoutRate", "quirk"]) {
        if (Object.hasOwn(card, field)) {
          throw new DataError(`${path}.${field}: version 10 has no such field`);
        }
      }
      // An opponent in the wrong form is left for the reader, which says so.
      if (typeof card.opponent !== "string" || !ID_PATTERN.test(card.opponent)) {
        next[risk] = { ...card, ...v11Strength("regular") };
        continue;
      }
      if (!Object.hasOwn(V10_OPPONENTS, card.opponent)) {
        throw new DataError(`${path}.opponent: version 10 has no opponent ${card.opponent}`);
      }
      next[risk] = { ...card, ...v11Strength(card.opponent) };
    }
    cards = next;
  }
  return { ...data, run: { ...data.run, legs: V10_LEGS, foe, choice: cards } };
}

function v11Strength(opponent: string) {
  const [average, checkoutRate] = V10_OPPONENTS[opponent] ?? [];
  return { average, checkoutRate, quirk: null };
}

/**
 * What every run was played with up to version 11, as the first style has it in version 12. Kept here
 * and not read from the styles, so the migration stays as it was written when they change.
 */
const V12_STYLE = "house-darts";
const V12_GEAR = Object.freeze({
  darts: 3,
  slots: 4,
  sway: 1,
  treble: 1,
  double: 1,
  outerBull: 1,
  bull: 1,
  hazards: 1,
});

/**
 * Version 11 to 12, the starting styles (M4.T4): the run gains the style it was started with and that
 * style's numbers (`RunState.style`, `RunState.gear`). Up to version 11 everybody threw three plain
 * darts a visit and had four slots, which is what the first style is, so the run goes on exactly as it
 * was. Either field, which version 11 never wrote, is rejected with a `DataError`, and data that isn't
 * shaped like version 11 is passed on as it is, for the reader to reject.
 */
export function v11ToV12(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  for (const field of ["style", "gear"]) {
    if (Object.hasOwn(data.run, field)) {
      throw new DataError(`save.data.run.${field}: version 11 has no such field`);
    }
  }
  return { ...data, run: { ...data.run, style: V12_STYLE, gear: { ...V12_GEAR } } };
}

/**
 * The terms every run was played on up to version 12, as version 13 has them. Kept here and not read from
 * the tiers, so the migration stays as it was written when they change.
 */
const V13_TERMS = Object.freeze({
  tier: "thursday",
  hints: true,
  spares: 0,
  tierScore: 1,
  hintsScore: 1,
  wage: 1,
});

/**
 * Version 12 to 13, the difficulty tiers and the hints (M4.T6): the run gains the terms it is played on
 * (`RunState.terms`), and each finished leg says which leg of the ladder it was (`LegRecord.leg`). Up to
 * version 12 the first lost leg was the last, the hints were always on and nothing multiplied the score,
 * so the run goes on exactly so, on the tier that leaves the ladder as it is written. Its results had one
 * leg each, in order. Either field, which version 12 never wrote, is rejected with a `DataError`, and data
 * that isn't shaped like version 12 is passed on as it is, for the reader to reject.
 */
export function v12ToV13(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  if (Object.hasOwn(data.run, "terms")) {
    throw new DataError("save.data.run.terms: version 12 has no such field");
  }
  const { results } = data.run;
  const numbered = Array.isArray(results)
    ? results.map((result: unknown, leg) => {
        if (!isRecord(result)) return result;
        if (Object.hasOwn(result, "leg")) {
          throw new DataError(`save.data.run.results[${leg}].leg: version 12 has no such field`);
        }
        return { leg, ...result };
      })
    : results;
  return { ...data, run: { ...data.run, terms: { ...V13_TERMS }, results: numbered } };
}

/** The states of the habits that version 14 brought, which version 13 never wrote: field and value. */
const V14_HABITS: Readonly<Record<string, readonly [field: string, value: unknown]>> = {
  copycat: ["last", -1],
  "same-old-double": ["on", "braced"],
};

/**
 * Version 13 to 14, the balance pass (M4.T7): two habits rest every other visit, and what they keep says
 * so. The Copycat can be wise to the player (`last: -1`), and is over it a visit later (`last: 0`, though
 * the player's last dart hit a number). The Same Old Double can be braced (`on: "braced"`). A version 13
 * save has a rival who is neither, which version 14 reads as it is, so the data passes through unchanged
 * and the leg goes on by the new habits from there. The two values that version 13 never wrote are
 * rejected with a `DataError`. Data that isn't shaped like version 13 is passed on as it is, for the
 * reader to reject.
 */
export function v13ToV14(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.leg) || !isRecord(data.leg.play)) return data;
  for (const kept of ["effects", "inForce"]) {
    const states = data.leg.play[kept];
    if (!isRecord(states)) continue;
    for (const [id, [field, value]] of Object.entries(V14_HABITS)) {
      const state = states[id];
      if (isRecord(state) && state[field] === value) {
        const path = `save.data.leg.play.${kept}.${id}.${field}`;
        throw new DataError(`${path}: version 13 never wrote ${JSON.stringify(value)}`);
      }
    }
  }
  return data;
}

/**
 * Version 14 to 15, the run's ID (`RunState.id`), which tells it from every other run. A run from before
 * that gets one from its number and its seed, with a `?` for a stand-in number. So every window and every
 * backup that holds the run as it is in this file gives it the same one, and so does the profile's
 * migration for a run it has counted (`v4ToV5` in `meta/profile-save.ts`). An `id`, which version 14 never
 * wrote, is rejected with a `DataError`, and data that isn't shaped like version 14 is passed on as it is,
 * for the reader to reject.
 */
export function v14ToV15(data: unknown): unknown {
  if (!isRecord(data) || !isRecord(data.run)) return data;
  if (Object.hasOwn(data.run, "id")) {
    throw new DataError("save.data.run.id: version 14 has no such field");
  }
  const { number, provisional, seed } = data.run;
  return { ...data, run: { id: `${number}${provisional ? "?" : ""} ${seed}`, ...data.run } };
}

/**
 * Version 15 to 16, the wider content (M7): the data stays as it is. A run can name upgrades, hazards, twists
 * and people now that the last game to write version 15 doesn't have. That game would take such a save for a
 * damaged one and save its next run over it. A newer one it leaves alone, which is all this version is for.
 */
export function v15ToV16(data: unknown): unknown {
  return data;
}

/** `MIGRATIONS[v]` brings data of version `v` to version `v + 1`. */
export const MIGRATIONS: Readonly<Record<number, Migration>> = Object.freeze({
  1: v1ToV2,
  2: v2ToV3,
  3: v3ToV4,
  4: v4ToV5,
  5: v5ToV6,
  6: v6ToV7,
  7: v7ToV8,
  8: v8ToV9,
  9: v9ToV10,
  10: v10ToV11,
  11: v11ToV12,
  12: v12ToV13,
  13: v13ToV14,
  14: v14ToV15,
  15: v15ToV16,
});

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/** Writes a run save as the text of a save file. */
export function encodeRunSave(save: RunSave): string {
  return encodeSaveFile({ format: SAVE_FORMAT, version: SAVE_VERSION }, save);
}

export interface DecodeOptions {
  /** The migration steps. The game's own by default; tests give their own. */
  readonly migrations?: Readonly<Record<number, Migration>>;
  /** The version the game reads. `SAVE_VERSION` by default. */
  readonly version?: number;
  /** The content the run's hazards, twists and quirks come from. The game's (`GAME_CONTENT`) by default. */
  readonly content?: ContentRegistry;
}

/**
 * Reads the text of a save file for a run on `ladder`: checks the format, the version and the
 * checksum, migrates older versions, and checks the data's shape. Throws a `SaveError` that says
 * what is wrong, a `NewerSaveError` for a save from a newer game.
 */
export function decodeRunSave(text: string, ladder: Ladder, options: DecodeOptions = {}): RunSave {
  const format = {
    format: SAVE_FORMAT,
    version: options.version ?? SAVE_VERSION,
    migrations: options.migrations ?? MIGRATIONS,
  };
  const content = options.content ?? GAME_CONTENT;
  return decodeSaveFile(text, format, (data) => readRunSave(data, ladder, content));
}

/** Reads the current version's data. */
function readRunSave(data: unknown, ladder: Ladder, content: ContentRegistry): RunSave {
  const d = readObject(data, "save.data", ["run", "leg"]);
  const run = readRunState(d.run, "save.data.run", ladder, content);
  const saved = readNullable(d.leg, "save.data.leg", (value, path) => {
    const l = readObject(value, path, ["draws", "numbers", "play"]);
    return {
      draws: readNumber(l.draws, `${path}.draws`, {
        min: 0,
        max: MAX_STREAM_DRAWS,
        integer: true,
      }),
      numbers: l.numbers,
      play: readPlaySnapshot(l.play, `${path}.play`),
    };
  });
  if (saved === null) return { run, leg: null };
  if (run.status !== "playing") {
    throw new DataError("save.data.leg: a run that is over has no leg in play");
  }
  // The shop is between legs: while it is open, no leg is in play.
  if (run.shop !== null) {
    throw new DataError("save.data.leg: a run in the shop has no leg in play");
  }
  // A leg starts only once its opponent is picked.
  if (run.choice !== null && run.choice.picked === null) {
    throw new DataError("save.data.leg: the leg is in play before its opponent was picked");
  }
  // The leg starts from the run's gold and score, and a reward never takes any away. Gold is only
  // spent in the shop, between legs, so a leg never has less than its run brought into it.
  if (saved.play.economy.gold < run.gold) {
    throw new DataError("save.data.leg: the leg has less gold than the run brought into it");
  }
  if (saved.play.economy.score < run.score) {
    throw new DataError("save.data.leg: the leg has a lower run score than the run brought");
  }
  // Last, because what the leg is played with follows from the run and the pick.
  const played = ladderOf(run, ladder);
  const numbers = readLegNumbers(saved.numbers, "save.data.leg.numbers", run, played, content);
  return { run, leg: { ...saved, numbers } };
}
