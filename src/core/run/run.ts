import { NO_MODIFIERS } from "../board/geometry";
import { bossRuleDetail } from "../content/boss-rules";
import { GAME_CONTENT } from "../content/game";
import { type Ladder, type OpponentDef, opponentAt, venueOf } from "../content/ladder";
import { oldBusinessDetail } from "../content/old-business";
import { quirkDescription, quirkDetail } from "../content/quirks";
import type { ContentRegistry } from "../content/registry";
import { ID_PATTERN, MAX_LEVELS } from "../content/schema";
import { SHOP_LIMITS } from "../content/shop";
import { FIRST_STYLE, type Gear, styleOf } from "../content/styles";
import { tierLadder } from "../content/tiers";
import { twistDetail } from "../content/twists";
import {
  createPipeline,
  type EffectPipeline,
  type EffectStates,
  NO_EFFECTS,
} from "../effects/pipeline";
import { DEFAULT_MATCH_CONFIG, type MatchState } from "../match/match";
import {
  DataError,
  readBoolean,
  readChoice,
  readList,
  readNullable,
  readNumber,
  readObject,
  readString,
} from "../plain";
import { DEFAULT_PLAY_TIMING, type HazardInfo, HUMAN_SEAT, type PlayConfig } from "../play/play";
import { readEffectStates, SNAPSHOT_LIMITS } from "../play/snapshot";
import { createRng } from "../rng";
import { DEFAULT_THROW_PARAMS } from "../throw/thrower";
import {
  type DealtOpponent,
  facing,
  type OpponentChoice,
  pick,
  pickedCard,
  type Risk,
  readFoe,
  readOpponentChoice,
  type TwistPick,
} from "./choice";
import { dailySeed, type RunDaily } from "./daily";
import {
  assertDeal,
  dealLeg,
  hazardsInPlay,
  type LegNumbers,
  legNumbers,
  metBy,
  quirkIdsOf,
} from "./deal";
import { WALLET_MAX } from "./economy";
import { readGear, readStyle } from "./style";
import { type LegRecord, type LegWallet, readLegRecord, recordLeg } from "./tally";
import {
  attemptAt,
  finalScore,
  PLAIN_TERMS,
  type RunTerms,
  readTerms,
  sparesLeft,
  TERM_LIMITS,
  termsOf,
} from "./terms";

export type { LegRecord } from "./tally";

/**
 * A run: one climb up the ladder (`content/ladder.ts`), one leg at a time.
 *
 * - The run starts on the ladder's first leg. Winning a leg moves it to the next leg, and winning
 *   the last leg wins the run. Losing a leg ends the run, unless the player has a spare leg.
 * - **Terms.** The run is played on a difficulty tier, with or without hints (`terms.ts`),
 *   which are fixed as it starts. The tier bends how strong the opponents are and how far the hazards
 *   build up (`ladderOf`), and gives the player their spare legs.
 * - **Spare legs.** A leg lost with a spare leg left is played again: against the same opponent, with the
 *   same twist and hazards, from the gold, the run score, the upgrades and the effects' states the run
 *   had as the leg first started. So the lost leg pays nothing, and there is no shop before it is
 *   played again. Its darts fall anew, from a stream of their own (`legSeed`). A run won with a spare
 *   leg used is won like any other.
 * - Every leg is a single leg between the player (player 0) and the leg's opponent, from 501
 *   unless a twist sets another start score. The player starts the first leg, and the start
 *   alternates from leg to leg (`starterOf`).
 * - **Opponents.** The run draws who it meets from the venues' people (`drawPeople`), and keeps who
 *   the leg in play is against, how strong they are and their quirk (`foe`, or the cards below). A
 *   quirk (`content/quirks.ts`) is one of the leg's effects. A venue's last leg is against its boss,
 *   and pays a purse of its own.
 * - **Seeded.** The run's seed decides everything random in it. Each leg draws from its own
 *   stream, seeded from the run's seed, the leg's number and how often it was lost (`legSeed`), so a leg plays the same
 *   whatever happened in the legs before it, and however many numbers they drew.
 * - **Effects.** The run carries the active effects' state slots from leg to leg (`effects`):
 *   play starts each leg with them, and the run keeps what the leg left. The run's start and end
 *   events run on streams of their own.
 * - **Hazards.** Each leg has hazards from its venue's pool (`drawHazards`), drawn when the run
 *   reaches the leg and kept in the run (`hazards`), so a saved leg goes on with the hazards it
 *   started with. They join the run's effects for that leg only (`legEffects`), capped by the
 *   venue, and build up over the leg (`content/hazards.ts`). A twist can keep them away.
 *
 * - **Economy.** The run carries the player's gold and run score from leg to leg, in the same way:
 *   play starts each leg with them, the leg's darts add to them (`economy.ts`), and the run keeps
 *   what the leg ended with. The crowd and the hot streak belong to the leg, and start fresh with
 *   each one.
 * - **The shop.** After a won leg, and before the next one, the player visits the shop (`shop.ts`),
 *   which the run holds while it is open (`shop`): what is on the counter and how often the player
 *   rerolled. The upgrades the player buys there (`upgrades`), at the levels they raised them to
 *   (`levels`), are active from the next leg on, with their set bonuses (`sets.ts`). Gold is only
 *   spent in the shop, between legs, so it never falls during a leg.
 * - **Opponent choice.** A leg with a rival offers two opponent cards (`choice.ts`), drawn when the
 *   run reaches the leg and kept in the run (`choice`) with the player's pick, which comes after
 *   the shop. The leg starts only once the player has picked (`chooseOpponent`), and is played
 *   against the picked card's opponent, with its twist among the leg's effects (`legEffects`) and
 *   its rules (`legConfig`). Winning the leg pays the card's gold into the run, before the shop.
 *
 * - **Style.** The run starts with one of the starting styles (`content/styles.ts`), and keeps its
 *   numbers (`gear`): the player's darts a visit, their sway and rings, the upgrade slots and how much
 *   of a hazard they feel (`style.ts`).
 *
 * - **Daily.** The run may be a day's daily run (`daily.ts`), which is the same for everybody.
 *
 * - **Unlocks.** The run keeps which upgrades were unlocked when it started (`unlocked`), and its
 *   shops offer only those (`offerPool`).
 *
 * The state is plain, JSON-safe data, so it is saved as it is (`save.ts`).
 */
