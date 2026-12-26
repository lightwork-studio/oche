import { findCheckout } from "../core/ai/checkout";
import { boardGeometryKey } from "../core/board/geometry";
import { GAME_CONTENT } from "../core/content/game";
import { PLACEHOLDER_LADDER } from "../core/content/ladder";
import { SHOP } from "../core/content/shop";
import type { DartInfo } from "../core/effects/effect";
import { NO_EFFECTS } from "../core/effects/pipeline";
import { currentLeg, currentPlayer } from "../core/match/match";
import { legStats } from "../core/match/stats";
import { boardFor, type PlayConfig, type PlayState } from "../core/play/play";
import { createRng } from "../core/rng";
import type { Risk } from "../core/run/choice";
import { contentVersion, dailyRun } from "../core/run/daily";
import { awaitsChoice, PLAYER, type RunStatus } from "../core/run/run";
import { type RunSession, type RunSessionOptions, startRunSession } from "../core/run/session";
import { finalScore } from "../core/run/terms";
import type { ThrowBot } from "./bot";
import { type BotKind, createBot, DEFAULT_BOT } from "./bots";
import { goShopping, pickCard } from "./choices";
import { skillPolicy } from "./policy";

/**
 * Plays one whole run headless: the bot (`bot.ts`, `choices.ts`) plays every part of it through the
 * game's core, the same `RunSession` the game drives, and this records what happened.
 *
 * **Time.** The player's aiming is stepped at the game's fixed 60 steps a second, so the sway and
 * the breath move as they do on screen. Everything else (a dart in the air, the opponent lining up,
 * the pause after a visit) waits on a timer alone, so the simulator steps straight to its end in
 * one step, which roughly halves the steps a run takes. That is statistically equivalent to the
 * game, not identical: at 60 steps a second a phase overruns its timer by up to one step (the
 * opponent throws at 666.7 ms, not 650), so a turning board has turned a little further, the next
 * visit's sway starts at another moment, and a given seed plays out differently. Nothing reads
 * the player's input in those phases, so no rule plays differently, and the totals over many runs
 * agree within noise. A run's seed replays the simulator's run, not a run in the game.
 *
 * A bot can also ask for one long step while it only looks at the board (`BotInput.forMs`). The sway,
 * the clock and a turning board run evenly then, so that step ends where the short ones would.
 *
 * **Seeded.** The run is the game's run for `seed`, or a day's daily run, and the bot draws from streams of its own,
 * named after the seed, so the same seed and skill always give the same record.
 */

/** One leg as the simulator saw it. A leg played again with a spare is a leg of its own. */
export interface LegLog {
  /** The ladder index, from 0. */
  readonly leg: number;
  readonly won: boolean;
  /** The card picked, or null on a leg without a choice. */
  readonly risk: Risk | null;
  /** The twist in force, by content ID, or null. */
  readonly twist: string | null;
  /** Who the leg was against, by ID, and their habit or house rule, by content ID, or null. */
  readonly opponent: string;
  readonly quirk: string | null;
  /** The hazards of the leg, by content ID. */
  readonly hazards: readonly string[];
  /** The upgrades the leg was played with, by content ID, in slot order. */
  readonly upgrades: readonly string[];
  /** The levels of those raised above the first, by content ID. */
  readonly levels: Readonly<Record<string, number>>;
  /** Gold held when the leg started, after the shop. */
  readonly goldStart: number;
  /** Gold the player's darts and bonuses earned in the leg. */
  readonly earned: number;
  /** The card's reward, or the leg's purse, paid for a win. */
  readonly purse: number;
  /**
   * Gold held once the leg was over, the reward included, before the shop. After a leg that is played again
   * it is what the leg began with.
   */
  readonly goldEnd: number;
  /** Darts thrown and points scored, per player: the bot first, then the opponent. */
  readonly darts: readonly [number, number];
  readonly scored: readonly [number, number];
  /** The start score of the leg. */
  readonly startScore: number;
  /**
   * The bot's visits begun on a score its scoring could no longer finish in three darts, where the
   * plain rules could (a dead end an upgrade made), and its score at the end of the leg if it lost
   * on one, or null.
   */
  readonly deadEndVisits: number;
  readonly deadEndAtLoss: number | null;
  /** The bot's darts the visit timer counted as misses. */
  readonly timedOut: number;
}

