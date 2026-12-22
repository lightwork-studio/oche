import { NO_MODIFIERS } from "../board/geometry";
import { drawHazards, type Ladder, legOf, type OpponentDef, venueOf } from "../content/ladder";
import type { ContentRegistry } from "../content/registry";
import { ID_PATTERN, MAX_LEVELS } from "../content/schema";
import { SHOP_LIMITS } from "../content/shop";
import { twistDetail } from "../content/twists";
import {
  createPipeline,
  type EffectPipeline,
  type EffectStates,
  NO_EFFECTS,
} from "../effects/pipeline";
import { currentLeg, DEFAULT_MATCH_CONFIG, type MatchState } from "../match/match";
import { legStats } from "../match/stats";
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
  drawChoice,
  type OpponentCard,
  type OpponentChoice,
  pick,
  pickedCard,
  type Risk,
  readOpponentChoice,
  type TwistPick,
} from "./choice";
import { WALLET_MAX, type Wallet } from "./economy";

/**
 * A run: one climb up the ladder (`content/ladder.ts`), one leg at a time.
 *
 * - The run starts on the ladder's first leg. Winning a leg moves it to the next leg, and winning
 *   the last leg wins the run. Losing any leg ends the run.
 * - Every leg is a single leg between the player (player 0) and the leg's opponent, from 501
 *   unless a twist sets another start score. The player starts the first leg, and the start
 *   alternates from leg to leg.
 * - **Seeded.** The run's seed decides everything random in it. Each leg draws from its own
 *   stream, seeded from the run's seed and the leg's number (`legSeed`), so a leg plays the same
 *   whatever happened in the legs before it, and however many numbers they drew.
 * - **Effects.** The run carries the active effects' state slots from leg to leg (`effects`):
 *   play starts each leg with them, and the run keeps what the leg left. The run's start and end
 *   events run on streams of their own.
 * - **Hazards.** Each leg has hazards from its venue's pool (`drawHazards`), drawn when the run
 *   reaches the leg and kept in the run (`hazards`), so a saved leg goes on with the hazards it
 *   started with. They join the run's effects for that leg only (`legEffects`), capped by the
 *   venue, and build up over the leg (`content/hazards.ts`).
 *
 * - **Economy.** The run carries the player's gold and run score from leg to leg, in the same way:
 *   play starts each leg with them, the leg's darts add to them (`economy.ts`), and the run keeps
 *   what the leg ended with. The crowd and the hot streak belong to the leg, and start fresh with
 *   each one.
 * - **The shop.** After a won leg, and before the next one, the player visits the shop
 *   (`shop.ts`), which the run holds while it is open (`shop`): what is on the counter and how often
 *   the player rerolled. The upgrades the player buys there (`upgrades`), at the levels they raised
 *   them to (`levels`), are active from the next leg on, with their set bonuses (`sets.ts`). Gold is only spent in the shop, between legs, so it never falls during a leg.
 * - **Opponent choice.** A leg with a rival offers two opponent cards (`choice.ts`), drawn when the
 *   run reaches the leg and kept in the run (`choice`) with the player's pick, which comes after
 *   the shop. The leg starts only once the player has picked (`chooseOpponent`), and is played
 *   against the picked card's opponent, with its twist among the leg's effects (`legEffects`) and
 *   its rules (`legConfig`). Winning the leg pays the card's gold into the run, before the shop.
 *
 * The state is plain, JSON-safe data, so it is saved as it is (`save.ts`).
 */
export type RunStatus = "playing" | "won" | "lost";

/** How the player did in one finished leg. */
export interface LegRecord {
  readonly won: boolean;
  /** Darts the player threw, including darts the visit timer counted as misses. */
  readonly darts: number;
  /** Points the player took off the start score. */
  readonly scored: number;
  /** The player's highest-scoring visit, 0 when every visit scored nothing. */
  readonly bestVisit: number;
  /** The score the player checked out from, or null for a lost leg. */
  readonly checkout: number | null;
}