export type RunStatus = "playing" | "won" | "lost";

export interface RunState {
  /**
   * What tells this run from every other, whatever their seeds and numbers: random, given to it as it
   * starts, and never changed. The profile (`meta/profile.ts`) knows a run by it, so a run that is loaded
   * again, or played in two windows, counts once. Nothing in the run depends on it.
   */
  readonly id: string;
  readonly seed: string;
  /**
   * Which of the player's runs this is, from 1, in the order they started. By it the profile says which
   * runs are too old to count.
   */
  readonly number: number;
  /**
   * Whether `number` is only a stand-in: the run started while the profile couldn't be read, so
   * nobody knew which number was next, or before runs had numbers (`v9ToV10`). It gets its own once
   * the profile is read, and isn't counted for good before.
   */
  readonly provisional: boolean;
  /**
   * The content IDs of the upgrades that were unlocked when the run started, staples included, in
   * the content's order. The shop offers these and no others, so an upgrade unlocked during the run,
   * or added to the game since, changes nothing about its seed.
   */
  readonly unlocked: readonly string[];
  /** The ID of the starting style the player began the run with. */
  readonly style: string;
  /**
   * What the player plays the run with: the style's numbers as the run started with them. The run goes
   * by these, not by the style's, so a style that changes, or something that raises a number for good,
   * leaves the runs begun before it as they are.
   */
  readonly gear: Gear;
  /** What the run is played on: its tier, its hints, its spare legs and its score's factors. */
  readonly terms: RunTerms;
  /** The ID of the ladder the run climbs. */
  readonly ladder: string;
  /**
   * The legs in the climb: the ladder's while the run is played, so a run goes on up a ladder that
   * has grown since. Once the run is over it stays what it was then, for the summary.
   */
  readonly legs: number;
  /** The leg in play, from 0. Once the run is over, the last leg played. */
  readonly leg: number;
  readonly status: RunStatus;
  /** The finished legs, in order. A leg played again has a record for each time (`LegRecord.leg`). */
  readonly results: readonly LegRecord[];
  /** Each active effect's state slot, by effect ID, carried from leg to leg. */
  readonly effects: EffectStates;
  /** The content IDs of the hazards of the leg in play, or of the last leg once the run is over. */
  readonly hazards: readonly string[];
  /**
   * The content IDs of the player's upgrades, in the order they were bought. A staple can be in it
   * more than once. Each one is an active effect in every leg after the shop it was bought in.
   */
  readonly upgrades: readonly string[];
  /**
   * The level of each upgrade the player raised, by content ID: a whole number from 2. An upgrade
   * that isn't in it is at level 1.
   */
  readonly levels: Readonly<Record<string, number>>;
  /** The player's gold at the start of the leg in play, or at the end of the run. */
  readonly gold: number;
  /**
   * The run score at the start of the leg in play, or at the end of the run, at the plain values: what
   * the run is worth has its factors too (`finalScore`).
   */
  readonly score: number;
  /** The shop while the player is in it, between a won leg and the next, otherwise null. */
  readonly shop: ShopVisit | null;
  /**
   * Who the leg in play is against, or the last leg once the run is over. Null on a leg with opponent
   * cards, which say it (`choice`): exactly one of the two is null. `facing` gives whichever it is.
   */
  readonly foe: DealtOpponent | null;
  /**
   * The opponent cards of the leg in play, or of the last leg once the run is over, with the
   * player's pick. Null on a leg without a rival, and on a leg a save from before the choice
   * (version 4 and earlier) had in play, which goes on against one opponent with no twist.
   */
  readonly choice: OpponentChoice | null;
  /**
   * The tables the hazards and the cards were drawn from (`dealKey`), or null when they aren't
   * today's: a leg saved by a game with others, which keeps what it was dealt (`deal.ts`).
   */
  readonly deal: string | null;
  /**
   * What makes it a day's daily run (`daily.ts`). Only a daily run has it, and only its own file holds it
   * (`daily-save.ts`): the file of any other run is refused with it.
   */
  readonly daily?: RunDaily;
}