/** What the bot did in the shop before leg `leg`. */
export interface ShopLog {
  readonly leg: number;
  readonly goldBefore: number;
  readonly bought: readonly string[];
  /** The upgrades raised a level, once for each level. */
  readonly raised: readonly string[];
  readonly sold: readonly string[];
  readonly rerolls: number;
  readonly spent: number;
}

export interface RunLog {
  readonly seed: string;
  readonly skill: number;
  readonly status: RunStatus;
  readonly legs: readonly LegLog[];
  readonly shops: readonly ShopLog[];
  /** Every upgrade the bot bought in the run, by content ID, once each, in the order bought. */
  readonly bought: readonly string[];
  readonly score: number;
  /** The score with the tier's factor, which is what the run is worth to the player. */
  readonly total: number;
  /** Spare legs used: legs lost and played again. */
  readonly spares: number;
}

export interface SimOptions extends Partial<RunSessionOptions> {
  /** The upgrades the run can draw from (`RunState.unlocked`): all of them when left out. */
  readonly unlocked?: readonly string[];
  /** The starting style (`content/styles.ts`), by ID: the first when left out. */
  readonly style?: string;
  /**
   * The difficulty tier (`content/tiers.ts`), by ID. When left out, the ladder is played as it is written and
   * the first leg lost ends the run (`PLAIN_TERMS`), as it was before there were tiers.
   */
  readonly tier?: string;
  /**
   * The day whose daily run is played (`core/run/daily.ts`), whatever the options say of a style, a tier and
   * the unlocks. The seed is then the bot's alone, so that each seed is another try at the same run.
   */
  readonly daily?: string;
  /** The upgrades the bot wants above all others, by ID (`WANTED_VALUE`): none when left out. */
  readonly wants?: readonly string[];
  /** Who plays: `DEFAULT_BOT` when left out. */
  readonly bot?: BotKind;
  /** How much the human bot minds the clock, 1 as it is set (`hurriedBy`). */
  readonly hurry?: number;
}

/** The fixed step of the player's aiming: the game's 60 steps a second. */
export const AIM_STEP_MS = 1000 / 60;

/** Far more steps than any leg takes: a leg that runs past it is stuck, and the run throws. */
const MAX_STEPS_PER_LEG = 200_000;

/** Plays the run of `seed` with the bot at `skill`, to its end. Throws if the run breaks. */
export function simulateRun(seed: string, skill: number, options: SimOptions = {}): RunLog {
  const policy = skillPolicy(skill);
  const ladder = options.ladder ?? PLACEHOLDER_LADDER;
  const content = options.content ?? GAME_CONTENT;
  const table = options.shop ?? SHOP;
  const played =
    options.daily === undefined
      ? {
          seed,
          start: {
            ...(options.unlocked === undefined ? {} : { unlocked: options.unlocked }),
            ...(options.style === undefined ? {} : { style: options.style }),
            ...(options.tier === undefined ? {} : { tier: options.tier }),
          },
        }
      : dailyRun(options.daily, contentVersion(ladder, content, table));
  const session = startRunSession(
    played.seed,
    { ...options, ladder, content, shop: table },
    played.start,
  );
  const throwBot = createBot(
    options.bot ?? DEFAULT_BOT,
    skill,
    createRng(`${seed}/bot/throw`),
    options.hurry,
  );
  const shopRng = createRng(`${seed}/bot/shop`);
  const cardRng = createRng(`${seed}/bot/card`);
  const legs: LegLog[] = [];
  const shops: ShopLog[] = [];
  const bought: string[] = [];

  while (session.run.status === "playing") {
    if (session.between) {
      if (session.run.shop !== null) {
        const goldBefore = session.run.gold;
        const trip = goShopping(
          session.run,
          (action) => session.shop(action),
          policy,
          content,
          table,
          shopRng,
          options.wants,
        );
        for (const id of trip.bought) if (!bought.includes(id)) bought.push(id);
        shops.push({ leg: session.run.leg, goldBefore, ...trip });
        session.leaveShop();
      }
      if (awaitsChoice(session.run)) session.choose(pickCard(policy, cardRng));
      session.nextLeg();
    }
    legs.push(playLeg(session, throwBot));
  }
  return {
    seed,
    skill,
    status: session.run.status,
    legs,
    shops,
    bought,
    score: session.run.score,
    total: finalScore(session.run),
    spares: legs.filter((l) => !l.won).length - (session.run.status === "lost" ? 1 : 0),
  };
}