export interface RunState {
  readonly seed: string;
  /** The ID of the ladder the run climbs. */
  readonly ladder: string;
  /** The leg in play, from 0. Once the run is over, the last leg played. */
  readonly leg: number;
  readonly status: RunStatus;
  /** The finished legs, in order. */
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
  /** The run score at the start of the leg in play, or at the end of the run. */
  readonly score: number;
  /** The shop while the player is in it, between a won leg and the next, otherwise null. */
  readonly shop: ShopVisit | null;
  /**
   * The opponent cards of the leg in play, or of the last leg once the run is over, with the
   * player's pick. Null on a leg without a rival, and on a leg a save from before the choice
   * (version 4 and earlier) had in play, which goes on against the leg's own opponent with no twist.
   */
  readonly choice: OpponentChoice | null;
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
/** The player's seat in every leg. */
export const PLAYER = 0;

/**
 * Starts a run on the ladder's first leg. `pipeline` holds the effects active from the start, and
 * their `onRunStart` events run here.
 */
export function startRun(
  seed: string,
  ladder: Ladder,
  pipeline: EffectPipeline = NO_EFFECTS,
): RunState {
  assertSeed(seed);
  const effects = pipeline.runStarted(pipeline.initialStates(), {
    rng: createRng(`${seed}/run-start`),
    owner: PLAYER,
  });
  return {
    seed,
    ladder: ladder.id,
    leg: 0,
    status: "playing",
    results: [],
    effects,
    hazards: drawHazards(ladder, seed, 0),
    upgrades: [],
    levels: {},
    gold: 0,
    score: 0,
    shop: null,
    choice: drawChoice(ladder, seed, 0),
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

/** The content IDs of the effects that belong to the leg in play only: its hazards and its twist. */
export function legOnlyIds(run: RunState): readonly string[] {
  const twist = pickedCard(run.choice)?.twist;
  return twist === undefined ? run.hazards : [...run.hazards, twist.id];
}

/** The seed of leg `index`'s stream. */
export function legSeed(run: Pick<RunState, "seed">, index: number): string {
  return `${run.seed}/leg-${index}`;
}

/** What a leg is played with beyond the ladder: who the opponent is, and the effects' states. */
export interface LegSetup {
  /** The opponent, when not the leg's own: the picked card's. */
  readonly opponent?: OpponentDef;
  /** The states the effects bring into the leg, which the match rules are resolved from. */
  readonly states?: EffectStates;
}

/**
 * How the run plays leg `index`: the player against its opponent (or `setup.opponent`), with
 * `pipeline`'s effects, of which `hazards` are the leg's hazards (`legEffects` makes both). The
 * leg's rules are 501 with three darts a visit after every `modifyMatch` (a twist's start score),
 * resolved here, once, from the states the effects bring into the leg (`setup.states`), so they
 * hold for the whole leg and a saved leg replays under them.
 */
export function legConfig(
  ladder: Ladder,
  index: number,
  pipeline: EffectPipeline = NO_EFFECTS,
  hazards: readonly HazardInfo[] = [],
  setup: LegSetup = {},
): PlayConfig {
  const opponent = setup.opponent ?? legOf(ladder, index).opponent;
  const rules = pipeline.match(DEFAULT_MATCH_CONFIG, pipeline.initialStates(setup.states));
  return {
    board: NO_MODIFIERS,
    throw: DEFAULT_THROW_PARAMS,
    effects: pipeline,
    hazards,
    seats: [HUMAN_SEAT, { kind: "ai", ...opponent }],
    match: { ...rules, firstStarter: index % 2 },
    ...DEFAULT_PLAY_TIMING,
  };
}

/** The twist of the leg in play, as the card and the HUD name it. */
export interface TwistInfo {
  /** The twist's content ID. */
  readonly id: string;
  readonly name: string;
  readonly description: string;
  /** What it does this leg, with the numbers its card rolled (`twistDetail`). */
  readonly detail: string;
}

/**
 * The effects of the run's leg in play: the run's own (`base`), the leg's hazards built from
 * `content`, each capped at its venue's `maxLevel`, and the twist of the picked opponent card, with
 * the numbers the card rolled. Throws a `RangeError` for a hazard or twist `content` doesn't have.
 */
export function legEffects(
  run: RunState,
  ladder: Ladder,
  base: EffectPipeline,
  content: ContentRegistry,
): {
  readonly pipeline: EffectPipeline;
  readonly hazards: readonly HazardInfo[];
  readonly twist: TwistInfo | null;
} {
  const card = pickedCard(run.choice);
  if (run.hazards.length === 0 && card === null) {
    return { pipeline: base, hazards: [], twist: null };
  }
  const cap = venueOf(ladder, run.leg).hazards?.maxLevel ?? 0;
  const hazards = run.hazards.map((id): HazardInfo => {
    const def = content.get(id);
    if (def.kind !== "hazard") throw new RangeError(`${id} isn't a hazard`);
    return { id, name: def.name, cap };
  });
  const effects = run.hazards.map((id) => content.createEffect(id, id, { cap }));
  let twist: TwistInfo | null = null;
  if (card !== null) {
    twist = twistInfo(card.twist, content);
    effects.push(content.createEffect(card.twist.id, card.twist.id, card.twist.numbers));
  }
  return { pipeline: createPipeline([...base.effects, ...effects]), hazards, twist };
}

/** A card's twist as players read it. Throws a `RangeError` for a twist `content` doesn't have. */
export function twistInfo(twist: TwistPick, content: ContentRegistry): TwistInfo {
  const def = content.get(twist.id);
  if (def.kind !== "twist") throw new RangeError(`${twist.id} isn't a twist`);
  return {
    id: twist.id,
    name: def.name,
    description: def.description,
    detail: twistDetail(def, twist.numbers),
  };
}

/**
 * `states` without the slots of `ids`, the effects of one leg (`legOnlyIds`). A hazard builds up
 * over one leg, and a twist lasts one leg, so their states never leave the leg: each leg starts
 * them afresh, and the run keeps only its own effects'.
 */
export function withoutHazards(states: EffectStates, ids: readonly string[]): EffectStates {
  if (!ids.some((id) => Object.hasOwn(states, id))) return states;
  return Object.freeze(
    Object.fromEntries(Object.entries(states).filter(([id]) => !ids.includes(id))),
  );
}

/**
 * Records the leg in play, which `match` has finished, and moves the run on: to the next leg after
 * a win, or to its end after the last leg or a loss, when the effects' `onRunEnd` events run.
 * `effects` are the states the leg left, and `wallet` the gold and run score it ended with (the
 * run's own when left out). A win pays the picked opponent card's gold on top. The run keeps the
 * states without the leg's hazards' and twist's (`withoutHazards`), and draws the next leg's
 * hazards and opponent cards. Throws if the run is over, the match isn't, or the leg's opponent
 * was never picked.
 */
export function finishLeg(
  run: RunState,
  match: MatchState,
  effects: EffectStates,
  ladder: Ladder,
  pipeline: EffectPipeline = NO_EFFECTS,
  wallet: Wallet = run,
): RunState {
  if (run.status !== "playing") throw new Error("the run is over");
  if (match.winner === null) throw new Error("the leg isn't over");
  if (awaitsChoice(run)) throw new Error("the leg's opponent was never picked");
  const won = match.winner === PLAYER;
  const stats = legStats(match)[PLAYER];
  if (stats === undefined) throw new Error("the leg has no player");
  const visits = currentLeg(match).visits.filter((v) => v.player === PLAYER);
  const record: LegRecord = {
    won,
    darts: stats.darts,
    scored: stats.scored,
    bestVisit: visits.reduce((best, v) => Math.max(best, v.scored), 0),
    checkout: won ? stats.checkout : null,
  };
  const results = [...run.results, record];
  const last = run.leg === ladder.legs.length - 1;
  const { score } = wallet;
  const purse = won ? (pickedCard(run.choice)?.gold ?? 0) : 0;
  const gold = Math.min(WALLET_MAX, wallet.gold + purse);
  const kept = withoutHazards(effects, legOnlyIds(run));
  if (won && !last) {
    const leg = run.leg + 1;
    const hazards = drawHazards(ladder, run.seed, leg);
    const choice = drawChoice(ladder, run.seed, leg);
    return { ...run, leg, results, effects: kept, hazards, gold, score, choice };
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
  /** Legs in the ladder. */
  readonly legs: number;
  readonly legsPlayed: number;
  readonly legsWon: number;
  /** The venue of the leg in play, or of the last leg played. */
  readonly venue: { readonly id: string; readonly name: string; readonly index: number };
  /** Venues in the ladder. */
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
  /** The run score, as of the start of the leg in play. */
  readonly score: number;
}

export function runStats(run: RunState, ladder: Ladder): RunStats {
  const venue = venueOf(ladder, run.leg);
  const darts = sum(run.results.map((r) => r.darts));
  const scored = sum(run.results.map((r) => r.scored));
  const checkouts = run.results.flatMap((r) => (r.checkout === null ? [] : [r.checkout]));
  return {
    status: run.status,
    legs: ladder.legs.length,
    legsPlayed: run.results.length,
    legsWon: run.results.filter((r) => r.won).length,
    venue: { id: venue.id, name: venue.name, index: venue.index },
    venues: ladder.venues.length,
    darts,
    average: darts === 0 ? 0 : (scored / darts) * 3,
    bestVisit: run.results.reduce((best, r) => Math.max(best, r.bestVisit), 0),
    checkouts: checkouts.length,
    bestCheckout: checkouts.length === 0 ? null : Math.max(...checkouts),
    gold: run.gold,
    score: run.score,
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
 * leg before the one in play, a won run won them all, and a lost run lost its last. The hazards
 * must be the leg's own draw (`drawHazards`), or none: a version 1 save had its leg in play before
 * there were hazards. The opponent cards must be the leg's own draw (`drawChoice`), picked once the
 * leg was played, or none: a version 4 save had its leg in play before there was a choice. Throws a
 * `DataError` naming the problem.
 */
export function readRunState(value: unknown, path: string, ladder: Ladder): RunState {
  const r = readObject(value, path, [
    "seed",
    "ladder",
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
    "choice",
  ]);
  const seed = readString(r.seed, `${path}.seed`, { maxLength: MAX_SEED_LENGTH });
  if (seed === "") throw new DataError(`${path}.seed is empty`);
  const ladderId = readString(r.ladder, `${path}.ladder`);
  if (ladderId !== ladder.id) {
    throw new DataError(`${path}.ladder is ${ladderId}, but the game has ${ladder.id}`);
  }
  const legs = ladder.legs.length;
  const run: RunState = {
    seed,
    ladder: ladderId,
    leg: readNumber(r.leg, `${path}.leg`, { min: 0, max: legs - 1, integer: true }),
    status: readChoice(r.status, `${path}.status`, ["playing", "won", "lost"] as const),
    results: readList(r.results, `${path}.results`, readLegRecord, legs),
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
    choice: readNullable(r.choice, `${path}.choice`, readOpponentChoice),
  };
  const unowned = Object.keys(run.levels).find((id) => !run.upgrades.includes(id));
  if (unowned !== undefined) {
    throw new DataError(`${path}.levels: the run has a level of ${unowned}, which it doesn't own`);
  }
  const played = run.status === "playing" ? run.leg : run.leg + 1;
  if (run.results.length !== played) {
    throw new DataError(`${path}: a ${run.status} run on leg ${run.leg} has the wrong results`);
  }
  run.results.forEach((result, i) => {
    const lost = run.status === "lost" && i === run.results.length - 1;
    if (result.won === lost) {
      throw new DataError(`${path}.results[${i}]: the leg should be ${lost ? "lost" : "won"}`);
    }
  });
  if (run.status === "won" && run.leg !== legs - 1) {
    throw new DataError(`${path}: a won run ends on the last leg`);
  }
  // The leg's own draw, or none for a leg a version 1 save had in play before there were hazards.
  const drawn = drawHazards(ladder, run.seed, run.leg);
  if (run.hazards.length > 0 && run.hazards.join() !== drawn.join()) {
    throw new DataError(
      `${path}.hazards: leg ${run.leg + 1} has the hazards ${drawn.join(", ") || "none"}, not ${run.hazards.join(", ")}`,
    );
  }
  // The shop opens after a won leg, before the next, so never before the first leg or after the end.
  if (run.shop !== null && (run.status !== "playing" || run.leg === 0)) {
    throw new DataError(`${path}.shop: the shop is only open between legs of a run in play`);
  }
  // The leg's own cards, or none: a leg without a rival, or one a version 4 save had in play.
  if (run.choice !== null) {
    const { riskier, safer } = run.choice;
    const own = drawChoice(ladder, run.seed, run.leg);
    if (own === null) throw new DataError(`${path}.choice: leg ${run.leg + 1} offers no choice`);
    if (!sameCard(riskier, own.riskier) || !sameCard(safer, own.safer)) {
      throw new DataError(`${path}.choice: these aren't leg ${run.leg + 1}'s opponent cards`);
    }
    // The opponent is picked once the shop has closed, and a leg that was played was played
    // against a card.
    if (run.shop !== null && run.choice.picked !== null) {
      throw new DataError(`${path}.choice: the opponent is picked after the shop, not in it`);
    }
    if (run.status !== "playing" && run.choice.picked === null) {
      throw new DataError(`${path}.choice: the run's last leg was played without a pick`);
    }
  }
  return run;
}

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

function sameCard(a: OpponentCard, b: OpponentCard): boolean {
  const numbers = (n: Readonly<Record<string, number>>): string =>
    JSON.stringify(Object.entries(n).sort(([x], [y]) => (x < y ? -1 : x > y ? 1 : 0)));
  return (
    a.opponent === b.opponent &&
    a.twist.id === b.twist.id &&
    numbers(a.twist.numbers) === numbers(b.twist.numbers) &&
    a.gold === b.gold
  );
}

function readLegRecord(value: unknown, path: string): LegRecord {
  const r = readObject(value, path, ["won", "darts", "scored", "bestVisit", "checkout"]);
  const record: LegRecord = {
    won: readBoolean(r.won, `${path}.won`),
    darts: readNumber(r.darts, `${path}.darts`, { min: 0, integer: true }),
    scored: readNumber(r.scored, `${path}.scored`),
    bestVisit: readNumber(r.bestVisit, `${path}.bestVisit`),
    checkout: readNullable(r.checkout, `${path}.checkout`, readNumber),
  };
  if (record.won !== (record.checkout !== null)) {
    throw new DataError(`${path}: a won leg has a checkout, and a lost one doesn't`);
  }
  return record;
}