/** A visit to the shop, before leg `RunState.leg`. */
export interface ShopVisit {
  /** The offers on the counter, by content ID, in the order they were rolled; null once bought. */
  readonly offers: readonly (string | null)[];
  /** The rerolls bought on this visit, which set the next one's price. */
  readonly rerolls: number;
}

/** The most rerolls a save holds for one visit, far past what any wallet pays for. */
export const MAX_REROLLS = 100_000;

/** The longest seed a run takes. */
export const MAX_SEED_LENGTH = 200;
/** The longest ID of a run: a seed, and a number before it (`plainId`). */
export const MAX_RUN_ID_LENGTH = MAX_SEED_LENGTH + 20;
/** The player's seat in every leg. */
export const PLAYER = 0;

/** What a new run takes from the player's profile. */
export interface NewRun {
  /** The run's ID (`RunState.id`). The player's runs all have a random one. `plainId` when left out. */
  readonly id?: string;
  /** The run's number (`RunState.number`). 1 when left out. */
  readonly number?: number;
  /** Whether the number is a stand-in (`RunState.provisional`). False when left out. */
  readonly provisional?: boolean;
  /** The upgrades that are unlocked (`RunState.unlocked`). Every upgrade there is when left out. */
  readonly unlocked?: readonly string[];
  /** The starting style the player picked, by ID. The first one when left out. */
  readonly style?: string;
  /**
   * The difficulty tier the player picked, by ID. When left out, the run is played on the terms every run
   * had before there were tiers (`PLAIN_TERMS`), and `hints` changes nothing.
   */
  readonly tier?: string;
  /** Whether the hints are on. They are when left out. */
  readonly hints?: boolean;
  /**
   * The day whose daily run it is, and the content version it starts with (`dailyRun`). It is no daily run
   * when left out.
   */
  readonly daily?: Pick<RunDaily, "day" | "content">;
}

/** The most runs a profile numbers. */
export const MAX_RUN_NUMBER = 1_000_000_000;

/**
 * The ID of a run that was given none: a test's or the simulator's. The runs from before there were IDs
 * have the same (`v14ToV15`).
 */
export function plainId({
  number,
  provisional,
  seed,
}: Pick<RunState, "number" | "provisional" | "seed">): string {
  return `${number}${provisional ? "?" : ""} ${seed}`;
}

/**
 * Starts a run on the ladder's first leg. `pipeline` holds the effects active from the start, and
 * their `onRunStart` events run here. The ladder's hazards and twists, and the upgrades, come from
 * `content`. Throws a `RangeError` when `start` unlocks something that isn't an upgrade there, or
 * names a style or a tier there isn't, or a day whose daily run has another seed.
 */
export function startRun(
  seed: string,
  ladder: Ladder,
  pipeline: EffectPipeline = NO_EFFECTS,
  content: ContentRegistry = GAME_CONTENT,
  start: NewRun = {},
): RunState {
  assertSeed(seed);
  const { number = 1, provisional = false } = start;
  if (!Number.isInteger(number) || number < 1 || number > MAX_RUN_NUMBER) {
    throw new RangeError(`a run's number must be a whole number from 1: ${number}`);
  }
  const id = start.id ?? plainId({ number, provisional, seed });
  if (id === "" || id.length > MAX_RUN_ID_LENGTH) {
    throw new RangeError(`a run's ID has 1 to ${MAX_RUN_ID_LENGTH} characters: ${id}`);
  }
  const { daily } = start;
  if (daily !== undefined && seed !== dailySeed(daily.day)) {
    throw new RangeError(`the daily run of ${daily.day} doesn't have the seed ${seed}`);
  }
  const upgrades = content.ofKind("upgrade").map((d) => d.id);
  const stranger = start.unlocked?.find((id) => !upgrades.includes(id));
  if (stranger !== undefined) throw new RangeError(`${stranger} isn't an upgrade to unlock`);
  const unlocked = upgrades.filter((id) => start.unlocked?.includes(id) ?? true);
  const { id: style, gear } = styleOf(start.style ?? FIRST_STYLE);
  const terms = start.tier === undefined ? PLAIN_TERMS : termsOf(start.tier, start.hints);
  const effects = pipeline.runStarted(pipeline.initialStates(), {
    rng: createRng(`${seed}/run-start`),
    owner: PLAYER,
  });
  const { hazards, foe, choice, deal } = dealLeg(ladderOf({ terms }, ladder), content, seed, 0);
  return {
    id,
    seed,
    number,
    provisional,
    unlocked,
    style,
    gear,
    terms,
    ladder: ladder.id,
    legs: ladder.legs.length,
    leg: 0,
    status: "playing",
    results: [],
    effects,
    hazards,
    upgrades: [],
    levels: {},
    gold: 0,
    score: 0,
    shop: null,
    foe,
    choice,
    deal,
    ...(daily === undefined ? {} : { daily: { ...daily, eased: false } }),
  };
}