/** Plays the leg at the oche, which must be in play, to its end, and logs it. */
export function playLeg(session: RunSession, bot: ThrowBot): LegLog {
  const index = session.leg;
  const goldStart = session.run.gold;
  const upgrades = [...session.run.upgrades];
  const levels = { ...session.run.levels };
  // Those the leg is played with: a twist can keep the drawn ones away.
  const hazards = (session.config.hazards ?? []).map((h) => h.id);
  const risk = session.run.choice?.picked ?? null;
  const twist = session.twist?.id ?? null;
  const { opponent, quirk } = session.foe;
  const deadEnds = new DeadEnds(session.config);
  let deadEndVisits = 0;
  let visitsSeen = -1;
  let timedOut = 0;

  for (let n = 0; ; n++) {
    if (n >= MAX_STEPS_PER_LEG) throw new Error(`leg ${index + 1} didn't end`);
    const { state, config } = session;
    if (state.phase === "aiming" && currentPlayer(state.match) === PLAYER) {
      const leg = currentLeg(state.match);
      if (leg.visits.length !== visitsSeen && leg.current?.darts.length === 0) {
        visitsSeen = leg.visits.length;
        if (deadEnds.isDeadEnd(state, leg.scores[PLAYER] ?? 0)) deadEndVisits++;
      }
      const input = bot.input(state, config);
      const step = session.step(input, input.forMs ?? AIM_STEP_MS);
      for (const e of step.events) if (e.type === "timedOut") timedOut += e.misses;
    } else {
      const step = session.step(IDLE, waitMs(state, config));
      if (step.events.some((e) => e.type === "legOver")) break;
    }
  }

  const { state } = session;
  const match = state.match;
  const leg = currentLeg(match);
  const won = match.winner === PLAYER;
  const stats = legStats(match);
  const left = leg.scores[PLAYER] ?? 0;
  // The run has recorded the leg (`finishLeg`): its gold now holds the card's reward for a win.
  const goldEnd = session.run.gold;
  return {
    leg: index,
    won,
    risk,
    twist,
    opponent,
    quirk,
    hazards,
    upgrades,
    levels,
    goldStart,
    earned: state.economy.gold - goldStart,
    purse: goldEnd - state.economy.gold,
    goldEnd,
    darts: [stats[0]?.darts ?? 0, stats[1]?.darts ?? 0],
    scored: [stats[0]?.scored ?? 0, stats[1]?.scored ?? 0],
    startScore: match.config.startScore,
    deadEndVisits,
    deadEndAtLoss: !won && deadEnds.isDeadEnd(state, left) ? left : null,
    timedOut,
  };
}

const IDLE = Object.freeze({ aim: null, breathe: false, throw: false });

/**
 * How long nothing but a timer can happen: until the dart in the air sticks, the opponent throws,
 * or the pause after a visit ends. Play moves on at the end of the step.
 */
function waitMs(state: PlayState, config: PlayConfig): number {
  const until =
    state.phase === "flight"
      ? config.flightMs
      : state.phase === "visit-over"
        ? config.visitPauseMs
        : state.phase === "aiming"
          ? config.opponentBeatMs
          : 0;
  // An opponent past their beat waits for something to get out of the way.
  if (state.phase === "aiming" && state.phaseMs >= until) return AIM_STEP_MS;
  return Math.max(0, until - state.phaseMs) + 1e-6;
}

/**
 * Whether the bot's score is a dead end an effect made: its leg's scoring can't finish it in three
 * darts, but the plain rules could. Asked once per score per leg.
 */
class DeadEnds {
  private readonly known = new Map<string, boolean>();
  constructor(private readonly config: PlayConfig) {}

  isDeadEnd(state: PlayState, remaining: number): boolean {
    if (remaining <= 0 || remaining > 170) return false;
    const { geometry } = boardFor(state.boards, PLAYER);
    const key = `${remaining}:${boardGeometryKey(geometry)}`;
    let dead = this.known.get(key);
    if (dead === undefined) {
      const pipeline = this.config.effects ?? NO_EFFECTS;
      const info: DartInfo = {
        player: PLAYER,
        own: true,
        leg: 0,
        index: 0,
        dartsAllowed: 3,
        remaining,
      };
      const scorer = pipeline.scorer(state.effects, info);
      dead =
        findCheckout(remaining, 3, geometry, scorer) === null &&
        findCheckout(remaining, 3, geometry) !== null;
      this.known.set(key, dead);
    }
    return dead;
  }
}