/**
 * The run with the player's pick of the leg in play's opponent cards. Throws if the run is over,
 * the shop is still open, the leg offers no choice, or the player has already picked.
 */
export function chooseOpponent(run: RunState, risk: Risk): RunState {
  if (run.status !== "playing") throw new Error("the run is over");
  if (run.shop !== null) throw new Error("the opponent is picked after the shop, not in it");
  return { ...run, choice: pick(run.choice, risk) };
}

/** Whether the leg in play waits for the player to pick an opponent card before it can start. */
export function awaitsChoice(run: RunState): boolean {
  return run.status === "playing" && run.choice !== null && run.choice.picked === null;
}

/**
 * The content IDs of the effects that belong to the leg in play only: its hazards, its twist and its
 * opponent's quirk.
 */
export function legOnlyIds(run: RunState): readonly string[] {
  const twist = pickedCard(run.choice)?.twist;
  return [...run.hazards, ...(twist === undefined ? [] : [twist.id]), ...quirkIdsOf(run)];
}

/** The player who throws first in leg `index`: the run's player in the first, then by turns. */
export function starterOf(index: number): number {
  return index % 2;
}

/**
 * The seed of leg `index`'s stream. `attempt` says how often the leg was lost before (`attemptAt`): each
 * time it is played again it has a stream of its own.
 */
export function legSeed(run: Pick<RunState, "seed">, index: number, attempt = 0): string {
  const first = `${run.seed}/leg-${index}`;
  return attempt === 0 ? first : `${first}/again-${attempt}`;
}

/** `ladder`, the game's, as `run` climbs it: on its tier (`tierLadder`). */
export function ladderOf(run: Pick<RunState, "terms">, ladder: Ladder): Ladder {
  return tierLadder(ladder, run.terms.tier);
}

/** What a leg is played with beyond its effects: who the opponent is, and the effects' states. */
export interface LegSetup {
  readonly opponent: OpponentDef;
  /** The states the effects bring into the leg, which the match rules are resolved from. */
  readonly states?: EffectStates;
}

/**
 * How the run plays leg `index`: the player against `setup.opponent`, with `pipeline`'s effects, of
 * which `hazards` are the leg's hazards (`legEffects` makes both). The leg's rules are 501 with three
 * darts a visit after every `modifyMatch` (a twist's start score, the style's darts a visit, the
 * rival's head start, a visit that keeps a player at the oche), resolved here, once, from the states
 * the effects bring into the leg (`setup.states`), so they hold for the whole leg and a saved leg
 * replays under them.
 */
export function legConfig(
  index: number,
  setup: LegSetup,
  pipeline: EffectPipeline = NO_EFFECTS,
  hazards: readonly HazardInfo[] = [],
): PlayConfig {
  const { ownDarts, rivalHeadStart, ...rules } = pipeline.match(
    DEFAULT_MATCH_CONFIG,
    pipeline.initialStates(setup.states),
  );
  return {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: pipeline,
    hazards,
    seats: [HUMAN_SEAT, { kind: "ai", ...setup.opponent }],
    match: {
      ...rules,
      // The player's seat comes first, and whoever has no number of their own has the leg's.
      ...(ownDarts === undefined ? {} : { visitDarts: [ownDarts] }),
      ...(rivalHeadStart === undefined ? {} : { headStart: [0, rivalHeadStart] }),
      firstStarter: starterOf(index),
    },
    ...DEFAULT_PLAY_TIMING,
  };
}

/** Who `foe` is and how strong, as a leg is played against them. */
export function opponentOf({ opponent, average, checkoutRate }: DealtOpponent): OpponentDef {
  return opponentAt(opponent, { average, checkoutRate });
}

/** An opponent's habit, strength or house rule, as the card and the HUD name it. */
export interface QuirkInfo {
  /** The quirk's content ID. */
  readonly id: string;
  /** Whether it is a boss's house rule rather than a habit. */
  readonly rule: boolean;
  /** Whether it is a plain strength, which asks for no answer. */
  readonly strength: boolean;
  readonly name: string;
  readonly description: string;
  /** What to do about it, with its numbers (`quirkDetail`). */
  readonly detail: string;
}

/**
 * A quirk as players read it, in a leg of a run that `met` those people before (`metBy`). Throws a
 * `RangeError` for one `content` doesn't have.
 */
export function quirkInfo(
  id: string,
  content: ContentRegistry,
  met: readonly string[] = [],
): QuirkInfo {
  const def = content.get(id);
  const { kind, name } = def;
  const [rule, strength] = [kind === "rule", kind === "strength"];
  if (kind !== "habit" && !rule && !strength) throw new RangeError(`${id} isn't a quirk`);
  const description = quirkDescription(def);
  const detail = oldBusinessDetail(def, met) ?? bossRuleDetail(def) ?? quirkDetail(def);
  return { id, rule, strength, name, description, detail };
}

/** The twist of the leg in play, as the card and the HUD name it. */
export interface TwistInfo {
  /** The twist's content ID. */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** What it does this leg, with the numbers it is played with (`twistDetail`). */
  readonly detail: string;
}

/**
 * The effects of the run's leg in play: the run's own (`base`), the leg's hazards built from
 * `content` unless its twist keeps them away, the twist of the picked opponent card and the
 * opponent's quirk. The player feels the hazards at the share their gear lets through
 * (`Gear.hazards`). `numbers` are the ones these are played with: today's for a leg that starts now
 * (`legNumbers`), a saved leg's own for one that goes on. Throws a `RangeError` for a hazard, a
 * twist or a quirk `content` doesn't have.
 */
export function legEffects(
  run: RunState,
  ladder: Ladder,
  base: EffectPipeline,
  content: ContentRegistry,
  numbers: LegNumbers = legNumbers(run, ladderOf(run, ladder), content),
): {
  readonly pipeline: EffectPipeline;
  readonly hazards: readonly HazardInfo[];
  readonly twist: TwistInfo | null;
  readonly quirk: QuirkInfo | null;
} {
  const card = pickedCard(run.choice);
  const quirkId = facing(run)?.quirk ?? null;
  if (run.hazards.length === 0 && card === null && quirkId === null) {
    return { pipeline: base, hazards: [], twist: null, quirk: null };
  }
  const inPlay = hazardsInPlay(run, content);
  const hazards = inPlay.map((id): HazardInfo => {
    const def = content.get(id);
    if (def.kind !== "hazard") throw new RangeError(`${id} isn't a hazard`);
    return { id, name: def.name, cap: numbers[id]?.cap ?? 0 };
  });
  const effects = inPlay.map((id) => {
    const felt = (content.get(id).effect.strength ?? 1) * run.gear.hazards;
    return content.createEffect(id, id, numbers[id], felt);
  });
  let twist: TwistInfo | null = null;
  if (card !== null) {
    const played = { id: card.twist.id, numbers: numbers[card.twist.id] ?? card.twist.numbers };
    twist = twistInfo(played, content);
    effects.push(content.createEffect(played.id, played.id, played.numbers));
  }
  let quirk: QuirkInfo | null = null;
  if (quirkId !== null) {
    quirk = quirkInfo(quirkId, content, metBy(run));
    effects.push(...quirkIdsOf(run).map((id) => content.createEffect(id, id, numbers[id])));
  }
  return { pipeline: createPipeline([...base.effects, ...effects]), hazards, twist, quirk };
}

/**
 * A card's twist as players read it, with the time they have for a visit when it is known
 * (`twistDetail`). Throws a `RangeError` for a twist `content` doesn't have.
 */
export function twistInfo(
  twist: TwistPick,
  content: ContentRegistry,
  visitTimeMs?: number,
): TwistInfo {
  const def = content.get(twist.id);
  if (def.kind !== "twist") throw new RangeError(`${twist.id} isn't a twist`);
  return {
    id: twist.id,
    name: def.name,
    description: def.description,
    detail: twistDetail(def, twist.numbers, visitTimeMs),
  };
}

/**
 * `states` without the slots of `ids`, the effects of one leg (`legOnlyIds`). A hazard builds up
 * over one leg, and a twist and a quirk last one leg, so their states never leave the leg: each leg
 * starts them afresh, and the run keeps only its own effects'.
 */
export function withoutHazards(states: EffectStates, ids: readonly string[]): EffectStates {
  if (!ids.some((id) => Object.hasOwn(states, id))) return states;
  return Object.freeze(
    Object.fromEntries(Object.entries(states).filter(([id]) => !ids.includes(id))),
  );
}

/**
 * Records the leg in play, which `match` has finished, and moves the run on: to the next leg after
 * a win, back to the start of the same leg after a loss with a spare leg left, or to its end after the
 * last leg or a loss without one, when the effects' `onRunEnd` events run.
 * `effects` are the states the leg left, and `wallet` the gold and run score it ended with and its
 * base pay (the run's own, and none, when left out). A win pays the gold of the picked opponent
 * card, or the leg's purse, on top. The run keeps the states without the leg's hazards', twist's
 * and quirk's (`withoutHazards`), and draws the next leg's hazards and opponent or opponent cards,
 * which `content` has. Throws if the run is over, the match isn't, or the leg's opponent was never
 * picked.
 */
export function finishLeg(
  run: RunState,
  match: MatchState,
  effects: EffectStates,
  ladder: Ladder,
  pipeline: EffectPipeline = NO_EFFECTS,
  wallet: LegWallet = { gold: run.gold, score: run.score, basePay: 0 },
  content: ContentRegistry = GAME_CONTENT,
): RunState {
  if (run.status !== "playing") throw new Error("the run is over");
  if (match.winner === null) throw new Error("the leg isn't over");
  if (awaitsChoice(run)) throw new Error("the leg's opponent was never picked");
  const record = recordLeg(run, match, PLAYER, ladder, wallet);
  const { won } = record;
  if (!won && sparesLeft(run) > 0) {
    // The leg starts over from what the run brought into it, so nothing was earned in this one.
    const { tally } = record;
    const unpaid = { ...record, tally: tally && { ...tally, gold: 0, basePay: 0 } };
    return { ...run, results: [...run.results, unpaid] };
  }
  const results = [...run.results, record];
  const last = run.leg === ladder.legs.length - 1;
  const { score } = wallet;
  const purse = won ? (facing(run)?.gold ?? 0) : 0;
  const gold = Math.min(WALLET_MAX, wallet.gold + purse);
  const kept = withoutHazards(effects, legOnlyIds(run));
  if (won && !last) {
    const leg = run.leg + 1;
    const dealt = dealLeg(ladderOf(run, ladder), content, run.seed, leg, results);
    return { ...run, leg, results, effects: kept, gold, score, ...dealt };
  }
  return {
    ...run,
    status: won ? "won" : "lost",
    results,
    gold,
    score,
    effects: pipeline.runEnded(kept, {
      rng: createRng(`${run.seed}/run-end`),
      owner: PLAYER,
    }),
  };
}

/** How the run went, for the run-end summary. */
export interface RunStats {
  readonly status: RunStatus;
  /** Legs in the climb (`RunState.legs`). */
  readonly legs: number;
  /** Legs reached: the leg in play or the last leg played, counted from 1. */
  readonly legsPlayed: number;
  readonly legsWon: number;
  /** Legs lost, those played again with a spare leg among them. */
  readonly legsLost: number;
  /** Spare legs left. */
  readonly spares: number;
  /** The venue of the leg in play, or of the last leg played. */
  readonly venue: { readonly id: string; readonly name: string; readonly index: number };
  /** Venues in the climb. */
  readonly venues: number;
  /** Darts the player threw in the finished legs. */
  readonly darts: number;
  /** Points per visit of three darts across the finished legs, 0 before the first dart. */
  readonly average: number;
  /** The best visit across the finished legs. */
  readonly bestVisit: number;
  /** Legs the player checked out. */
  readonly checkouts: number;
  /** The highest checkout, or null without one. */
  readonly bestCheckout: number | null;
  /** The player's gold, as of the start of the leg in play. */
  readonly gold: number;
  /** The run score at the plain values, as of the start of the leg in play. */
  readonly score: number;
  /** What the run is worth: that score with the run's factors (`finalScore`). */
  readonly total: number;
  readonly terms: RunTerms;
}

export function runStats(run: RunState, ladder: Ladder): RunStats {
  const venue = venueOf(ladder, run.leg);
  const darts = sum(run.results.map((r) => r.darts));
  const scored = sum(run.results.map((r) => r.scored));
  const checkouts = run.results.flatMap((r) => (r.checkout === null ? [] : [r.checkout]));
  return {
    status: run.status,
    legs: run.legs,
    legsPlayed: new Set(run.results.map((r) => r.leg)).size,
    legsWon: run.results.filter((r) => r.won).length,
    legsLost: run.results.filter((r) => !r.won).length,
    spares: sparesLeft(run),
    venue: { id: venue.id, name: venue.name, index: venue.index },
    venues: venueOf(ladder, run.legs - 1).index + 1,
    darts,
    average: darts === 0 ? 0 : (scored / darts) * 3,
    bestVisit: run.results.reduce((best, r) => Math.max(best, r.bestVisit), 0),
    checkouts: checkouts.length,
    bestCheckout: checkouts.length === 0 ? null : Math.max(...checkouts),
    gold: run.gold,
    score: run.score,
    total: finalScore(run),
    terms: run.terms,
  };
}

function sum(values: readonly number[]): number {
  return values.reduce((total, v) => total + v, 0);
}

function assertSeed(seed: string): void {
  if (seed === "" || seed.length > MAX_SEED_LENGTH) {
    throw new RangeError(`a run seed must be 1 to ${MAX_SEED_LENGTH} characters`);
  }
}

/**
 * Reads a `RunState` from data of unknown shape, such as a parsed save, for a run on `ladder`.
 * Checks the shape, the ranges, and that the results fit the status: a run in play has won every
 * leg before the one in play, a won run won them all, and a lost run lost its last, with every leg lost
 * before that paid for with a spare leg (`assertResults`). A run in play
 * climbs the whole ladder. One that is over keeps its own number of legs, unless today's tables
 * dealt its last: the ladder may have been shorter, and a run once won stays won. The hazards, the
 * opponent and the opponent cards must be ones the leg was dealt (`assertDeal`), or no hazards: a
 * version 1 save had its leg in play before there were any. A leg has one opponent or two cards. A
 * card is picked once the leg was played. Throws a `DataError` naming the problem.
 */
export function readRunState(
  value: unknown,
  path: string,
  ladder: Ladder,
  content: ContentRegistry = GAME_CONTENT,
): RunState {
  const r = readObject(value, path, [
    "id",
    "seed",
    "number",
    "provisional",
    "unlocked",
    "style",
    "gear",
    "terms",
    "ladder",
    "legs",
    "leg",
    "status",
    "results",
    "effects",
    "hazards",
    "upgrades",
    "levels",
    "gold",
    "score",
    "shop",
    "foe",
    "choice",
    "deal",
  ]);
  const seed = readString(r.seed, `${path}.seed`, { maxLength: MAX_SEED_LENGTH });
  if (seed === "") throw new DataError(`${path}.seed is empty`);
  const id = readString(r.id, `${path}.id`, { maxLength: MAX_RUN_ID_LENGTH });
  if (id === "") throw new DataError(`${path}.id is empty`);
  const ladderId = readString(r.ladder, `${path}.ladder`);
  if (ladderId !== ladder.id) {
    throw new DataError(`${path}.ladder is ${ladderId}, but the game has ${ladder.id}`);
  }
  const today = ladder.legs.length;
  const status = readChoice(r.status, `${path}.status`, ["playing", "won", "lost"] as const);
  const climbed = readNumber(r.legs, `${path}.legs`, { min: 1, max: today, integer: true });
  const legs = status === "playing" ? today : climbed;
  const run: RunState = {
    id,
    seed,
    number: readNumber(r.number, `${path}.number`, { min: 1, max: MAX_RUN_NUMBER, integer: true }),
    provisional: readBoolean(r.provisional, `${path}.provisional`),
    unlocked: readList(
      r.unlocked,
      `${path}.unlocked`,
      (v, p) => readString(v, p, { pattern: ID_PATTERN }),
      MAX_UNLOCKED,
    ),
    style: readStyle(r.style, `${path}.style`),
    gear: readGear(r.gear, `${path}.gear`),
    terms: readTerms(r.terms, `${path}.terms`),
    ladder: ladderId,
    legs,
    leg: readNumber(r.leg, `${path}.leg`, { min: 0, max: legs - 1, integer: true }),
    status,
    results: readList(r.results, `${path}.results`, readLegRecord, legs + TERM_LIMITS.spares.max),
    effects: readEffectStates(r.effects, `${path}.effects`),
    hazards: readList(
      r.hazards,
      `${path}.hazards`,
      (v, p) => readString(v, p, { pattern: ID_PATTERN }),
      64,
    ),
    upgrades: readList(
      r.upgrades,
      `${path}.upgrades`,
      (v, p) => readString(v, p, { pattern: ID_PATTERN }),
      SHOP_LIMITS.slots,
    ),
    levels: readLevels(r.levels, `${path}.levels`),
    gold: readNumber(r.gold, `${path}.gold`, {
      min: 0,
      max: SNAPSHOT_LIMITS.wallet,
      integer: true,
    }),
    score: readNumber(r.score, `${path}.score`, {
      min: 0,
      max: SNAPSHOT_LIMITS.wallet,
      integer: true,
    }),
    shop: readNullable(r.shop, `${path}.shop`, readShopVisit),
    foe: readNullable(r.foe, `${path}.foe`, readFoe),
    choice: readNullable(r.choice, `${path}.choice`, readOpponentChoice),
    deal: readNullable(r.deal, `${path}.deal`, (v, p) => readString(v, p, { pattern: DEAL_KEY })),
  };
  const twice = run.unlocked.find((id, i) => run.unlocked.indexOf(id) !== i);
  if (twice !== undefined) throw new DataError(`${path}.unlocked has ${twice} twice`);
  const unowned = Object.keys(run.levels).find((id) => !run.upgrades.includes(id));
  if (unowned !== undefined) {
    throw new DataError(`${path}.levels: the run has a level of ${unowned}, which it doesn't own`);
  }
  assertResults(run, path);
  if ((run.foe === null) === (run.choice === null)) {
    throw new DataError(`${path}: a leg has either an opponent or two opponent cards`);
  }
  const deal = assertDeal(run, run.deal, path, ladderOf(run, ladder), content);
  if (run.status === "won" && run.leg !== legs - 1) {
    throw new DataError(`${path}: a won run ends on the last leg`);
  }
  // From other tables (`deal` is null) the ladder may have had fewer legs than today's.
  if (deal !== null && legs !== today) {
    throw new DataError(`${path}.legs: the ladder has ${today} legs, not ${legs}`);
  }
  // The shop opens after a won leg, before the next, so never before the first leg or after the end.
  if (run.shop !== null && (run.status !== "playing" || run.leg === 0)) {
    throw new DataError(`${path}.shop: the shop is only open between legs of a run in play`);
  }
  // A leg is played again with what it was first played with, so there is nothing left to decide.
  if (run.status === "playing" && attemptAt(run, run.leg) > 0) {
    if (run.shop !== null) {
      throw new DataError(`${path}.shop: there is no shop before a leg is played again`);
    }
    if (run.choice !== null && run.choice.picked === null) {
      throw new DataError(`${path}.choice: the leg was already played, but without a pick`);
    }
  }
  if (run.choice !== null) {
    // The opponent is picked once the shop has closed, and a leg that was played was played
    // against a card.
    if (run.shop !== null && run.choice.picked !== null) {
      throw new DataError(`${path}.choice: the opponent is picked after the shop, not in it`);
    }
    if (run.status !== "playing" && run.choice.picked === null) {
      throw new DataError(`${path}.choice: the run's last leg was played without a pick`);
    }
  }
  return { ...run, deal };
}

/**
 * Checks that the results are those of a run on leg `run.leg`: each leg in turn, lost at most as often as
 * there were spare legs, and then won. The leg in play hasn't been won yet, and a lost run lost its last
 * leg with no spare left.
 */
function assertResults({ status, leg, results, terms }: RunState, path: string): void {
  let at = 0;
  let lost = 0;
  results.forEach((result, i) => {
    if (result.leg !== at) {
      throw new DataError(`${path}.results[${i}].leg is ${result.leg}, but leg ${at} comes next`);
    }
    if (result.won) at++;
    else lost++;
    const over = lost > terms.spares;
    if (over && !(status === "lost" && i === results.length - 1)) {
      throw new DataError(`${path}.results[${i}]: the run had no spare leg left to lose`);
    }
  });
  const wrong =
    status === "won" ? at !== leg + 1 : at !== leg || (status === "lost") !== lost > terms.spares;
  if (wrong) throw new DataError(`${path}: a ${status} run on leg ${leg} has the wrong results`);
}

/** The most upgrades a save lists as unlocked, far past what the game has. */
const MAX_UNLOCKED = 1000;

/** A key as `dealKey` writes it: a checksum. */
const DEAL_KEY = /^[0-9a-f]{8}$/;

/** The levels raised, by upgrade. That an upgrade has the level is checked against the content. */
function readLevels(value: unknown, path: string): Readonly<Record<string, number>> {
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new DataError(`${path} must be an object`);
  }
  const record = readObject(value, path, Object.keys(value));
  return Object.fromEntries(
    Object.entries(record).map(([id, level]) => [
      readString(id, `${path}: an upgrade's ID`, { pattern: ID_PATTERN }),
      readNumber(level, `${path}.${id}`, { min: 2, max: MAX_LEVELS, integer: true }),
    ]),
  );
}

function readShopVisit(value: unknown, path: string): ShopVisit {
  const s = readObject(value, path, ["offers", "rerolls"]);
  return {
    offers: readList(
      s.offers,
      `${path}.offers`,
      (v, p) => readNullable(v, p, (id, at) => readString(id, at, { pattern: ID_PATTERN })),
      SHOP_LIMITS.offers,
    ),
    rerolls: readNumber(s.rerolls, `${path}.rerolls`, {
      min: 0,
      max: MAX_REROLLS,
      integer: true,
    }),
  };
}
